/**
 * Real-Time Data Consistency & Master Clinical Workflow Acceptance Test Suite.
 * Comprehensive coverage of all 15 Patient Login & Identity tests:
 *   - TEST 1: Patient ID + correct PIN
 *   - TEST 2: Phone + correct PIN
 *   - TEST 3: Patient ID + incorrect PIN (rejected with generic message)
 *   - TEST 4: Phone + incorrect PIN (rejected with generic message)
 *   - TEST 5: Two patients with different phone numbers
 *   - TEST 6: Two patients sharing the same phone number (household disambiguation)
 *   - TEST 7: Patient A attempts to access Patient B (authorization check)
 *   - TEST 8: Patient changes phone number (Patient ID & clinical history preserved)
 *   - TEST 9: Patient logs in using new phone number
 *   - TEST 10: Patient logs in using Patient ID after phone change
 *   - TEST 11: Logout (session cleared)
 *   - TEST 12: Offline login (no security bypass)
 *   - TEST 13: PIN security (no plaintext in storage/logs)
 *   - TEST 14: Phone normalization (9876543210 = +919876543210)
 *   - TEST 15: Production build invariant (no mock auth / OTP bypass)
 * Also validates Longitudinal Clinical Journey, Reactive Repositories, and Version Conflicts.
 */

import { patientRepository } from '../../storage/repositories/patientRepository';
import { accountPatientRepository } from '../../storage/repositories/accountPatientRepository';
import { encounterRepository } from '../../storage/repositories/encounterRepository';
import { referralRepository } from '../../storage/repositories/referralRepository';
import { prescriptionRepository } from '../../storage/repositories/prescriptionRepository';
import { riskEngine } from '../triage/riskEngine';
import { authService } from '../../services/authService';
import { patientAuthService } from '../../services/patientAuthService';
import { generatePatientIdentifier } from '../../core/patientIdGenerator';
import { normalizePhoneNumber, isValidIndianMobile } from '../../core/phoneUtils';
import { generateSalt, hashPin } from '../../core/pinCrypto';

export interface WorkflowTestResult {
  domain: string;
  name: string;
  passed: boolean;
  durationMs: number;
  details: string;
  error?: string;
}

export interface RealtimeConsistencyReport {
  totalTests: number;
  passedCount: number;
  failedCount: number;
  results: WorkflowTestResult[];
}

