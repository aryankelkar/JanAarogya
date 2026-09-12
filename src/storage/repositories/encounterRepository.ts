/**
 * Repository for Encounters, Vitals, Symptoms, and Care Journey Timeline.
 * Aligned with Architecture.md §4, §7 and Rules.md §3 (Local-first writes).
 * Supports typed vitals & symptoms, facility linkage, provenance, and atomic transactions.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { patientRepository } from './patientRepository';
import { referralRepository } from './referralRepository';
import { prescriptionRepository } from './prescriptionRepository';
import { followupRepository } from './followupRepository';
import { getVitalsByPatient } from './helpers/vitalsQueryHelper';
import { materializeRemoteCareGap } from './helpers/careGapMaterializationHelper';
import { diagnosticRepository } from './diagnosticRepository';
import { dispensingRepository } from './dispensingRepository';
import { consentRepository } from './consentRepository';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../core/logger';
import {
  Encounter,
  EncounterType,
  EncounterMode,
  TeleconsultationMode,
  Vitals,
  VitalValues,
  SymptomRecord,
  ProvenanceType,
} from '../../types/domain';

export type TimelineEventType =
  | 'encounter'
  | 'vitals'
  | 'symptom'
  | 'triage'
  | 'referral'
  | 'prescription'
  | 'diagnostic'
  | 'followup'
  | 'care_gap'
  | 'consent';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  date: string;
  title: string;
  summary: string;
  details?: Record<string, unknown>;
  badge?: {
    label: string;
    variant: 'success' | 'warning' | 'error' | 'info';
  };
}

const activePatientSyncs = new Map<string, Promise<void>>();
const encounterSubscribers = new Set<() => void>();

export const encounterRepository = {
  /**
   * Subscribe to clinical encounter, vitals, symptoms, and triage mutations (local writes and inbound sync).
   */
  subscribe(callback: () => void): () => void {
    encounterSubscribers.add(callback);
    return () => encounterSubscribers.delete(callback);
  },

  notifySubscribers(): void {
    encounterSubscribers.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        logger.error('EncounterRepository', 'Subscriber callback error', { error: String(err) });
      }
    });
  },

  /**
   * Create an encounter along with optional vitals, symptoms, and advisory triage assessment atomically.
   * Enforces patient existence, non-deletion, and attributable clinical provenance.
   */
  async createEncounter(data: {
    patientId: string;
    careEpisodeId?: string;
    type: EncounterType;
    performedBy: string;
    facilityId?: string;
    actorType?: 'asha' | 'doctor' | 'patient';
    provenance?: ProvenanceType;
    mode?: EncounterMode;
    teleconsultationMode?: TeleconsultationMode;
    vitals?: VitalValues;
    repeatVitals?: VitalValues;
    symptoms?: Array<{
      description: string;
      severity: 'mild' | 'moderate' | 'severe';
      durationDays?: number;
    }>;
    triageAssessment?: {
      tier: 'low' | 'medium' | 'high' | 'emergency';
      triggeredRules: string[];
      explanation: string;
      recommendedAction?: string;
      nextAction?: any;
    };
  }): Promise<{
    encounter: Encounter;
    vitalsRecord?: Vitals;
    repeatVitalsRecord?: Vitals;
    symptomRecords: SymptomRecord[];
    riskAssessmentRecord?: any;
  }> {
    const encounterId = `enc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const actorType = data.actorType || 'asha';
    const provenance = data.provenance || (actorType === 'doctor' ? 'doctor_entered' : 'asha_entered');

    const encounter: Encounter = {
      id: encounterId,
      patientId: data.patientId,
      careEpisodeId: data.careEpisodeId,
      facilityId: data.facilityId,
      type: data.type,
      status: 'completed',
      mode: data.mode || 'in_person',
      teleconsultationMode: data.teleconsultationMode,
      performedBy: data.performedBy,
      actorType,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    let vitalsRecord: Vitals | undefined;
    let repeatVitalsRecord: Vitals | undefined;
    const symptomRecords: SymptomRecord[] = [];
    let riskAssessmentRecord: any = undefined;

    await withTransaction(async (db) => {
      // 0. Wrong-Patient Safety Guard: Verify Patient exists and is active
      const patientCheck = await db.getFirstAsync<{ id: string; is_deleted: number }>(
        `SELECT id, is_deleted FROM patients WHERE id = ?;`,
        data.patientId
      );
      if (!patientCheck || patientCheck.is_deleted === 1) {
        throw new Error(`Patient ${data.patientId} does not exist or has been deleted. Cannot record clinical encounter.`);
      }

      // 1. Insert Encounter
      await db.runAsync(
        `INSERT INTO encounters (
          id, patient_id, care_episode_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
        encounterId,
        data.patientId,
        data.careEpisodeId ?? null,
        data.facilityId ?? null,
        data.type,
        'completed',
        data.performedBy,
        actorType,
        now,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'encounters',
          entityId: encounterId,
          operation: 'insert',
          payload: {
            id: encounterId,
            patient_id: data.patientId,
            care_episode_id: data.careEpisodeId ?? null,
            facility_id: data.facilityId ?? null,
            type: data.type,
            status: 'completed',
            performed_by: data.performedBy,
            actor_type: actorType,
            created_at: now,
            updated_at: now,
          },
          userId: data.performedBy,
        },
        db
      );

      // 2. Insert Vitals if provided
      if (data.vitals && Object.keys(data.vitals).length > 0) {
        const vitalsId = `vit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const valuesJson = JSON.stringify(data.vitals);
        const v = data.vitals;

        vitalsRecord = {
          id: vitalsId,
          patientId: data.patientId,
          encounterId,
          recordedBy: data.performedBy,
          provenance,
          systolicBp: v.systolicBp,
          diastolicBp: v.diastolicBp,
          heartRate: v.heartRate,
          spO2: v.spO2,
          temperatureFahrenheit: v.temperatureFahrenheit,
          temperatureCelsius: v.temperatureCelsius,
          temperatureUnit: v.temperatureUnit,
          respiratoryRate: v.respiratoryRate,
          bloodGlucoseMgDl: v.bloodGlucoseMgDl,
          values: data.vitals,
          version: 1,
          recordedAt: now,
        };

        await db.runAsync(
          `INSERT INTO vitals (
            id, patient_id, encounter_id, recorded_by, provenance,
            systolic_bp, diastolic_bp, heart_rate, sp_o2, temperature_f, respiratory_rate, blood_glucose_mg_dl,
            values_json, version, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?);`,
          vitalsId,
          data.patientId,
          encounterId,
          data.performedBy,
          provenance,
          v.systolicBp ?? null,
          v.diastolicBp ?? null,
          v.heartRate ?? null,
          v.spO2 ?? null,
          v.temperatureFahrenheit ?? null,
          v.respiratoryRate ?? null,
          v.bloodGlucoseMgDl ?? null,
          valuesJson,
          now
        );

        await syncQueueRepository.enqueue(
          {
            entityType: 'vitals',
            entityId: vitalsId,
            operation: 'insert',
            payload: {
              id: vitalsId,
              patient_id: data.patientId,
              encounter_id: encounterId,
              recorded_by: data.performedBy,
              provenance,
              systolic_bp: v.systolicBp ?? null,
              diastolic_bp: v.diastolicBp ?? null,
              heart_rate: v.heartRate ?? null,
              sp_o2: v.spO2 ?? null,
              temperature_f: v.temperatureFahrenheit ?? null,
              respiratory_rate: v.respiratoryRate ?? null,
              blood_glucose_mg_dl: v.bloodGlucoseMgDl ?? null,
              values: data.vitals,
              version: 1,
              recorded_at: now,
            },
            userId: data.performedBy,
          },
          db
        );
      }

      // 2b. Insert Repeat Vitals if provided (Clinically important repeat measurements)
      if (data.repeatVitals && Object.keys(data.repeatVitals).length > 0) {
        const repeatVitalsId = `vit_${Date.now() + 10}_${Math.random().toString(36).substring(2, 7)}`;
        const repeatNow = new Date(Date.now() + 1000).toISOString();
        const rv = data.repeatVitals;
        const repeatValuesJson = JSON.stringify(rv);

        repeatVitalsRecord = {
          id: repeatVitalsId,
          patientId: data.patientId,
          encounterId,
          recordedBy: data.performedBy,
          provenance,
          systolicBp: rv.systolicBp,
          diastolicBp: rv.diastolicBp,
          heartRate: rv.heartRate,
          spO2: rv.spO2,
          temperatureFahrenheit: rv.temperatureFahrenheit,
          temperatureCelsius: rv.temperatureCelsius,
          temperatureUnit: rv.temperatureUnit,
          respiratoryRate: rv.respiratoryRate,
          bloodGlucoseMgDl: rv.bloodGlucoseMgDl,
          values: rv,
          version: 1,
          recordedAt: repeatNow,
        };

        await db.runAsync(
          `INSERT INTO vitals (
            id, patient_id, encounter_id, recorded_by, provenance,
            systolic_bp, diastolic_bp, heart_rate, sp_o2, temperature_f, respiratory_rate, blood_glucose_mg_dl,
            values_json, version, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?);`,
          repeatVitalsId,
          data.patientId,
          encounterId,
          data.performedBy,
          provenance,
          rv.systolicBp ?? null,
          rv.diastolicBp ?? null,
          rv.heartRate ?? null,
          rv.spO2 ?? null,
          rv.temperatureFahrenheit ?? null,
          rv.respiratoryRate ?? null,
          rv.bloodGlucoseMgDl ?? null,
          repeatValuesJson,
          repeatNow
        );

        await syncQueueRepository.enqueue(
          {
            entityType: 'vitals',
            entityId: repeatVitalsId,
            operation: 'insert',
            payload: {
              id: repeatVitalsId,
              patient_id: data.patientId,
              encounter_id: encounterId,
              recorded_by: data.performedBy,
              provenance,
              systolic_bp: rv.systolicBp ?? null,
              diastolic_bp: rv.diastolicBp ?? null,
              heart_rate: rv.heartRate ?? null,
              sp_o2: rv.spO2 ?? null,
              temperature_f: rv.temperatureFahrenheit ?? null,
              respiratory_rate: rv.respiratoryRate ?? null,
              blood_glucose_mg_dl: rv.bloodGlucoseMgDl ?? null,
              values: rv,
              version: 1,
              recorded_at: repeatNow,
            },
            userId: data.performedBy,
          },
          db
        );
      }

      // 3. Insert Symptoms if provided
      if (data.symptoms && data.symptoms.length > 0) {
        for (const s of data.symptoms) {
          const symptomId = `sym_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const symptomRecord: SymptomRecord = {
            id: symptomId,
            patientId: data.patientId,
            encounterId,
            description: s.description,
            severity: s.severity,
            durationDays: s.durationDays,
            provenance,
            recordedAt: now,
          };
          symptomRecords.push(symptomRecord);

          await db.runAsync(
            `INSERT INTO symptoms (id, patient_id, encounter_id, description, severity, duration_days, provenance, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
            symptomId,
            data.patientId,
            encounterId,
            s.description,
            s.severity,
            s.durationDays ?? null,
            provenance,
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'symptoms',
              entityId: symptomId,
              operation: 'insert',
              payload: {
                id: symptomId,
                patient_id: data.patientId,
                encounter_id: encounterId,
                description: s.description,
                severity: s.severity,
                duration_days: s.durationDays ?? null,
                provenance,
                recorded_at: now,
              },
              userId: data.performedBy,
            },
            db
          );
        }
      }

      // 4. Insert Triage Risk Assessment atomically if provided
      if (data.triageAssessment) {
        const riskId = `risk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const rulesJson = JSON.stringify(data.triageAssessment.triggeredRules || []);
        const nextActionJson = data.triageAssessment.nextAction ? JSON.stringify(data.triageAssessment.nextAction) : null;

        await db.runAsync(
          `INSERT INTO risk_assessments (id, encounter_id, patient_id, tier, triggered_rules, explanation, recommended_action, next_action_json, provenance, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'rule_engine', ?);`,
          riskId,
          encounterId,
          data.patientId,
          data.triageAssessment.tier,
          rulesJson,
          data.triageAssessment.explanation,
          data.triageAssessment.recommendedAction ?? null,
          nextActionJson,
          now
        );

        await syncQueueRepository.enqueue(
          {
            entityType: 'risk_assessments',
            entityId: riskId,
            operation: 'insert',
            payload: {
              id: riskId,
              encounter_id: encounterId,
              patient_id: data.patientId,
              tier: data.triageAssessment.tier,
              triggered_rules: data.triageAssessment.triggeredRules,
              explanation: data.triageAssessment.explanation,
              recommended_action: data.triageAssessment.recommendedAction ?? null,
              next_action_json: nextActionJson,
              created_at: now,
            },
            userId: data.performedBy,
          },
          db
        );

        riskAssessmentRecord = {
          id: riskId,
          encounterId,
          patientId: data.patientId,
          tier: data.triageAssessment.tier,
          triggeredRules: data.triageAssessment.triggeredRules,
          explanation: data.triageAssessment.explanation,
          recommendedAction: data.triageAssessment.recommendedAction,
          nextAction: data.triageAssessment.nextAction,
          createdAt: now,
        };
      }
    });

    this.notifySubscribers();

    return { encounter, vitalsRecord, repeatVitalsRecord, symptomRecords, riskAssessmentRecord };
  },

  /**
   * Retrieve all encounters for a specific patient.
   */
  async getEncountersByPatient(patientId: string): Promise<Encounter[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      patient_id: string;
      facility_id: string | null;
      type: EncounterType;
      status: any;
      performed_by: string;
      actor_type: any;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT * FROM encounters WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`,
      patientId
    );

    return rows.map((r: any) => ({
      id: r.id,
      patientId: r.patient_id,
      careEpisodeId: r.care_episode_id ?? undefined,
      facilityId: r.facility_id ?? undefined,
      type: r.type,
      status: r.status,
      performedBy: r.performed_by,
      actorType: r.actor_type || 'asha',
      chiefComplaint: r.chief_complaint ?? undefined,
      clinicalNotes: r.clinical_notes ?? undefined,
      clinicalImpression: r.clinical_impression ?? undefined,
      impressionCertainty: r.impression_certainty ?? undefined,
      treatmentPlan: r.treatment_plan ?? undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  },

  /**
   * Retrieve a single encounter by id.
   */
  async getById(id: string): Promise<Encounter | null> {
    const db = await getDatabase();
    const r = await db.getFirstAsync<any>(
      'SELECT * FROM encounters WHERE id = ? AND is_deleted = 0;',
      id
    );
    if (!r) return null;
    return {
      id: r.id,
      patientId: r.patient_id,
      careEpisodeId: r.care_episode_id ?? undefined,
      facilityId: r.facility_id ?? undefined,
      type: r.type,
      status: r.status,
      performedBy: r.performed_by,
      actorType: r.actor_type || 'asha',
      chiefComplaint: r.chief_complaint ?? undefined,
      clinicalNotes: r.clinical_notes ?? undefined,
      clinicalImpression: r.clinical_impression ?? undefined,
      impressionCertainty: r.impression_certainty ?? undefined,
      treatmentPlan: r.treatment_plan ?? undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  },

  /**
   * Retrieve vitals history for a patient.
   * Safely resolves r.sp_o2 ?? values.spO2 ?? (values as any).sp_o2 ?? (values as any).oxygenSaturation via vitalsQueryHelper.
   */
  async getVitalsByPatient(patientId: string): Promise<Vitals[]> {
    return getVitalsByPatient(patientId);
  },

  /**
   * Retrieve the latest verified vitals screening for a patient.
   */
  async getLatestVitals(patientId: string): Promise<Vitals | null> {
    const list = await this.getVitalsByPatient(patientId);
    return list && list.length > 0 ? list[0] : null;
  },

  /**
   * Retrieve symptoms for a given encounter.
   */
  async getSymptomsByEncounter(encounterId: string): Promise<SymptomRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      id: string;
      patient_id: string;
      encounter_id: string;
      description: string;
      severity: 'mild' | 'moderate' | 'severe';
      duration_days: number | null;
      provenance: ProvenanceType;
      recorded_at: string;
    }>(
      `SELECT * FROM symptoms WHERE encounter_id = ? ORDER BY recorded_at ASC;`,
      encounterId
    );

    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      encounterId: r.encounter_id,
      description: r.description,
      severity: r.severity,
      durationDays: r.duration_days ?? undefined,
      provenance: r.provenance || 'asha_entered',
      recordedAt: r.recorded_at,
    }));
  },

  /**
   * Retrieve vitals recorded during a specific encounter.
   */
  async getVitalsByEncounter(encounterId: string): Promise<Vitals[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT * FROM vitals WHERE encounter_id = ? ORDER BY recorded_at ASC;`,
      encounterId
    );
    return rows.map((r) => {
      let parsedValues: any = {};
      try {
        parsedValues = JSON.parse(r.values_json || '{}');
      } catch {}
      return {
        id: r.id,
        patientId: r.patient_id,
        encounterId: r.encounter_id,
        recordedBy: r.recorded_by,
        provenance: r.provenance || 'asha_entered',
        systolicBp: r.systolic_bp ?? parsedValues.systolicBp,
        diastolicBp: r.diastolic_bp ?? parsedValues.diastolicBp,
        heartRate: r.heart_rate ?? parsedValues.heartRate,
        spO2: r.sp_o2 ?? parsedValues.spO2,
        temperatureFahrenheit: r.temperature_f ?? parsedValues.temperatureFahrenheit,
        temperatureCelsius: parsedValues.temperatureCelsius ?? (r.temperature_f != null ? parseFloat((((r.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
        temperatureUnit: parsedValues.temperatureUnit ?? 'C',
        respiratoryRate: r.respiratory_rate ?? parsedValues.respiratoryRate,
        bloodGlucoseMgDl: r.blood_glucose_mg_dl ?? parsedValues.bloodGlucoseMgDl,
        values: {
          ...parsedValues,
          systolicBp: r.systolic_bp ?? parsedValues.systolicBp,
          diastolicBp: r.diastolic_bp ?? parsedValues.diastolicBp,
          heartRate: r.heart_rate ?? parsedValues.heartRate,
          spO2: r.sp_o2 ?? parsedValues.spO2,
          temperatureFahrenheit: r.temperature_f ?? parsedValues.temperatureFahrenheit,
          temperatureCelsius: parsedValues.temperatureCelsius ?? (r.temperature_f != null ? parseFloat((((r.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
          temperatureUnit: parsedValues.temperatureUnit ?? 'C',
          respiratoryRate: r.respiratory_rate ?? parsedValues.respiratoryRate,
          bloodGlucoseMgDl: r.blood_glucose_mg_dl ?? parsedValues.bloodGlucoseMgDl,
        },
        version: r.version,
        recordedAt: r.recorded_at,
      };
    });
  },

  /**
   * Retrieve the risk assessment recorded for a specific encounter.
   */
  async getRiskAssessmentByEncounter(encounterId: string): Promise<any | null> {
    const db = await getDatabase();
    const r = await db.getFirstAsync<any>(
      `SELECT * FROM risk_assessments WHERE encounter_id = ? ORDER BY created_at DESC;`,
      encounterId
    );
    if (!r) return null;
    let rules: string[] = [];
    try {
      rules = JSON.parse(r.triggered_rules || '[]');
    } catch {}
    let nextAction: any = undefined;
    if (r.next_action_json) {
      try {
        nextAction = JSON.parse(r.next_action_json);
      } catch {}
    }
    return {
      id: r.id,
      encounterId: r.encounter_id,
      patientId: r.patient_id,
      tier: r.tier,
      triggeredRules: rules,
      explanation: r.explanation,
      recommendedAction: r.recommended_action || undefined,
      nextAction,
      provenance: r.provenance || 'rule_engine',
      createdAt: r.created_at,
    };
  },

  /**
   * Synchronize remote clinical records (encounters, vitals, symptoms, risk assessments, referrals, prescriptions, etc.)
   * from Supabase for a patient when running on Web or a newly connected device.
   * Enforces topological dependency ordering:
   * Level 1: Patient
   * Level 2: Encounters
   * Level 3: Vitals, Symptoms, Risk Assessments
   * Level 4: Referrals, Prescriptions, Followups, Care Gaps, Diagnostic Orders, Consents
   * Level 5: Dispensing Records
   */
  async syncRemoteClinicalDataForPatient(patientId: string): Promise<void> {
    if (!patientId || !process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      return;
    }

    const existingSync = activePatientSyncs.get(patientId);
    if (existingSync) {
      return existingSync;
    }

    const syncPromise = (async () => {
      try {
        const db = await getDatabase();

        // Step 0: Ensure baseline reference datasets (facilities and medicines) are seeded in SQLite
        try {
          const facCount = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM facilities;');
          if (!facCount || facCount.count < 50) {
            const { facilityRepository } = await import('./facilityRepository');
            await facilityRepository.seedDefaultFacilities();
          }
          const { medicineRepository } = await import('./medicineRepository');
          await medicineRepository.seedBaseline();
        } catch (seedErr) {
          logger.warn('EncounterRepository', 'Non-blocking reference baseline check notice', { error: String(seedErr) });
        }

        // Step 1: Ensure parent patient exists locally in SQLite WAL
        let localPatient = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, patientId);
        if (!localPatient) {
          try {
            const { data: remotePat, error: patErr } = await supabase
              .from('patients')
              .select('*')
              .eq('id', patientId)
              .maybeSingle();

            if (remotePat && !patErr) {
              await patientRepository.applyRemoteUpdate(remotePat);
              localPatient = { id: remotePat.id };
            }
          } catch (patErr) {
            logger.warn('EncounterRepository', 'Parent patient hydration error', { patientId, error: String(patErr) });
          }

          if (!localPatient) {
            logger.warn('EncounterRepository', 'Parent patient not found remotely for clinical sync', {
              table: 'patients',
              operation: 'SELECT',
              patientId,
              requiredParent: 'patients',
              requiredParentId: patientId,
              reason: 'PARENT_NOT_HYDRATED',
              recoverable: false,
            });
            return;
          }
        }

        // Step 2: Fetch and materialize parent encounters
        try {
          const { data: encRows } = await supabase
            .from('encounters')
            .select('*')
            .eq('patient_id', patientId);

          if (encRows && encRows.length > 0) {
            for (const enc of encRows) {
              await this.applyRemoteUpdate(enc);
            }
          }
        } catch (encErr) {
          logger.warn('EncounterRepository', 'Could not sync encounters for patient', { patientId, table: 'encounters', error: String(encErr) });
        }

        // Step 3: Fetch and materialize dependent vitals
        try {
          const { data: vitalsRows } = await supabase
            .from('vitals')
            .select('*')
            .eq('patient_id', patientId);

          if (vitalsRows && vitalsRows.length > 0) {
            for (const v of vitalsRows) {
              await this.applyRemoteVitals(v);
            }
          }
        } catch (vitalsErr) {
          logger.warn('EncounterRepository', 'Could not sync vitals for patient', { patientId, table: 'vitals', error: String(vitalsErr) });
        }

        // Step 4: Fetch and materialize symptoms
        try {
          const { data: symRows } = await supabase
            .from('symptoms')
            .select('*')
            .eq('patient_id', patientId);

          if (symRows && symRows.length > 0) {
            for (const s of symRows) {
              await this.applyRemoteSymptoms(s);
            }
          }
        } catch (symErr) {
          logger.warn('EncounterRepository', 'Could not sync symptoms for patient', { patientId, table: 'symptoms', error: String(symErr) });
        }

        // Step 5: Fetch and materialize risk assessments
        try {
          const { data: riskRows } = await supabase
            .from('risk_assessments')
            .select('*')
            .eq('patient_id', patientId);

          if (riskRows && riskRows.length > 0) {
            for (const r of riskRows) {
              await this.applyRemoteRiskAssessment(r);
            }
          }
        } catch (riskErr) {
          logger.warn('EncounterRepository', 'Could not sync risk assessments for patient', { patientId, table: 'risk_assessments', error: String(riskErr) });
        }

        // Step 6: Fetch and materialize referrals
        try {
          const { data: refRows } = await supabase
            .from('referrals')
            .select('*')
            .eq('patient_id', patientId);

          if (refRows && refRows.length > 0) {
            for (const ref of refRows) {
              await referralRepository.applyRemoteUpdate(ref);
            }
          }
        } catch (refErr) {
          logger.warn('EncounterRepository', 'Could not sync referrals for patient', { patientId, table: 'referrals', error: String(refErr) });
        }

        // Step 7: Fetch and materialize prescriptions
        try {
          const { data: rxRows } = await supabase
            .from('prescriptions')
            .select('*')
            .eq('patient_id', patientId);

          if (rxRows && rxRows.length > 0) {
            for (const rx of rxRows) {
              await prescriptionRepository.applyRemoteUpdate(rx, { suppressNotify: true });
            }
          }
        } catch (rxErr) {
          logger.warn('EncounterRepository', 'Could not sync prescriptions for patient', { patientId, table: 'prescriptions', error: String(rxErr) });
        }

        // Step 8: Fetch and materialize followups
        try {
          const { data: followupRows } = await supabase
            .from('followups')
            .select('*')
            .eq('patient_id', patientId);

          if (followupRows && followupRows.length > 0) {
            for (const f of followupRows) {
              await followupRepository.applyRemoteUpdate(f, { suppressNotify: true });
            }
          }
        } catch (fupErr) {
          logger.warn('EncounterRepository', 'Could not sync followups for patient', { patientId, table: 'followups', error: String(fupErr) });
        }

        // Step 9: Fetch and materialize care gaps
        try {
          const { data: careGapRows } = await supabase
            .from('care_gaps')
            .select('*')
            .eq('patient_id', patientId);

          if (careGapRows && careGapRows.length > 0) {
            for (const cg of careGapRows) {
              await materializeRemoteCareGap(cg);
            }
          }
        } catch (cgErr) {
          logger.warn('EncounterRepository', 'Could not sync care gaps for patient', { patientId, table: 'care_gaps', error: String(cgErr) });
        }

        // Step 10: Fetch and materialize patient consents (if remote table exists)
        try {
          const { data: consentRows, error: consentErr } = await supabase
            .from('patient_consents')
            .select('*')
            .eq('patient_id', patientId);

          if (!consentErr && consentRows && consentRows.length > 0) {
            for (const c of consentRows) {
              await consentRepository.applyRemoteUpdate(c);
            }
          }
        } catch (consentErr) {
          // Non-blocking
        }

        // Step 11: Fetch and materialize diagnostic orders
        try {
          const { data: diagRows } = await supabase
            .from('diagnostic_orders')
            .select('*')
            .eq('patient_id', patientId);

          if (diagRows && diagRows.length > 0) {
            for (const d of diagRows) {
              await diagnosticRepository.applyRemoteUpdate(d);
            }
          }
        } catch (diagErr) {
          logger.warn('EncounterRepository', 'Could not sync diagnostic orders for patient', { patientId, table: 'diagnostic_orders', error: String(diagErr) });
        }

        // Step 12: Fetch and materialize dispensing records
        try {
          const { data: dispRows } = await supabase
            .from('dispensing_records')
            .select('*')
            .eq('patient_id', patientId);

          if (dispRows && dispRows.length > 0) {
            for (const dr of dispRows) {
              await dispensingRepository.applyRemoteUpdate(dr, { suppressNotify: true });
            }
          }
        } catch (dispErr) {
          logger.warn('EncounterRepository', 'Could not sync dispensing records for patient', { patientId, table: 'dispensing_records', error: String(dispErr) });
        }

        // Step 12b: Fetch and materialize clinical documents (supporting prescription attachments)
        try {
          const { data: docRows } = await supabase
            .from('clinical_documents')
            .select('*')
            .eq('patient_id', patientId);

          if (docRows && docRows.length > 0) {
            const { clinicalDocumentRepository: docRepo } = await import('./clinicalDocumentRepository');
            for (const doc of docRows) {
              await docRepo.applyRemoteUpdate(doc, { suppressNotify: true });
            }
          }
        } catch (docErr) {
          logger.warn('EncounterRepository', 'Could not sync clinical documents for patient', { patientId, table: 'clinical_documents', error: String(docErr) });
        }

        // Step 13: Emit ONE coalesced subscriber notification across repositories now that entire clinical graph is committed
        try {
          const { prescriptionRepository: rxRepo } = await import('./prescriptionRepository');
          rxRepo.notifySubscribers();
        } catch {}
        try {
          const { dispensingRepository: dispRepo } = await import('./dispensingRepository');
          dispRepo.notifySubscribers();
        } catch {}
        try {
          const { followupRepository: fupRepo } = await import('./followupRepository');
          fupRepo.notifySubscribers();
        } catch {}
        try {
          const { clinicalDocumentRepository: docRepo } = await import('./clinicalDocumentRepository');
          docRepo.notifySubscribers();
        } catch {}
        this.notifySubscribers();
      } catch (err) {
        logger.warn('EncounterRepository', 'Could not complete clinical sync cycle for patient', {
          patientId,
          operation: 'HYDRATE',
          error: String(err),
        });
      }
    })();

    activePatientSyncs.set(patientId, syncPromise);
    try {
      await syncPromise;
    } finally {
      activePatientSyncs.delete(patientId);
    }
  },

  /**
   * Aggregate chronological timeline events for a patient's Care Journey.
   * Reads canonical local SQLite WAL data without triggering redundant sub-syncs.
   */
  async getCareJourneyTimeline(patientId: string): Promise<TimelineEvent[]> {
    const db = await getDatabase();
    const events: TimelineEvent[] = [];

    // 1. Encounters (Visits & Consultations)
    const encRows = await db.getAllAsync<{
      id: string;
      type: string;
      performed_by: string;
      actor_type: string;
      created_at: string;
    }>(`SELECT * FROM encounters WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`, patientId);

    for (const enc of encRows) {
      const isDoctor = enc.actor_type?.toLowerCase() === 'doctor';
      const isAsha = enc.actor_type?.toLowerCase() === 'asha';
      
      const actorDisplay = isDoctor ? 'Medical Officer' : isAsha ? 'ASHA Worker' : (enc.actor_type ? enc.actor_type.toUpperCase() : 'Healthcare Staff');
      
      let typeLabel = 'Patient Care Encounter';
      if (enc.type === 'consultation') {
        typeLabel = isDoctor ? 'Doctor Clinical Consultation' : 'Clinical Consultation';
      } else if (enc.type === 'triage') {
        typeLabel = isAsha ? 'ASHA Clinical Screening Visit' : isDoctor ? 'Doctor Clinical Screening Visit' : 'Clinical Screening Visit';
      } else if (enc.type === 'visit') {
        typeLabel = isAsha ? 'ASHA Field Visit' : 'Healthcare Visit';
      }

      let performerSummary = `Conducted by ${actorDisplay}`;
      if (enc.performed_by && !/^[0-9a-f]{8}-[0-9a-f]{4}/i.test(enc.performed_by) && enc.performed_by.startsWith('JA-')) {
        performerSummary = `Conducted by ${actorDisplay} (${enc.performed_by})`;
      }

      events.push({
        id: enc.id,
        type: 'encounter',
        date: enc.created_at,
        title: typeLabel,
        summary: performerSummary,
        badge: { label: enc.type.toUpperCase(), variant: enc.type === 'consultation' ? 'success' : 'info' },
      });
    }

    // 2. Vitals & Screenings
    const vitalsList = await this.getVitalsByPatient(patientId);
    for (const v of vitalsList) {
      const summaryParts: string[] = [];
      if (v.values.systolicBp && v.values.diastolicBp) {
        summaryParts.push(`BP: ${v.values.systolicBp}/${v.values.diastolicBp} mmHg`);
      }
      if (v.values.heartRate) summaryParts.push(`Pulse: ${v.values.heartRate} bpm`);
      if (v.values.spO2) summaryParts.push(`SpO2: ${v.values.spO2}%`);
      if (v.values.temperatureFahrenheit) summaryParts.push(`Temp: ${v.values.temperatureFahrenheit}°F`);
      if (v.values.bloodGlucoseMgDl) summaryParts.push(`Blood Sugar: ${v.values.bloodGlucoseMgDl} mg/dL`);

      events.push({
        id: v.id,
        type: 'vitals',
        date: v.recordedAt,
        title: 'Vitals & Physiological Screening',
        summary: summaryParts.length > 0 ? summaryParts.join(' • ') : 'Vital signs captured',
        details: v.values as Record<string, unknown>,
        badge: { label: 'Recorded', variant: 'info' },
      });
    }

    // 3. Symptoms Reported
    const symptomRows = await db.getAllAsync<{
      id: string;
      description: string;
      severity: string;
      duration_days: number | null;
      recorded_at: string;
    }>(`SELECT * FROM symptoms WHERE patient_id = ? ORDER BY recorded_at DESC;`, patientId);

    for (const s of symptomRows) {
      events.push({
        id: s.id,
        type: 'symptom',
        date: s.recorded_at,
        title: `Clinical Indication: ${s.description}`,
        summary: `Severity: ${s.severity.toUpperCase()}${s.duration_days ? ` · Duration: ${s.duration_days} day(s)` : ''}`,
        badge: {
          label: s.severity.toUpperCase(),
          variant: s.severity === 'severe' ? 'error' : s.severity === 'moderate' ? 'warning' : 'info',
        },
      });
    }

    // 4. Risk Assessments (Triage)
    const riskRows = await db.getAllAsync<{
      id: string;
      tier: 'low' | 'medium' | 'high' | 'emergency';
      explanation: string;
      created_at: string;
    }>(`SELECT * FROM risk_assessments WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    for (const r of riskRows) {
      const badgeVariant =
        r.tier === 'high' || r.tier === 'emergency'
          ? 'error'
          : r.tier === 'medium'
          ? 'warning'
          : 'success';

      events.push({
        id: r.id,
        type: 'triage',
        date: r.created_at,
        title: `Clinical Triage: ${r.tier.toUpperCase()} RISK`,
        summary: r.explanation,
        badge: { label: r.tier.toUpperCase(), variant: badgeVariant },
      });
    }

    // 5. Referrals
    const referralRows = await db.getAllAsync<{
      id: string;
      from_facility: string;
      to_facility: string;
      reason: string;
      status: string;
      created_at: string;
    }>(`SELECT * FROM referrals WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;`, patientId);

    for (const ref of referralRows) {
      events.push({
        id: ref.id,
        type: 'referral',
        date: ref.created_at,
        title: `Referral to ${ref.to_facility}`,
        summary: `Reason: ${ref.reason}`,
        badge: { label: ref.status, variant: ref.status === 'Completed' ? 'success' : 'warning' },
      });
    }

    // Query supporting clinical documents for patient
    const docRows = await db.getAllAsync<{
      id: string;
      prescription_id: string | null;
      encounter_id: string;
      local_path: string;
      mime_type: string;
      file_size: number;
    }>(`SELECT id, prescription_id, encounter_id, local_path, mime_type, file_size FROM clinical_documents WHERE patient_id = ? AND is_deleted = 0;`, patientId);

    const docByRx = new Map<string, { id: string; localPath: string; mimeType: string; fileSize: number }>();
    for (const d of docRows) {
      if (d.prescription_id) {
        docByRx.set(d.prescription_id, { id: d.id, localPath: d.local_path, mimeType: d.mime_type, fileSize: d.file_size });
      }
    }

    // 6. Prescriptions
    const rxRows = await db.getAllAsync<{
      id: string;
      doctor_id: string;
      items: string;
      notes: string | null;
      created_at: string;
    }>(`SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    for (const rx of rxRows) {
      let itemCount = 0;
      try {
        const items = JSON.parse(rx.items);
        itemCount = Array.isArray(items) ? items.length : 0;
      } catch {
        itemCount = 0;
      }

      const attachedDoc = docByRx.get(rx.id);
      const fulfillment = await dispensingRepository.getPrescriptionFulfillment(rx.id).catch(() => null);

      let statusBadgeLabel = 'To Collect';
      let statusVariant: 'success' | 'info' | 'warning' | 'error' = 'warning';
      let fulfillmentSummary = ' · Awaiting pharmacy collection';

      if (fulfillment) {
        if (fulfillment.overallStatus === 'DISPENSED') {
          statusBadgeLabel = 'Dispensed';
          statusVariant = 'success';
          fulfillmentSummary = ' · All medicines dispensed at pharmacy';
        } else if (fulfillment.overallStatus === 'PARTIALLY_DISPENSED') {
          statusBadgeLabel = 'Partially Given';
          statusVariant = 'info';
          fulfillmentSummary = ' · Partially dispensed at pharmacy';
        } else {
          statusBadgeLabel = 'To Collect';
          statusVariant = 'warning';
          fulfillmentSummary = ' · Awaiting pharmacy collection';
        }
      }

      if (attachedDoc) {
        statusBadgeLabel = `${statusBadgeLabel} + Photo`;
      }

      events.push({
        id: rx.id,
        type: 'prescription',
        date: rx.created_at,
        title: 'Digital Prescription Issued',
        summary: `${itemCount} medication(s) prescribed${fulfillmentSummary}.${rx.notes ? ' Advice: ' + rx.notes : ''}${attachedDoc ? ' · 📎 Supporting document attached' : ''}`,
        details: attachedDoc
          ? { documentId: attachedDoc.id, hasDocument: true, fulfillmentStatus: fulfillment?.overallStatus || 'PENDING' }
          : { fulfillmentStatus: fulfillment?.overallStatus || 'PENDING' },
        badge: { label: statusBadgeLabel, variant: statusVariant },
      });
    }

    // 7. Diagnostic Orders & Closed-Loop Results
    const diagRows = await db.getAllAsync<{
      id: string;
      test_name: string;
      destination_facility_id: string;
      status: string;
      result_summary: string | null;
      results_json: string | null;
      doctor_notes: string | null;
      created_at: string;
      updated_at: string;
    }>(`SELECT * FROM diagnostic_orders WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    for (const d of diagRows) {
      const isReviewed = d.status === 'REVIEWED';
      const hasResults = d.status === 'RESULT_AVAILABLE' || isReviewed;
      const summaryText = hasResults
        ? `Result: ${d.result_summary || 'Findings attached'}${d.doctor_notes ? ' · Review: ' + d.doctor_notes : ''}`
        : `Routed to ${d.destination_facility_id} (${d.status})`;

      events.push({
        id: d.id,
        type: 'diagnostic',
        date: d.updated_at || d.created_at,
        title: `Diagnostic: ${d.test_name}`,
        summary: summaryText,
        badge: {
          label: d.status,
          variant: isReviewed ? 'success' : hasResults ? 'info' : 'warning',
        },
      });
    }

    // 8. Follow-up Obligations
    const followupRows = await db.getAllAsync<{
      id: string;
      due_date: string;
      status: string;
      instructions: string | null;
      created_at: string;
    }>(`SELECT * FROM followups WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    for (const f of followupRows) {
      events.push({
        id: f.id,
        type: 'followup',
        date: f.created_at,
        title: `Scheduled Follow-Up: Due ${f.due_date}`,
        summary: f.instructions || 'Post-consultation follow-up verification',
        badge: {
          label: f.status.toUpperCase(),
          variant: f.status === 'completed' ? 'success' : 'warning',
        },
      });
    }

    // 9. Care Gaps
    const careGapRows = await db.getAllAsync<{
      id: string;
      type: string;
      description: string;
      detected_at: string;
      resolved_at: string | null;
    }>(`SELECT * FROM care_gaps WHERE patient_id = ? ORDER BY detected_at DESC;`, patientId);

    for (const cg of careGapRows) {
      const isResolved = !!cg.resolved_at;
      events.push({
        id: cg.id,
        type: 'care_gap',
        date: cg.resolved_at || cg.detected_at,
        title: `Care Gap: ${cg.type}`,
        summary: `${cg.description}${isResolved ? ` (Resolved on ${new Date(cg.resolved_at!).toLocaleDateString()})` : ' (Action Required)'}`,
        badge: {
          label: isResolved ? 'RESOLVED' : 'CARE GAP',
          variant: isResolved ? 'success' : 'error',
        },
      });
    }

    // 10. ABDM Patient Consent Events
    const consentRows = await db.getAllAsync<{
      id: string;
      purpose: string;
      status: string;
      valid_to: string;
      created_at: string;
    }>(`SELECT * FROM patient_consents WHERE patient_id = ? ORDER BY created_at DESC;`, patientId);

    for (const c of consentRows) {
      events.push({
        id: c.id,
        type: 'consent',
        date: c.created_at,
        title: `ABDM Consent: ${c.purpose}`,
        summary: `Status: ${c.status} · Valid until ${new Date(c.valid_to).toLocaleDateString()}`,
        badge: {
          label: c.status,
          variant: c.status === 'GRANTED' ? 'success' : c.status === 'REVOKED' ? 'error' : 'warning',
        },
      });
    }

    // Sort all events descending by date
    return events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },

  /**
   * Apply remote inbound encounter row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    let pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase.from('patients').select('*').eq('id', remoteRecord.patient_id).maybeSingle();
        if (remotePat) {
          await patientRepository.applyRemoteUpdate(remotePat);
          pat = { id: remotePat.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent patient ${remoteRecord.patient_id}`, { error: String(err) });
      }
    }

    if (!pat) {
      logger.warn('EncounterRepository', 'Missing parent patient for encounter, skipping to preserve FK integrity', {
        table: 'encounters',
        operation: 'INSERT',
        childId: remoteRecord.id,
        patientId: remoteRecord.patient_id,
        reason: 'PARENT_NOT_HYDRATED',
      });
      return;
    }

    const derivedType = remoteRecord.type || 'consultation';
    const isDoctorType = derivedType === 'consultation' || derivedType === 'doctor_consultation';
    const derivedActorType = remoteRecord.actor_type || (isDoctorType ? 'doctor' : 'asha');

    await db.runAsync(
      `INSERT INTO encounters (
        id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        facility_id = excluded.facility_id,
        type = excluded.type,
        status = excluded.status,
        performed_by = excluded.performed_by,
        actor_type = excluded.actor_type,
        version = excluded.version,
        is_deleted = excluded.is_deleted,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      remoteRecord.facility_id || null,
      derivedType,
      remoteRecord.status || 'completed',
      remoteRecord.performed_by || 'staff_remote',
      derivedActorType,
      remoteRecord.version || 1,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now,
      now
    );

    this.notifySubscribers();
  },

  /**
   * Apply remote inbound vitals row from Supabase into local SQLite WAL.
   */
  async applyRemoteVitals(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    let pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase.from('patients').select('*').eq('id', remoteRecord.patient_id).maybeSingle();
        if (remotePat) {
          await patientRepository.applyRemoteUpdate(remotePat);
          pat = { id: remotePat.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent patient ${remoteRecord.patient_id}`, { error: String(err) });
      }
    }

    if (!pat) {
      logger.warn('EncounterRepository', 'Missing parent patient for vitals, skipping to preserve FK integrity', {
        table: 'vitals',
        operation: 'INSERT',
        childId: remoteRecord.id,
        patientId: remoteRecord.patient_id,
        reason: 'PARENT_NOT_HYDRATED',
      });
      return;
    }

    // Verify parent encounter exists in SQLite
    let encounterId = remoteRecord.encounter_id || `enc_auto_${remoteRecord.id}`;
    let enc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
    if (!enc && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteEnc } = await supabase.from('encounters').select('*').eq('id', encounterId).maybeSingle();
        if (remoteEnc) {
          await this.applyRemoteUpdate(remoteEnc);
          enc = { id: remoteEnc.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent encounter ${encounterId}`, { error: String(err) });
      }
    }

    // Fallback: materialize triage encounter if not found
    if (!enc) {
      await db.runAsync(
        `INSERT INTO encounters (
          id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, NULL, 'triage', 'completed', ?, 'asha', 1, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        encounterId,
        remoteRecord.patient_id,
        remoteRecord.recorded_by || 'asha_entered',
        remoteRecord.recorded_at || now,
        remoteRecord.recorded_at || now,
        now
      );
    }

    let valuesJson = '{}';
    let valuesObj: any = {};
    if (typeof remoteRecord.values === 'string') {
      valuesJson = remoteRecord.values;
      try { valuesObj = JSON.parse(valuesJson); } catch {}
    } else if (remoteRecord.values && typeof remoteRecord.values === 'object') {
      valuesObj = remoteRecord.values;
      valuesJson = JSON.stringify(valuesObj);
    }

    await db.runAsync(
      `INSERT INTO vitals (
        id, patient_id, encounter_id, recorded_by, provenance,
        systolic_bp, diastolic_bp, heart_rate, sp_o2, temperature_f, respiratory_rate, blood_glucose_mg_dl,
        values_json, version, recorded_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        recorded_by = excluded.recorded_by,
        provenance = excluded.provenance,
        systolic_bp = excluded.systolic_bp,
        diastolic_bp = excluded.diastolic_bp,
        heart_rate = excluded.heart_rate,
        sp_o2 = excluded.sp_o2,
        temperature_f = excluded.temperature_f,
        respiratory_rate = excluded.respiratory_rate,
        blood_glucose_mg_dl = excluded.blood_glucose_mg_dl,
        values_json = excluded.values_json,
        version = excluded.version,
        recorded_at = excluded.recorded_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      encounterId,
      remoteRecord.recorded_by || 'staff_remote',
      remoteRecord.provenance || 'asha_entered',
      remoteRecord.systolic_bp ?? valuesObj.systolicBp ?? null,
      remoteRecord.diastolic_bp ?? valuesObj.diastolicBp ?? null,
      remoteRecord.heart_rate ?? valuesObj.heartRate ?? null,
      remoteRecord.sp_o2 ?? valuesObj.spO2 ?? null,
      remoteRecord.temperature_f ?? valuesObj.temperatureFahrenheit ?? valuesObj.temperatureF ?? null,
      remoteRecord.respiratory_rate ?? valuesObj.respiratoryRate ?? null,
      remoteRecord.blood_glucose_mg_dl ?? valuesObj.bloodGlucoseMgDl ?? null,
      valuesJson,
      remoteRecord.version || 1,
      remoteRecord.recorded_at || now,
      now
    );

    this.notifySubscribers();
  },

  /**
   * Apply remote inbound symptoms row from Supabase into local SQLite WAL.
   */
  async applyRemoteSymptoms(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    let pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase.from('patients').select('*').eq('id', remoteRecord.patient_id).maybeSingle();
        if (remotePat) {
          await patientRepository.applyRemoteUpdate(remotePat);
          pat = { id: remotePat.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent patient ${remoteRecord.patient_id}`, { error: String(err) });
      }
    }

    if (!pat) {
      logger.warn('EncounterRepository', 'Missing parent patient for symptoms, skipping to preserve FK integrity', {
        table: 'symptoms',
        operation: 'INSERT',
        childId: remoteRecord.id,
        patientId: remoteRecord.patient_id,
        reason: 'PARENT_NOT_HYDRATED',
      });
      return;
    }

    // Verify parent encounter exists in SQLite
    let encounterId = remoteRecord.encounter_id || `enc_auto_${remoteRecord.id}`;
    let enc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
    if (!enc && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteEnc } = await supabase.from('encounters').select('*').eq('id', encounterId).maybeSingle();
        if (remoteEnc) {
          await this.applyRemoteUpdate(remoteEnc);
          enc = { id: remoteEnc.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent encounter ${encounterId}`, { error: String(err) });
      }
    }

    // Fallback: materialize triage encounter if not found
    if (!enc) {
      await db.runAsync(
        `INSERT INTO encounters (
          id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, NULL, 'triage', 'completed', 'asha_local', 'asha', 1, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        encounterId,
        remoteRecord.patient_id,
        remoteRecord.recorded_at || now,
        remoteRecord.recorded_at || now,
        now
      );
    }

    await db.runAsync(
      `INSERT INTO symptoms (
        id, patient_id, encounter_id, description, severity, duration_days, provenance, recorded_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        description = excluded.description,
        severity = excluded.severity,
        duration_days = excluded.duration_days,
        provenance = excluded.provenance,
        recorded_at = excluded.recorded_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      encounterId,
      remoteRecord.description || '',
      remoteRecord.severity || 'mild',
      remoteRecord.duration_days ?? null,
      remoteRecord.provenance || 'asha_entered',
      remoteRecord.recorded_at || now,
      now
    );

    this.notifySubscribers();
  },

  /**
   * Apply remote inbound risk assessment row from Supabase into local SQLite WAL.
   */
  async applyRemoteRiskAssessment(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    let pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase.from('patients').select('*').eq('id', remoteRecord.patient_id).maybeSingle();
        if (remotePat) {
          await patientRepository.applyRemoteUpdate(remotePat);
          pat = { id: remotePat.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent patient ${remoteRecord.patient_id}`, { error: String(err) });
      }
    }

    if (!pat) {
      logger.warn('EncounterRepository', 'Missing parent patient for risk assessment, skipping to preserve FK integrity', {
        table: 'risk_assessments',
        operation: 'INSERT',
        childId: remoteRecord.id,
        patientId: remoteRecord.patient_id,
        reason: 'PARENT_NOT_HYDRATED',
      });
      return;
    }

    // Verify parent encounter exists in SQLite
    let encounterId = remoteRecord.encounter_id || `enc_auto_${remoteRecord.id}`;
    let enc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
    if (!enc && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteEnc } = await supabase.from('encounters').select('*').eq('id', encounterId).maybeSingle();
        if (remoteEnc) {
          await this.applyRemoteUpdate(remoteEnc);
          enc = { id: remoteEnc.id };
        }
      } catch (err) {
        logger.warn('EncounterRepository', `Could not resolve parent encounter ${encounterId}`, { error: String(err) });
      }
    }

    // Fallback: materialize triage encounter if not found
    if (!enc) {
      await db.runAsync(
        `INSERT INTO encounters (
          id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, NULL, 'triage', 'completed', 'system_triage', 'asha', 1, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        encounterId,
        remoteRecord.patient_id,
        remoteRecord.created_at || now,
        remoteRecord.created_at || now,
        now
      );
    }

    let triggeredRulesJson = '[]';
    if (typeof remoteRecord.triggered_rules === 'string') {
      triggeredRulesJson = remoteRecord.triggered_rules;
    } else if (Array.isArray(remoteRecord.triggered_rules)) {
      triggeredRulesJson = JSON.stringify(remoteRecord.triggered_rules);
    }

    await db.runAsync(
      `INSERT INTO risk_assessments (
        id, encounter_id, patient_id, tier, triggered_rules, explanation, provenance, created_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        tier = excluded.tier,
        triggered_rules = excluded.triggered_rules,
        explanation = excluded.explanation,
        provenance = excluded.provenance,
        created_at = excluded.created_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      encounterId,
      remoteRecord.patient_id,
      remoteRecord.tier || 'low',
      triggeredRulesJson,
      remoteRecord.explanation || '',
      remoteRecord.provenance || 'rule_engine',
      remoteRecord.created_at || now,
      now
    );

    this.notifySubscribers();
  },
};
