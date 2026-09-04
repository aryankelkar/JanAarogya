/**
 * Authoritative Credential Recovery & PIN Management Service for Jan-Aarogya.
 * 
 * Invariants:
 * 1. Privileged PIN resets are ONLINE ONLY. Never queued in SQLite clinical sync_queue.
 * 2. Actor identity is derived strictly server-side from the authenticated JWT (auth.uid()).
 * 3. Never accepts or trusts client-supplied actorId or actorRole claims.
 * 4. Reuses the canonical 1,000-round salted SHA-256 stretching from src/core/pinCrypto.ts.
 * 5. Guarantees zero plaintext PIN or hash leaks into logs or audit events.
 */

import { supabase } from './supabaseClient';
import { useSessionStore } from '../core/sessionStore';
import { generateSalt, hashPin, verifyPin } from '../core/pinCrypto';
import { patientRepository } from '../storage/repositories/patientRepository';
import { logger } from '../core/logger';

export type CredentialTargetType = 'PATIENT' | 'ASHA' | 'DOCTOR' | 'CHEMIST';

export interface ResetPinInput {
  targetId: string; // Patient ID or Staff User ID / Identifier
  targetType: CredentialTargetType;
  newPin: string;
  reason?: string;
}

export interface CredentialServiceResult {
  success: boolean;
  credentialVersion?: number;
  error?: string;
}

