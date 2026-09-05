/**
 * Canonical Repository for ASHA Tasks (SIH 26133).
 *
 * Implements the Doctor -> ASHA Closed-Loop Task Delegation Protocol:
 * Enables primary care and specialist doctors to delegate specific community-level tasks:
 * - Home BP monitoring
 * - Random blood sugar checks
 * - Medication compliance verification
 * - Diagnostic investigation coordination
 * - Maternal & newborn observations
 * - Routine follow-up visits
 *
 * Enforces Architectural Invariants:
 * 1. Linked directly to `care_episode_id` and `patient_id`.
 * 2. Status lifecycle: PENDING -> IN_PROGRESS -> COMPLETED / CANCELLED / OVERDUE.
 * 3. Topological sync queue (Priority 11) with allowlisted remote serialization.
 */

import { getDatabase } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import {
  AshaTask,
  AshaTaskType,
  AshaTaskStatus,
} from '../../types/domain';
import { logger } from '../../core/logger';

export type { AshaTask, AshaTaskType, AshaTaskStatus };
export type AshaTaskPriority = 'ROUTINE' | 'URGENT' | 'HIGH';

type SQLiteDb = Awaited<ReturnType<typeof getDatabase>>;

type TaskChangeListener = () => void;
const taskListeners: Set<TaskChangeListener> = new Set();

function emitTaskChange() {
  taskListeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      logger.error('AshaTaskRepository', 'Error in task listener', { error: String(err) });
    }
  });
}

