/**
 * Repository for Offline ASHA Patient Visit Drafts.
 * Enables interruption recovery: field workers can leave mid-visit or lose battery,
 * and resume their exact entered vitals, symptoms, and observations without losing progress.
 *
 * Identity Guarantee:
 * Strictly enforces ONE active draft per (patient_id, asha_id).
 * Drafts remain 100% local on device and are NEVER enqueued for remote sync as completed encounters.
 * Aligned with Architecture.md §4, §12, and ASHA Field UX Standards.
 */

import { getDatabase } from '../database';
import { logger } from '../../core/logger';

export interface VisitDraftData {
  systolicBp?: string;
  diastolicBp?: string;
  heartRate?: string;
  spO2?: string;
  temperature?: string;
  tempUnit?: 'F' | 'C';
  bloodGlucose?: string;
  selectedSymptoms: string[];
  customSymptom?: string;
  symptomDuration?: string;
  additionalNotes?: string;
  severity?: 'mild' | 'moderate' | 'severe';
  noSymptomsReported?: boolean;
  checkingReason?: string;
  accessBarriers?: string[];
  lastSavedAt: string;
}

export interface VisitDraftRecord {
  id: string;
  patientId: string;
  ashaId: string;
  draft: VisitDraftData;
  createdAt: string;
  updatedAt: string;
}

interface DraftRow {
  id: string;
  patient_id: string;
  asha_id: string;
  draft_json: string;
  created_at: string;
  updated_at: string;
}

export const visitDraftRepository = {
  /**
   * Ensure visit_drafts table exists in SQLite with composite uniqueness.
   */
  async init(): Promise<void> {
    const db = await getDatabase();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS visit_drafts (
        id TEXT PRIMARY KEY,
        patient_id TEXT NOT NULL,
        asha_id TEXT NOT NULL,
        draft_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(patient_id, asha_id)
      );
      CREATE INDEX IF NOT EXISTS idx_visit_drafts_asha ON visit_drafts(asha_id);
    `);
  },

  /**
   * Save or update an in-progress visit draft.
   * Atomically upserts with UNIQUE(patient_id, asha_id).
   */
  async saveDraft(patientId: string, ashaId: string, data: Omit<VisitDraftData, 'lastSavedAt'>): Promise<void> {
    await this.init();
    const db = await getDatabase();
    const now = new Date().toISOString();
    const draftId = `vdraft_${patientId}_${ashaId}`;
    const fullData: VisitDraftData = {
      ...data,
      lastSavedAt: now,
    };
    const draftJson = JSON.stringify(fullData);

    await db.runAsync(
      `INSERT INTO visit_drafts (id, patient_id, asha_id, draft_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(patient_id, asha_id) DO UPDATE SET
         draft_json = excluded.draft_json,
         updated_at = excluded.updated_at;`,
      draftId,
      patientId,
      ashaId,
      draftJson,
      now,
      now
    );

    logger.info('visitDraftRepository', `Draft saved for patient ${patientId} by ASHA ${ashaId}`);
  },

  /**
   * Retrieve active draft for a specific patient and ASHA worker.
   */
  async getDraft(patientId: string, ashaId: string): Promise<VisitDraftRecord | null> {
    await this.init();
    const db = await getDatabase();
    const row = await db.getFirstAsync<DraftRow>(
      `SELECT * FROM visit_drafts WHERE patient_id = ? AND asha_id = ?;`,
      patientId,
      ashaId
    );
    if (!row) return null;

    try {
      return {
        id: row.id,
        patientId: row.patient_id,
        ashaId: row.asha_id,
        draft: JSON.parse(row.draft_json) as VisitDraftData,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch {
      return null;
    }
  },

  /**
   * Retrieve the most recently updated draft for an ASHA worker across all patients.
   * Used for "Resume Last Task" on the Patient Registry screen.
   */
  async getLatestDraftForAsha(ashaId: string): Promise<VisitDraftRecord | null> {
    await this.init();
    const db = await getDatabase();
    const row = await db.getFirstAsync<DraftRow>(
      `SELECT * FROM visit_drafts WHERE asha_id = ? ORDER BY updated_at DESC LIMIT 1;`,
      ashaId
    );
    if (!row) return null;

    try {
      return {
        id: row.id,
        patientId: row.patient_id,
        ashaId: row.asha_id,
        draft: JSON.parse(row.draft_json) as VisitDraftData,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch {
      return null;
    }
  },

  /**
   * Discard/delete draft on successful encounter persistence or explicit discard.
   */
  async deleteDraft(patientId: string, ashaId: string): Promise<void> {
    await this.init();
    const db = await getDatabase();
    await db.runAsync(
      `DELETE FROM visit_drafts WHERE patient_id = ? AND asha_id = ?;`,
      patientId,
      ashaId
    );
    logger.info('visitDraftRepository', `Draft cleared for patient ${patientId} by ASHA ${ashaId}`);
  },
};