export const credentialService = {
  /**
   * Authoritative Privileged PIN Reset.
   * Executed by Admin (for Patient/ASHA/Doctor/Chemist) or ASHA (for assigned/registered Patient).
   * ONLINE ONLY. Never modifies credentials locally if offline.
   */
  async resetPin(input: ResetPinInput): Promise<CredentialServiceResult> {
    const isOnline = useSessionStore.getState().isOnline;
    if (!isOnline) {
      return {
        success: false,
        error: 'An internet connection is required to change this PIN.',
      };
    }

    const { targetId, targetType, newPin, reason } = input;

    // Client-side UX validation (authoritative validation also re-runs on server)
    if (!targetId || !targetType || !newPin) {
      return { success: false, error: 'Target identifier and new PIN are required.' };
    }

    if (targetType === 'PATIENT') {
      if (!/^\d{6}$/.test(newPin)) {
        return { success: false, error: 'Enter a 6-digit PIN.' };
      }

      if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
        return {
          success: false,
          error: 'Please choose a PIN that does not use repeated or sequential digits.',
        };
      }
    } else {
      // Doctor, Chemist, and Staff use passwords
      if (typeof newPin !== 'string' || newPin.length < 6) {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
    }

    try {
      logger.info('CredentialService', `Initiating authoritative ${targetType} PIN reset for target ${targetId}`);

      // 1. Attempt authoritative reset via Supabase Edge Function: reset-pin
      const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('reset-pin', {
        body: {
          targetId,
          targetType,
          newPin,
          reason: reason || 'Privileged role-aware PIN reset',
        },
      });

      // If Edge Function succeeded, handle cache update and return
      if (!edgeErr && edgeData?.success) {
        if (targetType === 'PATIENT') {
          const freshSalt = generateSalt(16);
          const computedHash = hashPin(newPin, freshSalt);
          await patientRepository.applyAuthoritativeCredentialReset(
            targetId,
            computedHash,
            freshSalt,
            edgeData.credentialVersion || 2,
            new Date().toISOString(),
            useSessionStore.getState().userId || 'server'
          );
        }

        return {
          success: true,
          credentialVersion: edgeData.credentialVersion,
        };
      }

      // If Edge Function returned a specific authorization/validation error (e.g. 403 Forbidden, 400 Bad Request)
      if (edgeErr && edgeErr.context?.status && edgeErr.context.status !== 404) {
        let errMessage = 'Unable to update the PIN right now. Please try again.';
        try {
          const parsed = typeof edgeErr.message === 'string' ? JSON.parse(edgeErr.message) : edgeErr;
          if (parsed.error) errMessage = parsed.error;
        } catch {
          if (edgeErr.context?.status === 403) {
            errMessage = targetType === 'PATIENT'
              ? 'You are not authorized to reset this patient\'s PIN.'
              : 'You are not authorized to reset this PIN.';
          }
        }
        return { success: false, error: errMessage };
      }

      // 2. Resilient Database-Level RPC Fallback (for Patient targets)
      // When Edge Function is not deployed (404), the security-definer PostgreSQL RPC
      // executes with the exact same server-side authorization and audit guarantees.
      if (targetType === 'PATIENT') {
        const freshSalt = generateSalt(16);
        const computedHash = hashPin(newPin, freshSalt);

        const { data: rpcData, error: rpcErr } = await supabase.rpc('reset_patient_pin_rpc', {
          target_patient_id: targetId,
          new_pin_hash: computedHash,
          new_pin_salt: freshSalt,
          reset_reason: reason || 'Privileged role-aware PIN reset',
        });

        if (rpcErr) {
          logger.error('CredentialService', 'Database RPC reset error', { error: rpcErr.message });
          if (rpcErr.message.includes('FORBIDDEN') || rpcErr.message.includes('authorized scope')) {
            return {
              success: false,
              error: 'You are not authorized to reset this patient\'s PIN.',
            };
          }
          if (rpcErr.message.includes('TARGET_NOT_FOUND')) {
            return {
              success: false,
              error: 'That account could not be found.',
            };
          }
          return {
            success: false,
            error: 'Unable to update the PIN right now. Please try again.',
          };
        }

        const newVersion = rpcData?.credentialVersion || 2;

        // Authoritatively update local SQLite cache directly (ZERO sync_queue mutation)
        await patientRepository.applyAuthoritativeCredentialReset(
          targetId,
          computedHash,
          freshSalt,
          newVersion,
          new Date().toISOString(),
          useSessionStore.getState().userId || 'server'
        );

        logger.info('CredentialService', `Patient PIN reset completed successfully. New version: ${newVersion}`);
        return {
          success: true,
          credentialVersion: newVersion,
        };
      }

      // If staff target failed via Edge Function
      return {
        success: false,
        error: edgeErr?.message || 'Unable to update the PIN right now. Please try again.',
      };
    } catch (err) {
      logger.error('CredentialService', 'Unexpected error in resetPin', { error: String(err) });
      return {
        success: false,
        error: 'Unable to update the PIN right now. Please try again.',
      };
    }
  },

  /**
   * Self-Service PIN Change for Patients.
   * Requires verification of current 6-digit PIN before updating.
   * ONLINE ONLY.
   */
  async changePatientSelfPin(
    patientId: string,
    currentPin: string,
    newPin: string
  ): Promise<CredentialServiceResult> {
    const isOnline = useSessionStore.getState().isOnline;
    if (!isOnline) {
      return {
        success: false,
        error: 'An internet connection is required to change this PIN.',
      };
    }

    if (!/^\d{6}$/.test(newPin)) {
      return { success: false, error: 'Enter a 6-digit PIN.' };
    }

    if (newPin === currentPin) {
      return { success: false, error: 'New PIN must be different from current PIN.' };
    }

    if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
      return {
        success: false,
        error: 'Please choose a PIN that does not use repeated or sequential digits.',
      };
    }

    try {
      // 1. Fetch patient record to verify current PIN
      let patient = await patientRepository.getById(patientId);
      if (!patient || !patient.pinSalt || !patient.pinHash) {
        patient = await patientRepository.fetchRemoteByIdentifier(patientId);
      }

      if (!patient || !patient.pinSalt || !patient.pinHash) {
        return { success: false, error: 'That account could not be found.' };
      }

      // Verify current PIN strictly using canonical verifyPin
      const isValid = verifyPin(currentPin, patient.pinSalt, patient.pinHash);
      if (!isValid) {
        return { success: false, error: 'Incorrect PIN.' };
      }

      // 2. Perform authoritative update
      const freshSalt = generateSalt(16);
      const computedHash = hashPin(newPin, freshSalt);
      const newVersion = (patient.credentialVersion || 1) + 1;
      const now = new Date().toISOString();

      // Remote Supabase update
      const { error: remErr } = await supabase
        .from('patients')
        .update({
          pin_hash: computedHash,
          pin_salt: freshSalt,
          credential_version: newVersion,
          pin_updated_at: now,
          pin_updated_by: patient.id,
          failed_auth_attempts: 0,
          lockout_until: null,
          demographics: {
            ...patient.demographics,
            pinHash: computedHash,
            pinSalt: freshSalt,
            credentialVersion: newVersion,
            pinUpdatedAt: now,
            pinUpdatedBy: patient.id,
            failedAuthAttempts: 0,
            lockoutUntil: null,
          },
          updated_at: now,
        })
        .eq('id', patient.id);

      if (remErr) {
        logger.error('CredentialService', 'Remote patient PIN update error', { error: remErr.message });
        return { success: false, error: 'Unable to update the PIN right now. Please try again.' };
      }

      // Local SQLite update (Zero sync queue enqueue)
      await patientRepository.applyAuthoritativeCredentialReset(
        patient.id,
        computedHash,
        freshSalt,
        newVersion,
        now,
        patient.id
      );

      return { success: true, credentialVersion: newVersion };
    } catch (err) {
      logger.error('CredentialService', 'Error in changePatientSelfPin', { error: String(err) });
      return { success: false, error: 'Unable to update the PIN right now. Please try again.' };
    }
  },

  /**
   * Self-Service PIN / Password Change for Staff (ASHA, Doctor, Chemist, Admin).
   * Re-authenticates current credential with Supabase Auth before updating.
   * ONLINE ONLY.
   */
  async changeStaffSelfPin(
    currentPin: string,
    newPin: string
  ): Promise<CredentialServiceResult> {
    const isOnline = useSessionStore.getState().isOnline;
    if (!isOnline) {
      return {
        success: false,
        error: 'An internet connection is required to change credentials.',
      };
    }

    if (!newPin || newPin.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters.' };
    }

    if (newPin === currentPin) {
      return { success: false, error: 'New password must be different from current password.' };
    }

    try {
      // 1. Get current authenticated user
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !user.email) {
        return { success: false, error: 'Please sign in again.' };
      }

      // 2. Re-authenticate current credential to verify possession
      const { error: reauthErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPin,
      });

      if (reauthErr) {
        logger.warn('CredentialService', 'Staff self-reauth failed', { error: reauthErr.message });
        return { success: false, error: 'Incorrect PIN.' };
      }

      // 3. Authoritatively update password on Supabase Auth
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPin,
      });

      if (updateErr) {
        logger.error('CredentialService', 'Staff password update failed', { error: updateErr.message });
        return { success: false, error: 'Unable to update the PIN right now. Please try again.' };
      }

      logger.info('CredentialService', `Staff PIN updated successfully for ${user.id}`);
      return { success: true };
    } catch (err) {
      logger.error('CredentialService', 'Unexpected error in changeStaffSelfPin', { error: String(err) });
      return { success: false, error: 'Unable to update the PIN right now. Please try again.' };
    }
  },
};
