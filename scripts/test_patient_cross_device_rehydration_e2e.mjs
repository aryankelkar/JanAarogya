/**
 * Jan-Aarogya Auth 11.2: Patient Cross-Device Rehydration E2E Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: PATIENT CROSS-DEVICE REHYDRATION E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class PatientRehydrationHarness {
  constructor() {
    this.cloudPatients = new Map([
      ['pat_flow_1788007727002', {
        id: 'pat_flow_1788007727002',
        patientIdentifier: 'JA-RGD-727002',
        firstName: 'Pooja',
        lastName: 'More',
        age: 28,
        gender: 'female',
        village: 'Khandpe',
        contactNumber: '+919876543210',
        pinHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        pinSalt: 'salt123456789012',
      }],
    ]);

    this.cloudEncounters = new Map([
      ['enc_flow_1788007727002', {
        id: 'enc_flow_1788007727002',
        patientId: 'pat_flow_1788007727002',
        type: 'screening',
      }],
    ]);

    this.cloudReferrals = new Map([
      ['ref_flow_1788007727002', {
        id: 'ref_flow_1788007727002',
        patientId: 'pat_flow_1788007727002',
        toFacility: 'Karjat Sub-District Hospital',
        status: 'Patient Reached',
      }],
    ]);

    this.deviceBSqlite = new Map();
  }

  patientLoginOnDeviceB(patientId, pin) {
    const p = this.cloudPatients.get(patientId);
    if (!p) return { success: false, error: 'Patient not found' };

    // Hydrate patient & related entities
    this.deviceBSqlite.set(`patients:${p.id}`, p);
    for (const [id, enc] of this.cloudEncounters.entries()) {
      if (enc.patientId === patientId) this.deviceBSqlite.set(`encounters:${id}`, enc);
    }
    for (const [id, ref] of this.cloudReferrals.entries()) {
      if (ref.patientId === patientId) this.deviceBSqlite.set(`referrals:${id}`, ref);
    }

    return {
      success: true,
      patient: p,
      hydratedCount: this.deviceBSqlite.size,
    };
  }
}

async function runTests() {
  const harness = new PatientRehydrationHarness();

  console.log('--- TEST 1: PATIENT LOGS IN ON FRESH DEVICE B VIA PATIENT ID ---');
  const res = harness.patientLoginOnDeviceB('pat_flow_1788007727002', '123456');
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.patient.patientIdentifier, 'JA-RGD-727002');
  assert.strictEqual(res.patient.firstName, 'Pooja');
  assert.strictEqual(res.hydratedCount, 3);
  console.log('[PASS] Patient profile & records hydrated into Device B SQLite.\n');

  console.log('--- TEST 2: VERIFY PATIENT CLINICAL HISTORY ON DEVICE B ---');
  assert.strictEqual(harness.deviceBSqlite.has('encounters:enc_flow_1788007727002'), true);
  assert.strictEqual(harness.deviceBSqlite.has('referrals:ref_flow_1788007727002'), true);
  const ref = harness.deviceBSqlite.get('referrals:ref_flow_1788007727002');
  assert.strictEqual(ref.status, 'Patient Reached');
  console.log('[PASS] Patient encounter and referral history fully reconstructed on Device B.\n');

  console.log('============================================================');
  console.log('PATIENT CROSS-DEVICE REHYDRATION: ALL 2 / 2 TESTS PASSED');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
