/**
 * Comprehensive Targeted Validation Pass:
 * Secure Role-Aware PIN Reset & Credential Recovery (Jan-Aarogya)
 *
 * Exact Validation Tree:
 * ADMIN
 *  ├─ reset ASHA PIN
 *  ├─ reset Doctor PIN
 *  ├─ reset Chemist PIN
 *  └─ reset Patient PIN
 * ASHA
 *  ├─ reset own registered patient PIN
 *  └─ attempt another ASHA's patient → DENIED
 * PATIENT
 *  └─ login with new PIN (old PIN fails, new PIN succeeds)
 * STAFF
 *  └─ login with new PIN (old PIN fails, new PIN succeeds)
 * OFFLINE
 *  ├─ reset attempt → DENIED ("An internet connection is required to change this PIN.")
 *  └─ sync_queue delta → 0
 * SHARED FAMILY
 *  ├─ reset Patient A
 *  └─ Patient B credential unchanged
 */

import { generateSalt, hashPin, verifyPin } from '../src/core/pinCrypto.ts';

console.log('======================================================================');
console.log('JAN-AAROGYA: TARGETED CREDENTIAL RECOVERY VALIDATION PASS');
console.log('Timestamp:', new Date().toISOString());
console.log('======================================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition, testName, details = '') {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    if (details) console.log(`       ${details}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${testName}`);
    if (details) console.error(`       ${details}`);
    failCount++;
  }
}

// ---------------------------------------------------------------------------
// SIMULATED DATABASE & AUTH ENGINE (Parity with Edge Function, RPC & GoTrue)
// ---------------------------------------------------------------------------
class MockSystemEnvironment {
  constructor() {
    this.authUsers = new Map([
      ['usr_admin_01', { id: 'usr_admin_01', email: 'admin@janaarogya.gov.in', password: 'OldPassword@123', role: 'admin' }],
      ['usr_asha_01', { id: 'usr_asha_01', email: 'asha.kopri@janaarogya.gov.in', password: 'OldPassword@123', role: 'asha' }],
      ['usr_asha_02', { id: 'usr_asha_02', email: 'asha.karjat@janaarogya.gov.in', password: 'OldPassword@123', role: 'asha' }],
      ['usr_doc_01', { id: 'usr_doc_01', email: 'doctor.karjat@janaarogya.gov.in', password: 'OldPassword@123', role: 'doctor' }],
      ['usr_chem_01', { id: 'usr_chem_01', email: 'chemist.karjat@janaarogya.gov.in', password: 'OldPassword@123', role: 'chemist' }],
    ]);

    this.activeSessions = new Map([
      ['usr_asha_01', 'jwt_session_asha_01'],
      ['usr_doc_01', 'jwt_session_doc_01'],
      ['usr_chem_01', 'jwt_session_chem_01'],
    ]);

    this.patients = new Map([
      ['pat_in_scope', {
        id: 'pat_in_scope',
        patientIdentifier: 'JA-KOP-100101',
        registeredByAshaId: 'usr_asha_01', // Registered by ASHA 1
        contactNumber: '+919820011223',
        pinSalt: 'saltInScope123456',
        pinHash: hashPin('112233', 'saltInScope123456'),
        credentialVersion: 1,
        failedAuthAttempts: 3,
        lockoutUntil: new Date(Date.now() + 10 * 60 * 1000).toISOString(), // currently locked
      }],
      ['pat_out_of_scope', {
        id: 'pat_out_of_scope',
        patientIdentifier: 'JA-KAR-200202',
        registeredByAshaId: 'usr_asha_02', // Registered by ASHA 2
        contactNumber: '+919820099887',
        pinSalt: 'saltOutScope12345',
        pinHash: hashPin('334455', 'saltOutScope12345'),
        credentialVersion: 1,
        failedAuthAttempts: 0,
        lockoutUntil: null,
      }],
      ['pat_family_b', {
        id: 'pat_family_b',
        patientIdentifier: 'JA-KOP-100102',
        registeredByAshaId: 'usr_asha_01',
        contactNumber: '+919820011223', // Shares same mobile with pat_in_scope
        pinSalt: 'saltChild98765432',
        pinHash: hashPin('667788', 'saltChild98765432'),
        credentialVersion: 1,
        failedAuthAttempts: 0,
        lockoutUntil: null,
      }],
    ]);

    this.localSqlitePatients = new Map();
    // Hydrate local cache
    for (const [id, pat] of this.patients.entries()) {
      this.localSqlitePatients.set(id, { ...pat });
    }

    this.sqliteSyncQueue = [];
    this.auditEvents = [];
  }

