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
  recommended_action?: string | null;
  next_action_json?: string | null;
  provenance?: string | null;
  created_at: string;
  synced_at: string | null;
}

function mapRowToRiskAssessment(row: RiskAssessmentRow): RiskAssessment {
  let nextAction: any = undefined;
  if (row.next_action_json) {
    try {
      nextAction = JSON.parse(row.next_action_json);
    } catch {}
  }

  let rules: string[] = [];
  try {
    rules = JSON.parse(row.triggered_rules || '[]');
  } catch {}

  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    tier: row.tier,
    triggeredRules: rules,
    explanation: row.explanation,
    recommendedAction: row.recommended_action || undefined,
    nextAction,
    provenance: (row.provenance as any) || 'rule_engine',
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
    recommendedAction?: string;
    nextAction?: any;
  }): Promise<RiskAssessment> {
    const id = data.id || `risk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const rulesJson = JSON.stringify(data.triggeredRules);
    const nextActionJson = data.nextAction ? JSON.stringify(data.nextAction) : null;

    const record: RiskAssessment = {
      id,
      encounterId: data.encounterId,
      patientId: data.patientId,
      tier: data.tier,
      triggeredRules: data.triggeredRules,
      explanation: data.explanation,
      recommendedAction: data.recommendedAction,
      nextAction: data.nextAction,
      createdAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO risk_assessments (id, encounter_id, patient_id, tier, triggered_rules, explanation, recommended_action, next_action_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        id,
        data.encounterId,
        data.patientId,
        data.tier,
        rulesJson,
        data.explanation,
        data.recommendedAction ?? null,
        nextActionJson,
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
            recommended_action: data.recommendedAction ?? null,
            next_action_json: nextActionJson,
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
