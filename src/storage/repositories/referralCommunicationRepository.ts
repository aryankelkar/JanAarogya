/**
 * Repository for Referral Communication & Blocker Logs.
 *
 * Implements Phase 17 & Phase 18 from Jan-Aarogya 10.0:
 * Explicit recording of inter-facility and patient communications:
 * REFERRAL_CREATED, FACILITY_CONTACTED, PATIENT_INFORMED, PATIENT_REACHED,
 * APPOINTMENT_SCHEDULED, PATIENT_ARRIVED, CONSULTATION_STARTED, CONSULTATION_COMPLETED.
 *
 * Invariant: Never infer 'Patient informed' merely because referral was created. It must be explicitly recorded.
 */

import { getDatabase } from '../database';
import { auditEventRepository } from './auditEventRepository';
import { ReferralCommunication, ReferralCommunicationEventType, UserRole } from '../../types/domain';
import { logger } from '../../core/logger';

type SQLiteDb = Awaited<ReturnType<typeof getDatabase>>;

interface ReferralCommunicationRow {
  id: string;
  referral_id: string;
  patient_id: string;
  actor_id: string;
  actor_role: UserRole;
  facility_id: string | null;
  event_type: ReferralCommunicationEventType;
  notes: string | null;
  created_at: string;
}

function mapRowToCommunication(row: ReferralCommunicationRow): ReferralCommunication {
  return {
    id: row.id,
    referralId: row.referral_id,
    patientId: row.patient_id,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    facilityId: row.facility_id ?? undefined,
    eventType: row.event_type,
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
  };
}

export interface LogReferralCommunicationInput {
  referralId: string;
  patientId: string;
  actorId: string;
  actorRole: UserRole;
  facilityId?: string;
  eventType: ReferralCommunicationEventType;
  notes?: string;
}

export const referralCommunicationRepository = {
  /**
   * Record an explicit referral communication or operational step.
   */
  async logCommunication(
    input: LogReferralCommunicationInput,
    txDb?: SQLiteDb
  ): Promise<ReferralCommunication> {
    const db = txDb || (await getDatabase());
    const id = `comm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO referral_communications (
        id, referral_id, patient_id, actor_id, actor_role, facility_id, event_type, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      id,
      input.referralId,
      input.patientId,
      input.actorId,
      input.actorRole,
      input.facilityId ?? null,
      input.eventType,
      input.notes ?? null,
      now
    );

    try {
      await auditEventRepository.logEvent({
        actorId: input.actorId,
        actorRole: input.actorRole,
        eventType: input.eventType,
        entityType: 'referrals',
        entityId: input.referralId,
        facilityId: input.facilityId,
        metadata: {
          patientId: input.patientId,
          notes: input.notes,
        },
      });
    } catch {
      // Non-blocking
    }

    logger.info('referralCommunicationRepository', 'Referral communication logged', {
      referralId: input.referralId,
      eventType: input.eventType,
    });

    return {
      id,
      referralId: input.referralId,
      patientId: input.patientId,
      actorId: input.actorId,
      actorRole: input.actorRole,
      facilityId: input.facilityId,
      eventType: input.eventType,
      notes: input.notes,
      createdAt: now,
    };
  },

  /**
   * Get all communication events for a referral.
   */
  async getByReferralId(referralId: string): Promise<ReferralCommunication[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ReferralCommunicationRow>(
      `SELECT * FROM referral_communications 
       WHERE referral_id = ? 
       ORDER BY created_at ASC;`,
      referralId
    );
    return rows.map(mapRowToCommunication);
  },
};