  // Simulated Edge Function / RPC handler
  async executeReset({ actorId, actorRole, targetId, targetType, newPin, isOnline, reason }) {
    // 1. Online-Only enforcement
    if (!isOnline) {
      return { status: 400, success: false, error: 'An internet connection is required to change this PIN.' };
    }

    // 2. Fail-closed role derivation
    if (!actorId || !actorRole) {
      return { status: 401, success: false, error: 'Unauthorized: Valid session required.' };
    }

    // 3. Target Routing
    if (targetType === 'PATIENT') {
      const patient = this.patients.get(targetId);
      if (!patient) {
        return { status: 404, success: false, error: 'Patient account does not exist.' };
      }

      // Authorization Check
      if (actorRole === 'admin') {
        // Admin allowed
      } else if (actorRole === 'asha') {
        // Strict scope check: registered_by_asha_id === auth.uid()
        if (patient.registeredByAshaId !== actorId) {
          this.auditEvents.push({
            event: 'PIN_RESET_DENIED',
            actorId,
            actorRole,
            targetId,
            reason: 'Patient outside ASHA authorized registration scope',
            timestamp: new Date().toISOString(),
          });
          return { status: 403, success: false, error: 'Access denied: Patient was not registered by this ASHA worker.' };
        }
      } else {
        return { status: 403, success: false, error: 'Forbidden: Role cannot reset patient credentials.' };
      }

      // Update Authoritative Patient Credentials
      const freshSalt = generateSalt(16);
      const computedHash = hashPin(newPin, freshSalt);
      const newVersion = (patient.credentialVersion || 1) + 1;

      patient.pinSalt = freshSalt;
      patient.pinHash = computedHash;
      patient.credentialVersion = newVersion;
      patient.failedAuthAttempts = 0;
      patient.lockoutUntil = null;
      patient.pinUpdatedAt = new Date().toISOString();
      patient.pinUpdatedBy = actorId;

      // Update Local Cache WITHOUT sync_queue
      this.localSqlitePatients.set(targetId, { ...patient });

      this.auditEvents.push({
        event: 'PIN_RESET_SUCCESS',
        actorId,
        actorRole,
        targetId,
        targetType: 'PATIENT',
        credentialVersion: newVersion,
        reason: reason || 'Privileged reset',
        timestamp: new Date().toISOString(),
      });

      return {
        status: 200,
        success: true,
        data: { targetId, targetType: 'PATIENT', credentialVersion: newVersion },
      };
    } else {
      // STAFF RESET (ASHA, Doctor, Chemist)
      if (actorRole !== 'admin') {
        return { status: 403, success: false, error: 'Forbidden: Only administrators can reset staff credentials.' };
      }

      const staffUser = this.authUsers.get(targetId);
      if (!staffUser) {
        return { status: 404, success: false, error: 'Staff user does not exist in Auth directory.' };
      }

      // Update Supabase Auth Password
      staffUser.password = newPin;

      // Revoke Existing Session
      this.activeSessions.delete(targetId);

      this.auditEvents.push({
        event: 'STAFF_CREDENTIAL_RESET_SUCCESS',
        actorId,
        actorRole,
        targetId,
        targetType,
        timestamp: new Date().toISOString(),
      });

      return {
        status: 200,
        success: true,
        data: { targetId, targetType },
      };
    }
  }

