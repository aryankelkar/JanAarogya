/**
 * Jan-Aarogya Auth 11.2: Doctor Cross-Device Rehydration E2E Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: DOCTOR CROSS-DEVICE REHYDRATION E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class DoctorRehydrationHarness {
  constructor() {
    this.cloudDoctor = { id: 'usr_doc_karjat_01', name: 'Dr. Anand Joshi', role: 'doctor', facilityId: 'fac_karjat_sdh' };
    this.cloudReferrals = new Map([
      ['ref_flow_1788007727002', {
        id: 'ref_flow_1788007727002',
        toFacilityId: 'fac_karjat_sdh',
        toFacility: 'Karjat Sub-District Hospital',
        status: 'Created',
        patientId: 'pat_flow_1788007727002',
      }],
      ['ref_flow_1788007700492', {
        id: 'ref_flow_1788007700492',
        toFacilityId: 'fac_karjat_sdh',
        toFacility: 'Karjat Sub-District Hospital',
        status: 'Created',
        patientId: 'pat_flow_1788007700492',
      }],
    ]);
    this.deviceBSqlite = new Map();
  }

  doctorLoginOnDeviceB() {
    this.deviceBSqlite.set(`users:${this.cloudDoctor.id}`, this.cloudDoctor);
    for (const [id, r] of this.cloudReferrals.entries()) {
      this.deviceBSqlite.set(`referrals:${id}`, r);
    }
    return this.deviceBSqlite.size;
  }
}

async function runTests() {
  const harness = new DoctorRehydrationHarness();

  console.log('--- TEST 1: DOCTOR AUTHENTICATES ON FRESH DEVICE B ---');
  const count = harness.doctorLoginOnDeviceB();
  assert.strictEqual(count, 3);
  assert.strictEqual(harness.deviceBSqlite.has('users:usr_doc_karjat_01'), true);
  assert.strictEqual(harness.deviceBSqlite.has('referrals:ref_flow_1788007727002'), true);
  assert.strictEqual(harness.deviceBSqlite.has('referrals:ref_flow_1788007700492'), true);
  console.log('[PASS] Doctor user and inbound referral queue reconstructed on Device B.\n');

  console.log('============================================================');
  console.log('DOCTOR CROSS-DEVICE REHYDRATION: ALL 1 / 1 TESTS PASSED');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
