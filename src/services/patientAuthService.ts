/**
 * Patient Authentication Service.
 * Implements dual-identifier authentication (Patient ID OR Registered Mobile Number + 6-digit PIN).
 * Supports rural shared-family phones with server-side authorized family member disambiguation.
 * Aligned with Architecture Specification, PRD.md, and Production Security Invariants.
 */

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { patientRepository } from '../storage/repositories/patientRepository';
import { accountPatientRepository } from '../storage/repositories/accountPatientRepository';
import { User, Patient } from '../types/domain';
import { normalizePatientIdentifier, isValidPatientIdentifier } from '../core/patientIdGenerator';
import { normalizePhoneNumber, isValidIndianMobile } from '../core/phoneUtils';
import {
  generateSalt,
  hashPin,
  verifyPin,
  isAccountLocked,
  PIN_LOCKOUT_MINUTES,
} from '../core/pinCrypto';
import { logger } from '../core/logger';

const AUTH_TOKEN_KEY = 'jan_aarogya_auth_token';
const AUTH_USER_KEY = 'jan_aarogya_auth_user';

export interface PatientAuthSession {
  user: User;
  token: string;
  linkedPatients: Patient[];
}

export interface PatientAuthResult {
  success: boolean;
  session?: PatientAuthSession;
  requiresFamilySelection?: boolean;
  matchedPatients?: Patient[];
  phone?: string;
  error?: string;
  isLocked?: boolean;
}

/**
 * Persist authentication session securely using expo-secure-store (or localStorage on Web).
 */
export async function persistSecureSession(user: User, token: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(AUTH_TOKEN_KEY, token);
        window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
      }
      return;
    }
    await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
    await SecureStore.setItemAsync(AUTH_USER_KEY, JSON.stringify(user));
  } catch (err) {
    logger.error('PatientAuthService', 'Failed to persist session', { error: String(err) });
  }
}

/**
 * Clear stored auth credentials from expo-secure-store (or localStorage on Web).
 */
export async function clearSecureSession(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(AUTH_TOKEN_KEY);
        window.localStorage.removeItem(AUTH_USER_KEY);
      }
      return;
    }
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
    await SecureStore.deleteItemAsync(AUTH_USER_KEY);
  } catch (err) {
    logger.error('PatientAuthService', 'Failed to clear session', { error: String(err) });
  }
}

/**
 * Patient Authentication Handler supporting both Patient ID and Phone Number login.
 */