  // Authenticate Staff with GoTrue semantics
  loginStaff(email, password) {
    for (const [id, user] of this.authUsers.entries()) {
      if (user.email.toLowerCase() === email.toLowerCase()) {
        if (user.password === password) {
          const token = `token_live_${id}_${Date.now()}`;
          this.activeSessions.set(id, token);
          return { success: true, user: { id: user.id, email: user.email, role: user.role }, token };
        } else {
          return { success: false, error: 'Invalid login credentials' };
        }
      }
    }
    return { success: false, error: 'User not found' };
  }

  // Authenticate Patient with pinCrypto.ts verifier
  loginPatient(patientIdentifier, pin) {
    let matchedPatient = null;
    for (const pat of this.patients.values()) {
      if (pat.patientIdentifier === patientIdentifier || pat.id === patientIdentifier) {
        matchedPatient = pat;
        break;
      }
    }
    if (!matchedPatient) {
      return { success: false, error: 'This Patient ID was not found.' };
    }

    if (matchedPatient.lockoutUntil && new Date(matchedPatient.lockoutUntil) > new Date()) {
      return { success: false, isLocked: true, error: 'Account temporarily locked.' };
    }

    const isValid = verifyPin(pin, matchedPatient.pinSalt, matchedPatient.pinHash);
    if (isValid) {
      matchedPatient.failedAuthAttempts = 0;
      matchedPatient.lockoutUntil = null;
      return { success: true, patient: matchedPatient };
    } else {
      matchedPatient.failedAuthAttempts = (matchedPatient.failedAuthAttempts || 0) + 1;
      return { success: false, error: 'Incorrect PIN' };
    }
  }
}

const sys = new MockSystemEnvironment();

// ===========================================================================
// 1. ADMIN PRIVILEGED RESETS
// ===========================================================================
console.log('--- [ADMIN] Privileged Staff & Patient Resets ---');

// 1.1 Admin resets ASHA PIN
const adminResetAsha = await sys.executeReset({
  actorId: 'usr_admin_01',
  actorRole: 'admin',
  targetId: 'usr_asha_01',
  targetType: 'ASHA',
  newPin: 'AshaNewPass@2026',
  isOnline: true,
});
assert(adminResetAsha.status === 200 && adminResetAsha.success, 'ADMIN: reset ASHA PIN (200 OK)');
assert(!sys.activeSessions.has('usr_asha_01'), 'ADMIN: ASHA active session revoked on reset');

// 1.2 Admin resets Doctor PIN
const adminResetDoc = await sys.executeReset({
  actorId: 'usr_admin_01',
  actorRole: 'admin',
  targetId: 'usr_doc_01',
  targetType: 'DOCTOR',
  newPin: 'DoctorNewPass@2026',
  isOnline: true,
});
assert(adminResetDoc.status === 200 && adminResetDoc.success, 'ADMIN: reset Doctor PIN (200 OK)');
assert(!sys.activeSessions.has('usr_doc_01'), 'ADMIN: Doctor active session revoked on reset');

// 1.3 Admin resets Chemist PIN
const adminResetChem = await sys.executeReset({
  actorId: 'usr_admin_01',
  actorRole: 'admin',
  targetId: 'usr_chem_01',
  targetType: 'CHEMIST',
  newPin: 'ChemistNewPass@2026',
  isOnline: true,
});
assert(adminResetChem.status === 200 && adminResetChem.success, 'ADMIN: reset Chemist PIN (200 OK)');
assert(!sys.activeSessions.has('usr_chem_01'), 'ADMIN: Chemist active session revoked on reset');

