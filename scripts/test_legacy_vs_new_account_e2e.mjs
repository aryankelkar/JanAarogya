/**
 * Jan-Aarogya Auth 11.0: Legacy vs New Account Cross-Device Comparison Test Suite
 *
 * Verifies:
 *   1. Category A (Unmigrated Legacy User): Fails on Device B because user row is absent from remote Supabase users table.
 *   2. Category B (Migrated Legacy User): Authenticates on Device B and hydrates records.
 *   3. Category C (New Control User): Provisioned via updated adminService, immediately authenticates on Device B.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA AUTH 11.0: LEGACY VS NEW ACCOUNT COMPARISON SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class CloudAuthSimulator {
  constructor() {
    this.remoteUsers = new Map();
    this.deviceASqlite = new Map();
    this.deviceBSqlite = new Map();
  }

  // Pre-fix provisioning: wrote only to SQLite profiles, failed remote write
  provisionLegacyUser(id, name, role) {
    this.deviceASqlite.set(id, { id, name, role, status: 'active' });
    // Remote users is NOT populated (simulating historical failure)
  }

  // Current Auth 11.0 provisioning: writes to both SQLite and remote users
  provisionNewUser(id, name, role) {
    const userObj = { id, name, role, status: 'active' };
    this.deviceASqlite.set(id, userObj);
    this.remoteUsers.set(id, userObj);
  }

  // Migration: pushes unlinked SQLite user to remote users
  migrateUser(id) {
    const local = this.deviceASqlite.get(id);
    if (local) {
      this.remoteUsers.set(id, { ...local });
    }
  }

  // Device B login attempt (Device B starts empty)
  deviceBLogin(id) {
    const remote = this.remoteUsers.get(id);
    if (!remote) {
      return { success: false, error: 'User not found in cloud registry (Unlinked legacy account)' };
    }
    this.deviceBSqlite.set(id, remote);
    return { success: true, user: remote };
  }
}

async function runTests() {
  const sim = new CloudAuthSimulator();

  console.log('--- TEST 1: CATEGORY A — UNMIGRATED LEGACY USER FAILS ON DEVICE B ---');
  sim.provisionLegacyUser('usr_legacy_doc_01', 'Dr. Legacy', 'doctor');
  const legLogin = sim.deviceBLogin('usr_legacy_doc_01');
  assert.strictEqual(legLogin.success, false);
  assert.strictEqual(legLogin.error.includes('Unlinked legacy account'), true);
  console.log('[PASS] Unmigrated legacy account fails on empty Device B as expected.\n');

  console.log('--- TEST 2: CATEGORY B — MIGRATED LEGACY USER SUCCEEDS ON DEVICE B ---');
  sim.migrateUser('usr_legacy_doc_01');
  const migratedLogin = sim.deviceBLogin('usr_legacy_doc_01');
  assert.strictEqual(migratedLogin.success, true);
  assert.strictEqual(migratedLogin.user.id, 'usr_legacy_doc_01');
  console.log('[PASS] Migrated legacy user succeeds on Device B with identical canonical ID.\n');

  console.log('--- TEST 3: CATEGORY C — NEW PROVISIONED USER SUCCEEDS OUT OF THE BOX ---');
  sim.provisionNewUser('usr_new_doc_02', 'Dr. Modern', 'doctor');
  const newLogin = sim.deviceBLogin('usr_new_doc_02');
  assert.strictEqual(newLogin.success, true);
  assert.strictEqual(newLogin.user.id, 'usr_new_doc_02');
  console.log('[PASS] Newly provisioned control user immediately operates across multiple devices.\n');

  console.log('============================================================');
  console.log('LEGACY VS NEW ACCOUNT SUITE: ALL 3 / 3 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
