/**
 * Repository for managing the local offline sync queue with distinct error & conflict states.
 * Aligned with Architecture.md §7, §8, Decisions.md, and Implementation Plan.
 */

import { getDatabase } from '../database';
import { useSessionStore } from '../../core/sessionStore';

export type SyncItemStatus =
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'retryable_error'
  | 'permanent_error'
  | 'conflict'
  | 'local_only'
  | 'reconciled'
  | 'owner_unresolved';

export const LOCAL_ONLY_ENTITIES = new Set([
  'account_patients',
  'referral_status_history',
  'audit_events',
  'notifications_reminders',
  'facilities',
  'profiles',
]);

export interface SyncQueueRecord {
  id: number;
  user_id?: string | null;
  device_id?: string | null;
  entity_type: string;
  entity_id: string;
  operation: 'insert' | 'update' | 'delete';
  payload: string;
  attempts: number;
  last_error: string | null;
  last_attempt_at?: string | null;
  status?: string;
  created_at: string;
  updated_at: string;
}

export interface SyncQueueItem {
  id: number;
  userId?: string | null;
  deviceId?: string | null;
  entityType: string;
  entityId: string;
  operation: 'insert' | 'update' | 'delete';
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  lastAttemptAt?: string | null;
  status: SyncItemStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QueueSummary {
  pending: number;
  retryableError: number;
  permanentError: number;
  conflict: number;
  ownerUnresolved: number;
  total: number;
}

export interface CanonicalSyncState {
  pendingUploadCount: number;
  failedCount: number;
  retryingCount: number;
  conflictCount: number;
  totalWaitingCount: number;
  hasUnsyncedChanges: boolean;
  categories: { [entityType: string]: number };
}

/**
 * Authoritative classification priority:
 * CONFLICT -> PERMANENT_ERROR -> OWNER_UNRESOLVED -> RECONCILED -> RETRYABLE_ERROR -> PENDING
 */
export function classifySyncItem(
  item: {
    entity_type?: string;
    entityType?: string;
    last_error?: string | null;
    lastError?: string | null;
    attempts?: number;
  }
): SyncItemStatus {
  const entity = item.entity_type || item.entityType;
  if (entity && LOCAL_ONLY_ENTITIES.has(entity)) {
    return 'local_only';
  }

  const err = item.last_error ?? item.lastError;
  if (!err) {
    return 'pending';
  }

  if (err.startsWith('CONFLICT:')) {
    return 'conflict';
  }
  if (err.startsWith('PERMANENT:')) {
    return 'permanent_error';
  }
  if (err.startsWith('OWNER_UNRESOLVED:')) {
    return 'owner_unresolved';
  }
  if (err.startsWith('RECONCILED:')) {
    return 'reconciled';
  }

  const attempts = item.attempts ?? 0;
  if (attempts >= 5) {
    return 'permanent_error';
  }

  return 'retryable_error';
}

type QueueListener = (summary: QueueSummary) => void;
const queueListeners = new Set<QueueListener>();

async function notifyQueueChanged(): Promise<void> {
  try {
    const currentUserId = useSessionStore.getState().userId ?? undefined;
    const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
    useSessionStore.getState().setPendingSyncCount(canonical.totalWaitingCount);
    useSessionStore.getState().setConflictCount(canonical.conflictCount);
    useSessionStore.getState().setPermanentErrorCount(canonical.failedCount);
    const summary = await syncQueueRepository.getQueueSummary(currentUserId);
    for (const listener of queueListeners) {
      try {
        listener(summary);
      } catch {
        // Safe isolate listener error
      }
    }
  } catch {
    // Non-blocking notification error
  }
}

export const syncQueueRepository = {
  /**
   * Subscribe to real-time changes in the offline sync queue.
   */
  subscribe(listener: QueueListener): () => void {
    queueListeners.add(listener);
    return () => {
      queueListeners.delete(listener);
    };
  },

  /**
   * Enqueue a new mutation for background synchronization with explicit user ownership.
   */
  async enqueue(
    item: {
      entityType: string;
      entityId: string;
      operation: 'insert' | 'update' | 'delete';
      payload: Record<string, unknown>;
      userId?: string | null;
      deviceId?: string | null;
    },
    txDb?: any
  ): Promise<number> {
    if (LOCAL_ONLY_ENTITIES.has(item.entityType)) {
      return 0;
    }

    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();
    const payloadString = JSON.stringify(item.payload);
    const userId = item.userId !== undefined ? item.userId : (useSessionStore.getState().userId || null);

    const result = await db.runAsync(
      `INSERT INTO sync_queue (user_id, device_id, entity_type, entity_id, operation, payload, attempts, last_error, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, NULL, 'pending', ?, ?);`,
      userId,
      item.deviceId ?? null,
      item.entityType,
      item.entityId,
      item.operation,
      payloadString,
      now,
      now
    );

    notifyQueueChanged().catch(() => {});
    return result.lastInsertRowId;
  },

  /**
   * Clean any stale local-only entities from the sync_queue table without deleting local records.
   */
  async cleanStaleLocalOnlyQueueItems(): Promise<number> {
    const db = await getDatabase();
    const list = Array.from(LOCAL_ONLY_ENTITIES);
    const placeholders = list.map(() => '?').join(', ');
    const result = await db.runAsync(
      `DELETE FROM sync_queue WHERE entity_type IN (${placeholders});`,
      ...list
    );
    const count = result.changes ?? 0;
    if (count > 0) {
      notifyQueueChanged().catch(() => {});
    }
    return count;
  },

  /**
   * Fetch pending/retryable queue items in FIFO order, strictly isolated by user if provided.
   */
  async getPendingItems(limit = 50, userId?: string): Promise<SyncQueueItem[]> {
    const db = await getDatabase();
    let query = `SELECT * FROM sync_queue
       WHERE (last_error IS NULL OR (last_error NOT LIKE 'CONFLICT:%' AND last_error NOT LIKE 'PERMANENT:%' AND last_error NOT LIKE 'OWNER_UNRESOLVED:%'))`;
    const params: any[] = [];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    query += ` ORDER BY id ASC LIMIT ?;`;
    params.push(limit);

    const rows = await db.getAllAsync<SyncQueueRecord>(query, ...params);

    return rows.map((r) => {
      const status = classifySyncItem(r);
      return {
        id: r.id,
        userId: r.user_id,
        deviceId: r.device_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        operation: r.operation,
        payload: JSON.parse(r.payload),
        attempts: r.attempts,
        lastError: r.last_error,
        lastAttemptAt: r.last_attempt_at,
        status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  },

  /**
   * Fetch all queue items (including pending, failed, conflict, and owner-unresolved) for user-scoped diagnostics.
   */
  async getAllQueueItems(limit = 50, userId?: string): Promise<SyncQueueItem[]> {
    const db = await getDatabase();
    let query = `SELECT * FROM sync_queue`;
    const params: any[] = [];

    if (userId) {
      query += ` WHERE (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    query += ` ORDER BY id ASC LIMIT ?;`;
    params.push(limit);

    const rows = await db.getAllAsync<SyncQueueRecord>(query, ...params);

    return rows.map((r) => {
      const status = classifySyncItem(r);
      return {
        id: r.id,
        userId: r.user_id,
        deviceId: r.device_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        operation: r.operation,
        payload: JSON.parse(r.payload),
        attempts: r.attempts,
        lastError: r.last_error,
        lastAttemptAt: r.last_attempt_at,
        status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  },

  /**
   * Record a retryable error on a sync queue item.
   */
  async markFailed(id: number, error: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE sync_queue
       SET attempts = attempts + 1, last_error = ?, last_attempt_at = ?, status = 'retryable_error', updated_at = ?
       WHERE id = ?;`,
      error.substring(0, 500),
      now,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Flag a sync item as in conflict.
   */
  async markConflict(id: number, reason: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const formattedError = `CONFLICT: ${reason}`.substring(0, 500);

    await db.runAsync(
      `UPDATE sync_queue
       SET last_error = ?, last_attempt_at = ?, status = 'conflict', updated_at = ?
       WHERE id = ?;`,
      formattedError,
      now,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Mark a sync item as permanently unrecoverable.
   */
  async markPermanentError(id: number, reason: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const formattedError = `PERMANENT: ${reason}`.substring(0, 500);

    await db.runAsync(
      `UPDATE sync_queue
       SET last_error = ?, last_attempt_at = ?, status = 'permanent_error', updated_at = ?
       WHERE id = ?;`,
      formattedError,
      now,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Mark a sync item as reconciled (safely verified remotely or resolved).
   */
  async markReconciled(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM sync_queue WHERE id = ?;', id);
    notifyQueueChanged().catch(() => {});
  },

  /**
   * Remove successfully synchronized queue item.
   */
  async removeItem(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM sync_queue WHERE id = ?;', id);
    notifyQueueChanged().catch(() => {});
  },

  /**
   * Get the total count of pending active sync items (strictly PENDING, excluding retrying failures).
   */
  async getPendingCount(userId?: string): Promise<number> {
    const db = await getDatabase();
    let query = `SELECT COUNT(*) as count FROM sync_queue WHERE last_error IS NULL AND attempts = 0`;
    const params: any[] = [];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const result = await db.getFirstAsync<{ count: number }>(query, ...params);
    return result?.count ?? 0;
  },

  /**
   * Get the count of retryable error items (temporary failures with attempts < 5).
   */
  async getRetryableErrorCount(userId?: string): Promise<number> {
    const db = await getDatabase();
    let query = `SELECT COUNT(*) as count FROM sync_queue
      WHERE last_error IS NOT NULL
        AND last_error NOT LIKE 'CONFLICT:%'
        AND last_error NOT LIKE 'PERMANENT:%'
        AND last_error NOT LIKE 'OWNER_UNRESOLVED:%'
        AND attempts < 5`;
    const params: any[] = [];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const result = await db.getFirstAsync<{ count: number }>(query, ...params);
    return result?.count ?? 0;
  },

  /**
   * Get the count of records flagged for clinical conflict review.
   */
  async getConflictCount(userId?: string): Promise<number> {
    const db = await getDatabase();
    let query = `SELECT COUNT(*) as count FROM sync_queue WHERE last_error LIKE 'CONFLICT:%'`;
    const params: any[] = [];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const result = await db.getFirstAsync<{ count: number }>(query, ...params);
    return result?.count ?? 0;
  },

  /**
   * Get the count of records flagged as permanent/validation errors or max attempts reached.
   */
  async getPermanentErrorCount(userId?: string): Promise<number> {
    const db = await getDatabase();
    let query = `SELECT COUNT(*) as count FROM sync_queue
      WHERE last_error LIKE 'PERMANENT:%'
         OR (last_error IS NOT NULL AND last_error NOT LIKE 'CONFLICT:%' AND last_error NOT LIKE 'OWNER_UNRESOLVED:%' AND attempts >= 5)`;
    const params: any[] = [];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const result = await db.getFirstAsync<{ count: number }>(query, ...params);
    return result?.count ?? 0;
  },

  /**
   * Get detailed breakdown summary of the sync queue scoped by user.
   */
  async getQueueSummary(userId?: string): Promise<QueueSummary> {
    const db = await getDatabase();
    let query = `SELECT last_error, attempts, entity_type FROM sync_queue`;
    const params: any[] = [];

    if (userId) {
      query += ` WHERE (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const rows = await db.getAllAsync<{ last_error: string | null; attempts: number; entity_type: string }>(
      query,
      ...params
    );

    let pending = 0;
    let retryableError = 0;
    let permanentError = 0;
    let conflict = 0;
    let ownerUnresolved = 0;

    for (const r of rows) {
      const st = classifySyncItem(r);
      if (st === 'pending') pending++;
      else if (st === 'retryable_error') retryableError++;
      else if (st === 'permanent_error') permanentError++;
      else if (st === 'conflict') conflict++;
      else if (st === 'owner_unresolved') ownerUnresolved++;
    }

    return {
      pending,
      retryableError,
      permanentError,
      conflict,
      ownerUnresolved,
      total: rows.length,
    };
  },

  /**
   * Get single authoritative canonical sync state computed directly from SQLite outbox.
   */
  async getCanonicalSyncState(userId?: string): Promise<CanonicalSyncState> {
    const db = await getDatabase();
    let query = `SELECT id, entity_type, last_error, attempts FROM sync_queue`;
    const params: any[] = [];

    if (userId) {
      query += ` WHERE (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const rows = await db.getAllAsync<{ id: number; entity_type: string; last_error: string | null; attempts: number }>(
      query,
      ...params
    );

    let pendingUploadCount = 0;
    let failedCount = 0;
    let retryingCount = 0;
    let conflictCount = 0;
    const categories: { [entityType: string]: number } = {};

    for (const r of rows) {
      const st = classifySyncItem(r);
      const entity = r.entity_type || 'record';
      if (st === 'pending') {
        pendingUploadCount++;
        categories[entity] = (categories[entity] || 0) + 1;
      } else if (st === 'retryable_error') {
        retryingCount++;
        categories[entity] = (categories[entity] || 0) + 1;
      } else if (st === 'permanent_error') {
        failedCount++;
        categories[entity] = (categories[entity] || 0) + 1;
      } else if (st === 'conflict') {
        conflictCount++;
        categories[entity] = (categories[entity] || 0) + 1;
      }
    }

    const totalWaitingCount = pendingUploadCount + retryingCount + failedCount + conflictCount;
    const hasUnsyncedChanges = totalWaitingCount > 0;

    return {
      pendingUploadCount,
      failedCount,
      retryingCount,
      conflictCount,
      totalWaitingCount,
      hasUnsyncedChanges,
      categories,
    };
  },

  /**
   * Reset attempt counters on all pending/failed items for user-initiated manual sync.
   */
  async resetAllAttempts(userId?: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    let query = `UPDATE sync_queue
       SET attempts = 0,
           last_error = CASE WHEN last_error LIKE 'CONFLICT:%' OR last_error LIKE 'OWNER_UNRESOLVED:%' THEN last_error ELSE NULL END,
           status = 'pending',
           updated_at = ?
       WHERE (last_error IS NULL OR (last_error NOT LIKE 'CONFLICT:%' AND last_error NOT LIKE 'OWNER_UNRESOLVED:%'))`;
    const params: any[] = [now];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    await db.runAsync(query, ...params);
    notifyQueueChanged().catch(() => {});
  },

  /**
   * Clear all queue items (used during testing or user reset).
   */
  async clearQueue(userId?: string): Promise<void> {
    const db = await getDatabase();
    if (userId) {
      await db.runAsync('DELETE FROM sync_queue WHERE user_id = ?;', userId);
    } else {
      await db.runAsync('DELETE FROM sync_queue;');
    }
    notifyQueueChanged().catch(() => {});
  },
};

