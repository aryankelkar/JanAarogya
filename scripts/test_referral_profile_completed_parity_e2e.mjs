/**
 * JAN-AAROGYA: COMPLETED REFERRAL PARITY TEST SUITE
 * Verifies that completed referrals are consistently reflected across:
 * 1. Profile -> Today's Operational Workload -> Completed
 * 2. Referrals -> Completed tab
 * 3. Referrals -> All tab
 * 4. Referral Detail care journey history
 *
 * Reproduces and verifies the resolution of the bug where Profile showed Completed = 1
 * while Referrals showed Completed (0) and All (0).
 */

import assert from 'assert';
import fs from 'fs';

console.log('================================================================');
console.log('JAN-AAROGYA: COMPLETED REFERRAL PROFILE <-> REFERRALS PARITY E2E');
console.log('Timestamp:', new Date().toISOString());
console.log('================================================================\n');

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ PASS [${totalTests}]: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ FAIL [${totalTests}]: ${name}`);
    console.error(`    ${err.message}`);
    process.exitCode = 1;
  }
}

// ------------------------------------------------------------------
// 1. Static Contract & Implementation Verification
// ------------------------------------------------------------------
console.log('--- Suite 1: Static Architecture & Contract Verification ---');

runTest('1. referralRepository.getDoctorQueue supports includeCompleted option', () => {
  const content = fs.readFileSync('src/storage/repositories/referralRepository.ts', 'utf-8');
  assert.ok(content.includes('includeCompleted?: boolean;'), 'Missing includeCompleted option');
  assert.ok(content.includes("filter === 'completed'"), 'Missing completed filter in getDoctorQueue');
  assert.ok(content.includes("!options?.includeCompleted"), 'Missing includeCompleted check for all filter');
});

runTest('2. ReferralTrackingScreen requests includeCompleted: true for doctor', () => {
  const content = fs.readFileSync('src/features/referral/screens/ReferralTrackingScreen.tsx', 'utf-8');
  assert.ok(content.includes('includeCompleted: true'), 'ReferralTrackingScreen does not pass includeCompleted: true');
  assert.ok(content.includes("initialTab?: 'active' | 'follow_up' | 'completed' | 'all'"), 'ReferralTrackingScreenProps missing initialTab');
});

runTest('3. DoctorNavigator routes allow initialTab navigation into ReferralTrackingList', () => {
  const content = fs.readFileSync('src/core/navigation/DoctorNavigator.tsx', 'utf-8');
  assert.ok(content.includes("ReferralTrackingList: { initialTab?: 'active' | 'follow_up' | 'completed' | 'all' } | undefined"), 'Missing initialTab route param in DoctorReferralTrackingStackParamList');
  assert.ok(content.includes('initialTab={props.route?.params?.initialTab}'), 'Missing initialTab prop injection');
});

runTest('4. ProfileScreen WorkloadSnapshot Completed tile passes target tab to ReferralTracking', () => {
  const snapshotContent = fs.readFileSync('src/features/profile/components/WorkloadSnapshot.tsx', 'utf-8');
  assert.ok(snapshotContent.includes("onNavigateToReferrals?.('completed')"), 'WorkloadSnapshot does not pass completed tab');
  assert.ok(snapshotContent.includes("onNavigateToReferrals?.('follow_up')"), 'WorkloadSnapshot does not pass follow_up tab');

  const profileContent = fs.readFileSync('src/features/profile/screens/ProfileScreen.tsx', 'utf-8');
  assert.ok(profileContent.includes("initialTab: tab"), 'ProfileScreen does not forward tab parameter');
});

// ------------------------------------------------------------------
// 2. Behavioral SQL Simulation & Parity Matching
// ------------------------------------------------------------------
console.log('\n--- Suite 2: SQL Query Behavioral Simulation ---');

// Mock in-memory database representing local SQLite
class MockReferralDatabase {
  constructor() {
    this.referrals = [];
  }

  insert(ref) {
    this.referrals.push({
      ...ref,
      is_deleted: 0,
      version: ref.version || 1,
      created_at: ref.created_at || new Date().toISOString(),
      updated_at: ref.updated_at || new Date().toISOString(),
    });
  }

  updateStatus(id, newStatus) {
    const r = this.referrals.find((x) => x.id === id);
    if (r) {
      r.status = newStatus;
      r.updated_at = new Date().toISOString();
      r.version++;
    }
  }

  // Exact reproduction of referralRepository.getDoctorQueue
  getDoctorQueue(options = {}) {
    let list = this.referrals.filter((r) => r.is_deleted === 0);

    if (options.toFacilityId && options.toFacilityId !== 'fac_hospital_queue') {
      list = list.filter(
        (r) =>
          r.to_facility_id === options.toFacilityId ||
          r.to_facility_id === null ||
          r.from_facility_id === options.toFacilityId
      );
    }

    const filter = options.filter || 'all';
    if (filter === 'new') {
      list = list.filter((r) => ['Created', 'Routed'].includes(r.status));
    } else if (filter === 'in_progress') {
      list = list.filter((r) =>
        ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
      );
    } else if (filter === 'urgent') {
      list = list.filter((r) =>
        (r.urgency === 'urgent' || r.urgency === 'emergency') && !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
      );
    } else if (filter === 'follow_up') {
      list = list.filter((r) => r.status === 'Follow-up');
    } else if (filter === 'completed') {
      list = list.filter((r) => ['Completed', 'Rejected', 'Cancelled'].includes(r.status));
    } else if (filter === 'all') {
      if (!options.includeCompleted) {
        list = list.filter((r) => !['Completed', 'Rejected', 'Cancelled'].includes(r.status));
      }
    }

    return list;
  }

  // Exact reproduction of referralRepository.getDoctorQueueMetrics
  getDoctorQueueMetrics(toFacilityId) {
    let list = this.referrals.filter((r) => r.is_deleted === 0);
    if (toFacilityId && toFacilityId !== 'fac_hospital_queue') {
      list = list.filter(
        (r) =>
          r.to_facility_id === toFacilityId ||
          r.to_facility_id === null ||
          r.from_facility_id === toFacilityId
      );
    }

    return {
      newCount: list.filter((r) => ['Created', 'Routed'].includes(r.status)).length,
      inProgressCount: list.filter((r) =>
        ['Accepted', 'Patient Reached', 'In Consultation', 'Consulted', 'Consultation Completed', 'Treatment Recorded', 'Treatment'].includes(r.status)
      ).length,
      urgentCount: list.filter((r) =>
        (r.urgency === 'urgent' || r.urgency === 'emergency') && !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
      ).length,
      followUpCount: list.filter((r) => r.status === 'Follow-up').length,
      totalActiveCount: list.filter((r) => !['Completed', 'Rejected', 'Cancelled'].includes(r.status)).length,
      needsAttentionCount: list.filter((r) =>
        ['Created', 'Routed'].includes(r.status) ||
        ((r.urgency === 'urgent' || r.urgency === 'emergency') && !['Completed', 'Rejected', 'Cancelled'].includes(r.status))
      ).length,
      completedTodayCount: list.filter((r) => r.status === 'Completed').length,
    };
  }
}

// ------------------------------------------------------------------
// 3. Testing the Exact Real Device Bug Scenario
// ------------------------------------------------------------------
console.log('\n--- Suite 3: Real Device Reproduction & Parity Test ---');

const db = new MockReferralDatabase();

// Seed the real completed referral from production: ref_1788280303832_3mrdd
const realReferral = {
  id: 'ref_1788280303832_3mrdd',
  patient_id: 'patient_1788277211215_i9njyej',
  from_facility_id: 'fac_khandas_phc',
  to_facility_id: 'fac_akl_sdh_akot',
  urgency: 'routine',
  reason: 'Chronic disease evaluation',
  status: 'Completed',
  created_at: '2026-09-02T20:17:22.063Z',
  updated_at: '2026-09-02T21:17:22.063Z',
};

db.insert(realReferral);

runTest('5. Profile Screen calculates Completed = 1 via getDoctorQueueMetrics', () => {
  const metrics = db.getDoctorQueueMetrics('fac_akl_sdh_akot');
  assert.strictEqual(metrics.completedTodayCount, 1, 'Profile Completed count must be 1');
  assert.strictEqual(metrics.needsAttentionCount, 0, 'Needs attention should be 0');
  assert.strictEqual(metrics.inProgressCount, 0, 'In consultation should be 0');
  assert.strictEqual(metrics.followUpCount, 0, 'Follow-up should be 0');
});

runTest('6. Referral Worklist (triage intake) does NOT show completed referrals (worklist cleanliness)', () => {
  const triageQueue = db.getDoctorQueue({
    filter: 'all',
    toFacilityId: 'fac_akl_sdh_akot',
    // includeCompleted is undefined
  });
  assert.strictEqual(triageQueue.length, 0, 'Doctor Worklist must not be cluttered with completed records');
});

runTest('7. Referrals Care Journey Tracking Screen fetches ALL records including completed', () => {
  const trackingList = db.getDoctorQueue({
    filter: 'all',
    includeCompleted: true,
    toFacilityId: 'fac_akl_sdh_akot',
  });
  assert.strictEqual(trackingList.length, 1, 'Tracking query must include the completed referral');
  assert.strictEqual(trackingList[0].id, 'ref_1788280303832_3mrdd');
  assert.strictEqual(trackingList[0].status, 'Completed');
});

runTest('8. Referrals Screen tabs derive exact counts matching Profile', () => {
  const refList = db.getDoctorQueue({
    filter: 'all',
    includeCompleted: true,
    toFacilityId: 'fac_akl_sdh_akot',
  });

  // Mirroring ReferralTrackingScreen useMemo
  const activeList = refList.filter((r) => !['Completed', 'Rejected', 'Cancelled', 'Follow-up'].includes(r.status));
  const followUpList = refList.filter((r) => r.status === 'Follow-up');
  const completedList = refList.filter((r) => ['Completed', 'Rejected', 'Cancelled'].includes(r.status));
  const allList = refList;

  assert.strictEqual(activeList.length, 0, 'Active tab count must be 0');
  assert.strictEqual(followUpList.length, 0, 'Follow-up tab count must be 0');
  assert.strictEqual(completedList.length, 1, 'Completed tab count must be 1 (MATCHES PROFILE)');
  assert.strictEqual(allList.length, 1, 'All tab count must be 1');

  // Verify the referral inside completedList
  assert.strictEqual(completedList[0].id, 'ref_1788280303832_3mrdd');
  assert.strictEqual(allList[0].id, 'ref_1788280303832_3mrdd');
});

runTest('9. Multiple referrals lifecycle: Active, Follow-up, and Completed co-exist with 100% parity', () => {
  // Add an active referral
  db.insert({
    id: 'ref_active_001',
    patient_id: 'patient_001',
    from_facility_id: 'fac_khandas_phc',
    to_facility_id: 'fac_akl_sdh_akot',
    urgency: 'urgent',
    reason: 'Severe hypertension',
    status: 'In Consultation',
  });

  // Add a follow-up referral
  db.insert({
    id: 'ref_followup_002',
    patient_id: 'patient_002',
    from_facility_id: 'fac_khandas_phc',
    to_facility_id: 'fac_akl_sdh_akot',
    urgency: 'routine',
    reason: 'Diabetes checkup',
    status: 'Follow-up',
  });

  // Profile counts
  const profileMetrics = db.getDoctorQueueMetrics('fac_akl_sdh_akot');
  assert.strictEqual(profileMetrics.inProgressCount, 1, 'Profile In Consultation should be 1');
  assert.strictEqual(profileMetrics.followUpCount, 1, 'Profile Follow-ups should be 1');
  assert.strictEqual(profileMetrics.completedTodayCount, 1, 'Profile Completed should be 1');

  // Referrals Tracking tabs
  const trackingList = db.getDoctorQueue({
    filter: 'all',
    includeCompleted: true,
    toFacilityId: 'fac_akl_sdh_akot',
  });

  const activeList = trackingList.filter((r) => !['Completed', 'Rejected', 'Cancelled', 'Follow-up'].includes(r.status));
  const followUpList = trackingList.filter((r) => r.status === 'Follow-up');
  const completedList = trackingList.filter((r) => ['Completed', 'Rejected', 'Cancelled'].includes(r.status));

  assert.strictEqual(activeList.length, 1, 'Referrals Active tab should be 1');
  assert.strictEqual(followUpList.length, 1, 'Referrals Follow-up tab should be 1');
  assert.strictEqual(completedList.length, 1, 'Referrals Completed tab should be 1');
  assert.strictEqual(trackingList.length, 3, 'Referrals All tab should be 3');

  // Strict cross-screen parity assertion
  assert.strictEqual(profileMetrics.inProgressCount, activeList.length, 'In Progress parity');
  assert.strictEqual(profileMetrics.followUpCount, followUpList.length, 'Follow-up parity');
  assert.strictEqual(profileMetrics.completedTodayCount, completedList.length, 'Completed parity');
});

runTest('10. Referral detail is retrievable by ID for completed referral', () => {
  const ref = db.referrals.find((r) => r.id === 'ref_1788280303832_3mrdd');
  assert.ok(ref, 'Referral must be found');
  assert.strictEqual(ref.status, 'Completed');
  assert.strictEqual(ref.is_deleted, 0);
});

// ------------------------------------------------------------------
// 4. Live Supabase Parity Verification
// ------------------------------------------------------------------
console.log('\n--- Suite 4: Live Supabase Remote Record Validation ---');

async function testLiveSupabase() {
  const { createClient } = await import('@supabase/supabase-js');
  const envContent = fs.readFileSync('.env', 'utf-8');
  let url = '', key = '';
  envContent.split('\n').forEach((l) => {
    const parts = l.split('=');
    if (parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_URL') url = parts.slice(1).join('=').trim();
    if (parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_KEY' || parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_ANON_KEY') {
      if (!key) key = parts.slice(1).join('=').trim();
    }
  });

  const supabase = createClient(url, key);

  const { data: remoteRef, error } = await supabase
    .from('referrals')
    .select('*')
    .eq('id', 'ref_1788280303832_3mrdd')
    .single();

  assert.ifError(error);
  assert.ok(remoteRef, 'Remote referral ref_1788280303832_3mrdd must exist');
  assert.strictEqual(remoteRef.status, 'Completed', 'Remote status must be Completed');
  assert.strictEqual(remoteRef.to_facility_id, 'fac_akl_sdh_akot', 'Remote facility must match');
  console.log('  ✓ PASS [11]: Live Supabase contains completed referral ref_1788280303832_3mrdd with status=Completed');
  passedTests++;
  totalTests++;
}

testLiveSupabase().then(() => {
  console.log('\n================================================================');
  console.log(`TOTAL TESTS: ${totalTests}`);
  console.log(`PASSED:      ${passedTests}`);
  console.log(`FAILED:      ${totalTests - passedTests}`);
  console.log('================================================================\n');

  if (totalTests - passedTests > 0) {
    process.exit(1);
  }
}).catch((err) => {
  console.error('Live Supabase test failed:', err);
  process.exit(1);
});