export const patientAuthService = {
  /**
   * OPTION A: Authenticate patient using their unique Patient ID (JA-RG-XXXXXX) and 6-digit PIN.
   */
  async loginWithPatientIdAndPin(
    patientIdentifier: string,
    pin: string
  ): Promise<PatientAuthResult> {
    const cleanId = normalizePatientIdentifier(patientIdentifier);

    if (!cleanId || !isValidPatientIdentifier(cleanId)) {
      return {
        success: false,
        error: 'Please enter a valid Patient ID (e.g. JA-RG-482917)',
      };
    }

    if (!pin || pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      return {
        success: false,
        error: 'PIN must be exactly 6 digits',
      };
    }

    try {
      logger.info('PatientAuthService', 'Authenticating via Patient ID', {
        identifier: cleanId,
      });

      // 1. Look up patient record by unique Patient ID in local SQLite
      let patient = await patientRepository.getByIdentifier(cleanId);
      let checkedRemote = false;

      // 2. If not found locally or missing PIN credentials (e.g. stale cache / new device), query authoritative Supabase backend
      if (!patient || !patient.pinHash || !patient.pinSalt) {
        logger.info('PatientAuthService', 'No local patient found by identifier or missing PIN credentials. Querying Supabase backend...', { cleanId });
        const remotePatient = await patientRepository.fetchRemoteByIdentifier(cleanId);
        checkedRemote = true;
        if (remotePatient) {
          await patientRepository.upsertFromRemote(remotePatient);
          patient = remotePatient;
        }
      }

      if (!patient) {
        return {
          success: false,
          error: 'This Patient ID was not found. Please verify the ID or contact your ASHA worker.',
        };
      }

      // 2. Check for temporary lockout
      const lockStatus = isAccountLocked(patient.lockoutUntil);
      if (lockStatus.locked) {
        logger.warn('PatientAuthService', `Login attempt on locked account ${patient.id}`, {
          remainingMinutes: lockStatus.remainingMinutes,
        });
        return {
          success: false,
          isLocked: true,
          error: `Account temporarily locked due to multiple failed attempts. Please try again in ${lockStatus.remainingMinutes || PIN_LOCKOUT_MINUTES} minutes or contact your ASHA worker.`,
        };
      }

      // 3. Verify PIN hash against stored salt
      let isValid = false;
      if (patient.pinHash && patient.pinSalt) {
        isValid = verifyPin(pin, patient.pinSalt, patient.pinHash);
      }

      // If PIN failed and we haven't checked remote yet, refresh from Supabase in case PIN was updated on another device
      if (!isValid && !checkedRemote) {
        logger.info('PatientAuthService', 'Local PIN mismatch. Checking if credentials were updated remotely...', { cleanId });
        const remotePatient = await patientRepository.fetchRemoteByIdentifier(cleanId);
        if (remotePatient && remotePatient.pinHash && remotePatient.pinSalt) {
          await patientRepository.upsertFromRemote(remotePatient);
          patient = remotePatient;
          isValid = verifyPin(pin, remotePatient.pinSalt, remotePatient.pinHash);
        }
      }

      // If patient still has no PIN configured
      if (!patient.pinHash || !patient.pinSalt) {
        return {
          success: false,
          error: 'PIN not yet configured or synced for this account. Please ask your ASHA worker to complete PIN setup.',
        };
      }

      if (!isValid) {
        // Record failed attempt and check if account should now be locked
        const authResult = await patientRepository.recordAuthAttempt(patient.id, false);
        if (authResult.locked) {
          return {
            success: false,
            isLocked: true,
            error: `Too many incorrect attempts. Account locked for ${PIN_LOCKOUT_MINUTES} minutes.`,
          };
        }
        return {
          success: false,
          error: 'Patient ID/mobile number or PIN is incorrect.',
        };
      }

      // 5. Successful login: reset failed attempts
      await patientRepository.recordAuthAttempt(patient.id, true);

      const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim();
      const token = `ja_pat_token_${patient.id}_${Date.now()}`;

      const user: User = {
        id: patient.id,
        role: 'patient',
        name: fullName || 'Verified Patient',
        phone: patient.demographics.contactNumber || '',
        language: 'hi',
        createdAt: patient.createdAt,
        updatedAt: patient.updatedAt,
      };

      // 6. Query linked dependents (shared household phone records)
      let linkedPatients: Patient[] = [];
      try {
        linkedPatients = await accountPatientRepository.getPatientsByAccountId(patient.id);
        if (linkedPatients.length === 0) {
          linkedPatients = [patient];
        }
      } catch {
        linkedPatients = [patient];
      }

      // 7. Persist session securely
      await persistSecureSession(user, token);
      logger.info('PatientAuthService', `Patient authenticated successfully: ${cleanId} (${patient.id})`);

      return {
        success: true,
        session: {
          user,
          token,
          linkedPatients,
        },
      };
    } catch (err) {
      logger.error('PatientAuthService', 'Exception during patient authentication', {
        error: String(err),
      });
      return {
        success: false,
        error: 'Authentication failed. Please try again.',
      };
    }
  },

  /**
   * OPTION B: Authenticate patient using Registered Mobile Number (+91XXXXXXXXXX) and 6-digit PIN.
   * Disambiguates shared family phones with server-side authorized profile selection.
   */
  async loginWithPhoneAndPin(
    phone: string,
    pin: string
  ): Promise<PatientAuthResult> {
    const cleanPhone = normalizePhoneNumber(phone);

    if (!cleanPhone || !isValidIndianMobile(cleanPhone)) {
      return {
        success: false,
        error: 'Please enter a valid 10-digit Indian mobile number',
      };
    }

    if (!pin || pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      return {
        success: false,
        error: 'PIN must be exactly 6 digits',
      };
    }

    try {
      logger.info('PatientAuthService', 'Authenticating via Phone Number', { phone: cleanPhone });

      // 1. Look up all active patients registered with this contact number in local SQLite
      let candidatePatients = await patientRepository.getByContactNumber(cleanPhone);
      let checkedRemote = false;

      logger.info('PatientAuthService: DIAGNOSTIC', 'STAGE 1: LOCAL_LOOKUP_COMPLETED', {
        stage: 'LOCAL_LOOKUP_COMPLETED',
        candidateCount: candidatePatients.length,
        candidates: candidatePatients.map((p) => ({
          patientFound: true,
          patientId: p.id,
          hasDemographics: !!p.demographics,
          hasPinHash: !!p.pinHash,
          hasPinSalt: !!p.pinSalt,
          pinHashLength: p.pinHash?.length || 0,
          pinSaltLength: p.pinSalt?.length || 0,
        })),
      });

      // 2. If no local candidates found OR if any local candidate is missing credentials, query authoritative Supabase backend
      if (candidatePatients.length === 0 || candidatePatients.some((p) => !p.pinHash || !p.pinSalt)) {
        logger.info('PatientAuthService', 'Local candidates missing or lack PIN credentials. Querying Supabase backend...', { phone: cleanPhone });
        const remoteCandidates = await patientRepository.fetchRemoteByContactNumber(cleanPhone);
        checkedRemote = true;
        if (remoteCandidates.length > 0) {
          for (const rp of remoteCandidates) {
            await patientRepository.upsertFromRemote(rp);
          }
          candidatePatients = remoteCandidates;
        }

        logger.info('PatientAuthService: DIAGNOSTIC', 'STAGE 2: REMOTE_LOOKUP_COMPLETED', {
          stage: 'REMOTE_LOOKUP_COMPLETED',
          candidateCount: candidatePatients.length,
          candidates: candidatePatients.map((p) => ({
            patientFound: true,
            patientId: p.id,
            hasDemographics: !!p.demographics,
            hasPinHash: !!p.pinHash,
            hasPinSalt: !!p.pinSalt,
            pinHashLength: p.pinHash?.length || 0,
            pinSaltLength: p.pinSalt?.length || 0,
          })),
        });
      }

      if (candidatePatients.length === 0) {
        logger.warn('PatientAuthService: DIAGNOSTIC', 'STAGE 2: NO_PATIENT_FOUND_REMOTELY', {
          stage: 'NO_PATIENT_FOUND_REMOTELY',
          phone: cleanPhone,
        });
        return {
          success: false,
          error: 'This mobile number is not registered with Jan-Aarogya. Contact your ASHA worker to register or link your account.',
        };
      }

      // 3. Check if all candidate accounts are locked
      const allLocked = candidatePatients.every((p) => isAccountLocked(p.lockoutUntil).locked);
      if (allLocked) {
        return {
          success: false,
          isLocked: true,
          error: `Account temporarily locked due to multiple failed attempts. Please try again in ${PIN_LOCKOUT_MINUTES} minutes or contact your ASHA worker.`,
        };
      }

      // 4. Filter candidates whose PIN matches and are not locked
      let validMatches: Patient[] = [];
      for (const p of candidatePatients) {
        const lockStatus = isAccountLocked(p.lockoutUntil);
        if (lockStatus.locked) continue;

        logger.info('PatientAuthService: DIAGNOSTIC', 'STAGE 3: CANDIDATE_CREDENTIAL_EVALUATION', {
          stage: 'CANDIDATE_CREDENTIAL_EVALUATION',
          patientId: p.id,
          hasDemographics: !!p.demographics,
          hasPinHash: !!p.pinHash,
          hasPinSalt: !!p.pinSalt,
          pinHashLength: p.pinHash?.length || 0,
          pinSaltLength: p.pinSalt?.length || 0,
        });

        if (p.pinHash && p.pinSalt) {
          const isValid = verifyPin(pin, p.pinSalt, p.pinHash);
          logger.info('PatientAuthService: DIAGNOSTIC', 'STAGE 4: PIN_VERIFY_EXECUTION', {
            stage: 'PIN_VERIFY_EXECUTION',
            patientId: p.id,
            pinMatched: isValid,
          });
          if (isValid) {
            validMatches.push(p);
          }
        }
      }

      // 5. If no matches and we haven't checked remote yet, check remote in case PIN was updated on another device
      if (validMatches.length === 0 && !checkedRemote) {
        logger.info('PatientAuthService', 'Local PIN mismatch. Checking if credentials were updated remotely on Supabase...', { phone: cleanPhone });
        const remoteCandidates = await patientRepository.fetchRemoteByContactNumber(cleanPhone);
        if (remoteCandidates.length > 0) {
          for (const rp of remoteCandidates) {
            await patientRepository.upsertFromRemote(rp);
          }
          candidatePatients = remoteCandidates;
          for (const p of candidatePatients) {
            const lockStatus = isAccountLocked(p.lockoutUntil);
            if (lockStatus.locked) continue;

            if (p.pinHash && p.pinSalt) {
              const isValid = verifyPin(pin, p.pinSalt, p.pinHash);
              if (isValid) {
                validMatches.push(p);
              }
            }
          }
        }
      }

      if (validMatches.length === 0) {
        const hasUnenrolled = candidatePatients.some((p) => !p.pinHash || !p.pinSalt);
        if (hasUnenrolled && candidatePatients.length === 1) {
          logger.warn('PatientAuthService: DIAGNOSTIC', 'STAGE 4: UNENROLLED_OR_MISSING_CREDENTIALS', {
            stage: 'UNENROLLED_OR_MISSING_CREDENTIALS',
            patientId: candidatePatients[0].id,
            hasPinHash: !!candidatePatients[0].pinHash,
            hasPinSalt: !!candidatePatients[0].pinSalt,
          });
          return {
            success: false,
            error: 'PIN not yet configured or synced for this account. Please ask your ASHA worker to complete PIN setup or ensure mobile sync has completed.',
          };
        }
        // Record failed attempt on candidate accounts
        for (const p of candidatePatients) {
          await patientRepository.recordAuthAttempt(p.id, false);
        }
        return {
          success: false,
          error: 'Patient ID/mobile number or PIN is incorrect.',
        };
      }

      logger.info('PatientAuthService: DIAGNOSTIC', 'STAGE 5: SESSION_CREATION', {
        stage: 'SESSION_CREATION',
        matchedPatientsCount: validMatches.length,
        selectedPatientId: validMatches[0].id,
      });

      // 4. Case A: Exactly ONE matching patient profile for this phone + PIN
      if (validMatches.length === 1) {
        const patient = validMatches[0];
        await patientRepository.recordAuthAttempt(patient.id, true);

        const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim();
        const token = `ja_pat_token_${patient.id}_${Date.now()}`;

        const user: User = {
          id: patient.id,
          role: 'patient',
          name: fullName || 'Verified Patient',
          phone: patient.demographics.contactNumber || cleanPhone,
          language: 'hi',
          createdAt: patient.createdAt,
          updatedAt: patient.updatedAt,
        };

        // Query linked dependents / household members
        let linkedPatients: Patient[] = candidatePatients;
        try {
          const accountLinked = await accountPatientRepository.getPatientsByAccountId(patient.id);
          if (accountLinked.length > 0) {
            linkedPatients = accountLinked;
          }
        } catch {
          linkedPatients = candidatePatients;
        }

        await persistSecureSession(user, token);
        logger.info('PatientAuthService', `Single patient authenticated via phone: ${patient.id}`);

        return {
          success: true,
          session: {
            user,
            token,
            linkedPatients,
          },
          requiresFamilySelection: false,
        };
      }

      // 5. Case B: MULTIPLE family members share this phone + PIN
      logger.info('PatientAuthService', `Multiple family members found for phone ${cleanPhone} (${validMatches.length} candidates)`);

      return {
        success: true,
        requiresFamilySelection: true,
        matchedPatients: validMatches,
        phone: cleanPhone,
      };
    } catch (err) {
      logger.error('PatientAuthService', 'Exception during phone authentication', {
        error: String(err),
      });
      return {
        success: false,
        error: 'Authentication failed. Please try again.',
      };
    }
  },

  /**
   * Confirm selection of a specific family member on a shared mobile phone.
   * Server-side authorization: verifies that selectedPatientId is linked to this phone.
   */
  async confirmFamilyMemberSelection(
    selectedPatientId: string,
    phone: string
  ): Promise<PatientAuthResult> {
    const cleanPhone = normalizePhoneNumber(phone);

    try {
      let candidates = await patientRepository.getByContactNumber(cleanPhone);
      if (candidates.length === 0) {
        const remoteCandidates = await patientRepository.fetchRemoteByContactNumber(cleanPhone);
        if (remoteCandidates.length > 0) {
          for (const rp of remoteCandidates) {
            await patientRepository.upsertFromRemote(rp);
          }
          candidates = remoteCandidates;
        }
      }
      const selected = candidates.find((p) => p.id === selectedPatientId);

      if (!selected) {
        return {
          success: false,
          error: 'Unauthorized: Selected patient record is not linked to this mobile number.',
        };
      }

      await patientRepository.recordAuthAttempt(selected.id, true);

      const fullName = `${selected.demographics.firstName} ${selected.demographics.lastName}`.trim();
      const token = `ja_pat_token_${selected.id}_${Date.now()}`;

      const user: User = {
        id: selected.id,
        role: 'patient',
        name: fullName || 'Verified Patient',
        phone: selected.demographics.contactNumber || cleanPhone,
        language: 'hi',
        createdAt: selected.createdAt,
        updatedAt: selected.updatedAt,
      };

      await persistSecureSession(user, token);
      logger.info('PatientAuthService', `Family member confirmed & session established: ${selected.id}`);

      return {
        success: true,
        session: {
          user,
          token,
          linkedPatients: candidates,
        },
      };
    } catch (err) {
      logger.error('PatientAuthService', 'Failed to confirm family member selection', {
        error: String(err),
      });
      return {
        success: false,
        error: 'Failed to open selected patient record.',
      };
    }
  },

  /**
   * Reset / Setup 6-digit PIN for a patient (ASHA-assisted).
   */
  async setupOrResetPin(
    patientId: string,
    newPin: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!newPin || newPin.length !== 6 || !/^\d{6}$/.test(newPin)) {
      return { success: false, error: 'PIN must be exactly 6 numeric digits' };
    }

    try {
      const salt = generateSalt();
      const hash = hashPin(newPin, salt);

      await patientRepository.updatePin(patientId, hash, salt);
      logger.info('PatientAuthService', `PIN updated successfully for patient ${patientId}`);
      return { success: true };
    } catch (err) {
      logger.error('PatientAuthService', 'Failed to update PIN', { error: String(err) });
      return { success: false, error: 'Could not update PIN. Please try again.' };
    }
  },

  /**
   * Patient Sign Out.
   */
  async signOut(): Promise<void> {
    await clearSecureSession();
    logger.info('PatientAuthService', 'Patient signed out');
  },
};