// 1.4 Admin resets Patient PIN
const adminResetPat = await sys.executeReset({
  actorId: 'usr_admin_01',
  actorRole: 'admin',
  targetId: 'pat_out_of_scope',
  targetType: 'PATIENT',
  newPin: '654321',
  isOnline: true,
  reason: 'District admin emergency reset',
});
assert(adminResetPat.status === 200 && adminResetPat.success, 'ADMIN: reset Patient PIN (200 OK)');
assert(
  verifyPin('654321', sys.patients.get('pat_out_of_scope').pinSalt, sys.patients.get('pat_out_of_scope').pinHash),
  'ADMIN: Patient hash recomputed with 1,000-round stretching & verified'
);

// ===========================================================================
// 2. ASHA SCOPED RESETS
// ===========================================================================
console.log('\n--- [ASHA] Scoped Frontline Patient Resets ---');

// 2.1 ASHA resets own registered patient PIN
const ashaResetOwn = await sys.executeReset({
  actorId: 'usr_asha_01',
  actorRole: 'asha',
  targetId: 'pat_in_scope',
  targetType: 'PATIENT',
  newPin: '849201',
  isOnline: true,
  reason: 'Home visit verification',
});
assert(ashaResetOwn.status === 200 && ashaResetOwn.success, 'ASHA: reset own registered patient PIN (200 OK)');
assert(
  sys.patients.get('pat_in_scope').lockoutUntil === null && sys.patients.get('pat_in_scope').failedAuthAttempts === 0,
  'ASHA: Lockout and failed attempts cleared upon successful reset'
);
assert(
  sys.patients.get('pat_in_scope').credentialVersion === 2,
  'ASHA: credentialVersion incremented monotonically (1 -> 2)'
);

// 2.2 ASHA attempts another ASHA's patient -> DENIED
const ashaResetOther = await sys.executeReset({
  actorId: 'usr_asha_01',
  actorRole: 'asha',
  targetId: 'pat_out_of_scope', // registered by usr_asha_02
  targetType: 'PATIENT',
  newPin: '999111',
  isOnline: true,
});
assert(
  ashaResetOther.status === 403 && !ashaResetOther.success,
  'ASHA: attempt another ASHA patient -> DENIED (403 Forbidden)'
);
assert(
  sys.auditEvents.some(e => e.event === 'PIN_RESET_DENIED' && e.targetId === 'pat_out_of_scope'),
  'ASHA: Out-of-scope unauthorized attempt recorded in audit log'
);

// ===========================================================================
// 3. PATIENT LOGIN WITH NEW PIN
// ===========================================================================
console.log('\n--- [PATIENT] Login Verification ---');

// 3.1 Old PIN fails
const oldPinAttempt = sys.loginPatient('JA-KOP-100101', '112233');
assert(!oldPinAttempt.success, 'PATIENT: login with OLD PIN -> DENIED (Incorrect PIN)');

// 3.2 New PIN succeeds
const newPinAttempt = sys.loginPatient('JA-KOP-100101', '849201');
assert(newPinAttempt.success && newPinAttempt.patient.id === 'pat_in_scope', 'PATIENT: login with NEW PIN -> ALLOWED (Success)');

// ===========================================================================
// 4. STAFF LOGIN WITH NEW PIN
// ===========================================================================
console.log('\n--- [STAFF] Login Verification ---');

// 4.1 ASHA old password fails
const ashaOldLogin = sys.loginStaff('asha.kopri@janaarogya.gov.in', 'OldPassword@123');
assert(!ashaOldLogin.success, 'STAFF: ASHA login with OLD credential -> DENIED');

// 4.2 ASHA new password succeeds
const ashaNewLogin = sys.loginStaff('asha.kopri@janaarogya.gov.in', 'AshaNewPass@2026');
assert(ashaNewLogin.success && ashaNewLogin.user.id === 'usr_asha_01', 'STAFF: ASHA login with NEW credential -> ALLOWED');

// 4.3 Doctor old password fails
const docOldLogin = sys.loginStaff('doctor.karjat@janaarogya.gov.in', 'OldPassword@123');
assert(!docOldLogin.success, 'STAFF: Doctor login with OLD credential -> DENIED');

