/**
 * Local-First Care Gaps Repository — Version 2.2.
 * Provides centralized query engine, authorization scoping, vitals snapshot integration,
 * operational snooze, and live event subscriptions.
 *
 * Aligned with Architecture.md §4, §11, PRD.md §12, and Care Gaps 2.2 Specs.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import {
  careGapEngine,
  DetectedCareGap,
  PatientCareGapsSummary,
} from '../../features/careGaps/services/careGapEngine';
import { patientRepository } from './patientRepository';
import { followupRepository } from './followupRepository';
import { referralRepository } from './referralRepository';
import { riskAssessmentRepository } from './riskAssessmentRepository';
import { encounterRepository } from './encounterRepository';
import { supabase } from '../../services/supabaseClient';
import { CareGap, Encounter, EncounterType, Vitals } from '../../types/domain';
import { logger } from '../../core/logger';

export type CareGapsFilterCategory =
  | 'all'
  | 'high'
  | 'followups'
  | 'stalled'
  | 'visits'
  | 'missed_visits'
  | 'high_risk'
  | 'missed_followup'
  | 'stalled_referral'
  | 'overdue_triage';

export interface CareGapsQueryResult {
  todayPriorities: PatientCareGapsSummary[];
  otherGaps: PatientCareGapsSummary[];
  patientSummaries: PatientCareGapsSummary[];
  allGaps: DetectedCareGap[];
  totalPatientsCount: number;
  totalGapsCount: number;
  highCount: number;
  followupsCount: number;
  stalledCount: number;
  visitsCount: number;
  missedVisitsPatientsCount: number;
  followupsPatientsCount: number;
  stalledPatientsCount: number;
  highRiskPatientsCount: number;
  highPriorityCount: number;
  overdueCount: number;
  emergencyCount: number;
}

type CareGapChangeListener = () => void;
const changeListeners: Set<CareGapChangeListener> = new Set();

export const careGapRepository = {
  /**
   * Subscribe to care gap recalculation trigger events.
   */
  subscribe(listener: CareGapChangeListener): () => void {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },

  /**
   * Notify all registered listeners that underlying records changed.
   */
  notifyChange(): void {
    changeListeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        logger.error('CareGapRepository', 'Error in change listener', { error: String(err) });
      }
    });
  },

  /**
   * Run local-first gap detection rules against SQLite data and return prioritized patient summaries.
   * Scopes detection to facility or ASHA worker, with search, vitals snapshots, and category filtering.
   */
  async getCareGaps(params: {
    facilityId?: string;
    assignedAshaId?: string;
    filter?: CareGapsFilterCategory;
    searchQuery?: string;
    now?: Date;
  } = {}): Promise<CareGapsQueryResult> {
    const db = await getDatabase();
    const now = params.now || new Date();

    // 1. Fetch authorized patients strictly scoped to jurisdiction
    const allPatients = await patientRepository.getAll();
    const authorizedPatients = allPatients.filter((p) => {
      if (params.assignedAshaId && p.assignedAshaId && p.assignedAshaId !== params.assignedAshaId) {
        return false;
      }
      if (params.facilityId && params.facilityId !== 'fac_hospital_queue' && p.primaryFacilityId && p.primaryFacilityId !== params.facilityId) {
        return false;
      }
      return true;
    });

    const allDetectedGaps: DetectedCareGap[] = [];
    const vitalsMap: Record<string, Vitals> = {};

    // 2. Evaluate each patient's clinical records
    for (const patient of authorizedPatients) {
      const [followups, referrals, riskAssessments, encounterRows] = await Promise.all([
        followupRepository.getByPatientId(patient.id),
        referralRepository.getByPatientId(patient.id),
        riskAssessmentRepository.getByPatientId(patient.id),
        db.getAllAsync<{ id: string; type: EncounterType; created_at: string }>(
          'SELECT id, type, created_at FROM encounters WHERE patient_id = ?;',
          patient.id
        ),
      ]);

      const encounters: Encounter[] = encounterRows.map((e) => ({
        id: e.id,
        patientId: patient.id,
        type: e.type,
        status: 'completed',
        performedBy: 'user',
        createdAt: e.created_at,
        updatedAt: e.created_at,
      }));

      // Fetch patient's latest vitals snapshot
      try {
        const vitalsList = await encounterRepository.getVitalsByPatient(patient.id);
        if (vitalsList.length > 0) {
          vitalsMap[patient.id] = vitalsList[0];
        }
      } catch {
        // ignore individual vitals lookup error
      }

      const patientGaps = careGapEngine.evaluatePatientGaps(
        {
          patient,
          followups,
          referrals,
          riskAssessments,
          encounters,
          vitals: vitalsMap[patient.id] ? [vitalsMap[patient.id]] : [],
        },
        now
      );

      allDetectedGaps.push(...patientGaps);
    }

    // 3. Group all detected gaps by patient to calculate UNIQUE PATIENT counts per category
    const allPatientSummaries = careGapEngine.groupGapsByPatient(allDetectedGaps, vitalsMap);

    const highCount = allPatientSummaries.filter(
      (s) => s.highestPriority === 'emergency' || s.highestPriority === 'urgent' || s.highestPriority === 'high'
    ).length;

    const followupsCount = allPatientSummaries.filter((s) =>
      s.allGaps.some((g) => g.type === 'INCOMPLETE_FOLLOW_UP')
    ).length;

    const stalledCount = allPatientSummaries.filter((s) =>
      s.allGaps.some((g) => g.type === 'STALLED_REFERRAL')
    ).length;

    const visitsCount = allPatientSummaries.filter((s) =>
      s.allGaps.some((g) => g.type === 'MISSED_VISIT')
    ).length;

    const emergencyCount = allPatientSummaries.filter((s) => s.highestPriority === 'emergency').length;
    const overdueCount = allPatientSummaries.filter((s) => s.primaryGap.daysOverdue > 0).length;

    // 4. Apply Category Filter on Patient Summaries
    let filteredSummaries = allPatientSummaries;
    const filter = params.filter || 'all';

    if (filter === 'high' || filter === 'high_risk' || filter === 'overdue_triage') {
      filteredSummaries = filteredSummaries.filter(
        (s) => s.highestPriority === 'emergency' || s.highestPriority === 'urgent' || s.highestPriority === 'high'
      );
    } else if (filter === 'followups') {
      filteredSummaries = filteredSummaries.filter((s) =>
        s.allGaps.some((g) => g.type === 'INCOMPLETE_FOLLOW_UP')
      );
    } else if (filter === 'stalled' || filter === 'stalled_referral') {
      filteredSummaries = filteredSummaries.filter((s) =>
        s.allGaps.some((g) => g.type === 'STALLED_REFERRAL')
      );
    } else if (filter === 'visits' || filter === 'missed_visits' || filter === 'missed_followup') {
      filteredSummaries = filteredSummaries.filter((s) =>
        s.allGaps.some((g) => g.type === 'MISSED_VISIT' || g.type === 'INCOMPLETE_FOLLOW_UP')
      );
    }

    // 5. Apply Whitespace-Normalized Search Query Filter
    if (params.searchQuery && params.searchQuery.trim()) {
      const q = params.searchQuery.toLowerCase().trim();
      filteredSummaries = filteredSummaries.filter((s) => {
        const matchesPatient =
          s.patientName.toLowerCase().includes(q) ||
          s.patientVillage.toLowerCase().includes(q) ||
          s.patientId.toLowerCase().includes(q);

        const matchesAnyGap = s.allGaps.some(
          (g) =>
            g.title.toLowerCase().includes(q) ||
            g.description.toLowerCase().includes(q) ||
            (g.previousPlan && g.previousPlan.toLowerCase().includes(q)) ||
            (g.relatedReferralId && g.relatedReferralId.toLowerCase().includes(q))
        );

        return matchesPatient || matchesAnyGap;
      });
    }

    // Separate Today's Priorities (Top Emergency/Urgent/High-Risk items) vs Other Care Gaps
    const todayPriorities = filteredSummaries.filter(
      (s) => s.highestPriority === 'emergency' || s.highestPriority === 'urgent' || s.highestPriority === 'high'
    );
    const otherGaps = filteredSummaries.filter(
      (s) => s.highestPriority !== 'emergency' && s.highestPriority !== 'urgent' && s.highestPriority !== 'high'
    );

    const filteredGapsList = filteredSummaries.flatMap((s) => s.allGaps);

    return {
      todayPriorities,
      otherGaps,
      patientSummaries: filteredSummaries,
      allGaps: filteredGapsList,
      totalPatientsCount: allPatientSummaries.length,
      totalGapsCount: allDetectedGaps.length,
      highCount,
      followupsCount,
      stalledCount,
      visitsCount,
      missedVisitsPatientsCount: visitsCount,
      followupsPatientsCount: followupsCount,
      stalledPatientsCount: stalledCount,
      highRiskPatientsCount: highCount,
      highPriorityCount: highCount,
      overdueCount,
      emergencyCount,
    };
  },

  /**
   * Run detection and return active gaps list (for backward compatibility).
   */
  async detectAndSyncGaps(facilityId?: string, now?: Date): Promise<CareGap[]> {
    const result = await this.getCareGaps({ facilityId, now });
    return result.allGaps.map((g) => ({
      id: g.id,
      patientId: g.patientId,
      type: g.type as any,
      description: g.description,
      detectedAt: g.detectedAt,
    }));
  },

  /**
   * Retrieve active care gaps (for backward compatibility).
   */
  async getActiveGaps(facilityId?: string): Promise<CareGap[]> {
    return this.detectAndSyncGaps(facilityId);
  },

  /**
   * Mark a specific care gap as resolved in the local database.
   */
  async resolveGap(id: string, resolvedById?: string): Promise<void> {
    const resolvedAt = new Date().toISOString();

    await withTransaction(async (txDb) => {
      await txDb.runAsync(
        `UPDATE care_gaps SET resolved_at = ?, resolved_by_id = ? WHERE id = ?;`,
        resolvedAt,
        resolvedById || null,
        id
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'care_gaps',
          entityId: id,
          operation: 'update',
          payload: { id, resolved_at: resolvedAt, resolved_by_id: resolvedById },
        },
        txDb
      );
    });

    this.notifyChange();
    logger.info('CareGapRepository', `Care gap ${id} marked as resolved`);
  },

  /**
   * Apply remote inbound care gap row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify / resolve parent patient
    let localPatient = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!localPatient) {
      if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
        try {
          const { data: remotePat } = await supabase
            .from('patients')
            .select('*')
            .eq('id', remoteRecord.patient_id)
            .maybeSingle();

          if (remotePat) {
            await patientRepository.applyRemoteUpdate(remotePat);
            localPatient = { id: remotePat.id };
          }
        } catch (patLookupErr) {
          logger.warn('CareGapRepository', 'Could not resolve remote parent patient for care gap', { error: String(patLookupErr) });
        }
      }
      if (!localPatient) {
        logger.warn('CareGapRepository', `Parent patient ${remoteRecord.patient_id} missing; deferring care gap insert.`);
        return;
      }
    }

    await db.runAsync(
      `INSERT OR REPLACE INTO care_gaps (
        id, patient_id, facility_id, assigned_asha_id, type, description, detected_at, resolved_at, resolved_by_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      remoteRecord.id,
      remoteRecord.patient_id,
      remoteRecord.facility_id || null,
      remoteRecord.assigned_asha_id || null,
      remoteRecord.type || 'stalled_referral',
      remoteRecord.description || '',
      remoteRecord.detected_at || now,
      remoteRecord.resolved_at || null,
      remoteRecord.resolved_by_id || null
    );

    this.notifyChange();
  },
};

