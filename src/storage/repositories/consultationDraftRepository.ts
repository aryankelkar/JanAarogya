/**
 * Repository for Offline Consultation Drafts.
 * Preserves in-progress clinical documentation across phone calls, app restarts, and network drops.
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Workflow Standards.
 */

import { getDatabase } from '../database';
import { ConsultationDraft } from '../../types/domain';
import { logger } from '../../core/logger';

interface DraftRow {
  referral_id: string;
  patient_id: string;
  doctor_id: string;
  draft_json: string;
  updated_at: string;
}

export const consultationDraftRepository = {
  /**
   * Ensure consultation_drafts table exists in SQLite.
   */
  async ensureTable(): Promise<void> {
    const db = await getDatabase();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS consultation_drafts (
        referral_id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        doctor_id TEXT NOT NULL,
        draft_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  },

  /**
   * Save or update an in-progress consultation draft.
   */
  async saveDraft(draft: ConsultationDraft): Promise<void> {
    await this.ensureTable();
    const db = await getDatabase();
    const now = new Date().toISOString();
    const draftJson = JSON.stringify({ ...draft, lastSavedAt: now });

    await db.runAsync(
      `INSERT INTO consultation_drafts (
        referral_id, patient_id, doctor_id, draft_json, updated_at
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(referral_id) DO UPDATE SET
        patient_id = excluded.patient_id,
        doctor_id = excluded.doctor_id,
        draft_json = excluded.draft_json,
        updated_at = excluded.updated_at;`,
      draft.referralId,
      draft.patientId,
      draft.doctorId,
      draftJson,
      now
    );
    logger.info('ConsultationDraftRepository', `Draft saved for referral ${draft.referralId}`);
  },

  /**
   * Retrieve draft by referral ID.
   */
  async getDraft(referralId: string): Promise<ConsultationDraft | null> {
    await this.ensureTable();
    const db = await getDatabase();
    const row = await db.getFirstAsync<DraftRow>(
      `SELECT * FROM consultation_drafts WHERE referral_id = ?;`,
      referralId
    );

    if (!row) return null;
    try {
      return JSON.parse(row.draft_json) as ConsultationDraft;
    } catch {
      return null;
    }
  },

  /**
   * Discard/delete draft on completion or explicit discard.
   */
  async deleteDraft(referralId: string): Promise<void> {
    await this.ensureTable();
    const db = await getDatabase();
    await db.runAsync(`DELETE FROM consultation_drafts WHERE referral_id = ?;`, referralId);
    logger.info('ConsultationDraftRepository', `Draft cleared for referral ${referralId}`);
  },
};
