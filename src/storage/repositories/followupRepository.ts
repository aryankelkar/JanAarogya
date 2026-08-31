/**
 * Local-First Repository for Follow-up Visits & Tasks.
 * Aligned with Architecture.md §4, §11 and PRD.md §12.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { Followup, FollowupStatus } from '../../types/domain';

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

export const followupRepository = {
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
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT OR REPLACE INTO followups (
        id, patient_id, referral_id, due_date, status, instructions, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      remoteRecord.id,
      remoteRecord.patient_id,
      remoteRecord.referral_id || null,
      remoteRecord.due_date || now.split('T')[0],
      remoteRecord.status || 'pending',
      remoteRecord.instructions || null,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now,
      now
    );
  },
};