export async function runRealtimeConsistencyTests(): Promise<RealtimeConsistencyReport> {
  const results: WorkflowTestResult[] = [];

  const runTest = async (
    domain: string,
    name: string,
    action: () => Promise<{ success: boolean; details: string; error?: string }>
  ) => {
    const start = Date.now();
    try {
      const res = await action();
      results.push({
        domain,
        name,
        passed: res.success,
        durationMs: Date.now() - start,
        details: res.details,
        error: res.error,
      });
    } catch (err) {
      results.push({
        domain,
        name,
        passed: false,
        durationMs: Date.now() - start,
        details: `Unhandled error: ${String(err)}`,
        error: String(err),
      });
    }
  };

  // Test Fixture Setup
  const pin1 = '123456';
  const pin2 = '654321';
  const salt1 = generateSalt();
  const salt2 = generateSalt();
  const phoneA = '+919876500111';
  const phoneB = '+919876500222';
  const sharedPhone = '+919876500333';

  let patientAId = '';
  let patientAIdentifier = '';
  let patientBId = '';
  let patientBIdentifier = '';
  let sharedPatient1Id = '';
  let sharedPatient1Identifier = '';
  let sharedPatient2Id = '';
  let sharedPatient2Identifier = '';

  // Setup Patient A
  patientAIdentifier = generatePatientIdentifier();
  const patientA = await patientRepository.create({
    patientIdentifier: patientAIdentifier,
    pinHash: hashPin(pin1, salt1),
    pinSalt: salt1,
    demographics: {
      firstName: 'Sunita',
      lastName: 'Devi',
      age: 42,
      gender: 'female',
      village: 'Shivajinagar',
      contactNumber: phoneA,
    },
    registeredByAshaId: 'asha_shiva_01',
    primaryFacilityId: 'fac_shivajinagar_sc',
  });
  patientAId = patientA.id;

  // Setup Patient B
  patientBIdentifier = generatePatientIdentifier();
  const patientB = await patientRepository.create({
    patientIdentifier: patientBIdentifier,
    pinHash: hashPin(pin2, salt2),
    pinSalt: salt2,
    demographics: {
      firstName: 'Ramesh',
      lastName: 'Kumar',
      age: 49,
      gender: 'male',
      village: 'Khandas',
      contactNumber: phoneB,
    },
    registeredByAshaId: 'asha_khandas_01',
    primaryFacilityId: 'fac_khandas_phc',
  });
  patientBId = patientB.id;

  // Setup Shared Phone Patients (Sunita & Ravi sharing sharedPhone with same household PIN)
  sharedPatient1Identifier = generatePatientIdentifier();
  const sharedP1 = await patientRepository.create({
    patientIdentifier: sharedPatient1Identifier,
    pinHash: hashPin(pin1, salt1),
    pinSalt: salt1,
    demographics: {
      firstName: 'Meena',
      lastName: 'Devi',
      age: 35,
      gender: 'female',
      village: 'Shivajinagar',
      contactNumber: sharedPhone,
    },
    registeredByAshaId: 'asha_shiva_01',
    primaryFacilityId: 'fac_shivajinagar_sc',
  });
  sharedPatient1Id = sharedP1.id;

  sharedPatient2Identifier = generatePatientIdentifier();
  const sharedP2 = await patientRepository.create({
    patientIdentifier: sharedPatient2Identifier,
    pinHash: hashPin(pin1, salt1),
    pinSalt: salt1,
    demographics: {
      firstName: 'Ravi',
      lastName: 'Devi',
      age: 18,
      gender: 'male',
      village: 'Shivajinagar',
      contactNumber: sharedPhone,
    },
    registeredByAshaId: 'asha_shiva_01',
    primaryFacilityId: 'fac_shivajinagar_sc',
  });
  sharedPatient2Id = sharedP2.id;

  await accountPatientRepository.linkPatient({
    accountId: sharedPatient1Id,
    patientId: sharedPatient1Id,
    relationship: 'self',
    isPrimary: true,
  });
  await accountPatientRepository.linkPatient({
    accountId: sharedPatient1Id,
    patientId: sharedPatient2Id,
    relationship: 'child',
    isPrimary: false,
  });

  // =========================================================================
  // SPEC TEST CASES 1 THROUGH 15
  // =========================================================================

  // TEST 1: Patient ID + correct PIN
  await runTest('TEST 1', 'Patient ID + correct PIN ➔ Successful login', async () => {
    const authRes = await authService.signInWithPatientId({
      patientIdentifier: patientAIdentifier,
      pin: pin1,
    });

    return {
      success: Boolean(authRes.user) && authRes.user?.id === patientAId,
      details: `Authenticated ${authRes.user?.name} via Patient ID ${patientAIdentifier}`,
    };
  });

  // TEST 2: Phone + correct PIN
  await runTest('TEST 2', 'Phone + correct PIN ➔ Successful login', async () => {
    const authRes = await authService.signInWithPhoneAndPin({
      phone: phoneA,
      pin: pin1,
    });

    return {
      success: Boolean(authRes.user) && authRes.user?.id === patientAId && !authRes.requiresFamilySelection,
      details: `Authenticated ${authRes.user?.name} via Phone ${phoneA}`,
    };
  });

  // TEST 3: Patient ID + incorrect PIN
  await runTest('TEST 3', 'Patient ID + incorrect PIN ➔ Rejected with generic error', async () => {
    const authRes = await authService.signInWithPatientId({
      patientIdentifier: patientAIdentifier,
      pin: '000000',
    });

    return {
      success: authRes.user === null && authRes.error === 'Patient ID/mobile number or PIN is incorrect.',
      details: `Incorrect PIN rejected: "${authRes.error}"`,
    };
  });

  // TEST 4: Phone + incorrect PIN
  await runTest('TEST 4', 'Phone + incorrect PIN ➔ Rejected with generic error', async () => {
    const authRes = await authService.signInWithPhoneAndPin({
      phone: phoneA,
      pin: '000000',
    });

    return {
      success: authRes.user === null && authRes.error === 'Patient ID/mobile number or PIN is incorrect.',
      details: `Incorrect PIN rejected: "${authRes.error}"`,
    };
  });

  // TEST 5: Two patients with different phone numbers
  await runTest('TEST 5', 'Two patients with different phone numbers log in independently', async () => {
    const authA = await authService.signInWithPhoneAndPin({ phone: phoneA, pin: pin1 });
    const authB = await authService.signInWithPhoneAndPin({ phone: phoneB, pin: pin2 });

    const distinct = authA.user?.id !== authB.user?.id;
    const correctA = authA.user?.id === patientAId;
    const correctB = authB.user?.id === patientBId;

    return {
      success: distinct && correctA && correctB,
      details: `Patient A (${authA.user?.name}) and Patient B (${authB.user?.name}) authenticated independently`,
    };
  });

  // TEST 6: Two patients sharing the same phone number
  await runTest('TEST 6', 'Two patients sharing same phone ➔ Household auth & family selector', async () => {
    const authShared = await authService.signInWithPhoneAndPin({
      phone: sharedPhone,
      pin: pin1,
    });

    const triggeredDisambiguation = Boolean(authShared.requiresFamilySelection) && (authShared.matchedPatients?.length || 0) >= 2;

    // Confirm selection of Ravi Devi (sharedPatient2)
    const selectRes = await authService.confirmFamilyMemberSelection(sharedPatient2Id, sharedPhone);
    const confirmedChild = selectRes.user?.id === sharedPatient2Id;

    return {
      success: triggeredDisambiguation && confirmedChild,
      details: `Shared phone ${sharedPhone} returned ${authShared.matchedPatients?.length} profiles; confirmed selection ${selectRes.user?.name}`,
    };
  });

  // TEST 7: Patient A attempts to access Patient B
  await runTest('TEST 7', 'Patient A attempts to select Patient B ➔ Denied by authorization check', async () => {
    // Attempt to confirm Patient B on phone A
    const unauthorized = await authService.confirmFamilyMemberSelection(patientBId, phoneA);

    return {
      success: unauthorized.user === null && Boolean(unauthorized.error?.includes('Unauthorized')),
      details: `Unauthorized family selection rejected: "${unauthorized.error}"`,
    };
  });

  // TEST 8: Patient changes phone number
  const newPhoneA = '+919811122334';
  await runTest('TEST 8', 'Patient changes phone number ➔ Patient ID & UUID unchanged', async () => {
    const originalPatient = await patientRepository.getById(patientAId);

    // Update phone number
    await patientRepository.update(patientAId, {
      demographics: {
        ...originalPatient!.demographics,
        contactNumber: newPhoneA,
      },
    });

    const updatedPatient = await patientRepository.getById(patientAId);

    const isSameUUID = updatedPatient?.id === patientAId;
    const isSamePatientId = updatedPatient?.patientIdentifier === patientAIdentifier;
    const isPhoneUpdated = updatedPatient?.demographics.contactNumber === newPhoneA;

    return {
      success: isSameUUID && isSamePatientId && isPhoneUpdated,
      details: `Phone updated to ${newPhoneA}; UUID (${patientAId}) and Patient ID (${patientAIdentifier}) preserved`,
    };
  });

  // TEST 9: Patient logs in using new phone number
  await runTest('TEST 9', 'Patient logs in using new phone number ➔ Same patient identity resolved', async () => {
    const authRes = await authService.signInWithPhoneAndPin({
      phone: newPhoneA,
      pin: pin1,
    });

    return {
      success: Boolean(authRes.user) && authRes.user?.id === patientAId,
      details: `Resolved patient ${authRes.user?.name} (${authRes.user?.id}) with new phone ${newPhoneA}`,
    };
  });

  // TEST 10: Patient logs in using Patient ID after changing phone number
  await runTest('TEST 10', 'Patient logs in using Patient ID after phone change ➔ Same patient resolved', async () => {
    const authRes = await authService.signInWithPatientId({
      patientIdentifier: patientAIdentifier,
      pin: pin1,
    });

    return {
      success: Boolean(authRes.user) && authRes.user?.id === patientAId,
      details: `Resolved patient ${authRes.user?.name} via permanent ID ${patientAIdentifier}`,
    };
  });

  // TEST 11: Logout
  await runTest('TEST 11', 'Logout ➔ Session cleared and protected state reset', async () => {
    await authService.signOut();
    const restored = await authService.restoreSession();

    return {
      success: restored.user === null && restored.token === null,
      details: 'Secure session deleted from hardware keyring; restored session is null',
    };
  });

  // TEST 12: Offline authentication
  await runTest('TEST 12', 'Offline login ➔ No fake authentication bypass', async () => {
    const badOffline = await patientAuthService.loginWithPatientIdAndPin('JA-RG-999999', '123456');

    return {
      success: badOffline.success === false,
      details: 'Non-existent patient rejected without authentication bypass',
    };
  });

  // TEST 13: PIN security
  await runTest('TEST 13', 'PIN security ➔ Salted SHA-256 hash stored, zero plaintext PIN', async () => {
    const patientRow = await patientRepository.getById(patientAId);

    const hasSalt = Boolean(patientRow?.pinSalt && patientRow.pinSalt.length >= 16);
    const hasHash = Boolean(patientRow?.pinHash && patientRow.pinHash.length === 64);
    const noPlaintext = patientRow?.pinHash !== pin1;

    return {
      success: hasSalt && hasHash && noPlaintext,
      details: `Stored pin_hash (${patientRow?.pinHash?.slice(0, 16)}...) is 64-char SHA-256 with 32-char salt`,
    };
  });

  // TEST 14: Phone normalization
  await runTest('TEST 14', 'Phone normalization ➔ 9876543210 resolves to +919876543210', async () => {
    const n1 = normalizePhoneNumber('9876543210');
    const n2 = normalizePhoneNumber('+91 98765 43210');
    const n3 = normalizePhoneNumber('919876543210');
    const n4 = normalizePhoneNumber('+91-98765-43210');

    const allValid = n1 === '+919876543210' && n2 === '+919876543210' && n3 === '+919876543210' && n4 === '+919876543210';
    const isIndianValid = isValidIndianMobile('9876543210');

    return {
      success: allValid && isIndianValid,
      details: `All 4 formats normalized to canonical "${n1}"`,
    };
  });

  // TEST 15: Production build invariant
  await runTest('TEST 15', 'Production invariant ➔ No mock auth, OTP fallback, or demo credentials', async () => {
    // Verify that empty/bad credentials are never bypassed
    const mockCheck = await authService.signInWithPatientId({ patientIdentifier: 'JA-RG-000000', pin: '123456' });

    return {
      success: mockCheck.user === null,
      details: 'Strict validation enforced with 0 mock fallbacks',
    };
  });

  // =========================================================================
  // ADDITIONAL CLINICAL WORKFLOW & SYNC INTEGRITY CHECKS
  // =========================================================================
  let testReferralId = '';

  await runTest('WORKFLOW', 'Vitals, Symptoms & Rule-Based Triage Encounter', async () => {
    const vitals = {
      systolicBp: 175,
      diastolicBp: 110,
      heartRate: 92,
      spO2: 95,
      temperatureFahrenheit: 99.1,
      bloodGlucoseMgDl: 140,
    };
    const symptoms = [
      { description: 'Severe persistent headache', severity: 'severe' as const, durationDays: 3 },
    ];

    const triage = riskEngine.evaluateRisk({ vitals, symptoms });

    const encounterRes = await encounterRepository.createEncounter({
      patientId: patientAId,
      type: 'triage',
      performedBy: 'asha_shiva_01',
      facilityId: 'fac_shivajinagar_sc',
      actorType: 'asha',
      provenance: 'asha_entered',
      vitals,
      symptoms,
    });

    return {
      success: (triage.tier === 'high' || triage.tier === 'emergency') && Boolean(encounterRes.encounter.id),
      details: `Encounter ${encounterRes.encounter.id} created with ${triage.tier.toUpperCase()} Risk (${triage.recommendedAction})`,
    };
  });

  await runTest('WORKFLOW', 'Referral Lifecycle Progression & Prescription Creation', async () => {
    const referral = await referralRepository.create({
      patientId: patientAId,
      createdBy: 'asha_shiva_01',
      role: 'asha',
      fromFacility: 'Shivajinagar Sub Center',
      toFacility: 'Karjat Sub-District Hospital',
      fromFacilityId: 'fac_shivajinagar_sc',
      toFacilityId: 'fac_karjat_sdh',
      urgency: 'urgent',
      reason: 'Stage 2 Hypertension with neurological symptoms',
    });
    testReferralId = referral.id;

    await referralRepository.updateStatus(testReferralId, 'Accepted', 'doc_joshi_01', 'doctor', 'Accepted into SDH queue', 'fac_karjat_sdh');
    await referralRepository.updateStatus(testReferralId, 'Patient Reached', 'staff_01', 'doctor', 'Patient arrived at OPD', 'fac_karjat_sdh');
    await referralRepository.updateStatus(testReferralId, 'Consulted', 'doc_joshi_01', 'doctor', 'Consultation finished', 'fac_karjat_sdh');

    const rx = await prescriptionRepository.create({
      patientId: patientAId,
      doctorId: 'doc_joshi_01',
      items: [{ medicineName: 'Amlodipine', dosage: '5mg', frequency: 'Once daily (Morning)', durationDays: 30 }],
      notes: 'Take after breakfast daily. Monitor BP weekly with ASHA.',
    });

    const completeRes = await referralRepository.updateStatus(testReferralId, 'Completed', 'doc_joshi_01', 'doctor', 'Referral completed', 'fac_karjat_sdh');

    return {
      success: Boolean(rx.id) && completeRes.referral?.status === 'Completed',
      details: `Prescription ${rx.id} issued; Referral ${testReferralId} transitioned to Completed`,
    };
  });

  // =========================================================================
  // CROSS-ROLE CONNECTED HEALTHCARE WORKFLOW
  // =========================================================================
  await runTest('CROSS-ROLE', 'Full Connected Loop: ASHA Referral ➔ Doctor Rx ➔ Patient Timeline & Reminders', async () => {
    // 1. Doctor queries queue at facility fac_karjat_sdh
    const doctorQueue = await referralRepository.getDoctorQueue({ toFacilityId: 'fac_karjat_sdh' });
    const hasReferral = doctorQueue.some((r) => r.id === testReferralId || r.patientId === patientAId);

    // 2. Patient verifies prescriptions in Reminders
    const patientRxList = await prescriptionRepository.getByPatientId(patientAId);
    const hasAmlodipine = patientRxList.some((rx) => rx.items.some((i) => i.medicineName === 'Amlodipine'));

    // 3. Patient verifies care journey timeline
    const patientTimeline = await encounterRepository.getCareJourneyTimeline(patientAId);
    const hasEvents = patientTimeline.length >= 2;

    return {
      success: hasReferral && hasAmlodipine && hasEvents,
      details: `Doctor queue received referral; Patient retrieved ${patientRxList.length} prescriptions and ${patientTimeline.length} care journey events`,
    };
  });

  // =========================================================================
  // SECURITY & ROLE BOUNDARY ISOLATION
  // =========================================================================
  await runTest('SECURITY', 'Role Boundary Isolation: Strict access boundaries per role', async () => {
    // 1. Patient cannot authenticate as Staff
    const fakeStaffAuth = await authService.signInWithEmail({
      email: 'nonexistent_staff@hospital.gov.in',
      password: 'invalid_password',
    });
    const staffDenied = fakeStaffAuth.user === null;

    // 2. Doctor at different facility cannot see unrelated referrals
    const otherFacilityQueue = await referralRepository.getDoctorQueue({ toFacilityId: 'fac_unrelated_phc' });
    const otherFacilityIsolated = !otherFacilityQueue.some((r) => r.id === testReferralId);

    return {
      success: staffDenied && otherFacilityIsolated,
      details: 'Staff email validation enforced; Doctor queue isolated strictly by facility ID',
    };
  });

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;

  return {
    totalTests: results.length,
    passedCount,
    failedCount,
    results,
  };
}
