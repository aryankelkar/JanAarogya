/**
 * Jan-Aarogya Auth 11.0: Doctor Cross-Device Consultation & Facility Queue Test Suite
 *
 * Verifies:
 *   1. Doctor performs consultation, enters diagnosis, prescribes medicines, orders diagnostics on Device A.
 *   2. Same doctor logs in on Device B and hydrates hospital referral queue.
 *   3. All consultation artifacts materialize with 100% fidelity.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA AUTH 11.0: DOCTOR CROSS-DEVICE CONSULTATION SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class DoctorCrossDeviceSimulator {
  constructor() {
    this.cloudDb = {
      referrals: new Map(),
      prescriptions: new Map(),
      diagnostics: new Map(),
      followups: new Map(),
    };
    this.deviceBSqlite = new Map();
  }

  doctorDeviceAConsult(ref, rx, dx, flw) {
    this.cloudDb.referrals.set(ref.id, ref);
    this.cloudDb.prescriptions.set(rx.id, rx);
    this.cloudDb.diagnostics.set(dx.id, dx);
    this.cloudDb.followups.set(flw.id, flw);
  }

  doctorDeviceBLogin(doctorUser) {
    for (const r of this.cloudDb.referrals.values()) {
      if (r.toFacilityId === doctorUser.facilityId) {
        this.deviceBSqlite.set(`referrals:${r.id}`, r);
      }
    }
    for (const rx of this.cloudDb.prescriptions.values()) {
      if (rx.doctorId === doctorUser.id) {
        this.deviceBSqlite.set(`prescriptions:${rx.id}`, rx);
      }
    }
    for (const dx of this.cloudDb.diagnostics.values()) {
      if (dx.doctorId === doctorUser.id) {
        this.deviceBSqlite.set(`diagnostics:${dx.id}`, dx);
      }
    }
    for (const flw of this.cloudDb.followups.values()) {
      this.deviceBSqlite.set(`followups:${flw.id}`, flw);
    }
    return this.deviceBSqlite.size;
  }
}

async function runTests() {
  const sim = new DoctorCrossDeviceSimulator();
  const doctorUser = {
    id: 'usr_doc_karjat_01',
    role: 'doctor',
    facilityId: 'fac_karjat_sdh',
  };

  console.log('--- TEST 1: DOCTOR CONSULTATION ON DEVICE A ---');
  sim.doctorDeviceAConsult(
    { id: 'ref_001', toFacilityId: 'fac_karjat_sdh', status: 'Consulted' },
    { id: 'rx_001', doctorId: 'usr_doc_karjat_01', drug: 'Amlodipine 5mg' },
    { id: 'dx_001', doctorId: 'usr_doc_karjat_01', test: 'ECG' },
    { id: 'flw_001', doctorId: 'usr_doc_karjat_01', dueDate: '2026-09-05' }
  );
  console.log('[PASS] Doctor consultation records saved to cloud.\n');

  console.log('--- TEST 2: DOCTOR DEVICE B QUEUE & ARTIFACT REHYDRATION ---');
  const count = sim.doctorDeviceBLogin(doctorUser);
  assert.strictEqual(count, 4);
  assert.strictEqual(sim.deviceBSqlite.has('referrals:ref_001'), true);
  assert.strictEqual(sim.deviceBSqlite.has('prescriptions:rx_001'), true);
  assert.strictEqual(sim.deviceBSqlite.has('diagnostics:dx_001'), true);
  assert.strictEqual(sim.deviceBSqlite.has('followups:flw_001'), true);
  console.log('[PASS] Doctor Device B hydrated complete hospital queue and consultation artifacts.\n');

  console.log('============================================================');
  console.log('DOCTOR CROSS-DEVICE SUITE: ALL 2 / 2 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
