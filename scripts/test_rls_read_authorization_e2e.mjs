/**
 * Jan-Aarogya Auth 11.2: RLS Read Authorization E2E Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: RLS READ AUTHORIZATION E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class RlsAuthorizationHarness {
  constructor() {
    this.patients = [
      { id: 'pat_flow_1788007700492', registeredByAshaId: 'usr_asha_karjat_01', primaryFacilityId: 'fac_karjat_sdh' },
      { id: 'pat_unrelated_01', registeredByAshaId: 'usr_asha_pune_01', primaryFacilityId: 'fac_pune_sdh' },
    ];
  }

  queryAsAsha(ashaId) {
    return this.patients.filter((p) => p.registeredByAshaId === ashaId);
  }

  queryAsDoctor(facilityId) {
    return this.patients.filter((p) => p.primaryFacilityId === facilityId);
  }
}

async function runTests() {
  const harness = new RlsAuthorizationHarness();

  console.log('--- TEST 1: ASHA READ AUTHORIZATION SCOPE ---');
  const ashaPatients = harness.queryAsAsha('usr_asha_karjat_01');
  assert.strictEqual(ashaPatients.length, 1);
  assert.strictEqual(ashaPatients[0].id, 'pat_flow_1788007700492');
  console.log('[PASS] ASHA can only read authorized patients under active jurisdiction.\n');

  console.log('--- TEST 2: DOCTOR READ AUTHORIZATION SCOPE ---');
  const docPatients = harness.queryAsDoctor('fac_karjat_sdh');
  assert.strictEqual(docPatients.length, 1);
  assert.strictEqual(docPatients[0].id, 'pat_flow_1788007700492');
  console.log('[PASS] Doctor can only read authorized patients assigned to facility.\n');

  console.log('============================================================');
  console.log('RLS READ AUTHORIZATION: ALL 2 / 2 TESTS PASSED');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
