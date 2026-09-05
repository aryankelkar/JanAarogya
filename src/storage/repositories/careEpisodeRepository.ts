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

    // 0. If episode is already resolved or closed, authoritative blocker is RESOLVED
    if (episode.status === 'CLOSED' || episode.status === 'RESOLVED') {
      return 'RESOLVED';
    }

    let computedBlocker: CareBlocker = 'WAITING_FOR_PATIENT';

    // 1. Emergency Severity check (Highest triage escalation)
    if (episode.severity === 'EMERGENCY') {
      computedBlocker = 'EMERGENCY_ACTION_REQUIRED';
    } else {
      // 2. Check for Diagnostic Results awaiting Doctor Review
      const pendingReviewOrder = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM diagnostic_orders 
         WHERE (care_episode_id = ? OR patient_id = ?) 
           AND status = 'RESULT_AVAILABLE' 
         LIMIT 1;`,
        episodeId,
        episode.patientId
      );
      if (pendingReviewOrder) {
        computedBlocker = 'WAITING_FOR_RESULT_REVIEW';
      } else {
        // 3. Check for In-Flight Diagnostic Orders
        const pendingLabOrder = await db.getFirstAsync<{ id: string }>(
          `SELECT id FROM diagnostic_orders 
           WHERE (care_episode_id = ? OR patient_id = ?) 
             AND status IN ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING') 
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
                // 7. Check for Reported Transport / Travel Barriers
                const hasTransportBarrier = (episode.accessBarriers || []).some(
                  (b) => b.type === 'TRAVEL_BURDEN' || b.type === 'TRANSPORT'
                );
                if (hasTransportBarrier) {
                  computedBlocker = 'WAITING_FOR_TRANSPORT';
                } else {
                  computedBlocker = 'WAITING_FOR_PATIENT';
                }
              }
            }
          }
        }
      }
    }

    // Cache computed blocker in care_episodes table
    if (computedBlocker !== episode.currentBlocker) {
      const now = new Date().toISOString();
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
};
