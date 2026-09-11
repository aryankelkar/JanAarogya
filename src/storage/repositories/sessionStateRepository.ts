/**
 * Persistent Application Session State & Crash Recovery Repository.
 *
 * Tracks session heartbeat, route context, active draft bindings, and clean shutdown flags.
 * Allows instant detection of abnormal termination / low-memory death on next startup.
 */

import { getDatabase } from '../database';
import { logger } from '../../core/logger';

export interface AppSessionState {
  id: string;
  sessionId: string;
  userId?: string | null;
  role?: string | null;
  currentRoute?: string | null;
  workflowType?: string | null;
  activeDraftId?: string | null;
  checkpoint?: string | null;
  lastHeartbeat: string;
  cleanShutdown: boolean;
  lastErrorCategory?: string | null;
  lastErrorMessage?: string | null;
  updatedAt: string;
}

const SINGLETON_KEY = 'primary_app_session';

export const sessionStateRepository = {
  /**
   * Update heartbeat and active operational context.
   */
  async recordHeartbeat(params?: {
    sessionId?: string;
    userId?: string | null;
    role?: string | null;
    currentRoute?: string | null;
    workflowType?: string | null;
    activeDraftId?: string | null;
    checkpoint?: string | null;
  }): Promise<void> {
    try {
      const db = await getDatabase();
      const now = new Date().toISOString();
      const sessId = params?.sessionId || `sess_${Date.now()}`;
      await db.runAsync(
        `INSERT INTO app_session_state (
          id, session_id, user_id, role, current_route, workflow_type,
          active_draft_id, checkpoint, last_heartbeat, clean_shutdown, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        ON CONFLICT(id) DO UPDATE SET
          session_id = COALESCE(excluded.session_id, session_id),
          user_id = COALESCE(excluded.user_id, user_id),
          role = COALESCE(excluded.role, role),
          current_route = COALESCE(excluded.current_route, current_route),
          workflow_type = COALESCE(excluded.workflow_type, workflow_type),
          active_draft_id = COALESCE(excluded.active_draft_id, active_draft_id),
          checkpoint = COALESCE(excluded.checkpoint, checkpoint),
          last_heartbeat = excluded.last_heartbeat,
          clean_shutdown = 0,
          updated_at = excluded.updated_at;`,
        SINGLETON_KEY,
        sessId,
        params?.userId || null,
        params?.role || null,
        params?.currentRoute || null,
        params?.workflowType || null,
        params?.activeDraftId || null,
        params?.checkpoint || null,
        now,
        now
      );
    } catch (err) {
      logger.warn('SessionStateRepo', 'Failed to record session heartbeat', { error: String(err) });
    }
  },

  /**
   * Mark application session as cleanly closed when backgrounded or closed gracefully.
   */
  async setCleanShutdown(): Promise<void> {
    try {
      const db = await getDatabase();
      const now = new Date().toISOString();
      await db.runAsync(
        `UPDATE app_session_state SET
          clean_shutdown = 1,
          updated_at = ?
         WHERE id = ?;`,
        now,
        SINGLETON_KEY
      );
    } catch (err) {
      logger.warn('SessionStateRepo', 'Failed to mark clean shutdown', { error: String(err) });
    }
  },

  /**
   * Record sanitized session failure information.
   */
  async recordSessionError(categoryOrError: string | Error, messageOrStack?: string): Promise<void> {
    try {
      const db = await getDatabase();
      const now = new Date().toISOString();
      const category = categoryOrError instanceof Error ? 'REACT_CRASH' : categoryOrError;
      const message = categoryOrError instanceof Error ? categoryOrError.message : (messageOrStack || 'Unknown Error');
      const sanitized = message.substring(0, 300);
      await db.runAsync(
        `UPDATE app_session_state SET
          last_error_category = ?,
          last_error_message = ?,
          clean_shutdown = 0,
          updated_at = ?
         WHERE id = ?;`,
        category,
        sanitized,
        now,
        SINGLETON_KEY
      );
    } catch (err) {
      logger.warn('SessionStateRepo', 'Failed to record session error', { error: String(err) });
    }
  },

  /**
   * Fetch previous session state at startup.
   */
  async getLastSessionState(): Promise<AppSessionState | null> {
    try {
      const db = await getDatabase();
      const row = await db.getFirstAsync<any>(
        `SELECT * FROM app_session_state WHERE id = ?;`,
        SINGLETON_KEY
      );

      if (!row) return null;

      return {
        id: row.id,
        sessionId: row.session_id,
        userId: row.user_id,
        role: row.role,
        currentRoute: row.current_route,
        workflowType: row.workflow_type,
        activeDraftId: row.active_draft_id,
        checkpoint: row.checkpoint,
        lastHeartbeat: row.last_heartbeat,
        cleanShutdown: row.clean_shutdown === 1,
        lastErrorCategory: row.last_error_category,
        lastErrorMessage: row.last_error_message,
        updatedAt: row.updated_at,
      };
    } catch (err) {
      logger.warn('SessionStateRepo', 'Failed to fetch last session state', { error: String(err) });
      return null;
    }
  },
};
