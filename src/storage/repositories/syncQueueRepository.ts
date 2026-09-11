/**
 * Repository for managing the local offline sync queue with distinct error & conflict states,
 * jittered exponential backoff, persistent watermarks, and immutable reconciliation audits.
 * Aligned with Architecture.md §7, §8, Decisions.md, and Implementation Plan.
 */

import { getDatabase } from '../database';
import { useSessionStore } from '../../core/sessionStore';

export type SyncErrorCategory =
  | 'NETWORK_TIMEOUT'
  | 'SERVER_TRANSIENT'
  | 'RATE_LIMIT'
  | 'AUTH_SECURITY'
  | 'VALIDATION'
  | 'DATA_INTEGRITY'
  | 'IDEMPOTENCY_DUPLICATE'
  | 'SCHEMA_DEPLOYMENT'
  | 'INSUFFICIENT_STOCK'
  | 'UNKNOWN';

export type SyncItemStatus =
  | 'pending'
  | 'syncing'
  | 'synced'
  | 'retryable_error'
  | 'retry_exhausted'
  | 'permanent_error'
  | 'security_review'
  | 'data_integrity_review'
  | 'deployment_review'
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

export interface StructuredErrorInfo {
  category: SyncErrorCategory;
  code?: string | null;
  httpStatus?: number | null;
  postgresCode?: string | null;
  message: string;
  detail?: string | null;
  hint?: string | null;
  attempts?: number;
  nextRetryAt?: string | null;
}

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
  next_retry_at?: string | null;
  error_category?: string | null;
  error_code?: string | null;
  http_status?: number | null;
  postgres_code?: string | null;
  error_details?: string | null;
  last_error_json?: string | null;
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
  nextRetryAt?: string | null;
  errorCategory?: SyncErrorCategory | null;
  errorCode?: string | null;
  httpStatus?: number | null;
  postgresCode?: string | null;
  errorDetails?: string | null;
  status: SyncItemStatus;
  createdAt: string;
  updatedAt: string;
}

export interface QueueSummary {
  pending: number;
  retryWaiting: number;
  retryEligible: number;
  retryExhausted: number;
  permanentError: number;
  securityReview: number;
  dataIntegrityReview: number;
  conflict: number;
  ownerUnresolved: number;
  total: number;
}

export interface CanonicalSyncState {
  pendingCount: number; // Brand-new pending mutations (attempts === 0)
  pendingUploadCount: number; // Ready to push (pending + retryEligible)
  retryWaitingCount: number; // In active backoff delay
  retryEligibleCount: number; // Backoff elapsed, ready to retry
  failedCount: number; // Permanent failures + security + integrity + retry_exhausted
  retryingCount: number; // Total retryable items (waiting + eligible)
  conflictCount: number; // Active clinical conflicts
  inFlightCount: number; // Currently pushing
  totalWaitingCount: number; // Total items requiring cloud resolution
  hasUnsyncedChanges: boolean;
  categories: { [entityType: string]: number };
}

export type CanonicalQueueCategory = 'WAITING_TO_SYNC' | 'ACTION_REQUIRED' | 'RETRYING' | 'SYNCED';

export function getCanonicalQueueCategory(status: SyncItemStatus): CanonicalQueueCategory {
  switch (status) {
    case 'pending':
      return 'WAITING_TO_SYNC';
    case 'retryable_error':
      return 'RETRYING';
    case 'permanent_error':
    case 'retry_exhausted':
    case 'conflict':
    case 'security_review':
    case 'data_integrity_review':
    case 'deployment_review':
    case 'owner_unresolved':
      return 'ACTION_REQUIRED';
    case 'reconciled':
    case 'local_only':
      return 'SYNCED';
    default:
      return 'WAITING_TO_SYNC';
  }
}

/**
 * Compute bounded exponential backoff with random jitter.
 * delay = min(MAX_BACKOFF_SECONDS, BASE_BACKOFF_SECONDS * 2^(attempts-1)) + jitter
 */
export function computeJitteredBackoff(attempts: number): { delayMs: number; nextRetryAt: string } {
  const BASE_BACKOFF_SECONDS = 5;
  const MAX_BACKOFF_SECONDS = 300; // 5 minutes max
  const safeAttempts = Math.max(1, attempts);
  const expSeconds = Math.min(MAX_BACKOFF_SECONDS, BASE_BACKOFF_SECONDS * Math.pow(2, safeAttempts - 1));
  const jitterMs = Math.floor(Math.random() * 2000); // 0-2000ms jitter
  const delayMs = expSeconds * 1000 + jitterMs;
  const nextRetryAt = new Date(Date.now() + delayMs).toISOString();
  return { delayMs, nextRetryAt };
}

