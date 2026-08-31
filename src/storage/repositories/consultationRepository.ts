/**
 * Repository for Asynchronous Store-and-Forward Teleconsultation Messages and Teleconsultation Sessions.
 * Aligned with Architecture.md §11, PRD.md §11, and Teleconsultation 2.1 specs.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import {
  UserRole,
  TeleconsultationSession,
  TeleconsultationConsent,
  ConsultationSessionStatus,
  MediaConnectionStatus,
  TeleconsultationMode,
} from '../../types/domain';

export type MessageDeliveryState = 'SENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'QUEUED_OFFLINE';

export interface ConsultationMessage {
  id: string;
  patientId: string;
  senderId: string;
  senderRole: UserRole;
  content: string;
  status?: MessageDeliveryState;
  createdAt: string;
}

interface MessageRow {
  id: string;
  patient_id: string;
  sender_id: string;
  sender_role: UserRole;
  content: string;
  status?: string;
  created_at: string;
}

interface SessionRow {
  id: string;
  patient_id: string;
  clinician_id: string;
  referral_id: string | null;
  facility_id: string | null;
  reason: string;
  status: ConsultationSessionStatus;
  media_status: MediaConnectionStatus;
  mode: TeleconsultationMode;
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  consent_status: string | null;
  consent_timestamp: string | null;
  consent_actor: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const consultationRepository = {
  /**
   * Ensure consultation_messages and teleconsultation_sessions tables exist in SQLite.
   */
  async ensureTable(): Promise<void> {
    const db = await getDatabase();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS consultation_messages (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT DEFAULT 'DELIVERED',
        created_at TEXT NOT NULL,
        synced_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_consult_messages_patient ON consultation_messages(patient_id);

      CREATE TABLE IF NOT EXISTS teleconsultation_sessions (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        clinician_id TEXT NOT NULL,
        referral_id TEXT,
        facility_id TEXT,
        reason TEXT NOT NULL,
        status TEXT NOT NULL,
        media_status TEXT NOT NULL,
        mode TEXT NOT NULL,
        scheduled_at TEXT,
        started_at TEXT,
        ended_at TEXT,
        consent_status TEXT,
        consent_timestamp TEXT,
        consent_actor TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_teleconsult_patient ON teleconsultation_sessions(patient_id);
      CREATE INDEX IF NOT EXISTS idx_teleconsult_clinician ON teleconsultation_sessions(clinician_id);
    `);
  },

  /**
   * Create a new teleconsultation session.
   */
  async createSession(data: {
    id?: string;
    patientId: string;
    clinicianId: string;
    referralId?: string;
    facilityId?: string;
    reason: string;
    mode?: TeleconsultationMode;
    scheduledAt?: string;
    createdBy: string;
  }): Promise<TeleconsultationSession> {
    await this.ensureTable();
    const id = data.id || `tcs_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const mode = data.mode || 'video';
    const status: ConsultationSessionStatus = data.scheduledAt ? 'SCHEDULED' : 'READY';
    const mediaStatus: MediaConnectionStatus = 'OFFLINE';

    const session: TeleconsultationSession = {
      id,
      patientId: data.patientId,
      clinicianId: data.clinicianId,
      referralId: data.referralId,
      facilityId: data.facilityId,
      reason: data.reason,
      status,
      mediaStatus,
      mode,
      scheduledAt: data.scheduledAt,
      createdBy: data.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO teleconsultation_sessions (
          id, patient_id, clinician_id, referral_id, facility_id, reason, status, media_status, mode, scheduled_at, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        id,
        data.patientId,
        data.clinicianId,
        data.referralId ?? null,
        data.facilityId ?? null,
        data.reason,
        status,
        mediaStatus,
        mode,
        data.scheduledAt ?? null,
        data.createdBy,
        now,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'teleconsultation_sessions',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            patient_id: data.patientId,
            clinician_id: data.clinicianId,
            referral_id: data.referralId ?? null,
            facility_id: data.facilityId ?? null,
            reason: data.reason,
            status,
            media_status: mediaStatus,
            mode,
            scheduled_at: data.scheduledAt ?? null,
            created_by: data.createdBy,
            created_at: now,
            updated_at: now,
          },
        },
        db
      );
    });

    return session;
  },

  /**
   * Get teleconsultation session by ID.
   */
  async getSessionById(id: string): Promise<TeleconsultationSession | null> {
    await this.ensureTable();
    const db = await getDatabase();
    const row = await db.getFirstAsync<SessionRow>(
      `SELECT * FROM teleconsultation_sessions WHERE id = ?;`,
      id
    );
    if (!row) return null;

    return {
      id: row.id,
      patientId: row.patient_id,
      clinicianId: row.clinician_id,
      referralId: row.referral_id ?? undefined,
      facilityId: row.facility_id ?? undefined,
      reason: row.reason,
      status: row.status,
      mediaStatus: row.media_status,
      mode: row.mode,
      scheduledAt: row.scheduled_at ?? undefined,
      startedAt: row.started_at ?? undefined,
      endedAt: row.ended_at ?? undefined,
      consent: row.consent_status
        ? {
            consentStatus: row.consent_status as any,
            consentTimestamp: row.consent_timestamp || row.created_at,
            consentActor: row.consent_actor || row.patient_id,
            consultationId: row.id,
          }
        : undefined,
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  },

  /**
   * Update teleconsultation session status and media status.
   */
  async updateSessionStatus(
    id: string,
    status: ConsultationSessionStatus,
    mediaStatus?: MediaConnectionStatus
  ): Promise<void> {
    await this.ensureTable();
    const now = new Date().toISOString();
    const db = await getDatabase();

    if (mediaStatus) {
      await db.runAsync(
        `UPDATE teleconsultation_sessions SET status = ?, media_status = ?, updated_at = ? WHERE id = ?;`,
        status,
        mediaStatus,
        now,
        id
      );
    } else {
      await db.runAsync(
        `UPDATE teleconsultation_sessions SET status = ?, updated_at = ? WHERE id = ?;`,
        status,
        now,
        id
      );
    }

    await syncQueueRepository.enqueue({
      entityType: 'teleconsultation_sessions',
      entityId: id,
      operation: 'update',
      payload: { id, status, media_status: mediaStatus, updated_at: now },
    });
  },

  /**
   * Record patient informed consent for teleconsultation.
   */
  async recordConsent(
    consultationId: string,
    consent: TeleconsultationConsent
  ): Promise<void> {
    await this.ensureTable();
    const now = new Date().toISOString();
    const db = await getDatabase();

    await db.runAsync(
      `UPDATE teleconsultation_sessions
       SET consent_status = ?, consent_timestamp = ?, consent_actor = ?, updated_at = ?
       WHERE id = ?;`,
      consent.consentStatus,
      consent.consentTimestamp || now,
      consent.consentActor,
      now,
      consultationId
    );
  },

  /**
   * Send / store a teleconsultation message offline and enqueue for sync.
   */
  async sendMessage(data: {
    id?: string;
    patientId: string;
    senderId: string;
    senderRole: UserRole;
    content: string;
    status?: MessageDeliveryState;
  }): Promise<ConsultationMessage> {
    await this.ensureTable();
    const id = data.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const status: MessageDeliveryState = data.status || 'SENT';

    const message: ConsultationMessage = {
      id,
      patientId: data.patientId,
      senderId: data.senderId,
      senderRole: data.senderRole,
      content: data.content,
      status,
      createdAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO consultation_messages (id, patient_id, sender_id, sender_role, content, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        id,
        data.patientId,
        data.senderId,
        data.senderRole,
        data.content,
        status,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'consultation_messages',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            patient_id: data.patientId,
            sender_id: data.senderId,
            sender_role: data.senderRole,
            content: data.content,
            status,
            created_at: now,
          },
        },
        db
      );
    });

    return message;
  },

  /**
   * Get all messages for a specific patient thread.
   */
  async getMessagesByPatientId(patientId: string): Promise<ConsultationMessage[]> {
    await this.ensureTable();
    const db = await getDatabase();
    const rows = await db.getAllAsync<MessageRow>(
      `SELECT * FROM consultation_messages WHERE patient_id = ? ORDER BY created_at ASC;`,
      patientId
    );

    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      senderId: r.sender_id,
      senderRole: r.sender_role,
      content: r.content,
      status: (r.status as MessageDeliveryState) || 'DELIVERED',
      createdAt: r.created_at,
    }));
  },
};

