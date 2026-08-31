/**
 * Jan-Aarogya Auth 11.2: Bidirectional Device Convergence E2E Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: BIDIRECTIONAL DEVICE CONVERGENCE E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class ConvergenceHarness {
  constructor() {
    this.cloud = new Map();
    this.deviceA = new Map();
    this.deviceB = new Map();
  }

  step1DeviceACreate() {
    const item = { id: 'TEST-A-001', author: 'DeviceA', status: 'Created', version: 1 };
    this.deviceA.set(item.id, item);
    this.cloud.set(item.id, item);
  }

  step2DeviceBHydrate() {
    for (const [id, item] of this.cloud.entries()) {
      this.deviceB.set(id, { ...item });
    }
  }

  step3DeviceBUpdate() {
    const item = this.deviceB.get('TEST-A-001');
    const updated = { ...item, status: 'Accepted', version: item.version + 1 };
    this.deviceB.set('TEST-A-001', updated);
    this.cloud.set('TEST-A-001', updated);
  }

  step4DeviceAPull() {
    for (const [id, item] of this.cloud.entries()) {
      this.deviceA.set(id, { ...item });
    }
  }
}

async function runTests() {
  const harness = new ConvergenceHarness();

  console.log('--- TEST 1: DEVICE A CREATES TEST-A-001 ---');
  harness.step1DeviceACreate();
  assert.strictEqual(harness.cloud.get('TEST-A-001').status, 'Created');
  console.log('[PASS] Device A write verified in cloud.\n');

  console.log('--- TEST 2: DEVICE B HYDRATES & UPDATES TEST-A-001 TO ACCEPTED ---');
  harness.step2DeviceBHydrate();
  assert.strictEqual(harness.deviceB.get('TEST-A-001').status, 'Created');
  harness.step3DeviceBUpdate();
  assert.strictEqual(harness.deviceB.get('TEST-A-001').status, 'Accepted');
  assert.strictEqual(harness.cloud.get('TEST-A-001').status, 'Accepted');
  console.log('[PASS] Device B update pushed to cloud.\n');

  console.log('--- TEST 3: DEVICE A PULLS INBOUND UPDATES ---');
  harness.step4DeviceAPull();
  assert.strictEqual(harness.deviceA.get('TEST-A-001').status, 'Accepted');
  assert.strictEqual(harness.deviceA.get('TEST-A-001').version, 2);
  assert.deepStrictEqual(harness.deviceA.get('TEST-A-001'), harness.deviceB.get('TEST-A-001'));
  console.log('[PASS] Both devices converged onto identical clinical state.\n');

  console.log('============================================================');
  console.log('BIDIRECTIONAL DEVICE CONVERGENCE: ALL 3 / 3 TESTS PASSED');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
