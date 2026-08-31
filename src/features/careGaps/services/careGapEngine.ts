/**
 * Clinical Care Gap Detection & Decision Support Engine — Version FINAL.
 *
 * Core Principles:
 *   1. Pure deterministic clinical alert engine: derives gaps on-the-fly from active clinical records.
 *   2. Four explicit canonical gap types:
 *        - MISSED_VISIT: Routine community visit overdue.
 *        - INCOMPLETE_FOLLOW_UP: Clinician-ordered clinical follow-up overdue (e.g. post-Rx or BP titration).
 *        - STALLED_REFERRAL: Referral in an actionable non-terminal state longer than configured threshold.
 *        - OVERDUE_TRIAGE: High-risk/Emergency triage with no subsequent qualifying follow-through encounter.
 *   3. Distinct Clinical Urgency vs Operational Aging:
 *        - clinicalUrgency: EMERGENCY | URGENT | HIGH | ROUTINE
 *        - operationalAge: daysOverdue, hoursStalled, agingText (e.g. "ROUTINE · 5 DAYS OVERDUE")
 *        - Never convert calendar age directly into clinical severity.
 *   4. Factual "Why This Exists" Rationale (Expected action, Due date / SLA, Last recorded data, Current status).
 *   5. Strict qualifying follow-through evaluation for high-risk triage events.
 *   6. Patient-level aggregation: Exactly ONE card per human patient.
 *   7. Deterministic tie-breaker sorting:
 *        (1) Clinical Priority -> (2) Longest overdue -> (3) Oldest due date -> (4) Stable Patient ID.
 *   8. Deterministic time injection (`now: Date`) for 100% test reproducibility.
 *
 * Aligned with Architecture.md §11, PRD.md §12, and FINAL Care Gaps Specs.
 */

import {
  Followup,
  Referral,
  RiskAssessment,
  Encounter,
  Patient,
  Vitals,
} from '../../../types/domain';

export type CanonicalCareGapType =
  | 'MISSED_VISIT'
  | 'INCOMPLETE_FOLLOW_UP'
  | 'STALLED_REFERRAL'
  | 'OVERDUE_TRIAGE';

// Backward-compatible string union
export type CareGapType =
  | CanonicalCareGapType
  | 'missed_followup'
  | 'stalled_referral'
  | 'overdue_triage';

export type ClinicalUrgency =
  | 'emergency'
  | 'urgent'
  | 'high'
  | 'routine';

export type GapPriority = ClinicalUrgency | 'medium';

export type GapActionType =
  | 'review_patient'
  | 'open_referral'
  | 'record_followup'
  | 'record_visit'
  | 'view_details'
  | 'contact_patient';

export interface ClinicalRationale {
  expectedAction: string;
  dueDateText: string;
  lastRecordedContext: string;
  statusText: string;
  clinicalImpactWhyItMatters?: string;
}

export interface DetectedCareGap {
  id: string;
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: 'male' | 'female' | 'other';
  patientVillage: string;
  type: CanonicalCareGapType;
  clinicalUrgency: ClinicalUrgency;
  priority: GapPriority; // Backward compatible
  dueAt?: string;
  detectedAt: string;
  daysOverdue: number;
  hoursStalled?: number;
  agingText: string;
  title: string;
  description: string;
  rationale: ClinicalRationale;
  previousPlan?: string;
  sourceContext?: string;
  facilityId?: string;
  assignedAshaId?: string;
  relatedReferralId?: string;
  relatedFollowupId?: string;
  relatedEncounterId?: string;
  recommendedAction: string;
  recommendedActionType: GapActionType;
  snoozedUntil?: string;
  isSnoozed?: boolean;
}

export interface PatientCareGapsSummary {
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: 'male' | 'female' | 'other';
  patientVillage: string;
  highestPriority: GapPriority;
  clinicalUrgency: ClinicalUrgency;
  totalGapsCount: number;
  primaryGap: DetectedCareGap;
  allGaps: DetectedCareGap[];
  latestVitals?: Vitals;
  currentConcern?: string;
}

export interface PatientRecordsForGapEvaluation {
  patient: Patient;
  followups: Followup[];
  referrals: Referral[];
  riskAssessments: RiskAssessment[];
  encounters: Encounter[];
  vitals?: Vitals[];
}

/**
 * Configurable Operational SLA Thresholds for Care Gap Detection.
 * Rule: A condition is flagged as stalled if and only if `elapsed > threshold` (strictly greater than).
 */
