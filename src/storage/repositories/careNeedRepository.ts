/**
 * Local-First Repository for Structured Care Needs.
 * Bridges clinical risk evaluation (Triage/Encounter) to deterministic Facility Matching.
 * Aligned with Architecture.md §4, §10, and PRD.md Capacity-Aware Referral Specs.
 */

import { getDatabase } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { CareNeed, CareLevel, BedType } from '../../types/domain';
import { logger } from '../../core/logger';

interface CareNeedRow {
  id: string;
  patient_id: string;
  encounter_id: string | null;
  referral_id: string | null;
  urgency: 'routine' | 'urgent' | 'emergency';
  care_level: CareLevel;
  required_service: string;
  required_specialty: string;
  inpatient_required: number;
  required_bed_type: BedType;
  oxygen_required: number;
  ventilator_required: number;
  dialysis_required: number;
  emergency_required: number;
  diagnostic_requirements: string;
  notes: string | null;
  created_by: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapRowToCareNeed(row: CareNeedRow): CareNeed {
  let diagnosticReqs: string[] = [];
  try {
    diagnosticReqs = JSON.parse(row.diagnostic_requirements || '[]');
  } catch {
    diagnosticReqs = [];
  }

  return {
    id: row.id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    referralId: row.referral_id,
    urgency: row.urgency,
    careLevel: row.care_level,
    requiredService: row.required_service,
    requiredSpecialty: row.required_specialty,
    inpatientRequired: row.inpatient_required === 1,
    requiredBedType: row.required_bed_type,
    oxygenRequired: row.oxygen_required === 1,
    ventilatorRequired: row.ventilator_required === 1,
    dialysisRequired: row.dialysis_required === 1,
    emergencyRequired: row.emergency_required === 1,
    diagnosticRequirements: diagnosticReqs,
    notes: row.notes,
    createdBy: row.created_by,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const careNeedRepository = {
  /**
   * Create and persist a new Care Need in SQLite and enqueue for sync.
   */
  async createCareNeed(params: {
    id?: string;
    patientId: string;
    encounterId?: string | null;
    referralId?: string | null;
    urgency: 'routine' | 'urgent' | 'emergency';
    careLevel?: CareLevel;
    requiredService: string;
    requiredSpecialty: string;
    inpatientRequired?: boolean;
    requiredBedType?: BedType;
    oxygenRequired?: boolean;
    ventilatorRequired?: boolean;
    dialysisRequired?: boolean;
    emergencyRequired?: boolean;
    diagnosticRequirements?: string[];
    notes?: string | null;
    createdBy: string;
  }): Promise<CareNeed> {
    const db = await getDatabase();

    // Idempotency: same encounter + same care-need service -> return existing logical care need
    if (params.encounterId) {
      const existing = await db.getFirstAsync<CareNeedRow>(
        `SELECT * FROM care_needs WHERE encounter_id = ? AND required_service = ? LIMIT 1;`,
        params.encounterId,
        params.requiredService
      );
      if (existing) {
        logger.info('careNeedRepository', `Idempotent return: Care Need ${existing.id} already exists for encounter ${params.encounterId}`);
        return mapRowToCareNeed(existing);
      }
    }

    const id = params.id || `cn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const careLevel = params.careLevel || (params.urgency === 'emergency' ? 'TERTIARY' : 'SECONDARY');
    const requiredBedType = params.requiredBedType || (params.inpatientRequired ? 'GENERAL_BED' : 'NONE');
    const diagReqs = JSON.stringify(params.diagnosticRequirements || []);

    await db.runAsync(
      `INSERT INTO care_needs (
        id, patient_id, encounter_id, referral_id, urgency, care_level,
        required_service, required_specialty, inpatient_required, required_bed_type,
        oxygen_required, ventilator_required, dialysis_required, emergency_required,
        diagnostic_requirements, notes, created_by, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
      id,
      params.patientId,
      params.encounterId || null,
      params.referralId || null,
      params.urgency,
      careLevel,
      params.requiredService,
      params.requiredSpecialty,
      params.inpatientRequired ? 1 : 0,
      requiredBedType,
      params.oxygenRequired ? 1 : 0,
      params.ventilatorRequired ? 1 : 0,
      params.dialysisRequired ? 1 : 0,
      params.emergencyRequired ? 1 : 0,
      diagReqs,
      params.notes || null,
      params.createdBy,
      now,
      now
    );

    const record: CareNeed = {
      id,
      patientId: params.patientId,
      encounterId: params.encounterId || null,
      referralId: params.referralId || null,
      urgency: params.urgency,
      careLevel,
      requiredService: params.requiredService,
      requiredSpecialty: params.requiredSpecialty,
      inpatientRequired: !!params.inpatientRequired,
      requiredBedType,
      oxygenRequired: !!params.oxygenRequired,
      ventilatorRequired: !!params.ventilatorRequired,
      dialysisRequired: !!params.dialysisRequired,
      emergencyRequired: !!params.emergencyRequired,
      diagnosticRequirements: params.diagnosticRequirements || [],
      notes: params.notes || null,
      createdBy: params.createdBy,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    await syncQueueRepository.enqueue({
      entityType: 'care_needs',
      entityId: id,
      operation: 'insert',
      payload: {
        id,
        patient_id: params.patientId,
        encounter_id: params.encounterId || null,
        referral_id: params.referralId || null,
        urgency: params.urgency,
        care_level: careLevel,
        required_service: params.requiredService,
        required_specialty: params.requiredSpecialty,
        inpatient_required: params.inpatientRequired ? 1 : 0,
        required_bed_type: requiredBedType,
        oxygen_required: params.oxygenRequired ? 1 : 0,
        ventilator_required: params.ventilatorRequired ? 1 : 0,
        dialysis_required: params.dialysisRequired ? 1 : 0,
        emergency_required: params.emergencyRequired ? 1 : 0,
        diagnostic_requirements: diagReqs,
        notes: params.notes || null,
        created_by: params.createdBy,
        version: 1,
        created_at: now,
        updated_at: now,
      },
    });

    logger.info('careNeedRepository', `Created Care Need ${id} for patient ${params.patientId}`);
    return record;
  },

  /**
   * Retrieve Care Need by unique ID.
   */
  async getCareNeedById(id: string): Promise<CareNeed | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<CareNeedRow>(
      `SELECT * FROM care_needs WHERE id = ?;`,
      id
    );
    return row ? mapRowToCareNeed(row) : null;
  },

  /**
   * Retrieve Care Need linked to a specific encounter ID.
   */
  async getByEncounterId(encounterId: string): Promise<CareNeed | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<CareNeedRow>(
      `SELECT * FROM care_needs WHERE encounter_id = ? LIMIT 1;`,
      encounterId
    );
    return row ? mapRowToCareNeed(row) : null;
  },

  /**
   * Get all Care Needs for a specific patient.
   */
  async getPatientCareNeeds(patientId: string): Promise<CareNeed[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<CareNeedRow>(
      `SELECT * FROM care_needs WHERE patient_id = ? ORDER BY created_at DESC;`,
      patientId
    );
    return rows.map(mapRowToCareNeed);
  },

  /**
   * Link an existing Care Need to a newly created or routed referral.
   */
  async linkReferral(careNeedId: string, referralId: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE care_needs SET referral_id = ?, updated_at = ? WHERE id = ?;`,
      referralId,
      now,
      careNeedId
    );
  },

  /**
   * Inbound cloud sync hydration.
   */
  async applyRemoteUpdate(remoteRow: any): Promise<void> {
    if (!remoteRow || !remoteRow.id || !remoteRow.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    const diagReqs = typeof remoteRow.diagnostic_requirements === 'string'
      ? remoteRow.diagnostic_requirements
      : JSON.stringify(remoteRow.diagnostic_requirements || []);

    await db.runAsync(
      `INSERT INTO care_needs (
        id, patient_id, encounter_id, referral_id, urgency, care_level,
        required_service, required_specialty, inpatient_required, required_bed_type,
        oxygen_required, ventilator_required, dialysis_required, emergency_required,
        diagnostic_requirements, notes, created_by, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        encounter_id = excluded.encounter_id,
        referral_id = excluded.referral_id,
        urgency = excluded.urgency,
        care_level = excluded.care_level,
        required_service = excluded.required_service,
        required_specialty = excluded.required_specialty,
        inpatient_required = excluded.inpatient_required,
        required_bed_type = excluded.required_bed_type,
        oxygen_required = excluded.oxygen_required,
        ventilator_required = excluded.ventilator_required,
        dialysis_required = excluded.dialysis_required,
        emergency_required = excluded.emergency_required,
        diagnostic_requirements = excluded.diagnostic_requirements,
        notes = excluded.notes,
        version = excluded.version,
        updated_at = excluded.updated_at;`,
      remoteRow.id,
      remoteRow.patient_id,
      remoteRow.encounter_id || null,
      remoteRow.referral_id || null,
      remoteRow.urgency || 'routine',
      remoteRow.care_level || 'SECONDARY',
      remoteRow.required_service || 'GENERAL_INPATIENT',
      remoteRow.required_specialty || 'MEDICINE',
      remoteRow.inpatient_required ? 1 : 0,
      remoteRow.required_bed_type || 'NONE',
      remoteRow.oxygen_required ? 1 : 0,
      remoteRow.ventilator_required ? 1 : 0,
      remoteRow.dialysis_required ? 1 : 0,
      remoteRow.emergency_required ? 1 : 0,
      diagReqs,
      remoteRow.notes || null,
      remoteRow.created_by || 'system',
      remoteRow.version || 1,
      remoteRow.created_at || now,
      remoteRow.updated_at || now
    );
  },
};
