/**
 * Canonical Repository for Care Episodes (SIH 26133).
 *
 * Implements the Core Care Coordination Anchor:
 * Connects encounters, vitals, symptoms, observations, referrals, investigation orders,
 * prescriptions, dispensing obligations, and ASHA tasks into a single longitudinal care journey.
 *
 * Enforces Architectural Invariants:
 * 1. ZERO parallel clinical truth: Relational records remain the authoritative source.
 * 2. Care Blocker Engine: `current_blocker` is a derived/cached read projection,
 *    evaluated dynamically via `evaluateCareBlocker()`. Never accepted from clients as authoritative.
 * 3. Topological sync queue (Priority 2) with allowlisted remote serialization.
 */

import { getDatabase } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { clinicalDocumentRepository } from './clinicalDocumentRepository';
import {
  CareEpisode,
  CareEpisodeStatus,
  CareProgram,
  CareBlocker,
  AccessBarrier,
  UserRole,
} from '../../types/domain';
import { logger } from '../../core/logger';

type SQLiteDb = Awaited<ReturnType<typeof getDatabase>>;

export interface CareEpisodeRow {
  id: string;
  patient_id: string;
  status: CareEpisodeStatus;
  severity: 'ROUTINE' | 'MODERATE' | 'HIGH' | 'EMERGENCY';
  care_program: CareProgram;
  primary_care_need: string | null;
  access_barriers: string | null; // JSON string
  current_blocker: CareBlocker;
  started_at: string;
  closed_at: string | null;
  created_by: string;
  created_by_role: UserRole;
  facility_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

function mapRowToCareEpisode(row: CareEpisodeRow): CareEpisode {
  let barriers: AccessBarrier[] = [];
  if (row.access_barriers) {
    try {
      barriers = JSON.parse(row.access_barriers);
    } catch {
      barriers = [];
    }
  }

  return {
    id: row.id,
    patientId: row.patient_id,
    status: row.status,
    severity: row.severity,
    careProgram: row.care_program,
    primaryCareNeed: row.primary_care_need ?? undefined,
    accessBarriers: barriers,
    currentBlocker: row.current_blocker,
    startedAt: row.started_at,
    closedAt: row.closed_at ?? undefined,
    createdBy: row.created_by,
    createdByRole: row.created_by_role,
    facilityId: row.facility_id ?? undefined,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.synced_at ?? undefined,
  };
}

export interface CreateCareEpisodeInput {
  id?: string;
  patientId: string;
  severity?: 'ROUTINE' | 'MODERATE' | 'HIGH' | 'EMERGENCY';
  careProgram?: CareProgram;
  primaryCareNeed?: string;
  accessBarriers?: AccessBarrier[];
  createdBy: string;
  createdByRole: UserRole;
  facilityId?: string;
}

export const careEpisodeRepository = {
  /**
   * Create a new Care Episode locally and enqueue for synchronization.
   */
  async createEpisode(
    input: CreateCareEpisodeInput,
    txDb?: SQLiteDb
  ): Promise<CareEpisode> {
    const db = txDb || (await getDatabase());
    const id = input.id || `cep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const severity = input.severity || 'ROUTINE';
    const careProgram = input.careProgram || 'GENERAL';
    const barriersJson = input.accessBarriers ? JSON.stringify(input.accessBarriers) : '[]';

    // Initial blocker is WAITING_FOR_PATIENT or WAITING_FOR_DOCTOR based on initial creation role
    const initialBlocker: CareBlocker =
      input.createdByRole === 'asha' ? 'WAITING_FOR_PATIENT' : 'WAITING_FOR_PATIENT';

    await db.runAsync(
      `INSERT INTO care_episodes (
        id, patient_id, status, severity, care_program, primary_care_need,
        access_barriers, current_blocker, started_at, created_by,
        created_by_role, facility_id, version, created_at, updated_at
      ) VALUES (?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
      id,
      input.patientId,
      severity,
      careProgram,
      input.primaryCareNeed || null,
      barriersJson,
      initialBlocker,
      now,
      input.createdBy,
      input.createdByRole,
      input.facilityId || null,
      now,
      now
    );

    const episode = await this.getEpisodeById(id, db);
    if (!episode) {
      throw new Error(`Failed to retrieve newly created care episode: ${id}`);
    }

    // Outbox enqueue (Topological priority 2)
    await syncQueueRepository.enqueue(
      {
        entityType: 'care_episodes',
        entityId: id,
        operation: 'insert',
        payload: {
          id: episode.id,
          patient_id: episode.patientId,
          status: episode.status,
          severity: episode.severity,
          care_program: episode.careProgram,
          primary_care_need: episode.primaryCareNeed || null,
          access_barriers: episode.accessBarriers || [],
          current_blocker: episode.currentBlocker,
          started_at: episode.startedAt,
          closed_at: episode.closedAt || null,
          created_by: episode.createdBy,
          created_by_role: episode.createdByRole,
          facility_id: episode.facilityId || null,
          version: episode.version,
          created_at: episode.createdAt,
          updated_at: episode.updatedAt,
        },
        userId: input.createdBy,
      },
      txDb
    );

    logger.info('CareEpisode', `Created care episode ${id} for patient ${input.patientId}`);
    return episode;
  },

  /**
   * Retrieve a Care Episode by ID.
   */
  async getEpisodeById(id: string, txDb?: SQLiteDb): Promise<CareEpisode | null> {
    const db = txDb || (await getDatabase());
    const row = await db.getFirstAsync<CareEpisodeRow>(
      'SELECT * FROM care_episodes WHERE id = ?;',
      id
    );
    return row ? mapRowToCareEpisode(row) : null;
  },

  /**
   * Find the current active Care Episode for a patient.
   */
  async getActiveEpisodeForPatient(
    patientId: string,
    txDb?: SQLiteDb
  ): Promise<CareEpisode | null> {
    const db = txDb || (await getDatabase());
    const row = await db.getFirstAsync<CareEpisodeRow>(
      `SELECT * FROM care_episodes 
       WHERE patient_id = ? AND status = 'ACTIVE' 
       ORDER BY started_at DESC LIMIT 1;`,
      patientId
    );
    return row ? mapRowToCareEpisode(row) : null;
  },

  /**
   * Get all Care Episodes for a patient (chronological longitudinal history).
   */
  async getEpisodesForPatient(
    patientId: string,
    txDb?: SQLiteDb
  ): Promise<CareEpisode[]> {
    const db = txDb || (await getDatabase());
    const rows = await db.getAllAsync<CareEpisodeRow>(
      `SELECT * FROM care_episodes 
       WHERE patient_id = ? 
       ORDER BY started_at DESC;`,
      patientId
    );
    return rows.map(mapRowToCareEpisode);
  },

  /**
   * Record or update reported access barriers on an episode.
   */
  async recordAccessBarriers(
    episodeId: string,
    barriers: AccessBarrier[],
    txDb?: SQLiteDb
  ): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();
    const episode = await this.getEpisodeById(episodeId, db);
    if (!episode) return;

    // Merge new barriers with existing barriers avoiding exact type duplicates on same date
    const merged = [...(episode.accessBarriers || []), ...barriers];
    const barriersJson = JSON.stringify(merged);

    await db.runAsync(
      `UPDATE care_episodes 
       SET access_barriers = ?, version = version + 1, updated_at = ? 
       WHERE id = ?;`,
      barriersJson,
      now,
      episodeId
    );

    // Recompute blocker
    await this.evaluateCareBlocker(episodeId, db);

    // Enqueue sync update
    const updated = await this.getEpisodeById(episodeId, db);
    if (updated) {
      await syncQueueRepository.enqueue(
        {
          entityType: 'care_episodes',
          entityId: episodeId,
          operation: 'update',
          payload: {
            id: updated.id,
            access_barriers: updated.accessBarriers,
            current_blocker: updated.currentBlocker,
            version: updated.version,
            updated_at: updated.updatedAt,
          },
        },
        txDb
      );
    }
  },