export const CARE_GAP_THRESHOLDS = {
  CREATED_ROUTING_HOURS: 48,
  ROUTED_ACCEPTANCE_HOURS: 24,
  ACCEPTED_ARRIVAL_HOURS: 12,
  PATIENT_ARRIVAL_CONSULTATION_HOURS: 2,
  IN_CONSULTATION_COMPLETION_HOURS: 12,
  CONSULTATION_COMPLETED_TREATMENT_HOURS: 12,
  TREATMENT_RECORDED_COMPLETION_HOURS: 24,
  HIGH_RISK_TRIAGE_HOURS: 48,
  EMERGENCY_TRIAGE_HOURS: 24,
};

export const STALLED_REFERRAL_THRESHOLDS_MS: Record<string, number> = {
  Created: CARE_GAP_THRESHOLDS.CREATED_ROUTING_HOURS * 60 * 60 * 1000,
  Routed: CARE_GAP_THRESHOLDS.ROUTED_ACCEPTANCE_HOURS * 60 * 60 * 1000,
  Accepted: CARE_GAP_THRESHOLDS.ACCEPTED_ARRIVAL_HOURS * 60 * 60 * 1000,
  'Patient Reached': CARE_GAP_THRESHOLDS.PATIENT_ARRIVAL_CONSULTATION_HOURS * 60 * 60 * 1000,
  'In Consultation': CARE_GAP_THRESHOLDS.IN_CONSULTATION_COMPLETION_HOURS * 60 * 60 * 1000,
  'Consultation Completed': CARE_GAP_THRESHOLDS.CONSULTATION_COMPLETED_TREATMENT_HOURS * 60 * 60 * 1000,
  'Treatment Recorded': CARE_GAP_THRESHOLDS.TREATMENT_RECORDED_COMPLETION_HOURS * 60 * 60 * 1000,
};

