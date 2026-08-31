/**
 * Comprehensive Care Gaps 2.2 Clinical Decision Support & Closed-Loop Matrix.
 * Aligned with Architecture.md §11, PRD.md §12, and Care Gaps 2.2 Specs.
 */

const CARE_GAP_THRESHOLDS = {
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

const STALLED_REFERRAL_THRESHOLDS_MS = {
  Created: CARE_GAP_THRESHOLDS.CREATED_ROUTING_HOURS * 60 * 60 * 1000,
  Routed: CARE_GAP_THRESHOLDS.ROUTED_ACCEPTANCE_HOURS * 60 * 60 * 1000,
  Accepted: CARE_GAP_THRESHOLDS.ACCEPTED_ARRIVAL_HOURS * 60 * 60 * 1000,
  'Patient Reached': CARE_GAP_THRESHOLDS.PATIENT_ARRIVAL_CONSULTATION_HOURS * 60 * 60 * 1000,
  'In Consultation': CARE_GAP_THRESHOLDS.IN_CONSULTATION_COMPLETION_HOURS * 60 * 60 * 1000,
  'Consultation Completed': CARE_GAP_THRESHOLDS.CONSULTATION_COMPLETED_TREATMENT_HOURS * 60 * 60 * 1000,
  'Treatment Recorded': CARE_GAP_THRESHOLDS.TREATMENT_RECORDED_COMPLETION_HOURS * 60 * 60 * 1000,
};

const careGapEngine = {
  qualifiesAsFollowThrough(event, assessTime) {
    const eventTime = new Date(event.createdAt).getTime();
    if (eventTime <= assessTime) return false;
    const type = (event.type || '').toLowerCase();
    return (
      type === 'vitals_check' ||
      type === 'consultation' ||
      type === 'clinical_encounter' ||
      type === 'referral' ||
      type === 'home_visit' ||
      type.length === 0
    );
  },

  formatOverdueAging(dueTimestamp, nowTimestamp) {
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

  formatStalledAging(createdOrUpdatedTimestamp, nowTimestamp) {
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

  evaluatePatientGaps(records, now = new Date()) {
    const gaps = [];
    const nowTime = now.getTime();
    const { patient, followups = [], referrals = [], riskAssessments = [], encounters = [], vitals = [] } = records;

    const patientName = `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim();
    const village = patient.demographics.village || 'Village';

    const latestVital = vitals.length > 0 ? vitals[0] : undefined;
    const vitalSummary = latestVital
      ? `BP ${latestVital.systolicBp || '--'}/${latestVital.diastolicBp || '--'} · Pulse ${latestVital.heartRate || '--'} bpm`
      : 'No vitals recorded';

    // 1. Missed Visits & Incomplete Follow-ups (Types A & D)
    for (const f of followups) {
      if (f.status === 'pending') {
        const dueDateTime = new Date(`${f.dueDate}T23:59:59`).getTime();
        if (dueDateTime < nowTime) {
          const { daysOverdue, agingText } = this.formatOverdueAging(
            new Date(`${f.dueDate}T00:00:00`).getTime(),
            nowTime
          );

          const isClinicianFollowup = !!f.referralId || (f.instructions && f.instructions.trim().length > 0);
          const gapType = isClinicianFollowup ? 'INCOMPLETE_FOLLOW_UP' : 'MISSED_VISIT';

          const relatedReferral = f.referralId ? referrals.find((r) => r.id === f.referralId) : undefined;
          const isEmergency = relatedReferral && relatedReferral.urgency === 'emergency';
          const isUrgent = relatedReferral && relatedReferral.urgency === 'urgent';
          const isHighRiskCondition = isClinicianFollowup && (f.instructions.toLowerCase().includes('bp') || f.instructions.toLowerCase().includes('titrat') || isUrgent);

          const clinicalUrgency = isEmergency ? 'emergency' : isUrgent ? 'urgent' : isHighRiskCondition ? 'high' : 'routine';
          const priority = clinicalUrgency;

          const formattedDueDate = new Date(`${f.dueDate}T00:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });

          let title = 'Missed scheduled visit';
          let expectedPlan = f.instructions || 'Routine community health checkup';
          let impactReason = 'Routine checkup overdue; risk of unmonitored symptom progression.';

          if (f.instructions && f.instructions.toLowerCase().includes('bp')) {
            title = 'Missed BP follow-up';
            expectedPlan = f.instructions;
            impactReason = 'Hypertension review is overdue; risk of uncontrolled blood pressure.';
          } else if (isClinicianFollowup) {
            title = 'Incomplete clinical follow-up';
            expectedPlan = f.instructions || 'Physician instructed post-consultation review';
            impactReason = 'Prescribed clinical follow-up has not been performed since the target review date.';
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
              clinicalImpactWhyItMatters: impactReason,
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

    // 2. Stalled Referrals (Type B)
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

          const clinicalUrgency = isEmergency ? 'emergency' : isUrgent ? 'urgent' : 'routine';
          const priority = isEmergency ? 'emergency' : isUrgent ? 'urgent' : 'medium';

          let stateDescription = `Referral waiting in "${r.status}" status for ${agingText}.`;
          let actionLabel = 'Open Referral';
          let actionType = 'open_referral';
          let expectedAction = `Referral intake at ${r.toFacility}`;
          let impactReason = `Patient referral is delayed in ${r.status} state beyond the ${threshold / (3600 * 1000)}h SLA.`;

          if (r.status === 'Routed') {
            stateDescription = `Referral waiting for clinician acceptance at ${r.toFacility}.`;
            expectedAction = 'Physician review & referral acceptance';
            impactReason = 'Referral has not been claimed by a physician at destination facility.';
          } else if (r.status === 'Accepted') {
            stateDescription = `Referral accepted by clinician; patient arrival not confirmed.`;
            expectedAction = 'Patient transport & hospital check-in';
            impactReason = 'Patient has not arrived at health facility after clinician acceptance.';
          } else if (r.status === 'Patient Reached') {
            stateDescription = `Patient arrived at facility; consultation not yet initiated.`;
            expectedAction = 'Initiate medical consultation';
            impactReason = 'Patient is physically present at the health facility waiting for evaluation.';
          } else if (r.status === 'In Consultation') {
            stateDescription = `Consultation in progress without treatment completion.`;
            expectedAction = 'Complete consultation & document treatment plan';
            impactReason = 'Consultation draft is unfinalized; patient treatment plan pending.';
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
              clinicalImpactWhyItMatters: impactReason,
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

    // 3. Overdue Triage (Type C)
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
          const clinicalUrgency = isEmergency ? 'emergency' : 'high';
          const priority = clinicalUrgency;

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
              clinicalImpactWhyItMatters: 'Patient exhibits critical physiological warning signs without medical follow-through.',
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

  groupGapsByPatient(gaps, vitalsMap = {}) {
    const map = new Map();

    for (const gap of gaps) {
      const existing = map.get(gap.patientId) || [];
      existing.push(gap);
      map.set(gap.patientId, existing);
    }

    const priorityRank = {
      emergency: 1,
      urgent: 2,
      high: 3,
      medium: 4,
      routine: 5,
    };

    const summaries = [];

    map.forEach((patientGaps, patientId) => {
      patientGaps.sort((a, b) => {
        const rankDiff = (priorityRank[a.priority] || 99) - (priorityRank[b.priority] || 99);
        if (rankDiff !== 0) return rankDiff;
        const overdueDiff = b.daysOverdue - a.daysOverdue;
        if (overdueDiff !== 0) return overdueDiff;
        return new Date(a.detectedAt).getTime() - new Date(b.detectedAt).getTime();
      });

      const primary = patientGaps[0];
      summaries.push({
        patientId,
        patientName: primary.patientName,
        patientAge: primary.patientAge,
        patientGender: primary.patientGender,
        patientVillage: primary.patientVillage,
        highestPriority: primary.priority,
        clinicalUrgency: primary.clinicalUrgency,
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
      return new Date(a.primaryGap.detectedAt).getTime() - new Date(b.primaryGap.detectedAt).getTime();
    });

    return summaries;
  },
};

let passedCount = 0;
let failedCount = 0;

function assert(condition, message, details = '') {
  if (condition) {
    console.log(`[PASS] ${message}`);
    if (details) console.log(`       Details: ${details}`);
    passedCount++;
  } else {
    console.error(`[FAIL] ${message}`);
    if (details) console.error(`       Details: ${details}`);
    failedCount++;
  }
}

async function runCareGaps22TestSuite() {
  console.log('============================================================');
  console.log('JAN-AAROGYA: CARE GAPS 2.2 CLINICAL DECISION SUPPORT AUDIT');
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('============================================================\n');

  const simulatedNow = new Date('2026-08-30T10:00:00.000Z');
  const nowMs = simulatedNow.getTime();

  const basePatientA = {
    id: 'pat_gap_01',
    demographics: { firstName: 'Pooja', lastName: 'More', age: 28, gender: 'female', village: 'Karjat' },
    registeredByAshaId: 'asha_karjat_01',
    primaryFacilityId: 'fac_karjat_sdh',
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
  };

  // ============================================================
  // SECTION 1: CLINICAL URGENCY VS OPERATIONAL AGING SEPARATION
  // ============================================================
  console.log('--- SECTION 1: CLINICAL URGENCY VS OPERATIONAL AGING ---');

  const routineOverdueGap = careGapEngine.evaluatePatientGaps({
    patient: basePatientA,
    followups: [{ id: 'flw_rot_5d', patientId: basePatientA.id, dueDate: '2026-08-25', status: 'pending', instructions: '' }],
  }, simulatedNow);

  assert(
    routineOverdueGap.length === 1 &&
    routineOverdueGap[0].clinicalUrgency === 'routine' &&
    routineOverdueGap[0].daysOverdue === 5,
    'TEST 1.1: Routine follow-up 5 days late preserves clinicalUrgency="routine" without fake emergency diagnosis',
    `clinicalUrgency: "${routineOverdueGap[0].clinicalUrgency}", daysOverdue: ${routineOverdueGap[0].daysOverdue}`
  );

  assert(
    routineOverdueGap[0].rationale &&
    routineOverdueGap[0].rationale.expectedAction &&
    routineOverdueGap[0].rationale.clinicalImpactWhyItMatters,
    'TEST 1.2: Clinical Rationale ("Why Am I Seeing This?") contains structured expected action and clinical impact',
    `Expected: "${routineOverdueGap[0].rationale.expectedAction}", Impact: "${routineOverdueGap[0].rationale.clinicalImpactWhyItMatters}"`
  );

  // ============================================================
  // SECTION 2: QUALIFYING SUBSEQUENT ENCOUNTER EVALUATION
  // ============================================================
  console.log('\n--- SECTION 2: QUALIFYING ENCOUNTER EVALUATION ---');

  const assessTime = new Date(nowMs - 50 * 3600 * 1000).getTime();
  const qualifyingVitalsCheck = { type: 'vitals_check', createdAt: new Date(nowMs - 10 * 3600 * 1000).toISOString() };
  const qualifyingConsult = { type: 'consultation', createdAt: new Date(nowMs - 5 * 3600 * 1000).toISOString() };
  const pastEncounter = { type: 'consultation', createdAt: new Date(nowMs - 60 * 3600 * 1000).toISOString() };

  assert(
    careGapEngine.qualifiesAsFollowThrough(qualifyingVitalsCheck, assessTime) === true &&
    careGapEngine.qualifiesAsFollowThrough(qualifyingConsult, assessTime) === true,
    'TEST 2.1: Subsequent vitals check & consultation are recognized as qualifying follow-through events'
  );

  assert(
    careGapEngine.qualifiesAsFollowThrough(pastEncounter, assessTime) === false,
    'TEST 2.2: Historical encounter preceding assessment does NOT qualify as follow-through'
  );

  // ============================================================
  // SECTION 3: RECURRENCE PROTECTION & OBLIGATION CHAINING
  // ============================================================
  console.log('\n--- SECTION 3: RECURRENCE PROTECTION & OBLIGATION CHAINING ---');

  // Obligation 1: Due Aug 20 -> Completed Aug 25
  // Obligation 2: Due Sep 05 -> Pending (in future relative to simulatedNow Aug 30)
  const obligationChainingRecords = {
    patient: basePatientA,
    followups: [
      { id: 'flw_ob_101', patientId: basePatientA.id, dueDate: '2026-08-20', status: 'completed' },
      { id: 'flw_ob_102', patientId: basePatientA.id, dueDate: '2026-09-05', status: 'pending' },
    ],
  };

  const chainedGaps = careGapEngine.evaluatePatientGaps(obligationChainingRecords, simulatedNow);
  assert(
    chainedGaps.length === 0,
    'TEST 3.1: Completed previous obligation does NOT flag, and future scheduled obligation does not prematurely alert'
  );

  // Advance time to Sep 06 (past Obligation 2 due date)
  const futureSimulatedNow = new Date('2026-09-06T10:00:00.000Z');
  const triggeredNewObligationGaps = careGapEngine.evaluatePatientGaps(obligationChainingRecords, futureSimulatedNow);
  assert(
    triggeredNewObligationGaps.length === 1 &&
    triggeredNewObligationGaps[0].relatedFollowupId === 'flw_ob_102',
    'TEST 3.2: Fresh obligation #102 correctly flags upon passing its own due date without resurrecting old #101'
  );

  // ============================================================
  // SECTION 4: TODAY'S PRIORITIES VS OTHER CARE GAPS
  // ============================================================
  console.log('\n--- SECTION 4: TODAY PRIORITIES VS OTHER CARE GAPS ---');

  const emergencyPatientGap = {
    id: 'g_em',
    patientId: 'pat_em',
    patientName: 'Emergency Case',
    patientAge: 55,
    patientGender: 'male',
    patientVillage: 'Karjat',
    type: 'OVERDUE_TRIAGE',
    clinicalUrgency: 'emergency',
    priority: 'emergency',
    daysOverdue: 2,
    agingText: '2d overdue',
    title: 'Emergency triage',
    description: '',
    detectedAt: '2026-08-30T10:00:00.000Z',
  };

  const routinePatientGap = {
    id: 'g_ro',
    patientId: 'pat_ro',
    patientName: 'Routine Case',
    patientAge: 30,
    patientGender: 'female',
    patientVillage: 'Karjat',
    type: 'MISSED_VISIT',
    clinicalUrgency: 'routine',
    priority: 'routine',
    daysOverdue: 1,
    agingText: '1d overdue',
    title: 'Routine checkup',
    description: '',
    detectedAt: '2026-08-30T10:00:00.000Z',
  };

  const grouped = careGapEngine.groupGapsByPatient([routinePatientGap, emergencyPatientGap]);
  const todayPriorities = grouped.filter((s) => s.highestPriority === 'emergency' || s.highestPriority === 'urgent' || s.highestPriority === 'high');
  const otherGaps = grouped.filter((s) => s.highestPriority !== 'emergency' && s.highestPriority !== 'urgent' && s.highestPriority !== 'high');

  assert(
    todayPriorities.length === 1 && todayPriorities[0].patientId === 'pat_em' &&
    otherGaps.length === 1 && otherGaps[0].patientId === 'pat_ro',
    'TEST 4.1: Worklist partitions Today Priorities (Top Urgent) from Other Care Gaps cleanly'
  );

  // ============================================================
  // SECTION 5: CANONICAL TYPES & THRESHOLDS
  // ============================================================
  console.log('\n--- SECTION 5: CANONICAL TYPES & THRESHOLDS ---');

  // Test 5.1: Follow-up due tomorrow -> No gap
  const gapsA = careGapEngine.evaluatePatientGaps({
    patient: basePatientA,
    followups: [{ id: 'flw_future', patientId: basePatientA.id, dueDate: '2026-08-31', status: 'pending' }],
  }, simulatedNow);
  assert(gapsA.length === 0, 'TEST 5.1: Follow-up due tomorrow produces 0 care gaps');

  // Test 5.2: Referral routed 23h59m ago -> Not stalled
  const ref23h59m = careGapEngine.evaluatePatientGaps({
    patient: basePatientA,
    referrals: [{
      id: 'ref_23h59m',
      patientId: basePatientA.id,
      fromFacility: 'Karjat PHC',
      toFacility: 'MSB KEM Hospital',
      status: 'Routed',
      urgency: 'routine',
      reason: 'Checkup',
      createdAt: new Date(nowMs - (23 * 3600 + 59 * 60) * 1000).toISOString(),
      statusHistory: [{ status: 'Routed', timestamp: new Date(nowMs - (23 * 3600 + 59 * 60) * 1000).toISOString() }],
    }],
  }, simulatedNow);
  assert(ref23h59m.length === 0, 'TEST 5.2: Referral routed 23h59m ago (<= 24h SLA) is NOT stalled');

  // Test 5.3: Referral routed 24h01m ago -> STALLED_REFERRAL
  const ref24h01m = careGapEngine.evaluatePatientGaps({
    patient: basePatientA,
    referrals: [{
      id: 'ref_24h01m',
      patientId: basePatientA.id,
      fromFacility: 'Karjat PHC',
      toFacility: 'MSB KEM Hospital',
      status: 'Routed',
      urgency: 'urgent',
      reason: 'Elevated BP',
      createdAt: new Date(nowMs - (24 * 3600 + 60) * 1000).toISOString(),
      statusHistory: [{ status: 'Routed', timestamp: new Date(nowMs - (24 * 3600 + 60) * 1000).toISOString() }],
    }],
  }, simulatedNow);
  assert(
    ref24h01m.length === 1 && ref24h01m[0].type === 'STALLED_REFERRAL',
    'TEST 5.3: Referral routed 24h01m ago (> 24h SLA) is flagged as STALLED_REFERRAL'
  );

  console.log('\n============================================================');
  console.log(`TOTAL SCENARIOS VERIFIED: ${passedCount + failedCount} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
  console.log('============================================================\n');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runCareGaps22TestSuite().catch((err) => {
  console.error('Fatal Care Gaps 2.2 test error:', err);
  process.exit(1);
});
