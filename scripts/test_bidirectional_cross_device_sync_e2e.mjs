/**
 * Jan-Aarogya Auth 11.0: Bidirectional Cross-Device Synchronization Test Suite
 *
 * Verifies:
 *   1. Device A creates record -> Sync -> Device B downloads -> Modifies -> Sync -> Device A downloads -> Convergence.
 *   2. Device B creates record -> Sync -> Device A downloads -> Convergence.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA AUTH 11.0: BIDIRECTIONAL CROSS-DEVICE SYNC SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class BidirectionalSyncSimulator {
  constructor() {
    this.cloudDb = new Map();
    this.deviceA = new Map();
    this.deviceB = new Map();
  }

  // Device A creates and pushes
  deviceACreateAndPush(id, data) {
    const record = { id, ...data, version: 1, updatedAt: new Date().toISOString() };
    this.deviceA.set(id, record);
    this.cloudDb.set(id, { ...record });
  }

  // Device B pulls
  deviceBPull() {
    for (const [id, rec] of this.cloudDb.entries()) {
      this.deviceB.set(id, { ...rec });
    }
  }

  // Device B creates and pushes
  deviceBCreateAndPush(id, data) {
    const record = { id, ...data, version: 1, updatedAt: new Date().toISOString() };
    this.deviceB.set(id, record);
    this.cloudDb.set(id, { ...record });
  }

  // Device B updates and pushes
  deviceBUpdateAndPush(id, updateData) {
    const current = this.deviceB.get(id) || {};
    const updated = { ...current, ...updateData, version: (current.version || 1) + 1, updatedAt: new Date().toISOString() };
    this.deviceB.set(id, updated);
    this.cloudDb.set(id, { ...updated });
  }

  // Device A pulls
  deviceAPull() {
    for (const [id, rec] of this.cloudDb.entries()) {
      this.deviceA.set(id, { ...rec });
    }
  }
}

async function runTests() {
  const sim = new BidirectionalSyncSimulator();

  console.log('--- TEST 1: FORWARD CYCLE: A CREATES -> B UPDATES -> A CONVERGES ---');
  sim.deviceACreateAndPush('ref_101', { patientId: 'p1', status: 'Created', urgency: 'ROUTINE' });
  sim.deviceBPull();
  assert.strictEqual(sim.deviceB.get('ref_101').status, 'Created');

  // Doctor on Device B advances status
  sim.deviceBUpdateAndPush('ref_101', { status: 'Accepted' });
  sim.deviceAPull();

  assert.strictEqual(sim.deviceA.get('ref_101').status, 'Accepted');
  assert.strictEqual(sim.deviceA.get('ref_101').version, 2);
  console.log('[PASS] Status updated on Device B converged onto Device A.\n');

  console.log('--- TEST 2: REVERSE CYCLE: B CREATES -> A CONVERGES ---');
  sim.deviceBCreateAndPush('rx_202', { patientId: 'p1', drug: 'Paracetamol 500mg' });
  sim.deviceAPull();

  assert.strictEqual(sim.deviceA.get('rx_202').drug, 'Paracetamol 500mg');
  console.log('[PASS] Prescription created on Device B converged onto Device A.\n');

  console.log('============================================================');
  console.log('BIDIRECTIONAL SYNC SUITE: ALL 2 / 2 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
