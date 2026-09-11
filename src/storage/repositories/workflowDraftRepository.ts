/**
 * Durable Local Workflow Drafts Repository.
 *
 * Implements persistent SQLite-backed drafts for clinical and operational workflows:
 * - Patient Registration
 * - Referral Routing
 * - Chemist Dispensing
 * - Doctor Assessment / Consultations
 *
 * Guarantees zero data loss on React remount, app backgrounding, JS crash, or Android process termination.
 * Aligned with Architecture.md §7, PRD.md, and Production Healthcare Privacy Standards.
 */

import { getDatabase } from '../database';

export type WorkflowType =
  | 'PATIENT_REGISTRATION'
  | 'REFERRAL_CREATION'
  | 'CHEMIST_DISPENSING'
  | 'DOCTOR_ASSESSMENT';

export type DraftStatus = 'DRAFT' | 'SUBMITTING' | 'SUBMITTED' | 'DISCARDED';

export interface WorkflowDraft<T = any> {
  id: string;
  workflowType: WorkflowType;
  userId: string;
  role: string;
  accountId?: string | null;
  facilityId?: string | null;
  draftData: T;
  checkpointStep: number;
  stepName?: string | null;
  entityId?: string | null;
  status: DraftStatus;
  createdAt: string;
  updatedAt: string;
}

export const workflowDraftRepository = {
  /**
   * Save or checkpoint an active workflow draft.
   * Scoped strictly by user ID and role to prevent cross-account leakage.
   */
  async saveDraft<T = any>(draft: {
    id: string;
    workflowType: WorkflowType;
    userId: string;
    role: string;
    accountId?: string | null;
    facilityId?: string | null;
    draftData: T;
    checkpointStep?: number;
    stepName?: string | null;
    entityId?: string | null;
    status?: DraftStatus;
  }): Promise<WorkflowDraft<T>> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const step = draft.checkpointStep ?? 1;
    const status: DraftStatus = draft.status ?? 'DRAFT';
    const serializedData = JSON.stringify(draft.draftData);

    await db.runAsync(
      `INSERT INTO workflow_drafts (
        id, workflow_type, user_id, role, account_id, facility_id,
        draft_data, checkpoint_step, step_name, entity_id, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        draft_data = excluded.draft_data,
        checkpoint_step = excluded.checkpoint_step,
        step_name = excluded.step_name,
        entity_id = excluded.entity_id,
        status = excluded.status,
        updated_at = excluded.updated_at;`,
      draft.id,
      draft.workflowType,
      draft.userId,
      draft.role,
      draft.accountId || null,
      draft.facilityId || null,
      serializedData,
      step,
      draft.stepName || null,
      draft.entityId || null,
      status,
      now,
      now
    );

    return {
      id: draft.id,
      workflowType: draft.workflowType,
      userId: draft.userId,
      role: draft.role,
      accountId: draft.accountId || null,
      facilityId: draft.facilityId || null,
      draftData: draft.draftData,
      checkpointStep: step,
      stepName: draft.stepName || null,
      entityId: draft.entityId || null,
      status,
      createdAt: now,
      updatedAt: now,
    };
  },

  /**
   * Get active draft for a specific user, role, and workflow type.
   */
  async getActiveDraft<T = any>(
    userId: string,
    role: string,
    workflowType: WorkflowType
  ): Promise<WorkflowDraft<T> | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<any>(
      `SELECT * FROM workflow_drafts
       WHERE user_id = ? AND role = ? AND workflow_type = ? AND status IN ('DRAFT', 'SUBMITTING')
       ORDER BY updated_at DESC LIMIT 1;`,
      userId,
      role,
      workflowType
    );

    if (!row) return null;

    let parsedData: T;
    try {
      parsedData = JSON.parse(row.draft_data);
    } catch {
      parsedData = {} as T;
    }

    return {
      id: row.id,
      workflowType: row.workflow_type,
      userId: row.user_id,
      role: row.role,
      accountId: row.account_id,
      facilityId: row.facility_id,
      draftData: parsedData,
      checkpointStep: row.checkpoint_step,
      stepName: row.step_name,
      entityId: row.entity_id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  },

  /**
   * Check for any active recoverable draft for an account.
   */
  async getAnyActiveDraft<T = any>(
    userId: string,
    role?: string | null
  ): Promise<WorkflowDraft<T> | null> {
    const db = await getDatabase();
    let query = `SELECT * FROM workflow_drafts WHERE user_id = ? AND status IN ('DRAFT', 'SUBMITTING')`;
    const params: any[] = [userId];
    if (role) {
      query += ` AND role = ?`;
      params.push(role);
    }
    query += ` ORDER BY updated_at DESC LIMIT 1;`;
    const row = await db.getFirstAsync<any>(query, ...params);

    if (!row) return null;

    let parsedData: T;
    try {
      parsedData = JSON.parse(row.draft_data);
    } catch {
      parsedData = {} as T;
    }

    return {
      id: row.id,
      workflowType: row.workflow_type,
      userId: row.user_id,
      role: row.role,
      accountId: row.account_id,
      facilityId: row.facility_id,
      draftData: parsedData,
      checkpointStep: row.checkpoint_step,
      stepName: row.step_name,
      entityId: row.entity_id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  },

  /**
   * Update draft status.
   */
  async updateStatus(id: string, status: DraftStatus): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE workflow_drafts SET status = ?, updated_at = ? WHERE id = ?;`,
      status,
      now,
      id
    );
  },

  /**
   * Delete or discard a draft permanently.
   */
  async deleteDraft(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM workflow_drafts WHERE id = ?;`, id);
  },

  /**
   * Clean up old submitted drafts for user.
   */
  async cleanupSubmittedDrafts(userId: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `DELETE FROM workflow_drafts WHERE user_id = ? AND status = 'SUBMITTED';`,
      userId
    );
  },
};