export const careGapEngine = {
  /**
   * Determine if a subsequent clinical event qualifies as valid clinical follow-through.
   */
  qualifiesAsFollowThrough(event: { type?: string; createdAt: string }, assessTime: number): boolean {
    const eventTime = new Date(event.createdAt).getTime();
    if (eventTime <= assessTime) return false;
    const type = (event.type || '').toLowerCase();
    return (
      type === 'vitals_check' ||
      type === 'consultation' ||
      type === 'clinical_encounter' ||
      type === 'referral' ||
      type === 'home_visit' ||
      type === 'prescription_issued' ||
      type.length === 0
    );
  },

  /**
   * Format humanized aging text for overdue follow-ups or stalled duration.
   */
  formatOverdueAging(dueTimestamp: number, nowTimestamp: number): { daysOverdue: number; agingText: string } {
    const diffMs = nowTimestamp - dueTimestamp;
    const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));

    if (diffDays <= 0) return { daysOverdue: 0, agingText: 'Due today' };
    if (diffDays === 1) return { daysOverdue: 1, agingText: 'Due yesterday (1 day overdue)' };
    if (diffDays < 7) return { daysOverdue: diffDays, agingText: `Due ${diffDays} days ago (${diffDays} days overdue)` };
    const weeks = Math.floor(diffDays / 7);
    const remDays = diffDays % 7;
    return {
      daysOverdue: diffDays,
      agingText: remDays > 0 ? `${weeks}w ${remDays}d overdue` : `${weeks} week${weeks > 1 ? 's' : ''} overdue`,
    };
  },

  /**
   * Format humanized stalled duration for in-flight referrals.
   */
  formatStalledAging(createdOrUpdatedTimestamp: number, nowTimestamp: number): { hoursStalled: number; agingText: string } {
    const diffMs = nowTimestamp - createdOrUpdatedTimestamp;
    const diffHours = Math.max(1, Math.floor(diffMs / (60 * 60 * 1000)));

    if (diffHours < 24) return { hoursStalled: diffHours, agingText: `Stalled ${diffHours}h` };
    const diffDays = Math.floor(diffHours / 24);
    const remHours = diffHours % 24;
    return {
      hoursStalled: diffHours,
      agingText: remHours > 0 ? `Stalled ${diffDays}d ${remHours}h` : `Stalled ${diffDays} day${diffDays > 1 ? 's' : ''}`,
    };
  },

  /**
   * Evaluate a single patient's clinical records against care-gap detection rules.
   * Guaranteed deterministic given the same records and `now` timestamp.
   */
  evaluatePatientGaps(records: PatientRecordsForGapEvaluation, now: Date = new Date()): DetectedCareGap[] {
    const gaps: DetectedCareGap[] = [];
    const nowTime = now.getTime();
    const { patient, followups = [], referrals = [], riskAssessments = [], encounters = [], vitals = [] } = records;

    const patientName = `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim();
    const village = patient.demographics.village || 'Village';

    const latestVital = vitals.length > 0 ? vitals[0] : undefined;
    const vitalSummary = latestVital && (latestVital.systolicBp || latestVital.heartRate)
      ? `BP ${latestVital.systolicBp || '--'}/${latestVital.diastolicBp || '--'} · Pulse ${latestVital.heartRate || '--'} bpm`
      : 'Last vitals not recorded';

    // ============================================================
    // RULE 1: MISSED VISITS & INCOMPLETE CLINICAL FOLLOW-UPS (Types A & D)
    // ============================================================
    for (const f of followups) {
      if (f.status === 'pending') {
        const dueDateTime = new Date(`${f.dueDate}T23:59:59`).getTime();

        if (dueDateTime < nowTime) {
          const { daysOverdue, agingText } = this.formatOverdueAging(
            new Date(`${f.dueDate}T00:00:00`).getTime(),
            nowTime
          );

          const isClinicianFollowup = !!f.referralId || (f.instructions && f.instructions.trim().length > 0);
          const gapType: CanonicalCareGapType = isClinicianFollowup ? 'INCOMPLETE_FOLLOW_UP' : 'MISSED_VISIT';

          const relatedReferral = f.referralId ? referrals.find((r) => r.id === f.referralId) : undefined;
          const isEmergency = relatedReferral && relatedReferral.urgency === 'emergency';
          const isUrgent = relatedReferral && relatedReferral.urgency === 'urgent';
          const instructionsLower = (f.instructions || '').toLowerCase();
          const isHighRiskCondition = isClinicianFollowup && (instructionsLower.includes('bp') || instructionsLower.includes('titrat') || isUrgent);

          // Clinical priority is derived strictly from medical criteria
          const clinicalUrgency: ClinicalUrgency = isEmergency
            ? 'emergency'
            : isUrgent
            ? 'urgent'
            : isHighRiskCondition
            ? 'high'
            : 'routine';

          const priority: GapPriority = clinicalUrgency;

          const formattedDueDate = new Date(`${f.dueDate}T00:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });

          let title = 'Missed scheduled visit';
          let expectedPlan = f.instructions || 'Routine community health checkup';

          if (f.instructions && f.instructions.toLowerCase().includes('bp')) {
            title = 'Missed BP follow-up';
            expectedPlan = f.instructions;
          } else if (isClinicianFollowup) {
            title = 'Incomplete clinical follow-up';
            expectedPlan = f.instructions || 'Physician instructed post-consultation review';
          }

          gaps.push({
            id: `gap_flw_${f.id}`,
            patientId: patient.id,
            patientName,
            patientAge: patient.demographics.age,
            patientGender: patient.demographics.gender,
            patientVillage: village,
            type: gapType,
            clinicalUrgency,
            priority,
            dueAt: f.dueDate,
            detectedAt: now.toISOString(),
            daysOverdue,
            agingText,
            title,
            description: `Follow-up check was due on ${formattedDueDate} (${agingText}).`,
            rationale: {
              expectedAction: expectedPlan,
              dueDateText: formattedDueDate,
              lastRecordedContext: vitalSummary,
              statusText: 'No follow-up recorded',
            },
            previousPlan: expectedPlan,
            sourceContext: relatedReferral
              ? `Referred to ${relatedReferral.toFacility} · ${relatedReferral.reason}`
              : `Clinical order by health worker`,
            facilityId: relatedReferral?.toFacilityId,
            assignedAshaId: f.assignedAshaId || patient.assignedAshaId,
            relatedFollowupId: f.id,
            relatedReferralId: f.referralId,
            recommendedAction: isClinicianFollowup ? 'Record Follow-up' : 'Record Visit',
            recommendedActionType: isClinicianFollowup ? 'record_followup' : 'record_visit',
          });
        }
      }
    }

    // ============================================================
    // RULE 2: STALLED IN-FLIGHT REFERRALS (Type B)
    // ============================================================
    for (const r of referrals) {
      if (['Completed', 'Rejected', 'Cancelled'].includes(r.status)) continue;

      const threshold = STALLED_REFERRAL_THRESHOLDS_MS[r.status];
      if (typeof threshold === 'number' && threshold > 0) {
        const lastEntry = r.statusHistory && r.statusHistory.length > 0
          ? r.statusHistory[r.statusHistory.length - 1]
          : null;
        const stateTime = lastEntry?.timestamp
          ? new Date(lastEntry.timestamp).getTime()
          : new Date(r.updatedAt || r.createdAt).getTime();

        const elapsed = nowTime - stateTime;

        if (elapsed > threshold) {
          const { hoursStalled, agingText } = this.formatStalledAging(stateTime, nowTime);
          const daysElapsed = Math.floor(elapsed / (24 * 60 * 60 * 1000));
          const isEmergency = r.urgency === 'emergency';
          const isUrgent = r.urgency === 'urgent';

          const clinicalUrgency: ClinicalUrgency = isEmergency ? 'emergency' : isUrgent ? 'urgent' : 'routine';
          const priority: GapPriority = isEmergency ? 'emergency' : isUrgent ? 'urgent' : 'medium';

          let stateDescription = `Referral waiting in "${r.status}" status for ${agingText}.`;
          let actionLabel = 'Open Referral';
          let actionType: GapActionType = 'open_referral';
          let expectedAction = `Referral intake at ${r.toFacility}`;
          let statusText = `Waiting in "${r.status}" status`;

          if (r.status === 'Routed') {
            stateDescription = `Referral waiting for clinician acceptance at ${r.toFacility}.`;
            expectedAction = 'Physician review & referral acceptance';
            statusText = 'Awaiting physician acceptance';
          } else if (r.status === 'Accepted') {
            stateDescription = `Referral accepted by clinician; patient arrival not confirmed.`;
            expectedAction = 'Patient transport & hospital check-in';
            statusText = 'Awaiting patient arrival';
          } else if (r.status === 'Patient Reached') {
            stateDescription = `Patient arrived at facility; consultation not yet initiated.`;
            expectedAction = 'Initiate medical consultation';
            statusText = 'Patient arrived · Consultation pending';
          } else if (r.status === 'In Consultation') {
            stateDescription = `Consultation in progress without treatment completion.`;
            expectedAction = 'Complete consultation & document treatment plan';
            statusText = 'Consultation unfinalized';
          }

          gaps.push({
            id: `gap_ref_${r.id}`,
            patientId: patient.id,
            patientName,
            patientAge: patient.demographics.age,
            patientGender: patient.demographics.gender,
            patientVillage: village,
            type: 'STALLED_REFERRAL',
            clinicalUrgency,
            priority,
            detectedAt: now.toISOString(),
            daysOverdue: daysElapsed,
            hoursStalled,
            agingText,
            title: `Stalled referral (${(r.urgency || 'routine').toUpperCase()})`,
            description: stateDescription,
            rationale: {
              expectedAction,
              dueDateText: `${threshold / (3600 * 1000)}h SLA`,
              lastRecordedContext: `${r.fromFacility} → ${r.toFacility}`,
              statusText,
            },
            previousPlan: `Referral indication: ${r.reason}`,
            sourceContext: `${r.fromFacility} → ${r.toFacility}`,
            facilityId: r.toFacilityId || r.fromFacilityId,
            relatedReferralId: r.id,
            recommendedAction: actionLabel,
            recommendedActionType: actionType,
          });
        }
      }
    }

    // ============================================================
    // RULE 3: OVERDUE TRIAGE / HIGH RISK EVALUATION (Type C)
    // ============================================================
    for (const ra of riskAssessments) {
      if (ra.tier === 'high' || ra.tier === 'emergency') {
        const assessTime = new Date(ra.createdAt).getTime();
        const elapsed = nowTime - assessTime;
        const threshold = ra.tier === 'emergency'
          ? CARE_GAP_THRESHOLDS.EMERGENCY_TRIAGE_HOURS * 60 * 60 * 1000
          : CARE_GAP_THRESHOLDS.HIGH_RISK_TRIAGE_HOURS * 60 * 60 * 1000;

        const hasSubsequentReferral = referrals.some((r) => new Date(r.createdAt).getTime() > assessTime);
        const hasSubsequentEncounter = encounters.some((e) => this.qualifiesAsFollowThrough(e, assessTime));

        if (!hasSubsequentReferral && !hasSubsequentEncounter && elapsed > threshold) {
          const { daysOverdue, agingText } = this.formatOverdueAging(assessTime, nowTime);
          const isEmergency = ra.tier === 'emergency';
          const clinicalUrgency: ClinicalUrgency = isEmergency ? 'emergency' : 'high';
          const priority: GapPriority = clinicalUrgency;

          gaps.push({
            id: `gap_triage_${ra.id}`,
            patientId: patient.id,
            patientName,
            patientAge: patient.demographics.age,
            patientGender: patient.demographics.gender,
            patientVillage: village,
            type: 'OVERDUE_TRIAGE',
            clinicalUrgency,
            priority,
            detectedAt: now.toISOString(),
            daysOverdue,
            agingText,
            title: `Overdue ${ra.tier.toUpperCase()} risk evaluation`,
            description: `Patient flagged as ${ra.tier.toUpperCase()} RISK ${agingText} with no subsequent referral or clinical encounter.`,
            rationale: {
              expectedAction: 'Urgent medical review or teleconsultation',
              dueDateText: `${threshold / (3600 * 1000)}h post-assessment`,
              lastRecordedContext: ra.explanation || `${ra.tier.toUpperCase()} Triage Risk`,
              statusText: 'No subsequent encounter or referral recorded',
            },
            previousPlan: ra.explanation || 'Urgent clinical evaluation required',
            sourceContext: `Triage evaluation · ${new Date(ra.createdAt).toLocaleDateString()}`,
            relatedEncounterId: ra.encounterId,
            recommendedAction: 'Review Patient',
            recommendedActionType: 'review_patient',
          });
        }
      }
    }

    return gaps;
  },

  /**
   * Group and prioritize detected care gaps by patient.
   * Priority Ordering:
   *   1. Clinical Priority: EMERGENCY (1) -> URGENT (2) -> HIGH (3) -> ROUTINE (4)
   *   2. Longest overdue / stalled duration (descending)
   *   3. Oldest due date (ascending)
   *   4. Stable Patient ID tie-breaker
   */
  groupGapsByPatient(gaps: DetectedCareGap[], vitalsMap: Record<string, Vitals> = {}): PatientCareGapsSummary[] {
    const map = new Map<string, DetectedCareGap[]>();

    for (const gap of gaps) {
      const existing = map.get(gap.patientId) || [];
      existing.push(gap);
      map.set(gap.patientId, existing);
    }

    const priorityRank: Record<GapPriority, number> = {
      emergency: 1,
      urgent: 2,
      high: 3,
      medium: 4,
      routine: 4,
    };

    const summaries: PatientCareGapsSummary[] = [];

    map.forEach((patientGaps, patientId) => {
      patientGaps.sort((a, b) => {
        const rankDiff = (priorityRank[a.priority] || 99) - (priorityRank[b.priority] || 99);
        if (rankDiff !== 0) return rankDiff;
        const overdueDiff = b.daysOverdue - a.daysOverdue;
        if (overdueDiff !== 0) return overdueDiff;
        const dateDiff = new Date(a.detectedAt).getTime() - new Date(b.detectedAt).getTime();
        if (dateDiff !== 0) return dateDiff;
        return a.id.localeCompare(b.id);
      });

      const primary = patientGaps[0];
      const highestPriority = primary.priority;
      const clinicalUrgency = primary.clinicalUrgency;

      summaries.push({
        patientId,
        patientName: primary.patientName,
        patientAge: primary.patientAge,
        patientGender: primary.patientGender,
        patientVillage: primary.patientVillage,
        highestPriority,
        clinicalUrgency,
        totalGapsCount: patientGaps.length,
        primaryGap: primary,
        allGaps: patientGaps,
        latestVitals: vitalsMap[patientId],
        currentConcern: primary.title,
      });
    });

    summaries.sort((a, b) => {
      const rankDiff = (priorityRank[a.highestPriority] || 99) - (priorityRank[b.highestPriority] || 99);
      if (rankDiff !== 0) return rankDiff;
      const overdueDiff = b.primaryGap.daysOverdue - a.primaryGap.daysOverdue;
      if (overdueDiff !== 0) return overdueDiff;
      const dateDiff = new Date(a.primaryGap.detectedAt).getTime() - new Date(b.primaryGap.detectedAt).getTime();
      if (dateDiff !== 0) return dateDiff;
      return a.patientId.localeCompare(b.patientId);
    });

    return summaries;
  },
};
