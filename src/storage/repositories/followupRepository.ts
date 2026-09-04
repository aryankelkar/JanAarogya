/**
 * Local-First Repository for Follow-up Visits & Tasks.
 * Aligned with Architecture.md §4, §11 and PRD.md §12.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { patientRepository } from './patientRepository';
import { Followup, FollowupStatus } from '../../types/domain';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../core/logger';

interface FollowupRow {
  id: string;
  patient_id: string;
  referral_id: string | null;
  due_date: string;
  status: FollowupStatus;
  instructions: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

function mapRowToFollowup(row: FollowupRow): Followup {
  return {
    id: row.id,
    patientId: row.patient_id,
    referralId: row.referral_id || undefined,
    dueDate: row.due_date,
    status: row.status,
    instructions: row.instructions || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const followupSubscribers = new Set<() => void>();

export const followupRepository = {
  /**
   * Subscribe to followup changes (local mutations and inbound sync).
   */
  subscribe(callback: () => void): () => void {
    followupSubscribers.add(callback);
    return () => followupSubscribers.delete(callback);
  },

  notifySubscribers(): void {
    followupSubscribers.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        logger.error('FollowupRepository', 'Subscriber callback error', { error: String(err) });
      }
    });
  },

  /**
   * Schedule a new follow-up check locally and queue for sync (alias).
   */
  async create(data: {
    id?: string;
    patientId: string;
    referralId?: string;
    assignedAshaId?: string;
    dueDate: string;
    instructions?: string;
  }): Promise<Followup> {
    return this.scheduleFollowup(data);
  },

  /**
   * Schedule a new follow-up check locally and queue for sync.
   */
  async scheduleFollowup(data: {
    id?: string;
    patientId: string;
    referralId?: string;
    assignedAshaId?: string;
    dueDate: string;
    instructions?: string;
  }): Promise<Followup> {
    const id = data.id || `flw_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    const followup: Followup = {
      id,
      patientId: data.patientId,
      referralId: data.referralId,
      dueDate: data.dueDate,
      status: 'pending',
      instructions: data.instructions,
      createdAt: now,
      updatedAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO followups (id, patient_id, referral_id, due_date, status, instructions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        id,
        data.patientId,
        data.referralId || null,
        data.dueDate,
        'pending',
        data.instructions || null,
        now,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'followups',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            patient_id: data.patientId,
            referral_id: data.referralId || null,
            due_date: data.dueDate,
            status: 'pending',
            instructions: data.instructions || null,
            created_at: now,
            updated_at: now,
          },
        },
        db
      );
    });

    this.notifySubscribers();
    return followup;
  },

  /**
   * Mark a follow-up visit as completed.
   */
  async completeFollowup(id: string): Promise<void> {
    const now = new Date().toISOString();

    await withTransaction(async (db) => {
      await db.runAsync(
        `UPDATE followups SET status = 'completed', updated_at = ? WHERE id = ?;`,
        now,
        id
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'followups',
          entityId: id,
          operation: 'update',
          payload: {
            id,
            status: 'completed',
            updated_at: now,
          },
        },
        db
      );
    });

    this.notifySubscribers();
  },

  /**
   * Mark all pending follow-ups for a referral as completed (e.g., when care journey finishes early).
   */
  async completePendingFollowupsForReferral(referralId: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const rows = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM followups WHERE referral_id = ? AND status = 'pending';`,
      referralId
    );
    if (rows.length === 0) return;

    await withTransaction(async (txDb) => {
      await txDb.runAsync(
        `UPDATE followups SET status = 'completed', updated_at = ? WHERE referral_id = ? AND status = 'pending';`,
        now,
        referralId
      );

      for (const r of rows) {
        await syncQueueRepository.enqueue(
          {
            entityType: 'followups',
            entityId: r.id,
            operation: 'update',
            payload: {
              id: r.id,
              status: 'completed',
              updated_at: now,
            },
          },
          txDb
        );
      }
    });

    this.notifySubscribers();
  },

  /**
   * Get all follow-ups for a patient.
   */
  async getByPatientId(patientId: string): Promise<Followup[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FollowupRow>(
      `SELECT * FROM followups WHERE patient_id = ? ORDER BY due_date ASC;`,
      patientId
    );

    return rows.map(mapRowToFollowup);
  },

  /**
   * Get all follow-ups across the system.
   */
  async getAll(): Promise<Followup[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FollowupRow>(
      `SELECT * FROM followups ORDER BY due_date ASC;`
    );

    return rows.map(mapRowToFollowup);
  },

  /**
   * Get pending follow-ups.
   */
  async getPending(): Promise<Followup[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FollowupRow>(
      `SELECT * FROM followups WHERE status = 'pending' ORDER BY due_date ASC;`
    );

    return rows.map(mapRowToFollowup);
  },

  /**
   * Apply remote inbound followup row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any, options?: { suppressNotify?: boolean }): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify / resolve parent patient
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
          logger.warn('FollowupRepository', 'Could not resolve remote parent patient for followup', { error: String(patLookupErr) });
        }
      }
      if (!localPatient) {
        logger.warn('FollowupRepository', `Parent patient ${remoteRecord.patient_id} missing; deferring followup insert.`);
        return;
      }
    }

    // Verify parent referral if specified
    let referralId = remoteRecord.referral_id || null;
    if (referralId) {
      const localRef = await db.getFirstAsync<{ id: string }>(`SELECT id FROM referrals WHERE id = ?;`, referralId);
      if (!localRef) {
        referralId = null; // Nullable on followups schema
      }
    }

    await db.runAsync(
      `INSERT INTO followups (
        id, patient_id, referral_id, due_date, status, instructions, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        referral_id = excluded.referral_id,
        due_date = excluded.due_date,
        status = excluded.status,
        instructions = excluded.instructions,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      referralId,
      remoteRecord.due_date || now.split('T')[0],
      remoteRecord.status || 'pending',
      remoteRecord.instructions || null,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now,
      now
    );

    if (!options?.suppressNotify) {
      this.notifySubscribers();
    }
  },
};