/**
 * Authoritative classification of queue record status based on structured attributes.
 */
export function classifySyncItem(
  item: {
    entity_type?: string;
    entityType?: string;
    last_error?: string | null;
    lastError?: string | null;
    attempts?: number;
    error_category?: string | null;
    errorCategory?: SyncErrorCategory | null;
    postgres_code?: string | null;
    postgresCode?: string | null;
    http_status?: number | null;
    httpStatus?: number | null;
    next_retry_at?: string | null;
    nextRetryAt?: string | null;
  }
): SyncItemStatus {
  const entity = item.entity_type || item.entityType;
  if (entity && LOCAL_ONLY_ENTITIES.has(entity)) {
    return 'local_only';
  }

  const err = item.last_error ?? item.lastError;
  const category = (item.error_category ?? item.errorCategory) as SyncErrorCategory | undefined;
  const pgCode = item.postgres_code ?? item.postgresCode;
  const httpCode = item.http_status ?? item.httpStatus;
  const attempts = item.attempts ?? 0;

  if (!err && attempts === 0) {
    return 'pending';
  }

  if (err?.startsWith('CONFLICT:') || category === 'INSUFFICIENT_STOCK') {
    return 'conflict';
  }
  if (err?.startsWith('OWNER_UNRESOLVED:')) {
    return 'owner_unresolved';
  }
  if (err?.startsWith('RECONCILED:')) {
    return 'reconciled';
  }
  if (category === 'AUTH_SECURITY' || pgCode === '42501' || httpCode === 401 || httpCode === 403) {
    return 'security_review';
  }
  if (category === 'DATA_INTEGRITY' || pgCode === '23503') {
    return 'data_integrity_review';
  }
  if (category === 'SCHEMA_DEPLOYMENT' || pgCode === '42P01' || err?.includes('PGRST205')) {
    return 'deployment_review';
  }
  if (err?.startsWith('PERMANENT:') || category === 'VALIDATION' || pgCode === '22P02') {
    return 'permanent_error';
  }

  // If underlying error is retryable but retry budget is exhausted:
  if (attempts >= 5) {
    return 'retry_exhausted';
  }

  return 'retryable_error';
}

type QueueListener = (summary: QueueSummary) => void;
const queueListeners = new Set<QueueListener>();

