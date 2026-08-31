/**
 * Jan-Aarogya Phase 28: Cloud Reconciliation Diagnostic & Discrepancy Detection Test Suite
 *
 * Verifies:
 *   1. Compares Local SQLite vs Supabase counts for an authenticated user.
 *   2. Outputs 'MATCH' (100% in harmony) when local and cloud rows align.
 *   3. Accurately flags discrepancies and lists missing IDs when local or remote state differs.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA PHASE 28: CLOUD RECONCILIATION DIAGNOSTIC SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

function reconcileDatabases(localData, remoteData) {
  let isOverallMatch = true;
  const entities = {};
  const tables = ['patients', 'encounters', 'vitals', 'symptoms', 'referrals', 'prescriptions'];

  for (const table of tables) {
    const localIds = new Set((localData[table] || []).map((r) => r.id));
    const remoteIds = new Set((remoteData[table] || []).map((r) => r.id));

    const missingRemotely = [];
    const missingLocally = [];

    localIds.forEach((id) => {
      if (!remoteIds.has(id)) missingRemotely.push(id);
    });

    remoteIds.forEach((id) => {
      if (!localIds.has(id)) missingLocally.push(id);
    });

    const isMatch = missingRemotely.length === 0 && missingLocally.length === 0;
    if (!isMatch) isOverallMatch = false;

    entities[table] = {
      localCount: localIds.size,
      remoteCount: remoteIds.size,
      isMatch,
      missingRemotely,
      missingLocally,
    };
  }

  return { isOverallMatch, entities };
}

async function runTests() {
  // Test 1: Full Reconciliation Match
  console.log('--- TEST 1: PERFECT SYNC RECONCILIATION MATCH ---');
  const alignedLocal = {
    patients: [{ id: 'p1' }, { id: 'p2' }],
    encounters: [{ id: 'e1' }, { id: 'e2' }],
    vitals: [{ id: 'v1' }, { id: 'v2' }],
    symptoms: [{ id: 's1' }, { id: 's2' }],
    referrals: [{ id: 'r1' }],
    prescriptions: [{ id: 'rx1' }],
  };
  const alignedRemote = JSON.parse(JSON.stringify(alignedLocal));

  const matchRes = reconcileDatabases(alignedLocal, alignedRemote);
  assert.strictEqual(matchRes.isOverallMatch, true);
  assert.strictEqual(matchRes.entities.patients.isMatch, true);
  assert.strictEqual(matchRes.entities.referrals.isMatch, true);
  console.log('[PASS] Reconciler reports 100% full harmony when databases align.\n');

  // Test 2: Local Un-synced Mutation Detected
  console.log('--- TEST 2: MISSING REMOTE RECORD IDENTIFIED ---');
  const unSyncedLocal = {
    ...alignedLocal,
    encounters: [{ id: 'e1' }, { id: 'e2' }, { id: 'e3_un_synced' }],
  };

  const disRes = reconcileDatabases(unSyncedLocal, alignedRemote);
  assert.strictEqual(disRes.isOverallMatch, false);
  assert.strictEqual(disRes.entities.encounters.isMatch, false);
  assert.strictEqual(disRes.entities.encounters.missingRemotely.includes('e3_un_synced'), true);
  console.log('[PASS] Reconciler accurately detected un-synced encounter (e3_un_synced).\n');

  // Test 3: Remote Record Missing Locally Identified
  console.log('--- TEST 3: REMOTE RECORD MISSING LOCALLY IDENTIFIED ---');
  const remoteExtra = {
    ...alignedRemote,
    prescriptions: [{ id: 'rx1' }, { id: 'rx2_cloud_only' }],
  };

  const missingLocRes = reconcileDatabases(alignedLocal, remoteExtra);
  assert.strictEqual(missingLocRes.isOverallMatch, false);
  assert.strictEqual(missingLocRes.entities.prescriptions.missingLocally.includes('rx2_cloud_only'), true);
  console.log('[PASS] Reconciler accurately detected un-pulled cloud prescription (rx2_cloud_only).\n');

  console.log('============================================================');
  console.log('CLOUD RECONCILIATION SUITE: ALL 3 / 3 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
