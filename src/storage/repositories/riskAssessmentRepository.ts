/**
 * Repository for AI/Triage Risk Assessments.
 * Aligned with Architecture.md §4, §9 and Rules.md §AI Rules.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { RiskAssessment, RiskTier } from '../../types/domain';

interface RiskAssessmentRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  tier: RiskTier;
  triggered_rules: string;
  explanation: string;
  created_at: string;
  synced_at: string | null;
}

function mapRowToRiskAssessment(row: RiskAssessmentRow): RiskAssessment {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    tier: row.tier,
    triggeredRules: JSON.parse(row.triggered_rules) as string[],
    explanation: row.explanation,
    createdAt: row.created_at,
  };
}

export const riskAssessmentRepository = {
  /**
   * Persist a new triage risk assessment record locally and enqueue for sync.
   */
  async create(data: {
    id?: string;
    encounterId: string;
    patientId: string;
    tier: RiskTier;
    triggeredRules: string[];
    explanation: string;
  }): Promise<RiskAssessment> {
    const id = data.id || `risk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const rulesJson = JSON.stringify(data.triggeredRules);

    const record: RiskAssessment = {
      id,
      encounterId: data.encounterId,
      patientId: data.patientId,
      tier: data.tier,
      triggeredRules: data.triggeredRules,
      explanation: data.explanation,
      createdAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO risk_assessments (id, encounter_id, patient_id, tier, triggered_rules, explanation, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        id,
        data.encounterId,
        data.patientId,
        data.tier,
        rulesJson,
        data.explanation,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'risk_assessments',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            encounter_id: data.encounterId,
            patient_id: data.patientId,
            tier: data.tier,
            triggered_rules: data.triggeredRules,
            explanation: data.explanation,
            created_at: now,
          },
        },
        db
      );
    });

    return record;
  },

  /**
   * Retrieve risk assessment by encounter ID.
   */
  async getByEncounterId(encounterId: string): Promise<RiskAssessment | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<RiskAssessmentRow>(
      `SELECT * FROM risk_assessments WHERE encounter_id = ?;`,
      encounterId
    );

    return row ? mapRowToRiskAssessment(row) : null;
  },

  /**
   * Retrieve all risk assessments for a specific patient.
   */
  async getByPatientId(patientId: string): Promise<RiskAssessment[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<RiskAssessmentRow>(
      `SELECT * FROM risk_assessments WHERE patient_id = ? ORDER BY created_at DESC;`,
      patientId
    );

    return rows.map(mapRowToRiskAssessment);
  },
};