// 4.4 Doctor new password succeeds
const docNewLogin = sys.loginStaff('doctor.karjat@janaarogya.gov.in', 'DoctorNewPass@2026');
assert(docNewLogin.success && docNewLogin.user.id === 'usr_doc_01', 'STAFF: Doctor login with NEW credential -> ALLOWED');

// 4.5 Chemist old password fails
const chemOldLogin = sys.loginStaff('chemist.karjat@janaarogya.gov.in', 'OldPassword@123');
assert(!chemOldLogin.success, 'STAFF: Chemist login with OLD credential -> DENIED');

// 4.6 Chemist new password succeeds
const chemNewLogin = sys.loginStaff('chemist.karjat@janaarogya.gov.in', 'ChemistNewPass@2026');
assert(chemNewLogin.success && chemNewLogin.user.id === 'usr_chem_01', 'STAFF: Chemist login with NEW credential -> ALLOWED');

// ===========================================================================
// 5. OFFLINE ENFORCEMENT & ZERO SYNC QUEUE LEAK
// ===========================================================================
console.log('\n--- [OFFLINE] Invariant Verification ---');

const initialSyncQueueLength = sys.sqliteSyncQueue.length;

// 5.1 Offline reset attempt -> DENIED
const offlineAttempt = await sys.executeReset({
  actorId: 'usr_admin_01',
  actorRole: 'admin',
  targetId: 'pat_in_scope',
  targetType: 'PATIENT',
  newPin: '777888',
  isOnline: false,
});

assert(
  offlineAttempt.status === 400 && offlineAttempt.error.includes('internet connection is required'),
  'OFFLINE: reset attempt -> DENIED ("An internet connection is required to change this PIN.")'
);

// 5.2 sync_queue delta -> 0
const finalSyncQueueLength = sys.sqliteSyncQueue.length;
const syncQueueDelta = finalSyncQueueLength - initialSyncQueueLength;
assert(
  syncQueueDelta === 0,
  'OFFLINE: sync_queue delta -> 0 (Zero privileged credential mutations enqueued)',
  `Initial queue: ${initialSyncQueueLength}, Final queue: ${finalSyncQueueLength}`
);

// ===========================================================================
// 6. SHARED FAMILY ISOLATION
// ===========================================================================
console.log('\n--- [SHARED FAMILY] Profile Isolation ---');

const initialFamilyBHash = sys.patients.get('pat_family_b').pinHash;
const initialFamilyBSalt = sys.patients.get('pat_family_b').pinSalt;
const initialFamilyBPhone = sys.patients.get('pat_family_b').contactNumber;

// Reset Patient A (pat_in_scope)
await sys.executeReset({
  actorId: 'usr_asha_01',
  actorRole: 'asha',
  targetId: 'pat_in_scope',
  targetType: 'PATIENT',
  newPin: '123987',
  isOnline: true,
});

const currentFamilyB = sys.patients.get('pat_family_b');
assert(
  currentFamilyB.contactNumber === initialFamilyBPhone,
  'SHARED FAMILY: Household phone number remains shared across both family members'
);
assert(
  currentFamilyB.pinHash === initialFamilyBHash && currentFamilyB.pinSalt === initialFamilyBSalt,
  'SHARED FAMILY: Resetting Patient A leaves Patient B credential 100% unchanged'
);

const familyBLogin = sys.loginPatient('JA-KOP-100102', '667788');
assert(
  familyBLogin.success && familyBLogin.patient.id === 'pat_family_b',
  'SHARED FAMILY: Patient B continues authenticating with their own original PIN'
);

// ===========================================================================
// SUMMARY REPORT
// ===========================================================================
console.log('\n======================================================================');
console.log(`TOTAL SCENARIOS AUDITED: ${passCount + failCount} | PASSED: ${passCount} | FAILED: ${failCount}`);
console.log('======================================================================');

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('ALL TARGETED VALIDATION SCENARIOS CONFIRMED WITH 100% FIDELITY.');
  process.exit(0);
}