export interface AshaTaskRow {
  id: string;
  patient_id: string;
  care_episode_id: string;
  assigned_by: string;
  assigned_to: string;
  task_type: AshaTaskType;
  title: string;
  instructions: string | null;
  priority: 'ROUTINE' | 'URGENT' | 'HIGH';
  due_at: string;
  status: AshaTaskStatus;
  completed_at: string | null;
  source_encounter_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

function mapRowToAshaTask(row: AshaTaskRow): AshaTask {
  return {
    id: row.id,
    patientId: row.patient_id,
    careEpisodeId: row.care_episode_id,
    assignedBy: row.assigned_by,
    assignedTo: row.assigned_to,
    taskType: row.task_type,
    title: row.title,
    instructions: row.instructions ?? undefined,
    priority: row.priority,
    dueAt: row.due_at,
    status: row.status,
    completedAt: row.completed_at ?? undefined,
    sourceEncounterId: row.source_encounter_id ?? undefined,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.synced_at ?? undefined,
  };
}

export interface CreateAshaTaskInput {
  id?: string;
  patientId: string;
  careEpisodeId: string;
  assignedBy: string;
  assignedTo: string;
  taskType: AshaTaskType;
  title: string;
  instructions?: string;
  priority?: 'ROUTINE' | 'URGENT' | 'HIGH';
  dueAt: string;
  sourceEncounterId?: string;
}

export const ashaTaskRepository = {
  /**
   * Create an ASHA task and enqueue for outbound synchronization.
   */
  async createTask(
    input: CreateAshaTaskInput,
    txDb?: SQLiteDb
  ): Promise<AshaTask> {
    const db = txDb || (await getDatabase());
    const id = input.id || `tsk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const priority = input.priority || 'ROUTINE';

    await db.runAsync(
      `INSERT INTO asha_tasks (
        id, patient_id, care_episode_id, assigned_by, assigned_to,
        task_type, title, instructions, priority, due_at, status,
        source_encounter_id, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, 1, ?, ?);`,
      id,
      input.patientId,
      input.careEpisodeId,
      input.assignedBy,
      input.assignedTo,
      input.taskType,
      input.title,
      input.instructions || null,
      priority,
      input.dueAt,
      input.sourceEncounterId || null,
      now,
      now
    );

    const task = await this.getTaskById(id, db);
    if (!task) {
      throw new Error(`Failed to retrieve newly created ASHA task: ${id}`);
    }

    // Outbox enqueue (Topological priority 11)
    await syncQueueRepository.enqueue(
      {
        entityType: 'asha_tasks',
        entityId: id,
        operation: 'insert',
        payload: {
          id: task.id,
          patient_id: task.patientId,
          care_episode_id: task.careEpisodeId,
          assigned_by: task.assignedBy,
          assigned_to: task.assignedTo,
          task_type: task.taskType,
          title: task.title,
          instructions: task.instructions || null,
          priority: task.priority,
          due_at: task.dueAt,
          status: task.status,
          completed_at: task.completedAt || null,
          source_encounter_id: task.sourceEncounterId || null,
          version: task.version,
          created_at: task.createdAt,
          updated_at: task.updatedAt,
        },
        userId: input.assignedBy,
      },
      txDb
    );

    logger.info('AshaTask', `Assigned task ${id} to ASHA ${input.assignedTo} for patient ${input.patientId}`);
    emitTaskChange();
    return task;
  },

  /**
   * Retrieve task by ID.
   */
  async getTaskById(id: string, txDb?: SQLiteDb): Promise<AshaTask | null> {
    const db = txDb || (await getDatabase());
    const row = await db.getFirstAsync<AshaTaskRow>(
      'SELECT * FROM asha_tasks WHERE id = ?;',
      id
    );
    return row ? mapRowToAshaTask(row) : null;
  },

  /**
   * Get all tasks assigned to a specific ASHA worker.
   */
  async getTasksForAsha(
    ashaId: string,
    statusFilter?: AshaTaskStatus,
    txDb?: SQLiteDb
  ): Promise<AshaTask[]> {
    const db = txDb || (await getDatabase());
    let query = 'SELECT * FROM asha_tasks WHERE assigned_to = ?';
    const params: any[] = [ashaId];

    if (statusFilter) {
      query += ' AND status = ?';
      params.push(statusFilter);
    }
    query += ' ORDER BY due_at ASC;';

    const rows = await db.getAllAsync<AshaTaskRow>(query, ...params);
    return rows.map(mapRowToAshaTask);
  },

  /**
   * Get all tasks for a patient.
   */
  async getTasksForPatient(patientId: string, txDb?: SQLiteDb): Promise<AshaTask[]> {
    const db = txDb || (await getDatabase());
    const rows = await db.getAllAsync<AshaTaskRow>(
      'SELECT * FROM asha_tasks WHERE patient_id = ? ORDER BY due_at ASC;',
      patientId
    );
    return rows.map(mapRowToAshaTask);
  },

  /**
   * Get all tasks belonging to a Care Episode.
   */
  async getTasksForEpisode(careEpisodeId: string, txDb?: SQLiteDb): Promise<AshaTask[]> {
    const db = txDb || (await getDatabase());
    const rows = await db.getAllAsync<AshaTaskRow>(
      'SELECT * FROM asha_tasks WHERE care_episode_id = ? ORDER BY due_at ASC;',
      careEpisodeId
    );
    return rows.map(mapRowToAshaTask);
  },

  /**
   * Complete an ASHA task upon field visit observation.
   */
  async completeTask(
    id: string,
    sourceEncounterId?: string,
    txDb?: SQLiteDb
  ): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE asha_tasks 
       SET status = 'COMPLETED', completed_at = ?, source_encounter_id = COALESCE(?, source_encounter_id),
           version = version + 1, updated_at = ?
       WHERE id = ?;`,
      now,
      sourceEncounterId || null,
      now,
      id
    );

    const task = await this.getTaskById(id, db);
    if (task) {
      await syncQueueRepository.enqueue(
        {
          entityType: 'asha_tasks',
          entityId: id,
          operation: 'update',
          payload: {
            id: task.id,
            status: 'COMPLETED',
            completed_at: task.completedAt,
            source_encounter_id: task.sourceEncounterId || null,
            version: task.version,
            updated_at: task.updatedAt,
          },
        },
        txDb
      );
    }

    logger.info('AshaTask', `Marked task ${id} as COMPLETED`);
    emitTaskChange();
  },

  /**
   * Upsert ASHA task from remote Supabase sync.
   */
  async upsertFromRemote(remote: any, txDb?: SQLiteDb): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO asha_tasks (
        id, patient_id, care_episode_id, assigned_by, assigned_to,
        task_type, title, instructions, priority, due_at, status,
        completed_at, source_encounter_id, version, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        completed_at = excluded.completed_at,
        source_encounter_id = excluded.source_encounter_id,
        version = excluded.version,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remote.id,
      remote.patient_id,
      remote.care_episode_id,
      remote.assigned_by,
      remote.assigned_to,
      remote.task_type,
      remote.title,
      remote.instructions || null,
      remote.priority || 'ROUTINE',
      remote.due_at,
      remote.status || 'PENDING',
      remote.completed_at || null,
      remote.source_encounter_id || null,
      remote.version || 1,
      remote.created_at,
      remote.updated_at || now,
      now
    );

    logger.info('AshaTask', `Upserted task ${remote.id} from remote`);
    emitTaskChange();
  },

  /**
   * Subscribe to reactive ASHA task changes.
   */
  subscribe(callback: TaskChangeListener): () => void {
    taskListeners.add(callback);
    return () => {
      taskListeners.delete(callback);
    };
  },

  /**
   * Notify task subscribers manually.
   */
  notifySubscribers(): void {
    emitTaskChange();
  },
};
