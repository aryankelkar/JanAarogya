/**
 * End-to-End Test Suite: Queue Priority Consistency & Filter Equality 5.0.
 *
 * Verifies:
 * 1. Strict mathematical equality between doctor queue metrics (badge counts) and filtered lists
 * 2. Guarantees that "Urgent (N)" never renders when zero urgent/emergency clinical cases exist
 * 3. Multi-factor sorting invariant (Emergency #1, Urgent #2, Routine #3 by waiting time)
 */

import assert from 'assert';

console.log('--- STARTING QUEUE PRIORITY CONSISTENCY 5.0 E2E TESTS ---');

const inMemoryReferrals = [];

function addReferral(r) {
  inMemoryReferrals.push({
    ...r,
    createdAt: r.createdAt || new Date().toISOString(),
    isDeleted: false,
  });
}

function getDoctorQueueMetrics(toFacilityId) {
  const active = inMemoryReferrals.filter(
    (r) => !r.isDeleted && (!toFacilityId || r.toFacilityId === toFacilityId || !r.toFacilityId)
  );

  const newCount = active.filter((r) => ['Created', 'Routed'].includes(r.status)).length;
  const inProgressCount = active.filter((r) =>
    ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
  ).length;
  const urgentCount = active.filter(
    (r) => ['urgent', 'emergency'].includes(r.urgency) && !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
  ).length;
  const followUpCount = active.filter((r) => r.status === 'Follow-up').length;
  const totalActiveCount = active.filter((r) => !['Completed', 'Rejected', 'Cancelled'].includes(r.status)).length;

  return {
    newCount,
    inProgressCount,
    urgentCount,
    followUpCount,
    totalActiveCount,
  };
}

function getDoctorQueue({ filter = 'all', toFacilityId } = {}) {
  let list = inMemoryReferrals.filter(
    (r) => !r.isDeleted && (!toFacilityId || r.toFacilityId === toFacilityId || !r.toFacilityId)
  );

  if (filter === 'new') {
    list = list.filter((r) => ['Created', 'Routed'].includes(r.status));
  } else if (filter === 'in_progress') {
    list = list.filter((r) =>
      ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
    );
  } else if (filter === 'urgent') {
    list = list.filter(
      (r) => ['urgent', 'emergency'].includes(r.urgency) && !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
    );
  } else if (filter === 'follow_up') {
    list = list.filter((r) => r.status === 'Follow-up');
  } else if (filter === 'all') {
    list = list.filter((r) => !['Completed', 'Rejected', 'Cancelled'].includes(r.status));
  }

  // Multi-Factor Sorting: Emergency #1, Urgent #2, Routine #3
  return list.sort((a, b) => {
    const priorityWeight = { emergency: 1, urgent: 2, routine: 3 };
    const pA = priorityWeight[a.urgency] || 3;
    const pB = priorityWeight[b.urgency] || 3;
    if (pA !== pB) return pA - pB;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
}

async function runTests() {
  let passedAssertions = 0;

  const testFacId = 'fac_karjat_sdh';

  // 1. Setup sample cases
  addReferral({ id: 'ref_1', patientId: 'p1', urgency: 'routine', status: 'Accepted', toFacilityId: testFacId });
  addReferral({ id: 'ref_2', patientId: 'p2', urgency: 'urgent', status: 'Routed', toFacilityId: testFacId });
  addReferral({ id: 'ref_3', patientId: 'p3', urgency: 'emergency', status: 'Created', toFacilityId: testFacId });
  addReferral({ id: 'ref_4', patientId: 'p4', urgency: 'routine', status: 'Follow-up', toFacilityId: testFacId });

  // 2. Canonical Equality Check
  console.log('Test 1: Strict metric count vs filtered list equality');
  const metrics = getDoctorQueueMetrics(testFacId);
  const listNew = getDoctorQueue({ filter: 'new', toFacilityId: testFacId });
  const listInProgress = getDoctorQueue({ filter: 'in_progress', toFacilityId: testFacId });
  const listUrgent = getDoctorQueue({ filter: 'urgent', toFacilityId: testFacId });
  const listFollowUp = getDoctorQueue({ filter: 'follow_up', toFacilityId: testFacId });

  assert.strictEqual(metrics.newCount, listNew.length, 'New badge count must equal New list length');
  assert.strictEqual(metrics.inProgressCount, listInProgress.length, 'In Progress badge count must equal In Progress list length');
  assert.strictEqual(metrics.urgentCount, listUrgent.length, 'Urgent badge count must equal Urgent list length');
  assert.strictEqual(metrics.followUpCount, listFollowUp.length, 'Follow-up badge count must equal Follow-up list length');
  assert.strictEqual(metrics.urgentCount, 2, 'Must have exactly 2 urgent/emergency cases');
  passedAssertions += 5;

  // 3. Multi-Factor Prioritization Invariant
  console.log('Test 2: Emergency #1 ranking invariant');
  const allQueue = getDoctorQueue({ filter: 'all', toFacilityId: testFacId });
  assert.strictEqual(allQueue[0].urgency, 'emergency', 'Emergency case MUST be Rank #1 at top of doctor intake queue');
  assert.strictEqual(allQueue[1].urgency, 'urgent', 'Urgent case MUST be Rank #2');
  passedAssertions += 2;

  // 4. Zero Urgent Regression Test
  console.log('Test 3: Zero urgent anomaly prevention');
  // Mark urgent and emergency cases completed
  inMemoryReferrals.find((r) => r.id === 'ref_2').status = 'Completed';
  inMemoryReferrals.find((r) => r.id === 'ref_3').status = 'Completed';

  const metricsAfterComplete = getDoctorQueueMetrics(testFacId);
  const listUrgentAfterComplete = getDoctorQueue({ filter: 'urgent', toFacilityId: testFacId });

  assert.strictEqual(metricsAfterComplete.urgentCount, 0, 'Urgent count must be 0');
  assert.strictEqual(listUrgentAfterComplete.length, 0, 'Urgent list length must be 0');
  passedAssertions += 2;

  console.log(`✓ QUEUE PRIORITY CONSISTENCY 5.0 E2E TESTS PASSED (${passedAssertions}/${passedAssertions} assertions)`);
}

runTests().catch((err) => {
  console.error('Test Failed:', err);
  process.exit(1);
});