async function notifyQueueChanged(): Promise<void> {
  try {
    const currentUserId = useSessionStore.getState().userId ?? undefined;
    const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
    useSessionStore.getState().setPendingSyncCount(canonical.pendingUploadCount);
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

/**
 * Persistent Watermarks Repository (backed by sync_metadata SQLite table).
 */
export const syncMetadataRepository = {
  async getWatermark(key: string): Promise<string | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_metadata WHERE key = ?;', key);
    return row?.value || null;
  },

  async setWatermark(key: string, value: string, txDb?: any): Promise<void> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO sync_metadata (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`,
      key,
      value,
      now
    );
  },

  async clearAllWatermarks(): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM sync_metadata;');
  },
};

/**
 * Sync Reconciliation Audit Repository (backed by sync_reconciliation_audit table).
 */
export const syncReconciliationAuditRepository = {
  async recordReconciliation(
    queueItemId: number,
    entityType: string,
    entityId: string,
    payload: Record<string, unknown>,
    status: 'RECONCILED_ALREADY_APPLIED' | 'RECONCILED_OBSOLETE' | 'REVIEW_REQUIRED' | 'PERMANENT_ERROR',
    reason: string,
    serverRefId?: string | null,
    txDb?: any
  ): Promise<void> {
    const db = txDb || (await getDatabase());
    const id = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const payloadHash = JSON.stringify(payload);
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO sync_reconciliation_audit (id, queue_item_id, entity_type, entity_id, payload_hash, reconciliation_status, reason, server_ref_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      id,
      queueItemId,
      entityType,
      entityId,
      payloadHash,
      status,
      reason,
      serverRefId || null,
      now
    );
  },
};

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
      `INSERT INTO sync_queue (user_id, device_id, entity_type, entity_id, operation, payload, attempts, last_error, next_retry_at, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, 'pending', ?, ?);`,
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
   * Fetch eligible items ready for push on 5-second tick:
   * - Brand new pending items (`attempts = 0` and `last_error IS NULL`)
   * - Retryable items where `next_retry_at <= now` and `attempts < 5`
   * Quarantines permanent failures, security reviews, conflicts, and backoff-waiting items.
   */
  async getEligibleItems(limit = 50, userId?: string): Promise<SyncQueueItem[]> {
    const db = await getDatabase();
    const nowIso = new Date().toISOString();

    let query = `SELECT * FROM sync_queue
       WHERE (
         (attempts = 0 AND last_error IS NULL)
         OR (
           attempts < 5
           AND last_error NOT LIKE 'CONFLICT:%'
           AND last_error NOT LIKE 'PERMANENT:%'
           AND last_error NOT LIKE 'OWNER_UNRESOLVED:%'
           AND last_error NOT LIKE 'RECONCILED:%'
           AND (error_category IS NULL OR error_category IN ('NETWORK_TIMEOUT', 'SERVER_TRANSIENT', 'RATE_LIMIT', 'UNKNOWN'))
           AND (postgres_code IS NULL OR postgres_code NOT IN ('42501', '23503', '42P01'))
           AND (next_retry_at IS NULL OR next_retry_at <= ?)
         )
       )`;
    const params: any[] = [nowIso];

    if (userId) {
      query += ` AND (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    } else {
      query += ` AND user_id IS NULL`;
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
        nextRetryAt: r.next_retry_at,
        errorCategory: (r.error_category as SyncErrorCategory) || null,
        errorCode: r.error_code,
        httpStatus: r.http_status,
        postgresCode: r.postgres_code,
        errorDetails: r.error_details,
        status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  },

  /**
   * Legacy alias: getPendingItems fetches eligible items.
   */
  async getPendingItems(limit = 50, userId?: string): Promise<SyncQueueItem[]> {
    return this.getEligibleItems(limit, userId);
  },

  /**
   * Fetch all queue items (including pending, failed, conflict, and owner-unresolved) for diagnostics.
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
        nextRetryAt: r.next_retry_at,
        errorCategory: (r.error_category as SyncErrorCategory) || null,
        errorCode: r.error_code,
        httpStatus: r.http_status,
        postgresCode: r.postgres_code,
        errorDetails: r.error_details,
        status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
  },

  /**
   * Record a structured retryable error and assign jittered exponential backoff next_retry_at.
   */
  async markRetryableError(id: number, errorInfo: StructuredErrorInfo): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const current = await db.getFirstAsync<{ attempts: number }>(
      'SELECT attempts FROM sync_queue WHERE id = ?;',
      id
    );
    const newAttempts = (current?.attempts ?? 0) + 1;
    const { nextRetryAt } = computeJitteredBackoff(newAttempts);

    await db.runAsync(
      `UPDATE sync_queue
       SET attempts = ?,
           last_error = ?,
           last_attempt_at = ?,
           next_retry_at = ?,
           error_category = ?,
           error_code = ?,
           http_status = ?,
           postgres_code = ?,
           error_details = ?,
           status = 'retryable_error',
           updated_at = ?
       WHERE id = ?;`,
      newAttempts,
      errorInfo.message.substring(0, 500),
      now,
      nextRetryAt,
      errorInfo.category,
      errorInfo.code || null,
      errorInfo.httpStatus || null,
      errorInfo.postgresCode || null,
      errorInfo.detail ? JSON.stringify(errorInfo.detail).substring(0, 1000) : null,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Backward-compatible markFailed wrapper routing to structured retryable error.
   */
  async markFailed(id: number, error: string): Promise<void> {
    await this.markRetryableError(id, {
      category: 'NETWORK_TIMEOUT',
      message: error,
    });
  },

  /**
   * Record retry exhaustion when retry budget (attempts >= 5) has been reached.
   */
  async markRetryExhausted(id: number, errorInfo: StructuredErrorInfo): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE sync_queue
       SET last_error = ?,
           last_attempt_at = ?,
           next_retry_at = NULL,
           error_category = ?,
           error_code = ?,
           http_status = ?,
           postgres_code = ?,
           status = 'retry_exhausted',
           updated_at = ?
       WHERE id = ?;`,
      errorInfo.message.substring(0, 500),
      now,
      errorInfo.category,
      errorInfo.code || null,
      errorInfo.httpStatus || null,
      errorInfo.postgresCode || null,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Flag a sync item as in conflict.
   */
  async markConflict(id: number, reason: string, details?: StructuredErrorInfo): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const formattedError = `CONFLICT: ${reason}`.substring(0, 500);

    await db.runAsync(
      `UPDATE sync_queue
       SET last_error = ?,
           last_attempt_at = ?,
           next_retry_at = NULL,
           error_category = 'INSUFFICIENT_STOCK',
           error_code = ?,
           status = 'conflict',
           updated_at = ?
       WHERE id = ?;`,
      formattedError,
      now,
      details?.code || null,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Mark a sync item as permanently unrecoverable (validation / schema / data integrity error).
   */
  async markPermanentError(id: number, reason: string, details?: StructuredErrorInfo): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const formattedError = `PERMANENT: ${reason}`.substring(0, 500);

    await db.runAsync(
      `UPDATE sync_queue
       SET last_error = ?,
           last_attempt_at = ?,
           next_retry_at = NULL,
           error_category = ?,
           error_code = ?,
           http_status = ?,
           postgres_code = ?,
           error_details = ?,
           status = 'permanent_error',
           updated_at = ?
       WHERE id = ?;`,
      formattedError,
      now,
      details?.category || 'VALIDATION',
      details?.code || null,
      details?.httpStatus || null,
      details?.postgresCode || null,
      details?.detail ? JSON.stringify(details.detail).substring(0, 1000) : null,
      now,
      id
    );

    notifyQueueChanged().catch(() => {});
  },

  /**
   * Safely reconcile an obsolete/duplicate mutation by recording it in the audit table and removing from outbox.
   */
  async reconcileMutation(
    id: number,
    status: 'RECONCILED_ALREADY_APPLIED' | 'RECONCILED_OBSOLETE' | 'REVIEW_REQUIRED' | 'PERMANENT_ERROR',
    reason: string,
    serverRefId?: string | null
  ): Promise<void> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<SyncQueueRecord>('SELECT * FROM sync_queue WHERE id = ?;', id);
    if (!row) return;

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(row.payload);
    } catch {
      payload = {};
    }

    await syncReconciliationAuditRepository.recordReconciliation(
      id,
      row.entity_type,
      row.entity_id,
      payload,
      status,
      reason,
      serverRefId
    );

    if (status === 'RECONCILED_ALREADY_APPLIED' || status === 'RECONCILED_OBSOLETE') {
      await db.runAsync('DELETE FROM sync_queue WHERE id = ?;', id);
    } else {
      await db.runAsync(
        `UPDATE sync_queue SET last_error = ?, status = 'conflict', updated_at = ? WHERE id = ?;`,
        `CONFLICT: ${reason}`.substring(0, 500),
        new Date().toISOString(),
        id
      );
    }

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
   * Get brand new pending items count (attempts === 0).
   */
  async getPendingCount(userId?: string): Promise<number> {
    const canonical = await this.getCanonicalSyncState(userId);
    return canonical.pendingCount;
  },

  /**
   * Get total waiting count (all items requiring cloud resolution).
   */
  async getTotalWaitingCount(userId?: string): Promise<number> {
    const canonical = await this.getCanonicalSyncState(userId);
    return canonical.totalWaitingCount;
  },

  /**
   * Get the count of retryable error items.
   */
  async getRetryableErrorCount(userId?: string): Promise<number> {
    const canonical = await this.getCanonicalSyncState(userId);
    return canonical.retryingCount;
  },

  /**
   * Get the count of records flagged for clinical conflict review.
   */
  async getConflictCount(userId?: string): Promise<number> {
    const canonical = await this.getCanonicalSyncState(userId);
    return canonical.conflictCount;
  },

  /**
   * Get the count of records flagged as permanent/validation/security errors.
   */
  async getPermanentErrorCount(userId?: string): Promise<number> {
    const canonical = await this.getCanonicalSyncState(userId);
    return canonical.failedCount;
  },

  /**
   * Get detailed breakdown summary of the sync queue scoped by user.
   */
  async getQueueSummary(userId?: string): Promise<QueueSummary> {
    const db = await getDatabase();
    let query = `SELECT * FROM sync_queue`;
    const params: any[] = [];

    if (userId) {
      query += ` WHERE (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const rows = await db.getAllAsync<SyncQueueRecord>(query, ...params);
    const nowIso = new Date().toISOString();

    let pending = 0;
    let retryWaiting = 0;
    let retryEligible = 0;
    let retryExhausted = 0;
    let permanentError = 0;
    let securityReview = 0;
    let dataIntegrityReview = 0;
    let conflict = 0;
    let ownerUnresolved = 0;

    for (const r of rows) {
      const st = classifySyncItem(r);
      if (st === 'pending') pending++;
      else if (st === 'retryable_error') {
        if (r.next_retry_at && r.next_retry_at > nowIso) {
          retryWaiting++;
        } else {
          retryEligible++;
        }
      } else if (st === 'retry_exhausted') retryExhausted++;
      else if (st === 'permanent_error' || st === 'deployment_review') permanentError++;
      else if (st === 'security_review') securityReview++;
      else if (st === 'data_integrity_review') dataIntegrityReview++;
      else if (st === 'conflict') conflict++;
      else if (st === 'owner_unresolved') ownerUnresolved++;
    }

    return {
      pending,
      retryWaiting,
      retryEligible,
      retryExhausted,
      permanentError,
      securityReview,
      dataIntegrityReview,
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
    let query = `SELECT * FROM sync_queue`;
    const params: any[] = [];

    if (userId) {
      query += ` WHERE (user_id = ? OR user_id IS NULL)`;
      params.push(userId);
    }

    const rows = await db.getAllAsync<SyncQueueRecord>(query, ...params);
    const nowIso = new Date().toISOString();

    let pendingCount = 0;
    let retryWaitingCount = 0;
    let retryEligibleCount = 0;
    let failedCount = 0;
    let conflictCount = 0;
    let inFlightCount = 0;
    const categories: { [entityType: string]: number } = {};

    for (const r of rows) {
      const st = classifySyncItem(r);
      const entity = r.entity_type || 'record';
      categories[entity] = (categories[entity] || 0) + 1;

      if (st === 'pending') {
        pendingCount++;
      } else if (st === 'retryable_error') {
        if (r.next_retry_at && r.next_retry_at > nowIso) {
          retryWaitingCount++;
        } else {
          retryEligibleCount++;
        }
      } else if (
        st === 'permanent_error' ||
        st === 'retry_exhausted' ||
        st === 'security_review' ||
        st === 'data_integrity_review' ||
        st === 'deployment_review'
      ) {
        failedCount++;
      } else if (st === 'conflict') {
        conflictCount++;
      } else if (st === 'syncing') {
        inFlightCount++;
      }
    }

    const pendingUploadCount = pendingCount + retryEligibleCount;
    const retryingCount = retryWaitingCount + retryEligibleCount;
    const totalWaitingCount = pendingCount + retryWaitingCount + retryEligibleCount + failedCount + conflictCount;
    const hasUnsyncedChanges = totalWaitingCount > 0;

    return {
      pendingCount,
      pendingUploadCount,
      retryWaitingCount,
      retryEligibleCount,
      failedCount,
      retryingCount,
      conflictCount,
      inFlightCount,
      totalWaitingCount,
      hasUnsyncedChanges,
      categories,
    };
  },

  /**
   * Reset attempt counters, next_retry_at, and error flags on all items for user-initiated manual sync.
   */
  async resetAllAttempts(userId?: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    let query = `UPDATE sync_queue
       SET attempts = 0,
           next_retry_at = NULL,
           error_category = NULL,
           error_code = NULL,
           http_status = NULL,
           postgres_code = NULL,
           error_details = NULL,
           last_error = CASE WHEN last_error LIKE 'CONFLICT:%' OR last_error LIKE 'OWNER_UNRESOLVED:%' OR last_error LIKE 'PERMANENT:%' THEN last_error ELSE NULL END,
           status = 'pending',
           updated_at = ?
       WHERE (
         (
           status NOT IN ('permanent_error', 'conflict', 'security_review')
           AND (last_error IS NULL OR (last_error NOT LIKE 'CONFLICT:%' AND last_error NOT LIKE 'OWNER_UNRESOLVED:%' AND last_error NOT LIKE 'PERMANENT:%'))
           AND (error_category IS NULL OR error_category NOT IN ('VALIDATION', 'AUTH_SECURITY'))
         )
         OR error_category = 'SCHEMA_DEPLOYMENT'
         OR postgres_code IN ('42P01', '23503', '42703', '23514')
         OR last_error LIKE '%does not exist%'
         OR last_error LIKE '%violates check constraint%'
         OR last_error LIKE '%violates foreign key%'
         OR last_error LIKE '%Parent care episode%'
         OR last_error LIKE '%Parent diagnostic order%'
       )`;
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
