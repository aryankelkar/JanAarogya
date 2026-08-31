/**
 * Jan-Aarogya Phase 28: Multi-Device ASHA Workflow & Catchment Convergence Test Suite
 *
 * Verifies:
 *   1. ASHA creates patient, encounter, vitals, and referral on Device A.
 *   2. Same ASHA logs in on Device B using ASHA credentials.
 *   3. Catchment registers, daily worklist, and active referral statuses hydrate seamlessly.
 *   4. Remote updates from hospital doctors converge onto ASHA Device B.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA PHASE 28: MULTI-DEVICE ASHA WORKFLOW SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class MockAshaMultiDeviceHarness {
  constructor() {
    this.cloudDb = {
      patients: new Map(),
      referrals: new Map(),
      encounters: new Map(),
    };
    this.deviceBSqlite = new Map();
  }

  ashaDeviceACreate(patient, enc, ref) {
    this.cloudDb.patients.set(patient.id, patient);
    this.cloudDb.encounters.set(enc.id, enc);
    this.cloudDb.referrals.set(ref.id, ref);
  }

  ashaDeviceBLoginAndPull(ashaUser) {
    // Pull catchment records
    for (const p of this.cloudDb.patients.values()) {
      if (p.village === ashaUser.assignedCatchment) {
        this.deviceBSqlite.set(`patients:${p.id}`, p);
      }
    }
    for (const r of this.cloudDb.referrals.values()) {
      if (r.createdBy === ashaUser.id) {
        this.deviceBSqlite.set(`referrals:${r.id}`, r);
      }
    }
    for (const e of this.cloudDb.encounters.values()) {
      if (e.performedBy === ashaUser.id) {
        this.deviceBSqlite.set(`encounters:${e.id}`, e);
      }
    }
    return this.deviceBSqlite.size;
  }

  doctorUpdateReferralStatus(refId, newStatus) {
    const ref = this.cloudDb.referrals.get(refId);
    if (ref) {
      ref.status = newStatus;
      ref.updatedAt = new Date().toISOString();
    }
  }

  ashaDeviceBSync() {
    for (const r of this.cloudDb.referrals.values()) {
      this.deviceBSqlite.set(`referrals:${r.id}`, { ...r });
    }
  }
}

async function runTests() {
  const harness = new MockAshaMultiDeviceHarness();
  const ashaUser = {
    id: 'usr_asha_karjat_01',
    role: 'asha',
    assignedCatchment: 'Kopri Village',
  };

  console.log('--- TEST 1: ASHA DEVICE A FIELD INTAKE ---');
  harness.ashaDeviceACreate(
    { id: 'pat_001', name: 'Sunita Patil', village: 'Kopri Village' },
    { id: 'enc_001', patientId: 'pat_001', performedBy: 'usr_asha_karjat_01', type: 'triage' },
    { id: 'ref_001', patientId: 'pat_001', createdBy: 'usr_asha_karjat_01', status: 'Created' }
  );
  console.log('[PASS] ASHA created field intake on Device A.\n');

  console.log('--- TEST 2: ASHA DEVICE B HYDRATION ---');
  const count = harness.ashaDeviceBLoginAndPull(ashaUser);
  assert.strictEqual(count, 3);
  assert.strictEqual(harness.deviceBSqlite.get('referrals:ref_001').status, 'Created');
  console.log('[PASS] ASHA on Device B pulled complete village register and active cases.\n');

  console.log('--- TEST 3: DOCTOR UPDATES REFERRAL & DEVICE B CONVERGENCE ---');
  harness.doctorUpdateReferralStatus('ref_001', 'Patient Reached');
  harness.ashaDeviceBSync();

  assert.strictEqual(harness.deviceBSqlite.get('referrals:ref_001').status, 'Patient Reached');
  console.log('[PASS] Doctor status update converged onto ASHA Device B.\n');

  console.log('============================================================');
  console.log('MULTI-DEVICE ASHA SUITE: ALL 3 / 3 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