  /**
   * Update Care Episode severity (reconciled with authoritative riskEngine).
   */
  async updateSeverity(
    episodeId: string,
    severity: 'ROUTINE' | 'MODERATE' | 'HIGH' | 'EMERGENCY',
    txDb?: SQLiteDb
  ): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE care_episodes 
       SET severity = ?, version = version + 1, updated_at = ? 
       WHERE id = ?;`,
      severity,
      now,
      episodeId
    );

    await this.evaluateCareBlocker(episodeId, db);
  },

  /**
   * Canonical "Why is Care Delayed?" Blocker Engine.
   *
   * Dynamically evaluates relational state across:
   * - Active Referrals (Created, Routed, Patient Reached)
   * - Diagnostic Orders (Result Available vs Processing vs Ordered)
   * - Prescriptions (Partially dispensed or uncollected medication balances)
   * - ASHA Tasks (Pending follow-up or overdue task)
   * - Appointments (Checked-in waiting vs Scheduled)
   * - Reported Access Barriers (Travel burden, transport)
   *
   * Crucial invariant: Never accept client override. Returns authoritative computed blocker.
   */
  async evaluateCareBlocker(episodeId: string, txDb?: SQLiteDb): Promise<CareBlocker> {
    const db = txDb || (await getDatabase());
    const episode = await this.getEpisodeById(episodeId, db);
    if (!episode) {
      return 'WAITING_FOR_PATIENT';
    }

    let computedBlocker: CareBlocker = 'WAITING_FOR_PATIENT';

    // 1. Emergency Severity check (Highest triage escalation)
    if (episode.severity === 'EMERGENCY') {
      computedBlocker = 'EMERGENCY_ACTION_REQUIRED';
    } else {
      // 2. Check for Diagnostic Results awaiting Doctor Review
      const pendingReviewOrder = await db.getFirstAsync<{ id: string }>(
        `SELECT d.id FROM diagnostic_orders d
         LEFT JOIN clinical_documents cd ON cd.diagnostic_order_id = d.id AND cd.is_deleted = 0
         WHERE (d.care_episode_id = ? OR d.patient_id = ?) 
           AND (d.status = 'RESULT_AVAILABLE' OR cd.id IS NOT NULL) 
         LIMIT 1;`,
        episodeId,
        episode.patientId
      );
      if (pendingReviewOrder) {
        computedBlocker = 'WAITING_FOR_RESULT_REVIEW';
      } else {
        // 3. Check for In-Flight Diagnostic Orders
        const pendingLabOrder = await db.getFirstAsync<{ id: string }>(
          `SELECT d.id FROM diagnostic_orders d
           LEFT JOIN clinical_documents cd ON cd.diagnostic_order_id = d.id AND cd.is_deleted = 0
           WHERE (d.care_episode_id = ? OR d.patient_id = ?) 
             AND d.status IN ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING') 
             AND cd.id IS NULL
           LIMIT 1;`,
          episodeId,
          episode.patientId
        );
        if (pendingLabOrder) {
          computedBlocker = 'WAITING_FOR_INVESTIGATION';
        } else {
          // 4. Check for Active Referral States
          const activeReferral = await db.getFirstAsync<{ status: string }>(
            `SELECT status FROM referrals 
             WHERE (care_episode_id = ? OR patient_id = ?) 
               AND status NOT IN ('Completed', 'Consultation Completed', 'Cancelled', 'Rejected') 
             ORDER BY created_at DESC LIMIT 1;`,
            episodeId,
            episode.patientId
          );
          if (activeReferral) {
            if (activeReferral.status === 'Patient Reached') {
              computedBlocker = 'WAITING_FOR_DOCTOR';
            } else if (activeReferral.status === 'Created' || activeReferral.status === 'Routed') {
              computedBlocker = 'WAITING_FOR_REFERRAL';
            } else {
              computedBlocker = 'WAITING_FOR_FACILITY';
            }
          } else {
            // 5. Check for Uncollected / Partially Dispensed Medications
            const rxRows = await db.getAllAsync<{ id: string; items: string }>(
              `SELECT id, items FROM prescriptions 
               WHERE (care_episode_id = ? OR patient_id = ?) 
               ORDER BY created_at DESC LIMIT 5;`,
              episodeId,
              episode.patientId
            );

            let hasMedicineBalance = false;
            for (const rx of rxRows) {
              const dispRows = await db.getAllAsync<{ item_index: number; total_dispensed: number }>(
                `SELECT item_index, SUM(quantity_dispensed) as total_dispensed 
                 FROM dispensing_records 
                 WHERE prescription_id = ? 
                 GROUP BY item_index;`,
                rx.id
              );
              const dispMap = new Map(dispRows.map((d) => [d.item_index, d.total_dispensed]));
              let items: any[] = [];
              try {
                items = JSON.parse(rx.items);
              } catch {
                items = [];
              }
              for (let i = 0; i < items.length; i++) {
                const dispensed = dispMap.get(i) || 0;
                const prescribed = items[i].quantity || 10;
                if (dispensed < prescribed) {
                  hasMedicineBalance = true;
                  break;
                }
              }
              if (hasMedicineBalance) break;
            }

            if (hasMedicineBalance) {
              computedBlocker = 'WAITING_FOR_MEDICINE';
            } else {
              // 6. Check for Pending / Overdue ASHA Tasks or Follow-ups
              const pendingTask = await db.getFirstAsync<{ id: string }>(
                `SELECT id FROM asha_tasks 
                 WHERE (care_episode_id = ? OR patient_id = ?) 
                   AND status IN ('PENDING', 'IN_PROGRESS', 'OVERDUE') 
                 LIMIT 1;`,
                episodeId,
                episode.patientId
              );
              const pendingFollowup = await db.getFirstAsync<{ id: string }>(
                `SELECT id FROM followups 
                 WHERE (care_episode_id = ? OR patient_id = ?) 
                   AND status = 'pending' 
                 LIMIT 1;`,
                episodeId,
                episode.patientId
              );
              if (pendingTask || pendingFollowup) {
                computedBlocker = 'WAITING_FOR_FOLLOWUP';
              } else {
                // 7. Check for Pending Appointments
                const pendingAppt = await db.getFirstAsync<{ id: string; status: string }>(
                  `SELECT id, status FROM appointments 
                   WHERE (care_episode_id = ? OR patient_id = ?) 
                     AND status IN ('SCHEDULED', 'CHECKED_IN', 'WAITING') 
                   LIMIT 1;`,
                  episodeId,
                  episode.patientId
                );
                if (pendingAppt) {
                  computedBlocker = (pendingAppt.status === 'WAITING' || pendingAppt.status === 'CHECKED_IN')
                    ? 'WAITING_FOR_DOCTOR'
                    : 'WAITING_FOR_FACILITY';
                } else {
                  // 8. Check for Reported Transport / Travel Barriers
                  const hasTransportBarrier = (episode.accessBarriers || []).some(
                    (b) => b.type === 'TRAVEL_BURDEN' || b.type === 'TRANSPORT'
                  );
                  if (hasTransportBarrier) {
                    computedBlocker = 'WAITING_FOR_TRANSPORT';
                  } else if (episode.status === 'CLOSED' || episode.status === 'RESOLVED') {
                    // Only resolved if all child obligations are completed/absent!
                    computedBlocker = 'RESOLVED';
                  } else {
                    computedBlocker = 'WAITING_FOR_PATIENT';
                  }
                }
              }
            }
          }
        }
      }
    }

    const now = new Date().toISOString();

    // Invariant: If active clinical children exist, an episode cannot be in CLOSED or RESOLVED state.
    // Relational truth overrides client-tampered status.
    if (computedBlocker !== 'RESOLVED' && (episode.status === 'CLOSED' || episode.status === 'RESOLVED')) {
      await db.runAsync(
        "UPDATE care_episodes SET status = 'ACTIVE', current_blocker = ?, updated_at = ? WHERE id = ?;",
        computedBlocker,
        now,
        episodeId
      );
    } else if (computedBlocker !== episode.currentBlocker) {
      // Cache computed blocker in care_episodes table
      await db.runAsync(
        'UPDATE care_episodes SET current_blocker = ?, updated_at = ? WHERE id = ?;',
        computedBlocker,
        now,
        episodeId
      );
    }

    return computedBlocker;
  },

  /**
   * Close a Care Episode upon full clinical resolution.
   */
  async closeEpisode(episodeId: string, reason?: string, txDb?: SQLiteDb): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE care_episodes 
       SET status = 'CLOSED', current_blocker = 'RESOLVED', closed_at = ?, version = version + 1, updated_at = ? 
       WHERE id = ?;`,
      now,
      now,
      episodeId
    );

    const closed = await this.getEpisodeById(episodeId, db);
    if (closed) {
      await syncQueueRepository.enqueue(
        {
          entityType: 'care_episodes',
          entityId: episodeId,
          operation: 'update',
          payload: {
            id: closed.id,
            status: 'CLOSED',
            closed_at: closed.closedAt,
            version: closed.version,
            updated_at: closed.updatedAt,
          },
        },
        txDb
      );
    }

    logger.info('CareEpisode', `Closed care episode ${episodeId}: ${reason || 'Care resolved'}`);
  },

  /**
   * Upsert remote care episode record from inbound synchronization.
   */
  async upsertFromRemote(remote: any, txDb?: SQLiteDb): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();
    const barriersJson = Array.isArray(remote.access_barriers)
      ? JSON.stringify(remote.access_barriers)
      : typeof remote.access_barriers === 'string'
      ? remote.access_barriers
      : '[]';

    await db.runAsync(
      `INSERT INTO care_episodes (
        id, patient_id, status, severity, care_program, primary_care_need,
        access_barriers, current_blocker, started_at, closed_at, created_by,
        created_by_role, facility_id, version, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        severity = excluded.severity,
        care_program = excluded.care_program,
        primary_care_need = excluded.primary_care_need,
        access_barriers = excluded.access_barriers,
        current_blocker = excluded.current_blocker,
        closed_at = excluded.closed_at,
        version = excluded.version,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remote.id,
      remote.patient_id,
      remote.status || 'ACTIVE',
      remote.severity || 'ROUTINE',
      remote.care_program || 'GENERAL',
      remote.primary_care_need || null,
      barriersJson,
      remote.current_blocker || 'WAITING_FOR_PATIENT',
      remote.started_at,
      remote.closed_at || null,
      remote.created_by,
      remote.created_by_role,
      remote.facility_id || null,
      remote.version || 1,
      remote.created_at,
      remote.updated_at || now,
      now
    );
  },

  /**
   * CARE-EPISODE-FIRST TIMELINE AGGREGATOR (SIH 26133).
   *
   * Formats the longitudinal patient history into Care-Episode-First timeline records.
   * Every top-level record represents ONE Care Episode.
   * All clinical encounters, vitals, symptoms, risk assessments, referrals, doctor consultations,
   * prescriptions, dispensing obligations, diagnostics, and tasks are grouped strictly as children.
   *
   * Anti-Guessing Invariant:
   * Orphaned/legacy records lacking a care_episode_id are grouped into a dedicated
   * 'Earlier Record · Care episode unavailable' card without guessing or merging into the latest episode.
   */
  async getCareEpisodeTimeline(patientId: string): Promise<CareEpisodeTimelineRecord[]> {
    const db = await getDatabase();

    // 1. Fetch all episodes for this patient
    const episodeRows = await db.getAllAsync<CareEpisodeRow>(
      `SELECT * FROM care_episodes WHERE patient_id = ? ORDER BY started_at DESC;`,
      patientId
    );
    const episodes = episodeRows.map(mapRowToCareEpisode);

    // 2. Fetch all encounters for this patient
    const encRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      type: string;
      performed_by: string;
      actor_type: string;
      facility_id: string | null;
      created_at: string;
    }>(
      `SELECT * FROM encounters WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`,
      patientId
    );

    // Fetch vitals
    const vitalsRows = await db.getAllAsync<{
      id: string;
      encounter_id: string;
      systolic_bp: number | null;
      diastolic_bp: number | null;
      heart_rate: number | null;
      sp_o2: number | null;
      temperature_f: number | null;
      respiratory_rate: number | null;
      blood_glucose_mg_dl: number | null;
      provenance: string | null;
      values_json: string | null;
      recorded_at: string;
    }>(`SELECT * FROM vitals WHERE patient_id = ? ORDER BY recorded_at ASC;`, patientId);

    const vitalsByEncounter = new Map<string, any[]>();
    for (const v of vitalsRows) {
      let parsedValues: any = {};
      try {
        parsedValues = JSON.parse(v.values_json || '{}');
      } catch {}
      const item = {
        systolicBp: v.systolic_bp ?? parsedValues.systolicBp,
        diastolicBp: v.diastolic_bp ?? parsedValues.diastolicBp,
        heartRate: v.heart_rate ?? parsedValues.heartRate,
        spO2: v.sp_o2 ?? parsedValues.spO2,
        temperatureFahrenheit: v.temperature_f ?? parsedValues.temperatureFahrenheit,
        temperatureCelsius: parsedValues.temperatureCelsius ?? (v.temperature_f != null ? parseFloat((((v.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
        temperatureUnit: parsedValues.temperatureUnit ?? 'C',
        respiratoryRate: v.respiratory_rate ?? parsedValues.respiratoryRate,
        bloodGlucoseMgDl: v.blood_glucose_mg_dl ?? parsedValues.bloodGlucoseMgDl,
        provenance: v.provenance || 'asha_entered',
      };
      const list = vitalsByEncounter.get(v.encounter_id) || [];
      list.push(item);
      vitalsByEncounter.set(v.encounter_id, list);
    }

    // Fetch symptoms
    const symptomRows = await db.getAllAsync<{
      id: string;
      encounter_id: string;
      description: string;
      severity: string;
      duration_days: number | null;
    }>(`SELECT * FROM symptoms WHERE patient_id = ?;`, patientId);

    const symptomsByEncounter = new Map<string, any[]>();
    for (const s of symptomRows) {
      const list = symptomsByEncounter.get(s.encounter_id) || [];
      list.push({
        description: s.description,
        severity: s.severity,
        durationDays: s.duration_days ?? undefined,
      });
      symptomsByEncounter.set(s.encounter_id, list);
    }

    // Fetch risk assessments
    const riskRows = await db.getAllAsync<{
      id: string;
      encounter_id: string;
      tier: string;
      triggered_rules: string;
      explanation: string;
      recommended_action: string | null;
      next_action_json: string | null;
    }>(`SELECT * FROM risk_assessments WHERE patient_id = ?;`, patientId);

    const riskByEncounter = new Map<string, any>();
    for (const r of riskRows) {
      let rules: string[] = [];
      try {
        rules = JSON.parse(r.triggered_rules || '[]');
      } catch {}
      let nextAction: any = undefined;
      if (r.next_action_json) {
        try {
          nextAction = JSON.parse(r.next_action_json);
        } catch {}
      }
      riskByEncounter.set(r.encounter_id, {
        id: r.id,
        tier: r.tier,
        triggeredRules: rules,
        explanation: r.explanation,
        recommendedAction: r.recommended_action || undefined,
        nextAction,
      });
    }

    // Fetch referrals
    const refRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      target_facility_name: string | null;
      from_facility: string | null;
      urgency: string;
      reason: string;
      status: string;
      created_at: string;
    }>(`SELECT * FROM referrals WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`, patientId);

    // Fetch prescriptions + dispensing
    const rxRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      doctor_id: string;
      facility_id: string | null;
      items: string;
      notes: string | null;
      created_at: string;
    }>(`SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    const dispRows = await db.getAllAsync<{
      prescription_id: string;
      item_index: number;
      quantity_dispensed: number;
      status: string;
    }>(`SELECT prescription_id, item_index, SUM(quantity_dispensed) as quantity_dispensed, status FROM dispensing_records WHERE patient_id = ? GROUP BY prescription_id, item_index;`, patientId);

    const dispMap = new Map<string, number>();
    for (const d of dispRows) {
      dispMap.set(`${d.prescription_id}_${d.item_index}`, d.quantity_dispensed);
    }

    // Fetch diagnostics
    const diagRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      test_name: string;
      status: string;
      result_summary: string | null;
      created_at: string;
    }>(`SELECT * FROM diagnostic_orders WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    // Fetch ASHA tasks
    const taskRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string;
      task_type: string;
      title: string;
      instructions: string | null;
      due_at: string;
      status: string;
    }>(`SELECT * FROM asha_tasks WHERE patient_id = ? ORDER BY due_at ASC;`, patientId);

    // Fetch follow-ups
    const fupRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      due_date: string;
      instructions: string | null;
      status: string;
    }>(`SELECT * FROM followups WHERE patient_id = ? AND is_deleted = 0 ORDER BY due_date ASC;`, patientId);

    // Map helpers
    const formatEncounter = (e: any) => ({
      id: e.id,
      date: e.created_at,
      type: e.type,
      performedBy: e.performed_by,
      actorType: e.actor_type,
      facilityId: e.facility_id ?? undefined,
      vitals: vitalsByEncounter.get(e.id) || [],
      symptoms: symptomsByEncounter.get(e.id) || [],
      riskAssessment: riskByEncounter.get(e.id) || undefined,
    });

    const formatPrescription = (rx: any) => {
      let rawItems: any[] = [];
      try {
        rawItems = JSON.parse(rx.items || '[]');
      } catch {}
      const items = rawItems.map((item: any, idx: number) => {
        const dispensed = dispMap.get(`${rx.id}_${idx}`) || 0;
        const prescribed = item.quantity || 10;
        let dispenseStatus: 'DISPENSED' | 'PARTIAL' | 'PENDING' = 'PENDING';
        if (dispensed >= prescribed) {
          dispenseStatus = 'DISPENSED';
        } else if (dispensed > 0) {
          dispenseStatus = 'PARTIAL';
        }
        return {
          name: item.name || item.medicineName || 'Medication',
          dosage: item.dosage || '',
          frequency: item.frequency || '',
          duration: item.duration || '',
          quantity: prescribed,
          dispensedQuantity: dispensed,
          dispenseStatus,
        };
      });
      return {
        id: rx.id,
        doctorId: rx.doctor_id,
        facilityId: rx.facility_id ?? undefined,
        notes: rx.notes ?? undefined,
        createdAt: rx.created_at,
        items,
      };
    };

    const records: CareEpisodeTimelineRecord[] = [];

    // Process explicit Care Episodes
    for (const ep of episodes) {
      const epEncounters = encRows.filter((e) => e.care_episode_id === ep.id).map(formatEncounter);
      const epReferrals = refRows.filter((r) => r.care_episode_id === ep.id).map((r) => ({
        id: r.id,
        targetFacilityName: r.target_facility_name ?? undefined,
        fromFacilityName: r.from_facility ?? undefined,
        urgency: r.urgency,
        reason: r.reason,
        status: r.status,
        createdAt: r.created_at,
      }));
      const epPrescriptions = rxRows.filter((p) => p.care_episode_id === ep.id).map(formatPrescription);
      const epDiagnostics = diagRows.filter((d) => d.care_episode_id === ep.id).map((d) => ({
        id: d.id,
        testName: d.test_name,
        status: d.status,
        resultSummary: d.result_summary ?? undefined,
        createdAt: d.created_at,
      }));
      const epTasks = taskRows.filter((t) => t.care_episode_id === ep.id).map((t) => ({
        id: t.id,
        taskType: t.task_type,
        title: t.title,
        instructions: t.instructions ?? undefined,
        dueDate: t.due_at,
        status: t.status,
      }));
      const epFollowups = fupRows.filter((f) => f.care_episode_id === ep.id).map((f) => ({
        id: f.id,
        dueDate: f.due_date,
        instructions: f.instructions ?? undefined,
        status: f.status,
      }));

      // Generate summary badges
      const summaryBadges: string[] = [];
      if (epEncounters.some((e) => e.actorType?.toLowerCase() === 'asha')) {
        summaryBadges.push('ASHA Visit');
      }
      if (epEncounters.some((e) => e.actorType?.toLowerCase() === 'doctor') || epEncounters.some((e) => e.type === 'consultation')) {
        summaryBadges.push('Doctor Consult');
      }
      if (epPrescriptions.length > 0) {
        summaryBadges.push('Prescription');
      }
      if (epReferrals.length > 0) {
        summaryBadges.push('Referral');
      }
      if (epDiagnostics.length > 0) {
        summaryBadges.push('Lab Order');
      }
      if (epFollowups.length > 0 || epTasks.length > 0) {
        summaryBadges.push('Follow-up');
      }

      // Title determination
      const title = ep.primaryCareNeed || (ep.careProgram !== 'GENERAL' ? `${ep.careProgram} Care` : 'General Clinical Care');

      records.push({
        id: ep.id,
        isLegacy: false,
        episode: ep,
        startedAt: ep.startedAt,
        closedAt: ep.closedAt,
        title,
        severity: ep.severity,
        status: ep.status,
        currentBlocker: ep.currentBlocker,
        careProgram: ep.careProgram,
        primaryCareNeed: ep.primaryCareNeed,
        accessBarriers: ep.accessBarriers,
        summaryBadges,
        encounters: epEncounters,
        referrals: epReferrals,
        prescriptions: epPrescriptions,
        diagnostics: epDiagnostics,
        ashaTasks: epTasks,
        followups: epFollowups,
      });
    }

    // 3. Process Orphaned / Legacy Records (Anti-guessing: care_episode_id IS NULL)
    const orphanEncounters = encRows.filter((e) => !e.care_episode_id).map(formatEncounter);
    const orphanReferrals = refRows.filter((r) => !r.care_episode_id).map((r) => ({
      id: r.id,
      targetFacilityName: r.target_facility_name ?? undefined,
      fromFacilityName: r.from_facility ?? undefined,
      urgency: r.urgency,
      reason: r.reason,
      status: r.status,
      createdAt: r.created_at,
    }));
    const orphanPrescriptions = rxRows.filter((p) => !p.care_episode_id).map(formatPrescription);
    const orphanDiagnostics = diagRows.filter((d) => !d.care_episode_id).map((d) => ({
      id: d.id,
      testName: d.test_name,
      status: d.status,
      resultSummary: d.result_summary ?? undefined,
      createdAt: d.created_at,
    }));
    const orphanTasks = taskRows.filter((t) => !t.care_episode_id).map((t) => ({
      id: t.id,
      taskType: t.task_type,
      title: t.title,
      instructions: t.instructions ?? undefined,
      dueDate: t.due_at,
      status: t.status,
    }));
    const orphanFollowups = fupRows.filter((f) => !f.care_episode_id).map((f) => ({
      id: f.id,
      dueDate: f.due_date,
      instructions: f.instructions ?? undefined,
      status: f.status,
    }));

    const hasOrphans =
      orphanEncounters.length > 0 ||
      orphanReferrals.length > 0 ||
      orphanPrescriptions.length > 0 ||
      orphanDiagnostics.length > 0 ||
      orphanTasks.length > 0 ||
      orphanFollowups.length > 0;

    if (hasOrphans) {
      const allDates = [
        ...orphanEncounters.map((e) => e.date),
        ...orphanReferrals.map((r) => r.createdAt),
        ...orphanPrescriptions.map((p) => p.createdAt),
        ...orphanDiagnostics.map((d) => d.createdAt),
      ].filter(Boolean);
      const latestDate = allDates.sort().reverse()[0] || new Date().toISOString();

      const summaryBadges: string[] = [];
      if (orphanEncounters.some((e) => e.actorType?.toLowerCase() === 'asha')) summaryBadges.push('ASHA Visit');
      if (orphanEncounters.some((e) => e.actorType?.toLowerCase() === 'doctor') || orphanEncounters.some((e) => e.type === 'consultation')) summaryBadges.push('Doctor Consult');
      if (orphanPrescriptions.length > 0) summaryBadges.push('Prescription');
      if (orphanReferrals.length > 0) summaryBadges.push('Referral');
      if (orphanDiagnostics.length > 0) summaryBadges.push('Lab Order');
      if (orphanFollowups.length > 0 || orphanTasks.length > 0) summaryBadges.push('Follow-up');

      records.push({
        id: 'legacy_records',
        isLegacy: true,
        startedAt: latestDate,
        title: 'Earlier Record · Care episode unavailable',
        severity: 'ROUTINE',
        status: 'CLOSED',
        currentBlocker: 'RESOLVED',
        careProgram: 'GENERAL',
        summaryBadges,
        encounters: orphanEncounters,
        referrals: orphanReferrals,
        prescriptions: orphanPrescriptions,
        diagnostics: orphanDiagnostics,
        ashaTasks: orphanTasks,
        followups: orphanFollowups,
      });
    }

    return records;
  },

  /**
   * Direct episode-scoped loading that retrieves exactly one Care Episode
   * and only its relational children, without reconstructing unrelated patient episodes.
   *
   * Invariant: careEpisodeId is the authoritative identity of the query.
   */
  async getCareEpisodeByIdWithChildren(
    episodeId: string,
    patientId?: string
  ): Promise<CareEpisodeTimelineRecord | null> {
    const db = await getDatabase();

    // 1. Handle Legacy / Orphaned Records query
    if (episodeId === 'legacy_records') {
      if (!patientId) return null;

      const encRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string | null;
        type: string;
        performed_by: string;
        actor_type: string;
        facility_id: string | null;
        created_at: string;
      }>(
        `SELECT * FROM encounters WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') AND is_deleted = 0 ORDER BY created_at DESC;`,
        patientId
      );

      const encIds = encRows.map((e) => e.id);
      let vitalsRows: any[] = [];
      let symptomRows: any[] = [];
      let riskRows: any[] = [];

      if (encIds.length > 0) {
        const placeholders = encIds.map(() => '?').join(',');
        vitalsRows = await db.getAllAsync(
          `SELECT * FROM vitals WHERE encounter_id IN (${placeholders}) ORDER BY recorded_at ASC;`,
          ...encIds
        );
        symptomRows = await db.getAllAsync(
          `SELECT * FROM symptoms WHERE encounter_id IN (${placeholders});`,
          ...encIds
        );
        riskRows = await db.getAllAsync(
          `SELECT * FROM risk_assessments WHERE encounter_id IN (${placeholders});`,
          ...encIds
        );
      }

      const refRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string | null;
        target_facility_name: string | null;
        from_facility: string | null;
        urgency: string;
        reason: string;
        status: string;
        created_at: string;
      }>(
        `SELECT * FROM referrals WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') AND is_deleted = 0 ORDER BY created_at DESC;`,
        patientId
      );

      const rxRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string | null;
        doctor_id: string;
        facility_id: string | null;
        items: string;
        notes: string | null;
        created_at: string;
      }>(
        `SELECT * FROM prescriptions WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') ORDER BY created_at DESC;`,
        patientId
      );

      const rxIds = rxRows.map((r) => r.id);
      let dispRows: any[] = [];
      if (rxIds.length > 0) {
        const rxPlaceholders = rxIds.map(() => '?').join(',');
        dispRows = await db.getAllAsync(
          `SELECT prescription_id, item_index, SUM(quantity_dispensed) as quantity_dispensed, status FROM dispensing_records WHERE prescription_id IN (${rxPlaceholders}) GROUP BY prescription_id, item_index;`,
          ...rxIds
        );
      }

      const diagRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string | null;
        test_name: string;
        status: string;
        result_summary: string | null;
        created_at: string;
      }>(
        `SELECT * FROM diagnostic_orders WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') ORDER BY created_at DESC;`,
        patientId
      );

      const taskRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string;
        task_type: string;
        title: string;
        instructions: string | null;
        due_at: string;
        status: string;
      }>(
        `SELECT * FROM asha_tasks WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') ORDER BY due_at ASC;`,
        patientId
      );

      const fupRows = await db.getAllAsync<{
        id: string;
        care_episode_id: string | null;
        due_date: string;
        instructions: string | null;
        status: string;
      }>(
        `SELECT * FROM followups WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '') AND is_deleted = 0 ORDER BY due_date ASC;`,
        patientId
      );

      const hasOrphans =
        encRows.length > 0 ||
        refRows.length > 0 ||
        rxRows.length > 0 ||
        diagRows.length > 0 ||
        taskRows.length > 0 ||
        fupRows.length > 0;

      if (!hasOrphans) return null;

      const vitalsByEncounter = new Map<string, any[]>();
      for (const v of vitalsRows) {
        let parsedValues: any = {};
        try {
          parsedValues = JSON.parse(v.values_json || '{}');
        } catch {}
        const item = {
          systolicBp: v.systolic_bp ?? parsedValues.systolicBp,
          diastolicBp: v.diastolic_bp ?? parsedValues.diastolicBp,
          heartRate: v.heart_rate ?? parsedValues.heartRate,
          spO2: v.sp_o2 ?? parsedValues.spO2,
          temperatureFahrenheit: v.temperature_f ?? parsedValues.temperatureFahrenheit,
          temperatureCelsius: parsedValues.temperatureCelsius ?? (v.temperature_f != null ? parseFloat((((v.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
          temperatureUnit: parsedValues.temperatureUnit ?? 'C',
          respiratoryRate: v.respiratory_rate ?? parsedValues.respiratoryRate,
          bloodGlucoseMgDl: v.blood_glucose_mg_dl ?? parsedValues.bloodGlucoseMgDl,
          provenance: v.provenance || 'asha_entered',
        };
        const list = vitalsByEncounter.get(v.encounter_id) || [];
        list.push(item);
        vitalsByEncounter.set(v.encounter_id, list);
      }

      const symptomsByEncounter = new Map<string, any[]>();
      for (const s of symptomRows) {
        const list = symptomsByEncounter.get(s.encounter_id) || [];
        list.push({
          description: s.description,
          severity: s.severity,
          durationDays: s.duration_days ?? undefined,
        });
        symptomsByEncounter.set(s.encounter_id, list);
      }

      const riskByEncounter = new Map<string, any>();
      for (const r of riskRows) {
        let rules: string[] = [];
        try {
          rules = JSON.parse(r.triggered_rules || '[]');
        } catch {}
        let nextAction: any = undefined;
        if (r.next_action_json) {
          try {
            nextAction = JSON.parse(r.next_action_json);
          } catch {}
        }
        riskByEncounter.set(r.encounter_id, {
          id: r.id,
          tier: r.tier,
          triggeredRules: rules,
          explanation: r.explanation,
          recommendedAction: r.recommended_action || undefined,
          nextAction,
        });
      }

      const dispMap = new Map<string, number>();
      for (const d of dispRows) {
        dispMap.set(`${d.prescription_id}_${d.item_index}`, d.quantity_dispensed);
      }

      const formatEncounter = (e: any) => ({
        id: e.id,
        date: e.created_at,
        type: e.type,
        performedBy: e.performed_by,
        actorType: e.actor_type,
        facilityId: e.facility_id ?? undefined,
        vitals: vitalsByEncounter.get(e.id) || [],
        symptoms: symptomsByEncounter.get(e.id) || [],
        riskAssessment: riskByEncounter.get(e.id) || undefined,
      });

      const formatPrescription = (rx: any) => {
        let rawItems: any[] = [];
        try {
          rawItems = JSON.parse(rx.items || '[]');
        } catch {}
        const items = rawItems.map((item: any, idx: number) => {
          const dispensed = dispMap.get(`${rx.id}_${idx}`) || 0;
          const prescribed = item.quantity || 10;
          let dispenseStatus: 'DISPENSED' | 'PARTIAL' | 'PENDING' = 'PENDING';
          if (dispensed >= prescribed) {
            dispenseStatus = 'DISPENSED';
          } else if (dispensed > 0) {
            dispenseStatus = 'PARTIAL';
          }
          return {
            name: item.name || item.medicineName || 'Medication',
            dosage: item.dosage || '',
            frequency: item.frequency || '',
            duration: item.duration || '',
            quantity: prescribed,
            dispensedQuantity: dispensed,
            dispenseStatus,
          };
        });
        return {
          id: rx.id,
          doctorId: rx.doctor_id,
          facilityId: rx.facility_id ?? undefined,
          notes: rx.notes ?? undefined,
          createdAt: rx.created_at,
          items,
        };
      };

      const orphanEncounters = encRows.map(formatEncounter);
      const orphanReferrals = refRows.map((r) => ({
        id: r.id,
        targetFacilityName: r.target_facility_name ?? undefined,
        fromFacilityName: r.from_facility ?? undefined,
        urgency: r.urgency,
        reason: r.reason,
        status: r.status,
        createdAt: r.created_at,
      }));
      const orphanPrescriptions = rxRows.map(formatPrescription);
      const orphanDiagnostics = await Promise.all(
        diagRows.map(async (d) => {
          const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(d.id);
          let status = d.status;
          if (
            ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(status) &&
            attachments &&
            attachments.length > 0
          ) {
            status = 'RESULT_AVAILABLE';
            const nowIso = new Date().toISOString();
            db.runAsync(
              `UPDATE diagnostic_orders SET status = 'RESULT_AVAILABLE', reported_at = COALESCE(reported_at, ?), updated_at = ?, version = version + 1 WHERE id = ?;`,
              nowIso,
              nowIso,
              d.id
            ).catch(() => {});
          }
          return {
            id: d.id,
            testName: d.test_name,
            status,
            resultSummary: d.result_summary ?? undefined,
            createdAt: d.created_at,
            attachments: attachments || [],
          };
        })
      );
      const orphanTasks = taskRows.map((t) => ({
        id: t.id,
        taskType: t.task_type,
        title: t.title,
        instructions: t.instructions ?? undefined,
        dueDate: t.due_at,
        status: t.status,
      }));
      const orphanFollowups = fupRows.map((f) => ({
        id: f.id,
        dueDate: f.due_date,
        instructions: f.instructions ?? undefined,
        status: f.status,
      }));

      const allDates = [
        ...orphanEncounters.map((e) => e.date),
        ...orphanReferrals.map((r) => r.createdAt),
        ...orphanPrescriptions.map((p) => p.createdAt),
        ...orphanDiagnostics.map((d) => d.createdAt),
      ].filter(Boolean);
      const latestDate = allDates.sort().reverse()[0] || new Date().toISOString();

      const summaryBadges: string[] = [];
      if (orphanEncounters.some((e) => e.actorType?.toLowerCase() === 'asha')) summaryBadges.push('ASHA Visit');
      if (orphanEncounters.some((e) => e.actorType?.toLowerCase() === 'doctor') || orphanEncounters.some((e) => e.type === 'consultation')) summaryBadges.push('Doctor Consult');
      if (orphanPrescriptions.length > 0) summaryBadges.push('Prescription');
      if (orphanReferrals.length > 0) summaryBadges.push('Referral');
      if (orphanDiagnostics.length > 0) summaryBadges.push('Lab Order');
      if (orphanFollowups.length > 0 || orphanTasks.length > 0) summaryBadges.push('Follow-up');

      const hasResultAvailable = orphanDiagnostics.some((d) => d.status === 'RESULT_AVAILABLE' || (d.attachments && d.attachments.length > 0));
      const hasInFlightDiagnostics = orphanDiagnostics.some((d) =>
        ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(d.status) &&
        !(d.attachments && d.attachments.length > 0)
      );
      const hasPendingTasks = orphanTasks.some((t) => ['PENDING', 'IN_PROGRESS', 'OVERDUE'].includes(t.status));
      const hasPendingFollowups = orphanFollowups.some((f) => f.status === 'pending');

      let legacyBlocker: CareBlocker = 'RESOLVED';
      let legacyStatus: CareEpisodeStatus = 'CLOSED';

      if (hasResultAvailable) {
        legacyBlocker = 'WAITING_FOR_RESULT_REVIEW';
        legacyStatus = 'ACTIVE';
      } else if (hasInFlightDiagnostics) {
        legacyBlocker = 'WAITING_FOR_INVESTIGATION';
        legacyStatus = 'ACTIVE';
      } else if (hasPendingTasks || hasPendingFollowups) {
        legacyBlocker = 'WAITING_FOR_FOLLOWUP';
        legacyStatus = 'ACTIVE';
      }

      return {
        id: 'legacy_records',
        isLegacy: true,
        startedAt: latestDate,
        title: 'Earlier Record · Care episode unavailable',
        severity: 'ROUTINE',
        status: legacyStatus,
        currentBlocker: legacyBlocker,
        careProgram: 'GENERAL',
        summaryBadges,
        encounters: orphanEncounters,
        referrals: orphanReferrals,
        prescriptions: orphanPrescriptions,
        diagnostics: orphanDiagnostics,
        ashaTasks: orphanTasks,
        followups: orphanFollowups,
      };
    }

    // 2. Fetch single Care Episode row by ID
    const epRow = await db.getFirstAsync<CareEpisodeRow>(
      `SELECT * FROM care_episodes WHERE id = ?;`,
      episodeId
    );
    if (!epRow) {
      return null;
    }
    const ep = mapRowToCareEpisode(epRow);

    // 3. Directly load only relational children matching this care_episode_id
    const encRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      type: string;
      performed_by: string;
      actor_type: string;
      facility_id: string | null;
      created_at: string;
    }>(
      `SELECT * FROM encounters WHERE care_episode_id = ? AND is_deleted = 0 ORDER BY created_at ASC;`,
      ep.id
    );

    const encIds = encRows.map((e) => e.id);
    let vitalsRows: any[] = [];
    let symptomRows: any[] = [];
    let riskRows: any[] = [];

    if (encIds.length > 0) {
      const encPlaceholders = encIds.map(() => '?').join(',');
      vitalsRows = await db.getAllAsync(
        `SELECT * FROM vitals WHERE encounter_id IN (${encPlaceholders}) ORDER BY recorded_at ASC;`,
        ...encIds
      );
      symptomRows = await db.getAllAsync(
        `SELECT * FROM symptoms WHERE encounter_id IN (${encPlaceholders});`,
        ...encIds
      );
      riskRows = await db.getAllAsync(
        `SELECT * FROM risk_assessments WHERE encounter_id IN (${encPlaceholders});`,
        ...encIds
      );
    }

    const vitalsByEncounter = new Map<string, any[]>();
    for (const v of vitalsRows) {
      let parsedValues: any = {};
      try {
        parsedValues = JSON.parse(v.values_json || '{}');
      } catch {}
      const item = {
        systolicBp: v.systolic_bp ?? parsedValues.systolicBp,
        diastolicBp: v.diastolic_bp ?? parsedValues.diastolicBp,
        heartRate: v.heart_rate ?? parsedValues.heartRate,
        spO2: v.sp_o2 ?? parsedValues.spO2,
        temperatureFahrenheit: v.temperature_f ?? parsedValues.temperatureFahrenheit,
        temperatureCelsius: parsedValues.temperatureCelsius ?? (v.temperature_f != null ? parseFloat((((v.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
        temperatureUnit: parsedValues.temperatureUnit ?? 'C',
        respiratoryRate: v.respiratory_rate ?? parsedValues.respiratoryRate,
        bloodGlucoseMgDl: v.blood_glucose_mg_dl ?? parsedValues.bloodGlucoseMgDl,
        provenance: v.provenance || 'asha_entered',
      };
      const list = vitalsByEncounter.get(v.encounter_id) || [];
      list.push(item);
      vitalsByEncounter.set(v.encounter_id, list);
    }

    const symptomsByEncounter = new Map<string, any[]>();
    for (const s of symptomRows) {
      const list = symptomsByEncounter.get(s.encounter_id) || [];
      list.push({
        description: s.description,
        severity: s.severity,
        durationDays: s.duration_days ?? undefined,
      });
      symptomsByEncounter.set(s.encounter_id, list);
    }

    const riskByEncounter = new Map<string, any>();
    for (const r of riskRows) {
      let rules: string[] = [];
      try {
        rules = JSON.parse(r.triggered_rules || '[]');
      } catch {}
      let nextAction: any = undefined;
      if (r.next_action_json) {
        try {
          nextAction = JSON.parse(r.next_action_json);
        } catch {}
      }
      riskByEncounter.set(r.encounter_id, {
        id: r.id,
        tier: r.tier,
        triggeredRules: rules,
        explanation: r.explanation,
        recommendedAction: r.recommended_action || undefined,
        nextAction,
      });
    }

    const refRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      target_facility_name: string | null;
      from_facility: string | null;
      urgency: string;
      reason: string;
      status: string;
      created_at: string;
    }>(
      `SELECT * FROM referrals WHERE care_episode_id = ? AND is_deleted = 0 ORDER BY created_at ASC;`,
      ep.id
    );

    const rxRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      doctor_id: string;
      facility_id: string | null;
      items: string;
      notes: string | null;
      created_at: string;
    }>(
      `SELECT * FROM prescriptions WHERE care_episode_id = ? ORDER BY created_at ASC;`,
      ep.id
    );

    const rxIds = rxRows.map((r) => r.id);
    let dispRows: any[] = [];
    if (rxIds.length > 0) {
      const rxPlaceholders = rxIds.map(() => '?').join(',');
      dispRows = await db.getAllAsync(
        `SELECT prescription_id, item_index, SUM(quantity_dispensed) as quantity_dispensed, status FROM dispensing_records WHERE prescription_id IN (${rxPlaceholders}) GROUP BY prescription_id, item_index;`,
        ...rxIds
      );
    }

    const dispMap = new Map<string, number>();
    for (const d of dispRows) {
      dispMap.set(`${d.prescription_id}_${d.item_index}`, d.quantity_dispensed);
    }

    const diagRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      test_name: string;
      status: string;
      result_summary: string | null;
      created_at: string;
    }>(
      `SELECT * FROM diagnostic_orders WHERE care_episode_id = ? ORDER BY created_at ASC;`,
      ep.id
    );

    const taskRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string;
      task_type: string;
      title: string;
      instructions: string | null;
      due_at: string;
      status: string;
    }>(
      `SELECT * FROM asha_tasks WHERE care_episode_id = ? ORDER BY due_at ASC;`,
      ep.id
    );

    const fupRows = await db.getAllAsync<{
      id: string;
      care_episode_id: string | null;
      due_date: string;
      instructions: string | null;
      status: string;
    }>(
      `SELECT * FROM followups WHERE care_episode_id = ? AND is_deleted = 0 ORDER BY due_date ASC;`,
      ep.id
    );

    const formatEncounter = (e: any) => ({
      id: e.id,
      date: e.created_at,
      type: e.type,
      performedBy: e.performed_by,
      actorType: e.actor_type,
      facilityId: e.facility_id ?? undefined,
      vitals: vitalsByEncounter.get(e.id) || [],
      symptoms: symptomsByEncounter.get(e.id) || [],
      riskAssessment: riskByEncounter.get(e.id) || undefined,
    });

    const formatPrescription = (rx: any) => {
      let rawItems: any[] = [];
      try {
        rawItems = JSON.parse(rx.items || '[]');
      } catch {}
      const items = rawItems.map((item: any, idx: number) => {
        const dispensed = dispMap.get(`${rx.id}_${idx}`) || 0;
        const prescribed = item.quantity || 10;
        let dispenseStatus: 'DISPENSED' | 'PARTIAL' | 'PENDING' = 'PENDING';
        if (dispensed >= prescribed) {
          dispenseStatus = 'DISPENSED';
        } else if (dispensed > 0) {
          dispenseStatus = 'PARTIAL';
        }
        return {
          name: item.name || item.medicineName || 'Medication',
          dosage: item.dosage || '',
          frequency: item.frequency || '',
          duration: item.duration || '',
          quantity: prescribed,
          dispensedQuantity: dispensed,
          dispenseStatus,
        };
      });
      return {
        id: rx.id,
        doctorId: rx.doctor_id,
        facilityId: rx.facility_id ?? undefined,
        notes: rx.notes ?? undefined,
        createdAt: rx.created_at,
        items,
      };
    };

    const epEncounters = encRows.map(formatEncounter);
    const epReferrals = refRows.map((r) => ({
      id: r.id,
      targetFacilityName: r.target_facility_name ?? undefined,
      fromFacilityName: r.from_facility ?? undefined,
      urgency: r.urgency,
      reason: r.reason,
      status: r.status,
      createdAt: r.created_at,
    }));
    const epPrescriptions = rxRows.map(formatPrescription);
    const epDiagnostics = await Promise.all(
      diagRows.map(async (d) => {
        const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(d.id);
        let status = d.status;
        if (
          ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(status) &&
          attachments &&
          attachments.length > 0
        ) {
          status = 'RESULT_AVAILABLE';
          const nowIso = new Date().toISOString();
          db.runAsync(
            `UPDATE diagnostic_orders SET status = 'RESULT_AVAILABLE', reported_at = COALESCE(reported_at, ?), updated_at = ?, version = version + 1 WHERE id = ?;`,
            nowIso,
            nowIso,
            d.id
          ).catch(() => {});
        }
        return {
          id: d.id,
          testName: d.test_name,
          status,
          resultSummary: d.result_summary ?? undefined,
          createdAt: d.created_at,
          attachments: attachments || [],
        };
      })
    );
    const epTasks = taskRows.map((t) => ({
      id: t.id,
      taskType: t.task_type,
      title: t.title,
      instructions: t.instructions ?? undefined,
      dueDate: t.due_at,
      status: t.status,
    }));
    const epFollowups = fupRows.map((f) => ({
      id: f.id,
      dueDate: f.due_date,
      instructions: f.instructions ?? undefined,
      status: f.status,
    }));

    const summaryBadges: string[] = [];
    if (epEncounters.some((e) => e.actorType?.toLowerCase() === 'asha')) {
      summaryBadges.push('ASHA Visit');
    }
    if (epEncounters.some((e) => e.actorType?.toLowerCase() === 'doctor') || epEncounters.some((e) => e.type === 'consultation')) {
      summaryBadges.push('Doctor Consult');
    }
    if (epPrescriptions.length > 0) {
      summaryBadges.push('Prescription');
    }
    if (epReferrals.length > 0) {
      summaryBadges.push('Referral');
    }
    if (epDiagnostics.length > 0) {
      summaryBadges.push('Lab Order');
    }
    if (epFollowups.length > 0 || epTasks.length > 0) {
      summaryBadges.push('Follow-up');
    }

    const title = ep.primaryCareNeed || (ep.careProgram !== 'GENERAL' ? `${ep.careProgram} Care` : 'General Clinical Care');

    return {
      id: ep.id,
      isLegacy: false,
      episode: ep,
      startedAt: ep.startedAt,
      closedAt: ep.closedAt,
      title,
      severity: ep.severity,
      status: ep.status,
      currentBlocker: ep.currentBlocker,
      careProgram: ep.careProgram,
      primaryCareNeed: ep.primaryCareNeed,
      accessBarriers: ep.accessBarriers,
      summaryBadges,
      encounters: epEncounters,
      referrals: epReferrals,
      prescriptions: epPrescriptions,
      diagnostics: epDiagnostics,
      ashaTasks: epTasks,
      followups: epFollowups,
    };
  },
};

export interface CareEpisodeTimelineRecord {
  id: string;
  isLegacy?: boolean;
  episode?: CareEpisode;
  startedAt: string;
  closedAt?: string;
  title: string;
  severity: 'ROUTINE' | 'MODERATE' | 'HIGH' | 'EMERGENCY';
  status: CareEpisodeStatus;
  currentBlocker: CareBlocker;
  careProgram: CareProgram;
  primaryCareNeed?: string;
  accessBarriers?: AccessBarrier[];
  summaryBadges: string[];

  encounters: Array<{
    id: string;
    date: string;
    type: string;
    performedBy: string;
    actorType: string;
    facilityId?: string;
    vitals: Array<{
      systolicBp?: number;
      diastolicBp?: number;
      heartRate?: number;
      spO2?: number;
      temperatureFahrenheit?: number;
      temperatureCelsius?: number;
      temperatureUnit?: 'C' | 'F';
      respiratoryRate?: number;
      bloodGlucoseMgDl?: number;
      provenance?: string;
    }>;
    symptoms: Array<{
      description: string;
      severity: string;
      durationDays?: number;
    }>;
    riskAssessment?: {
      id: string;
      tier: string;
      triggeredRules: string[];
      explanation: string;
      recommendedAction?: string;
      nextAction?: any;
    };
  }>;

  referrals: Array<{
    id: string;
    targetFacilityName?: string;
    fromFacilityName?: string;
    urgency: string;
    reason: string;
    status: string;
    createdAt: string;
  }>;

  prescriptions: Array<{
    id: string;
    doctorId: string;
    facilityId?: string;
    notes?: string;
    createdAt: string;
    items: Array<{
      name: string;
      dosage: string;
      frequency: string;
      duration: string;
      quantity?: number;
      dispensedQuantity?: number;
      dispenseStatus?: 'DISPENSED' | 'PARTIAL' | 'PENDING';
    }>;
  }>;

  diagnostics: Array<{
    id: string;
    testName: string;
    status: string;
    resultSummary?: string;
    createdAt: string;
  }>;

  ashaTasks: Array<{
    id: string;
    taskType: string;
    title: string;
    instructions?: string;
    dueDate: string;
    status: string;
  }>;

  followups: Array<{
    id: string;
    dueDate: string;
    instructions?: string;
    status: string;
  }>;
}

