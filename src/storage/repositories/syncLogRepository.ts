/**
 * Repository for sync audit log records.
 * Aligned with Architecture.md §4 and Decisions.md §Local Storage.
 */

import { getDatabase } from '../database';
import { SyncLogEntry } from '../../types/domain';

export const syncLogRepository = {
  /**
   * Record a sync operation audit entry.
   */
  async log(entry: {
    deviceId?: string;
    entity: string;
    entityId: string;
    operation: 'insert' | 'update' | 'delete';
    status: 'success' | 'failed' | 'conflict';
  }): Promise<void> {
    const db = await getDatabase();
    const id = `synclog_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO sync_log (id, device_id, entity, entity_id, operation, synced_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?);`,
      id,
      entry.deviceId ?? 'device_local',
      entry.entity,
      entry.entityId,
      entry.operation,
      now,
      entry.status
    );
  },

  /**
   * Retrieve recent sync log entries.
   */
  async getRecent(limit = 20): Promise<SyncLogEntry[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      device_id: string;
      entity: string;
      entity_id: string;
      operation: 'insert' | 'update' | 'delete';
      synced_at: string;
      status: 'success' | 'failed' | 'conflict';
    }>('SELECT * FROM sync_log ORDER BY synced_at DESC LIMIT ?;', limit);

    return rows.map((r) => ({
      id: r.id,
      deviceId: r.device_id,
      entity: r.entity,
      entityId: r.entity_id,
      operation: r.operation,
      syncedAt: r.synced_at,
      status: r.status,
    }));
  },
};
