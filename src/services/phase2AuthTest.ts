/**
 * Patient ID + PIN Authentication Unit & Acceptance Test.
 * Verifies Patient ID generation, salted PIN hashing, authService.signInWithPatientId,
 * failed attempt rate-limiting/lockout, and secure session management.
 */

import { authService } from './authService';
import { patientRepository } from '../storage/repositories/patientRepository';
import { generatePatientIdentifier, isValidPatientIdentifier } from '../core/patientIdGenerator';
import { generateSalt, hashPin, verifyPin } from '../core/pinCrypto';

export async function testPhase2Auth(): Promise<{
  success: boolean;
  patientIdGenerated: boolean;
  pinHashValid: boolean;
  correctPinAuth: boolean;
  incorrectPinRejected: boolean;
  lockoutTriggered: boolean;
  storedSessionValid: boolean;
  error?: string;
}> {
  try {
    // 1. Test Unique Patient ID Generation
    const testPatientId = generatePatientIdentifier();
    const isIdValid = isValidPatientIdentifier(testPatientId);
    if (!isIdValid) {
      throw new Error(`Generated Patient ID ${testPatientId} failed regex validation`);
    }

    // 2. Test Salted PIN Hashing & Constant-time Verification
    const testPin = '654321';
    const salt = generateSalt();
    const pinHash = hashPin(testPin, salt);
    const pinMatches = verifyPin(testPin, salt, pinHash);
    const wrongPinMatches = verifyPin('111111', salt, pinHash);

    if (!pinMatches || wrongPinMatches) {
      throw new Error('PIN cryptography verification failed');
    }

    // 3. Register a test patient with credentials in SQLite
    await patientRepository.create({
      patientIdentifier: testPatientId,
      pinHash,
      pinSalt: salt,
      demographics: {
        firstName: 'TestAuth',
        lastName: 'Patient',
        age: 30,
        gender: 'female',
        village: 'Shivajinagar',
        contactNumber: '+919876543210',
      },
      registeredByAshaId: 'asha_test_01',
    });

    // 4. Test Correct Patient ID + PIN Login
    const authSuccessResp = await authService.signInWithPatientId({
      patientIdentifier: testPatientId,
      pin: testPin,
    });

    if (!authSuccessResp.user || authSuccessResp.user.role !== 'patient') {
      throw new Error(`Patient ID auth failed: ${authSuccessResp.error}`);
    }

    // 5. Test Session Restoration
    const restored = await authService.restoreSession();
    const storedValid = Boolean(restored.user && restored.token);

    // 6. Test Incorrect PIN Rejection
    const authFailResp = await authService.signInWithPatientId({
      patientIdentifier: testPatientId,
      pin: '000000',
    });

    const incorrectPinRejected = authFailResp.user === null && Boolean(authFailResp.error);

    // 7. Test Lockout after 5 failed attempts
    for (let i = 0; i < 4; i++) {
      await authService.signInWithPatientId({
        patientIdentifier: testPatientId,
        pin: '000000',
      });
    }

    const lockedResp = await authService.signInWithPatientId({
      patientIdentifier: testPatientId,
      pin: testPin, // Even correct PIN is blocked when locked
    });

    const lockoutTriggered = lockedResp.isLocked === true || lockedResp.error?.includes('locked');

    // Clean up test session
    await authService.signOut();

    return {
      success: true,
      patientIdGenerated: isIdValid,
      pinHashValid: pinMatches && !wrongPinMatches,
      correctPinAuth: Boolean(authSuccessResp.user),
      incorrectPinRejected,
      lockoutTriggered: Boolean(lockoutTriggered),
      storedSessionValid: storedValid,
    };
  } catch (err) {
    return {
      success: false,
      patientIdGenerated: false,
      pinHashValid: false,
      correctPinAuth: false,
      incorrectPinRejected: false,
      lockoutTriggered: false,
      storedSessionValid: false,
      error: String(err),
    };
  }
}
