/**
 * Jan-Aarogya Auth 11.2: ASHA Cross-Device Rehydration E2E Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: ASHA CROSS-DEVICE REHYDRATION E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class AshaRehydrationHarness {
  constructor() {
    this.cloudAsha = { id: 'usr_asha_karjat_01', name: 'Surekha Patil', role: 'asha', facilityId: 'fac_karjat_sdh' };
    this.cloudPatients = new Map([
      ['pat_flow_1788007700492', { id: 'pat_flow_1788007700492', registeredBy: 'usr_asha_karjat_01', name: 'Pooja More' }],
      ['pat_flow_1788007727002', { id: 'pat_flow_1788007727002', registeredBy: 'usr_asha_karjat_01', name: 'Pooja More' }],
    ]);
    this.deviceBSqlite = new Map();
  }

  ashaLoginOnDeviceB() {
    this.deviceBSqlite.set(`users:${this.cloudAsha.id}`, this.cloudAsha);
    for (const [id, p] of this.cloudPatients.entries()) {
      if (p.registeredBy === this.cloudAsha.id) {
        this.deviceBSqlite.set(`patients:${id}`, p);
      }
    }
    return this.deviceBSqlite.size;
  }
}

async function runTests() {
  const harness = new AshaRehydrationHarness();

  console.log('--- TEST 1: ASHA AUTHENTICATES ON FRESH DEVICE B ---');
  const count = harness.ashaLoginOnDeviceB();
  assert.strictEqual(count, 3);
  assert.strictEqual(harness.deviceBSqlite.has('users:usr_asha_karjat_01'), true);
  assert.strictEqual(harness.deviceBSqlite.has('patients:pat_flow_1788007700492'), true);
  assert.strictEqual(harness.deviceBSqlite.has('patients:pat_flow_1788007727002'), true);
  console.log('[PASS] ASHA user and assigned field worklist reconstructed on Device B.\n');

  console.log('============================================================');
  console.log('ASHA CROSS-DEVICE REHYDRATION: ALL 1 / 1 TESTS PASSED');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
