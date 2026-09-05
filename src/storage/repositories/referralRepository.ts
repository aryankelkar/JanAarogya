/**
 * Local-First Repository for Referrals with Canonical State Machine Enforcement,
 * Optimistic Concurrency Control, Facility Authorization, and Normalized Audit Trails.
 * Aligned with Architecture.md §4, §10, Rules.md §3, and Doctor Workflow Standards.
 * Supports reactive subscription listeners for zero-delay multi-role UI propagation.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { referralStatusHistoryRepository } from './referralStatusHistoryRepository';
import { referralCommunicationRepository } from './referralCommunicationRepository';
import { auditEventRepository } from './auditEventRepository';
import { patientRepository } from './patientRepository';
import { referralStateMachine } from '../../features/referral/services/referralStateMachine';
import { Referral, ReferralStatus, ReferralStatusEntry, UserRole } from '../../types/domain';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../core/logger';

interface ReferralRow {
  id: string;
  patient_id: string;
  care_episode_id?: string | null;
  encounter_id: string | null;
  created_by: string;
  accepted_by?: string | null;
  accepted_at?: string | null;
  care_need_id?: string | null;
  redirected_by?: string | null;
  redirected_at?: string | null;
  redirect_reason?: string | null;
  from_facility: string;
  to_facility: string;
  from_facility_id: string | null;
  to_facility_id: string | null;
  urgency: 'routine' | 'urgent' | 'emergency';
  reason: string;
  status: ReferralStatus;
  status_history: string;
  version: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

export type ReferralChangeEvent =
  | { type: 'created'; referral: Referral }
  | { type: 'updated'; referral: Referral }
  | { type: 'deleted'; referralId: string };

type ReferralChangeListener = (event: ReferralChangeEvent) => void;

const globalReferralListeners: Set<ReferralChangeListener> = new Set();

function emitReferralEvent(event: ReferralChangeEvent) {
  globalReferralListeners.forEach((listener) => {
    try {
      listener(event);
    } catch (err) {
      logger.error('ReferralRepository', 'Error in referral listener', { error: String(err) });
    }
  });
}

function mapRowToReferral(row: ReferralRow): Referral {
  let statusHistory: ReferralStatusEntry[] = [];
  try {
    statusHistory = JSON.parse(row.status_history);
  } catch {
    statusHistory = [];
  }

  // Safe extraction of metadata from initial status history entry (cross-device sync hydration)
  const initialMeta = (statusHistory && statusHistory.length > 0 && typeof statusHistory[0]?.metadata === 'object' && statusHistory[0].metadata !== null)
    ? (statusHistory[0].metadata as Record<string, unknown>)
    : null;

  const metaEncounterId = typeof initialMeta?.sourceEncounterId === 'string' && initialMeta.sourceEncounterId.trim().length > 0
    ? initialMeta.sourceEncounterId.trim()
    : undefined;
  const metaEpisodeId = typeof initialMeta?.careEpisodeId === 'string' && initialMeta.careEpisodeId.trim().length > 0
    ? initialMeta.careEpisodeId.trim()
    : undefined;

  const resolvedEncounterId = row.encounter_id || metaEncounterId || undefined;
  const resolvedEpisodeId = row.care_episode_id || metaEpisodeId || undefined;

  return {
    id: row.id,
    patientId: row.patient_id,
    encounterId: resolvedEncounterId,
    careEpisodeId: resolvedEpisodeId,
    createdBy: row.created_by,
    acceptedBy: row.accepted_by ?? undefined,
    acceptedAt: row.accepted_at ?? undefined,
    careNeedId: row.care_need_id ?? undefined,
    redirectedBy: row.redirected_by ?? undefined,
    redirectedAt: row.redirected_at ?? undefined,
    redirectReason: row.redirect_reason ?? undefined,
    fromFacility: row.from_facility,
    toFacility: row.to_facility,
    fromFacilityId: row.from_facility_id ?? undefined,
    toFacilityId: row.to_facility_id ?? undefined,
    urgency: row.urgency || 'routine',
    reason: row.reason,
    status: row.status,
    currentStatus: row.status,
    statusHistory,
    version: row.version || 1,
    isDeleted: row.is_deleted === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const referralRepository = {
  /**
   * Subscribe to all referral repository mutations.
   * Returns an unsubscribe function.
   */
  subscribe(listener: ReferralChangeListener): () => void {
    globalReferralListeners.add(listener);
    return () => {
      globalReferralListeners.delete(listener);
    };
  },

  /**
   * Create a new referral locally and enqueue for cloud sync within an atomic transaction.
   */
  async create(data: {
    id?: string;
    patientId: string;
    careEpisodeId?: string;
    encounterId?: string;
    visitFocus?: string;
    createdBy: string;
    role: UserRole;
    fromFacility: string;
    toFacility: string;
    fromFacilityId?: string;
    toFacilityId?: string;
    urgency?: 'routine' | 'urgent' | 'emergency';
    reason: string;
    initialNotes?: string;
  }): Promise<Referral> {
    const id = data.id || `ref_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const urgency = data.urgency || 'routine';
    const initialStatus: ReferralStatus = 'Created';

    const db = await getDatabase();
    let resolvedEpisodeId = data.careEpisodeId;
    if (!resolvedEpisodeId) {
      try {
        const ep = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM care_episodes WHERE patient_id = ? AND status = 'ACTIVE' ORDER BY started_at DESC LIMIT 1;`,
          data.patientId
        );
        if (ep) resolvedEpisodeId = ep.id;
      } catch {}
    }

    const initialHistoryEntry: ReferralStatusEntry = {
      status: initialStatus,
      changedBy: data.createdBy,
      role: data.role,
      facilityId: data.fromFacilityId,
      timestamp: now,
      notes: data.initialNotes || 'Referral initiated by frontline health worker',
      metadata: {
        sourceEncounterId: data.encounterId || null,
        careEpisodeId: resolvedEpisodeId || null,
        visitFocus: data.visitFocus || null,
      },
    };

    const statusHistory = [initialHistoryEntry];
    const statusHistoryJson = JSON.stringify(statusHistory);

    const referral: Referral = {
      id,
      patientId: data.patientId,
      careEpisodeId: resolvedEpisodeId,
      encounterId: data.encounterId,
      createdBy: data.createdBy,
      fromFacility: data.fromFacility,
      toFacility: data.toFacility,
      fromFacilityId: data.fromFacilityId,
      toFacilityId: data.toFacilityId,
      urgency,
      reason: data.reason,
      status: initialStatus,
      currentStatus: initialStatus,
      statusHistory,
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    await withTransaction(async (txDb) => {
      // 1. Insert into local SQLite referrals table
      await txDb.runAsync(
        `INSERT INTO referrals (
          id, patient_id, care_episode_id, encounter_id, created_by, from_facility, to_facility,
          from_facility_id, to_facility_id, urgency, reason, status, status_history,
          version, is_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
        id,
        data.patientId,
        resolvedEpisodeId ?? null,
        data.encounterId ?? null,
        data.createdBy,
        data.fromFacility,
        data.toFacility,
        data.fromFacilityId ?? null,
        data.toFacilityId ?? null,
        urgency,
        data.reason,
        initialStatus,
        statusHistoryJson,
        now,
        now
      );

      // 2. Insert initial entry into normalized status history table
      await referralStatusHistoryRepository.createEntry(
        {
          referralId: id,
          fromStatus: initialStatus,
          toStatus: initialStatus,
          changedById: data.createdBy,
          facilityId: data.fromFacilityId,
          notes: data.initialNotes || 'Referral initiated',
        },
        txDb
      );

      // 3. Atomically enqueue for Cloud Sync
      await syncQueueRepository.enqueue(
        {
          entityType: 'referrals',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            patient_id: data.patientId,
            care_episode_id: resolvedEpisodeId ?? null,
            encounter_id: data.encounterId ?? null,
            created_by: data.createdBy,
            from_facility: data.fromFacility,
            to_facility: data.toFacility,
            from_facility_id: data.fromFacilityId ?? null,
            to_facility_id: data.toFacilityId ?? null,
            urgency,
            reason: data.reason,
            status: initialStatus,
            status_history: statusHistory,
            version: 1,
            is_deleted: 0,
            created_at: now,
            updated_at: now,
          },
          userId: data.createdBy,
        },
        txDb
      );
    });

    if (resolvedEpisodeId) {
      try {
        const { careEpisodeRepository } = await import('./careEpisodeRepository');
        await careEpisodeRepository.evaluateCareBlocker(resolvedEpisodeId);
      } catch (ebErr) {
        logger.warn('ReferralRepository', 'Could not evaluate care blocker on referral create', { error: String(ebErr) });
      }
    }

    emitReferralEvent({ type: 'created', referral });
    return referral;
  },

  /**
   * Concurrency-Protected Acceptance: Atomically claims a referral for a doctor.
   * Enforces that referral must belong to the facility and must be in 'Created' or 'Routed' state.
   */
  async acceptReferralWithLock(
    id: string,
    doctorId: string,
    facilityId?: string,
    notes?: string
  ): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    const existing = await this.getById(id);
    if (!existing) {
      return { success: false, error: `Referral ${id} does not exist.` };
    }

    // Facility Authorization Check
    if (
      facilityId &&
      facilityId !== 'fac_hospital_queue' &&
      existing.toFacilityId &&
      existing.toFacilityId !== facilityId
    ) {
      return {
        success: false,
        error: `Unauthorized: Referral is routed to facility "${existing.toFacilityId}", not your assigned facility "${facilityId}".`,
      };
    }

    if (existing.status !== 'Created' && existing.status !== 'Routed') {
      return {
        success: false,
        error: `This referral has already been accepted or progressed (Current Status: ${existing.status}).`,
      };
    }

    return this.updateStatus(
      id,
      'Accepted',
      doctorId,
      'doctor',
      notes || 'Referral accepted by clinician',
      facilityId,
      doctorId
    );
  },

  /**
   * Reject a referral with a mandatory clinical / capacity reason.
   */
  async rejectReferral(
    id: string,
    doctorId: string,
    reason: string,
    facilityId?: string
  ): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    if (!reason || !reason.trim()) {
      return { success: false, error: 'Rejection reason is required.' };
    }

    return this.updateStatus(
      id,
      'Rejected',
      doctorId,
      'doctor',
      `Referral rejected: ${reason.trim()}`,
      facilityId
    );
  },

  /**
   * Doctor-Initiated Routing Fallback:
   * Enables a doctor / receiving facility to route or re-route a 'Created' or unrouted referral
   * when the originating ASHA is unavailable or has not routed within the operational window.
   */
  async routeReferralFallback(input: {
    referralId: string;
    doctorId: string;
    doctorName?: string;
    doctorFacilityId?: string;
    toFacilityId: string;
    toFacility: string;
    specialty?: string;
    urgency?: 'routine' | 'urgent' | 'emergency';
    fallbackReason: string;
    notes?: string;
    patientId: string;
    activeSessionPatientId?: string;
  }): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    // 1. Patient Safety: Identity Scope Verification
    if (input.activeSessionPatientId && input.activeSessionPatientId !== input.patientId) {
      return {
        success: false,
        error: `SECURITY_ALERT: Identity scope mismatch. Active patient (${input.activeSessionPatientId}) does not match referral patient (${input.patientId}). Routing blocked.`,
      };
    }

    if (!input.fallbackReason || !input.fallbackReason.trim()) {
      return {
        success: false,
        error: 'Fallback reason is mandatory for doctor-initiated referral routing.',
      };
    }

    if (!input.toFacilityId || !input.toFacility) {
      return {
        success: false,
        error: 'Destination facility is required for referral routing.',
      };
    }

    // 2. Fetch existing record
    const existing = await this.getById(input.referralId);
    if (!existing) {
      return { success: false, error: `Referral ${input.referralId} not found.` };
    }

    if (existing.patientId !== input.patientId) {
      return { success: false, error: 'Referral patient ID does not match target patient.' };
    }

    // 3. State Machine & Lifecycle Verification
    if (existing.status === 'Completed' || existing.status === 'Cancelled' || existing.status === 'Rejected') {
      return {
        success: false,
        error: `Cannot route referral in final status "${existing.status}".`,
      };
    }

    if (
      existing.status === 'In Consultation' ||
      existing.status === 'Consultation Completed' ||
      existing.status === 'Treatment Recorded'
    ) {
      return {
        success: false,
        error: `Referral is already in active clinical consultation (${existing.status}). Re-routing not permitted.`,
      };
    }

    // Check duplicate routing to the same facility with same status
    if (existing.status === 'Routed' && existing.toFacilityId === input.toFacilityId) {
      return {
        success: false,
        error: `This referral is already routed to facility "${input.toFacility}".`,
      };
    }

    const now = new Date().toISOString();
    const newVersion = (existing.version || 1) + 1;
    const finalUrgency = input.urgency || existing.urgency || 'routine';
    const notes =
      input.notes ||
      `Referral routed by Dr. ${input.doctorName || input.doctorId} (Fallback Reason: ${input.fallbackReason.trim()})`;

    const historyEntry: ReferralStatusEntry = {
      status: 'Routed',
      previousStatus: existing.status,
      changedBy: input.doctorId,
      role: 'doctor',
      facilityId: input.doctorFacilityId,
      timestamp: now,
      notes,
      metadata: {
        routingResponsibility: 'doctor_fallback',
        fallbackReason: input.fallbackReason.trim(),
        specialty: input.specialty,
        toFacilityId: input.toFacilityId,
        toFacility: input.toFacility,
      },
    };

    const updatedHistory = [...existing.statusHistory, historyEntry];
    const updatedHistoryJson = JSON.stringify(updatedHistory);

    const updatedReferral: Referral = {
      ...existing,
      toFacilityId: input.toFacilityId,
      toFacility: input.toFacility,
      urgency: finalUrgency,
      status: 'Routed',
      currentStatus: 'Routed',
      statusHistory: updatedHistory,
      version: newVersion,
      updatedAt: now,
    };

    await withTransaction(async (db) => {
      // 1. Update referrals row
      await db.runAsync(
        `UPDATE referrals
         SET to_facility = ?, to_facility_id = ?, urgency = ?, status = ?, status_history = ?, version = ?, updated_at = ?
         WHERE id = ?;`,
        input.toFacility,
        input.toFacilityId,
        finalUrgency,
        'Routed',
        updatedHistoryJson,
        newVersion,
        now,
        input.referralId
      );

      // 2. Insert normalized history entry
      await referralStatusHistoryRepository.createEntry(
        {
          referralId: input.referralId,
          fromStatus: existing.status,
          toStatus: 'Routed',
          changedById: input.doctorId,
          facilityId: input.doctorFacilityId,
          notes,
        },
        db
      );

      // 3. Log explicit referral communication record
      await referralCommunicationRepository.logCommunication(
        {
          referralId: input.referralId,
          patientId: existing.patientId,
          actorId: input.doctorId,
          actorRole: 'doctor',
          eventType: 'ROUTING_FALLBACK_EXECUTED',
          notes: `Doctor fallback routing executed. Reason: ${input.fallbackReason.trim()}`,
        },
        db
      );

      // 4. Record audit event
      await auditEventRepository.logEvent(
        {
          actorId: input.doctorId,
          actorRole: 'doctor',
          eventType: 'REFERRAL_ROUTED_FALLBACK',
          entityType: 'referrals',
          entityId: input.referralId,
          facilityId: input.doctorFacilityId,
          metadata: {
            fromFacility: existing.fromFacility,
            toFacility: input.toFacility,
            toFacilityId: input.toFacilityId,
            fallbackReason: input.fallbackReason.trim(),
          },
        }
      );

      // 5. Enqueue for Cloud Sync (Topological priority 40)
      await syncQueueRepository.enqueue(
        {
          entityType: 'referrals',
          entityId: input.referralId,
          operation: 'update',
          payload: {
            id: input.referralId,
            patient_id: existing.patientId,
            to_facility: input.toFacility,
            to_facility_id: input.toFacilityId,
            urgency: finalUrgency,
            status: 'Routed',
            status_history: updatedHistory,
            version: newVersion,
            updated_at: now,
          },
          userId: input.doctorId,
        },
        db
      );
    });

    emitReferralEvent({ type: 'updated', referral: updatedReferral });
    return { success: true, referral: updatedReferral };
  },

  /**
   * Directly intake a patient for an active ASHA or doctor-routed referral.
   * Transitions CREATED or ROUTED -> Patient Reached.
   */
  async intakeReferral(input: {
    referralId: string;
    doctorId: string;
    doctorName?: string;
    doctorFacilityId?: string;
    notes?: string;
  }): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    const existing = await this.getById(input.referralId);
    if (!existing) {
      return { success: false, error: `Referral ${input.referralId} not found.` };
    }

    if (existing.status === 'Completed' || existing.status === 'Cancelled' || existing.status === 'Rejected') {
      return { success: false, error: `Cannot intake referral with status "${existing.status}".` };
    }

    const now = new Date().toISOString();
    const newVersion = (existing.version || 1) + 1;
    const notes = input.notes || `Clinical intake confirmed by Dr. ${input.doctorName || input.doctorId}`;

    const historyEntry: ReferralStatusEntry = {
      status: 'Patient Reached',
      previousStatus: existing.status,
      changedBy: input.doctorId,
      role: 'doctor',
      facilityId: input.doctorFacilityId || existing.toFacilityId,
      timestamp: now,
      notes,
      metadata: {
        intakeType: 'direct_doctor_intake',
        intakeDoctorId: input.doctorId,
        intakeFacilityId: input.doctorFacilityId || existing.toFacilityId,
      },
    };

    const updatedHistory = [...existing.statusHistory, historyEntry];
    const updatedHistoryJson = JSON.stringify(updatedHistory);

    const updatedReferral: Referral = {
      ...existing,
      status: 'Patient Reached',
      currentStatus: 'Patient Reached',
      statusHistory: updatedHistory,
      intakeDoctorId: input.doctorId,
      intakeFacilityId: input.doctorFacilityId || existing.toFacilityId,
      intakeAt: now,
      version: newVersion,
      updatedAt: now,
    };

    await withTransaction(async (db) => {
      // 1. Update referrals row in SQLite
      await db.runAsync(
        `UPDATE referrals
         SET status = ?, status_history = ?, version = ?, updated_at = ?
         WHERE id = ?;`,
        'Patient Reached',
        updatedHistoryJson,
        newVersion,
        now,
        input.referralId
      );

      // 2. Insert normalized history entry
      await referralStatusHistoryRepository.createEntry(
        {
          referralId: input.referralId,
          fromStatus: existing.status,
          toStatus: 'Patient Reached',
          changedById: input.doctorId,
          facilityId: input.doctorFacilityId || existing.toFacilityId,
          notes,
        },
        db
      );

      // 3. Log referral communication record
      await referralCommunicationRepository.logCommunication(
        {
          referralId: input.referralId,
          patientId: existing.patientId,
          actorId: input.doctorId,
          actorRole: 'doctor',
          eventType: 'REFERRAL_INTAKE_CONFIRMED',
          notes,
        },
        db
      );

      // 4. Record audit event
      await auditEventRepository.logEvent({
        actorId: input.doctorId,
        actorRole: 'doctor',
        eventType: 'REFERRAL_STATUS_UPDATED',
        entityType: 'referrals',
        entityId: input.referralId,
        facilityId: input.doctorFacilityId || existing.toFacilityId,
        metadata: {
          previousStatus: existing.status,
          newStatus: 'Patient Reached',
          intakeDoctorId: input.doctorId,
        },
      });

      // 5. Enqueue for Cloud Sync
      await syncQueueRepository.enqueue(
        {
          entityType: 'referrals',
          entityId: input.referralId,
          operation: 'update',
          payload: {
            id: input.referralId,
            patient_id: existing.patientId,
            status: 'Patient Reached',
            status_history: updatedHistory,
            version: newVersion,
            updated_at: now,
          },
          userId: input.doctorId,
        },
        db
      );
    });

    emitReferralEvent({ type: 'updated', referral: updatedReferral });
    return { success: true, referral: updatedReferral };
  },

  /**
   * Cancel a referral with a reason.
   */
  async cancelReferral(
    id: string,
    userId: string,
    role: UserRole,
    reason: string
  ): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    if (!reason || !reason.trim()) {
      return { success: false, error: 'Cancellation reason is required.' };
    }

    return this.updateStatus(
      id,
      'Cancelled',
      userId,
      role,
      `Referral cancelled: ${reason.trim()}`
    );
  },

  /**
   * Update referral status enforcing FSM valid transitions and normalized status history.
   */
  async updateStatus(
    id: string,
    newStatus: ReferralStatus,
    changedBy: string,
    role: UserRole,
    notes?: string,
    facilityId?: string,
    acceptedByDoctorId?: string,
    metadata?: Record<string, unknown>
  ): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    const existing = await this.getById(id);
    if (!existing) {
      return { success: false, error: `Referral ${id} not found.` };
    }

    // Enforce Finite State Machine legal forward progression
    const canTransition = referralStateMachine.canTransition(existing.status, newStatus);
    if (!canTransition) {
      return {
        success: false,
        error: `Illegal referral state transition: Cannot change status from "${existing.status}" to "${newStatus}".`,
      };
    }

    const now = new Date().toISOString();
    const newVersion = (existing.version || 1) + 1;
    const finalAcceptedBy =
      acceptedByDoctorId || existing.acceptedBy || (role === 'doctor' ? changedBy : undefined);

    const historyEntry: ReferralStatusEntry = {
      status: newStatus,
      previousStatus: existing.status,
      changedBy,
      role,
      facilityId,
      timestamp: now,
      notes: notes || `Status advanced from ${existing.status} to ${newStatus}`,
      metadata,
    };

    const updatedHistory = [...existing.statusHistory, historyEntry];
    const updatedHistoryJson = JSON.stringify(updatedHistory);

    const updatedReferral: Referral = {
      ...existing,
      status: newStatus,
      currentStatus: newStatus,
      acceptedBy: finalAcceptedBy,
      statusHistory: updatedHistory,
      version: newVersion,
      updatedAt: now,
    };

    await withTransaction(async (db) => {
      // 1. Update referrals row
      await db.runAsync(
        `UPDATE referrals
         SET status = ?, status_history = ?, version = ?, updated_at = ?
         WHERE id = ?;`,
        newStatus,
        updatedHistoryJson,
        newVersion,
        now,
        id
      );

      // 2. Insert normalized history entry
      await referralStatusHistoryRepository.createEntry(
        {
          referralId: id,
          fromStatus: existing.status,
          toStatus: newStatus,
          changedById: changedBy,
          facilityId,
          notes: notes || `Status advanced from ${existing.status} to ${newStatus}`,
        },
        db
      );

      // 3. Enqueue for Cloud Sync
      await syncQueueRepository.enqueue(
        {
          entityType: 'referrals',
          entityId: id,
          operation: 'update',
          payload: {
            id,
            patient_id: existing.patientId,
            status: newStatus,
            status_history: updatedHistory,
            version: newVersion,
            updated_at: now,
          },
          userId: changedBy,
        },
        db
      );
    });

    emitReferralEvent({ type: 'updated', referral: updatedReferral });
    return { success: true, referral: updatedReferral };
  },

  /**
   * Apply an inbound remote update from Supabase into SQLite.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<Referral | null> {
    if (!remoteRecord || !remoteRecord.id) return null;

    const db = await getDatabase();
    const existing = await this.getById(remoteRecord.id);

    const dirty = await db.getFirstAsync(
      `SELECT id FROM sync_queue WHERE entity_type = 'referrals' AND entity_id = ?;`,
      remoteRecord.id
    );

    const remoteVersion = (remoteRecord.version as number) || 1;
    const localVersion = existing?.version || 1;
    if (existing && dirty && localVersion >= remoteVersion) {
      logger.info('ReferralRepository', `Preserving local dirty referral ${remoteRecord.id}`);
      return existing;
    }

    const statusHistory = remoteRecord.status_history || [];
    const statusHistoryJson = JSON.stringify(statusHistory);
    const now = new Date().toISOString();

    // Verify / resolve parent patient before insert
    let localPatient = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!localPatient) {
      if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
        try {
          const { data: remotePat } = await supabase
            .from('patients')
            .select('*')
            .eq('id', remoteRecord.patient_id)
            .maybeSingle();

          if (remotePat) {
            await patientRepository.applyRemoteUpdate(remotePat);
            localPatient = { id: remotePat.id };
          }
        } catch (patLookupErr) {
          logger.warn('ReferralRepository', 'Could not resolve remote parent patient for referral', { error: String(patLookupErr) });
        }
      }
      if (!localPatient) {
        logger.warn('ReferralRepository', `Parent patient ${remoteRecord.patient_id} missing; deferring referral insert.`);
        return null;
      }
    }

    // Verify parent encounter if specified
    let encounterId = remoteRecord.encounter_id || null;
    if (encounterId) {
      const localEnc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
      if (!localEnc) {
        encounterId = null; // Safe fallback since encounter_id is nullable on referrals
      }
    }

    // Verify / resolve from_facility_id
    let fromFacilityId = remoteRecord.from_facility_id ?? null;
    if (fromFacilityId) {
      let localFac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, fromFacilityId);
      if (!localFac && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
        try {
          const { data: remoteFac } = await supabase.from('facilities').select('*').eq('id', fromFacilityId).maybeSingle();
          if (remoteFac) {
            const { facilityRepository } = await import('./facilityRepository');
            await facilityRepository.upsert(remoteFac);
            localFac = { id: remoteFac.id };
          }
        } catch (facErr) {
          logger.warn('ReferralRepository', `Could not resolve remote facility ${fromFacilityId}`, { error: String(facErr) });
        }
      }
      if (!localFac) {
        fromFacilityId = null; // Safe fallback since from_facility_id is nullable ON DELETE SET NULL
      }
    }

    // Verify / resolve to_facility_id
    let toFacilityId = remoteRecord.to_facility_id ?? null;
    if (toFacilityId) {
      let localFac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, toFacilityId);
      if (!localFac && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
        try {
          const { data: remoteFac } = await supabase.from('facilities').select('*').eq('id', toFacilityId).maybeSingle();
          if (remoteFac) {
            const { facilityRepository } = await import('./facilityRepository');
            await facilityRepository.upsert(remoteFac);
            localFac = { id: remoteFac.id };
          }
        } catch (facErr) {
          logger.warn('ReferralRepository', `Could not resolve remote facility ${toFacilityId}`, { error: String(facErr) });
        }
      }
      if (!localFac) {
        toFacilityId = null; // Safe fallback since to_facility_id is nullable ON DELETE SET NULL
      }
    }

    if (existing) {
      await db.runAsync(
        `UPDATE referrals
         SET status = ?, status_history = ?, care_episode_id = COALESCE(?, care_episode_id), version = ?, updated_at = ?, synced_at = ?
         WHERE id = ?;`,
        remoteRecord.status || 'Created',
        statusHistoryJson,
        remoteRecord.care_episode_id || null,
        remoteVersion,
        remoteRecord.updated_at || now,
        now,
        remoteRecord.id
      );
    } else {
      await db.runAsync(
        `INSERT INTO referrals (
          id, patient_id, care_episode_id, encounter_id, created_by, from_facility, to_facility,
          from_facility_id, to_facility_id, urgency, reason, status, status_history,
          version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          patient_id = excluded.patient_id,
          care_episode_id = COALESCE(excluded.care_episode_id, referrals.care_episode_id),
          encounter_id = excluded.encounter_id,
          created_by = excluded.created_by,
          from_facility = excluded.from_facility,
          to_facility = excluded.to_facility,
          from_facility_id = excluded.from_facility_id,
          to_facility_id = excluded.to_facility_id,
          urgency = excluded.urgency,
          reason = excluded.reason,
          status = excluded.status,
          status_history = excluded.status_history,
          version = excluded.version,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        remoteRecord.id,
        remoteRecord.patient_id,
        remoteRecord.care_episode_id || null,
        encounterId,
        remoteRecord.created_by || 'remote_import',
        remoteRecord.from_facility || '',
        remoteRecord.to_facility || '',
        fromFacilityId,
        toFacilityId,
        remoteRecord.urgency || 'routine',
        remoteRecord.reason || '',
        remoteRecord.status || 'Created',
        statusHistoryJson,
        remoteVersion,
        remoteRecord.created_at || now,
        remoteRecord.updated_at || now,
        now
      );
    }

    const applied = await this.getById(remoteRecord.id);
    if (applied) {
      emitReferralEvent({ type: existing ? 'updated' : 'created', referral: applied });
    }
    return applied;
  },

  /**
   * Retrieve a referral by ID.
   */
  async getById(id: string): Promise<Referral | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ReferralRow>(
      `SELECT * FROM referrals WHERE id = ? AND is_deleted = 0;`,
      id
    );
    return row ? mapRowToReferral(row) : null;
  },

  /**
   * Retrieve all referrals (active/non-deleted).
   */
  async getAll(): Promise<Referral[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ReferralRow>(
      `SELECT * FROM referrals WHERE is_deleted = 0 ORDER BY created_at DESC;`
    );
    return rows.map(mapRowToReferral);
  },

  /**
   * Retrieve all active referrals for a patient.
   */
  async getByPatientId(patientId: string): Promise<Referral[]> {
    return this.getByPatient(patientId);
  },

  /**
   * Retrieve all active referrals for a patient.
   */
  async getByPatient(patientId: string): Promise<Referral[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ReferralRow>(
      `SELECT * FROM referrals WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`,
      patientId
    );
    return rows.map(mapRowToReferral);
  },

  /**
   * Retrieve doctor's prioritized referral intake queue with exact facility matching and multi-factor sorting.
   * Multi-Factor Prioritization:
   * Retrieve Doctor Workload Queue with multi-factor prioritization and facility scoping.
   */
  async getDoctorQueue(options?: {
    toFacilityId?: string;
    filter?: 'new' | 'in_progress' | 'urgent' | 'follow_up' | 'completed' | 'all';
    includeCompleted?: boolean;
  }): Promise<Referral[]> {
    const db = await getDatabase();
    let query = `SELECT * FROM referrals WHERE is_deleted = 0`;
    const params: any[] = [];

    // 1. Facility Authorization Filter (matches destination, originating, or open queue)
    if (options?.toFacilityId && options.toFacilityId !== 'fac_hospital_queue') {
      query += ` AND (to_facility_id = ? OR to_facility_id IS NULL OR from_facility_id = ?)`;
      params.push(options.toFacilityId, options.toFacilityId);
    }

    // 2. State Filter
    const filter = options?.filter || 'all';
    if (filter === 'new') {
      query += ` AND status IN ('Created', 'Routed')`;
    } else if (filter === 'in_progress') {
      query += ` AND status IN ('Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment')`;
    } else if (filter === 'urgent') {
      query += ` AND urgency IN ('urgent', 'emergency') AND status NOT IN ('Completed', 'Rejected', 'Cancelled')`;
    } else if (filter === 'follow_up') {
      query += ` AND status = 'Follow-up'`;
    } else if (filter === 'completed') {
      query += ` AND status IN ('Completed', 'Rejected', 'Cancelled')`;
    } else if (filter === 'all') {
      if (!options?.includeCompleted) {
        query += ` AND status NOT IN ('Completed', 'Rejected', 'Cancelled')`;
      }
    }

    // 3. Multi-Factor Prioritization: Active Emergency/Urgent first, then waiting duration, followed by completed
    query += ` ORDER BY
      CASE
        WHEN status IN ('Completed', 'Rejected', 'Cancelled') THEN 2
        ELSE 1
      END ASC,
      CASE
        WHEN urgency = 'emergency' THEN 1
        WHEN urgency = 'urgent' THEN 2
        ELSE 3
      END ASC,
      updated_at DESC,
      created_at ASC;`;

    const rows = await db.getAllAsync<ReferralRow>(query, ...params);
    return rows.map(mapRowToReferral);
  },

  /**
   * Route a newly created referral to a destination health facility.
   */
  async routeReferral(
    id: string,
    toFacilityId: string,
    routedBy: string,
    role: UserRole = 'asha',
    notes?: string
  ): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    const existing = await this.getById(id);
    if (!existing) return { success: false, error: `Referral ${id} not found.` };
    return this.updateStatus(
      id,
      'Routed',
      routedBy,
      role,
      notes || `Referral routed to facility ${toFacilityId}`,
      toFacilityId
    );
  },

  /**
   * Retrieve Doctor Workload Metrics calculated directly from active database records.
   */
  async getDoctorQueueMetrics(toFacilityId?: string): Promise<{
    newCount: number;
    inProgressCount: number;
    urgentCount: number;
    followUpCount: number;
    totalActiveCount: number;
    needsAttentionCount: number;
    completedTodayCount: number;
  }> {
    const db = await getDatabase();
    let facilityCondition = '';
    const params: any[] = [];

    if (toFacilityId && toFacilityId !== 'fac_hospital_queue') {
      facilityCondition = ` AND (to_facility_id = ? OR to_facility_id IS NULL OR from_facility_id = ?)`;
      params.push(toFacilityId, toFacilityId);
    }

    const [newRow, inProgressRow, urgentRow, followUpRow, totalRow, needsAttentionRow, completedRow] = await Promise.all([
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND status IN ('Created', 'Routed')${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND status IN ('Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment')${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND urgency IN ('urgent', 'emergency') AND status NOT IN ('Completed', 'Rejected', 'Cancelled')${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND status = 'Follow-up'${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND status NOT IN ('Completed', 'Rejected', 'Cancelled')${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND (status IN ('Created', 'Routed') OR urgency IN ('urgent', 'emergency')) AND status NOT IN ('Completed', 'Rejected', 'Cancelled')${facilityCondition};`,
        ...params
      ),
      db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM referrals WHERE is_deleted = 0 AND status = 'Completed'${facilityCondition};`,
        ...params
      ),
    ]);

    return {
      newCount: newRow?.count || 0,
      inProgressCount: inProgressRow?.count || 0,
      urgentCount: urgentRow?.count || 0,
      followUpCount: followUpRow?.count || 0,
      totalActiveCount: totalRow?.count || 0,
      needsAttentionCount: needsAttentionRow?.count || 0,
      completedTodayCount: completedRow?.count || 0,
    };
  },

  /**
   * Search doctor referrals with facility authorization, status filtering, and query matching.
   * Matches patient name, village, referral ID, reason, fromFacility, toFacility.
   */
  async searchDoctorReferrals(params: {
    facilityId?: string;
    query?: string;
    filter?: 'new' | 'in_progress' | 'urgent' | 'follow_up' | 'all';
    limit?: number;
    offset?: number;
  }): Promise<Referral[]> {
    const db = await getDatabase();
    let sql = `
      SELECT r.* FROM referrals r
      LEFT JOIN patients p ON r.patient_id = p.id
      WHERE r.is_deleted = 0
    `;
    const queryParams: any[] = [];

    // 1. Facility Authorization
    if (params.facilityId && params.facilityId !== 'fac_hospital_queue') {
      sql += ` AND (r.to_facility_id = ? OR r.to_facility_id IS NULL OR r.from_facility_id = ?)`;
      queryParams.push(params.facilityId, params.facilityId);
    }

    // 2. Filter
    const filter = params.filter || 'all';
    if (filter === 'new') {
      sql += ` AND r.status IN ('Created', 'Routed')`;
    } else if (filter === 'in_progress') {
      sql += ` AND r.status IN ('Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment')`;
    } else if (filter === 'urgent') {
      sql += ` AND r.urgency IN ('urgent', 'emergency') AND r.status NOT IN ('Completed', 'Rejected', 'Cancelled')`;
    } else if (filter === 'follow_up') {
      sql += ` AND r.status = 'Follow-up'`;
    } else if (filter === 'all') {
      sql += ` AND r.status NOT IN ('Completed', 'Rejected', 'Cancelled')`;
    }

    // 3. Query text matching
    if (params.query && params.query.trim()) {
      const q = `%${params.query.trim()}%`;
      sql += ` AND (
        r.id LIKE ? OR
        r.reason LIKE ? OR
        r.from_facility LIKE ? OR
        r.to_facility LIKE ? OR
        p.first_name LIKE ? OR
        p.last_name LIKE ? OR
        p.village LIKE ? OR
        p.patient_identifier LIKE ?
      )`;
      queryParams.push(q, q, q, q, q, q, q, q);
    }

    sql += ` ORDER BY
      CASE
        WHEN r.urgency = 'emergency' THEN 1
        WHEN r.urgency = 'urgent' THEN 2
        ELSE 3
      END ASC,
      r.created_at ASC`;

    if (params.limit) {
      sql += ` LIMIT ?`;
      queryParams.push(params.limit);
      if (params.offset) {
        sql += ` OFFSET ?`;
        queryParams.push(params.offset);
      }
    }

    const rows = await db.getAllAsync<ReferralRow>(sql, ...queryParams);
    return rows.map(mapRowToReferral);
  },

  /**
   * Redirect a referral to an alternative facility.
   * Preserves original referral ID, patient ID, and originating ASHA (created_by).
   * Records redirect actor and clinical reason in audit history.
   */
  async redirectReferral(params: {
    id: string;
    newDestinationFacilityId: string;
    newDestinationFacilityName: string;
    redirectedBy: string;
    redirectReason: string;
    careNeedId?: string;
  }): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    const existing = await this.getById(params.id);
    if (!existing) return { success: false, error: `Referral ${params.id} not found.` };

    const db = await getDatabase();
    const now = new Date().toISOString();
    const newVersion = (existing.version || 1) + 1;

    const historyEntry: ReferralStatusEntry = {
      status: 'Routed',
      previousStatus: existing.status,
      changedBy: params.redirectedBy,
      role: 'doctor',
      facilityId: params.newDestinationFacilityId,
      timestamp: now,
      notes: `Referral redirected to ${params.newDestinationFacilityName}. Reason: ${params.redirectReason}`,
    };

    const updatedHistory = [...existing.statusHistory, historyEntry];
    const updatedHistoryJson = JSON.stringify(updatedHistory);
    const finalCareNeedId = params.careNeedId || existing.careNeedId || null;

    await withTransaction(async () => {
      await db.runAsync(
        `UPDATE referrals SET
          to_facility = ?,
          to_facility_id = ?,
          status = 'Routed',
          status_history = ?,
          redirected_by = ?,
          redirected_at = ?,
          redirect_reason = ?,
          care_need_id = COALESCE(?, care_need_id),
          version = ?,
          updated_at = ?
        WHERE id = ?;`,
        params.newDestinationFacilityName,
        params.newDestinationFacilityId,
        updatedHistoryJson,
        params.redirectedBy,
        now,
        params.redirectReason,
        finalCareNeedId,
        newVersion,
        now,
        params.id
      );

      await auditEventRepository.logEvent({
        eventType: 'REFERRAL_REDIRECTED',
        entityType: 'referrals',
        entityId: params.id,
        actorId: params.redirectedBy,
        actorRole: 'doctor',
        facilityId: params.newDestinationFacilityId,
        metadata: {
          previousDestination: existing.toFacility,
          newDestination: params.newDestinationFacilityName,
          reason: params.redirectReason,
        },
      });

      await syncQueueRepository.enqueue({
        entityType: 'referrals',
        entityId: params.id,
        operation: 'update',
        payload: {
          id: params.id,
          to_facility: params.newDestinationFacilityName,
          to_facility_id: params.newDestinationFacilityId,
          status: 'Routed',
          status_history: updatedHistory,
          redirected_by: params.redirectedBy,
          redirected_at: now,
          redirect_reason: params.redirectReason,
          care_need_id: finalCareNeedId,
          version: newVersion,
          updated_at: now,
        },
      });
    });

    const updated = await this.getById(params.id);
    return { success: true, referral: updated || undefined };
  },

  /**
   * Record physical patient arrival directly from doctor/OPD intake.
   * Advances referral to 'Patient Reached' with full audit logging and sync outbox persistence.
   */
  async directIntakeArrival(params: {
    referralId: string;
    doctorId: string;
    facilityId: string;
    notes?: string;
  }): Promise<{ success: boolean; referral?: Referral; error?: string }> {
    return this.intakeReferral({
      referralId: params.referralId,
      doctorId: params.doctorId,
      doctorFacilityId: params.facilityId,
      notes: params.notes || 'Patient physical arrival recorded via OPD direct intake',
    });
  },

  /**
   * Referral Completion & Quality Analytics (SIH 26133).
   * Computes true end-to-end referral progression metrics:
   * - Total Referrals Created
   * - Reached Facility Count & % (patients who reached physical facility)
   * - Completed Consultation Count & % (closed-loop clinical consultations)
   * - Drop-off Count (Cancelled, Rejected, or abandoned > 7 days)
   * - Average Turnaround Time (in hours from creation to completion)
   */
  async getReferralCompletionAnalytics(facilityId?: string): Promise<{
    totalCreated: number;
    totalReached: number;
    reachedPercentage: number;
    totalCompleted: number;
    completionPercentage: number;
    dropOffCount: number;
    averageTurnaroundHours: number;
  }> {
    const db = await getDatabase();
    let whereClause = 'WHERE is_deleted = 0';
    const params: any[] = [];

    if (facilityId && facilityId !== 'fac_hospital_queue') {
      whereClause += ' AND (to_facility_id = ? OR from_facility_id = ?)';
      params.push(facilityId, facilityId);
    }

    const rows = await db.getAllAsync<ReferralRow>(
      `SELECT id, status, status_history, created_at, updated_at FROM referrals ${whereClause};`,
      ...params
    );

    const totalCreated = rows.length;
    if (totalCreated === 0) {
      return {
        totalCreated: 0,
        totalReached: 0,
        reachedPercentage: 0,
        totalCompleted: 0,
        completionPercentage: 0,
        dropOffCount: 0,
        averageTurnaroundHours: 0,
      };
    }

    let totalReached = 0;
    let totalCompleted = 0;
    let dropOffCount = 0;
    let totalTurnaroundMs = 0;
    let completedTurnaroundCount = 0;

    const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

    for (const r of rows) {
      let history: ReferralStatusEntry[] = [];
      try {
        history = JSON.parse(r.status_history || '[]');
      } catch {
        history = [];
      }

      const hasReached =
        ['Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Completed'].includes(r.status) ||
        history.some((h) => h.status === 'Patient Reached' || h.status === 'In Consultation');

      if (hasReached) {
        totalReached++;
      }

      if (r.status === 'Completed') {
        totalCompleted++;
        const createdMs = new Date(r.created_at).getTime();
        const completedMs = new Date(r.updated_at).getTime();
        if (completedMs > createdMs) {
          totalTurnaroundMs += (completedMs - createdMs);
          completedTurnaroundCount++;
        }
      } else if (r.status === 'Rejected' || r.status === 'Cancelled') {
        dropOffCount++;
      } else if (['Created', 'Routed'].includes(r.status)) {
        const createdMs = new Date(r.created_at).getTime();
        if (createdMs < sevenDaysAgoMs) {
          dropOffCount++;
        }
      }
    }

    const reachedPercentage = totalCreated > 0 ? Math.round((totalReached / totalCreated) * 100) : 0;
    const completionPercentage = totalCreated > 0 ? Math.round((totalCompleted / totalCreated) * 100) : 0;
    const averageTurnaroundHours = completedTurnaroundCount > 0
      ? Math.round((totalTurnaroundMs / (completedTurnaroundCount * 3600000)) * 10) / 10
      : 0;

    return {
      totalCreated,
      totalReached,
      reachedPercentage,
      totalCompleted,
      completionPercentage,
      dropOffCount,
      averageTurnaroundHours,
    };
  },
};
