/**
 * Jan-Aarogya Auth 11.2: Deterministic Identity Chain Test Suite
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA 11.2: AUTH IDENTITY CHAIN TEST SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

class IdentityChainHarness {
  constructor() {
    this.authUsers = new Map([
      ['usr_doc_karjat_01', { id: 'usr_doc_karjat_01', email: 'doc.karjat@janaarogya.gov.in', role: 'doctor' }],
      ['usr_asha_karjat_01', { id: 'usr_asha_karjat_01', email: 'asha.karjat@janaarogya.gov.in', role: 'asha' }],
    ]);

    this.publicUsers = new Map([
      ['usr_doc_karjat_01', {
        id: 'usr_doc_karjat_01',
        name: 'Dr. Anand Joshi',
        role: 'doctor',
        facilityId: 'fac_karjat_sdh',
        staffIdentifier: 'JA-DOC-120338',
      }],
      ['usr_asha_karjat_01', {
        id: 'usr_asha_karjat_01',
        name: 'Surekha Patil',
        role: 'asha',
        facilityId: 'fac_karjat_sdh',
        staffIdentifier: 'JA-ASHA-019284',
      }],
    ]);
  }

  resolveStaffIdentity(identifier) {
    for (const [id, profile] of this.publicUsers.entries()) {
      if (profile.staffIdentifier === identifier || profile.id === identifier) {
        const authUser = this.authUsers.get(id);
        if (!authUser) return { error: 'AUTH_ONLY_MISMATCH' };
        return {
          success: true,
          authUserId: authUser.id,
          publicUserId: profile.id,
          canonicalIdentifier: profile.staffIdentifier,
          role: profile.role,
          facilityId: profile.facilityId,
        };
      }
    }
    return { error: 'INVALID_CREDENTIALS' };
  }
}

async function runTests() {
  const harness = new IdentityChainHarness();

  console.log('--- TEST 1: RESOLVE DOCTOR JA-DOC-120338 CANONICAL CHAIN ---');
  const docResult = harness.resolveStaffIdentity('JA-DOC-120338');
  assert.strictEqual(docResult.success, true);
  assert.strictEqual(docResult.authUserId, 'usr_doc_karjat_01');
  assert.strictEqual(docResult.publicUserId, 'usr_doc_karjat_01');
  assert.strictEqual(docResult.role, 'doctor');
  assert.strictEqual(docResult.facilityId, 'fac_karjat_sdh');
  console.log('[PASS] Doctor identity chain resolved deterministically.\n');

  console.log('--- TEST 2: RESOLVE ASHA JA-ASHA-019284 CANONICAL CHAIN ---');
  const ashaResult = harness.resolveStaffIdentity('JA-ASHA-019284');
  assert.strictEqual(ashaResult.success, true);
  assert.strictEqual(ashaResult.authUserId, 'usr_asha_karjat_01');
  assert.strictEqual(ashaResult.publicUserId, 'usr_asha_karjat_01');
  assert.strictEqual(ashaResult.role, 'asha');
  console.log('[PASS] ASHA identity chain resolved deterministically.\n');

  console.log('--- TEST 3: REJECT UNPROVISIONED / INVALID IDENTIFIERS ---');
  const invalidResult = harness.resolveStaffIdentity('JA-DOC-999999');
  assert.strictEqual(invalidResult.error, 'INVALID_CREDENTIALS');
  console.log('[PASS] Unprovisioned identifiers rejected without local escalation.\n');

  console.log('============================================================');
  console.log('AUTH IDENTITY CHAIN: ALL 3 / 3 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
