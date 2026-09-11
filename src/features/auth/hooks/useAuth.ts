/**
 * Authentication orchestration hook.
 * Aligned with Architecture.md §2, Rules.md §1, and production authorization model.
 * Supports dual-identifier patient login (Patient ID or Registered Mobile Number + 6-digit PIN)
 * and shared-family-phone profile disambiguation.
 */

import { useState, useCallback } from 'react';
import { authService } from '../../../services/authService';
import { useSessionStore } from '../../../core/sessionStore';
import { initialCloudHydrationService } from '../../sync/services/initialCloudHydrationService';
import { syncEngine } from '../../sync/syncEngine';
import { Patient } from '../../../types/domain';
import {
  PatientIdAuthInput,
  PatientPhonePinAuthInput,
  EmailAuthInput,
  UserRegistrationInput,
} from '../validation/authSchemas';
import { logger } from '../../../core/logger';

export function useAuth() {
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Shared-family phone disambiguation state
  const [requiresFamilySelection, setRequiresFamilySelection] = useState<boolean>(false);
  const [matchedPatients, setMatchedPatients] = useState<Patient[]>([]);
  const [pendingPhone, setPendingPhone] = useState<string>('');

  const authStatus = useSessionStore((state) => state.authStatus);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const isInitializing = authStatus === 'BOOTSTRAPPING';
  const currentRole = useSessionStore((state) => state.currentRole);
  const userId = useSessionStore((state) => state.userId);
  const userName = useSessionStore((state) => state.userName);
  const facilityId = useSessionStore((state) => state.facilityId);
  const setUserProfile = useSessionStore((state) => state.setUserProfile);
  const setActivePatientId = useSessionStore((state) => state.setActivePatientId);
  const setAuthenticated = useSessionStore((state) => state.setAuthenticated);
  const setLanguage = useSessionStore((state) => state.setLanguage);
  const resetSession = useSessionStore((state) => state.resetSession);

  /**
   * Check for an existing session.
   * Authoritatively called once during application bootstrap (App.tsx).
   * Safe for manual invocation; never auto-triggered by child screen mounts.
   */
  const restoreSession = useCallback(async () => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    try {
      const response = await authService.restoreSession();

      // Discard result if session epoch changed during async evaluation
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding restoreSession result due to session epoch change');
        return;
      }

      if (response.user && response.token) {
        setUserProfile({
          id: response.user.id,
          role: response.user.role,
          name: response.user.name,
          facilityId: response.user.facilityId,
          assignedCatchment: response.user.assignedCatchment,
          assignedBlock: response.user.assignedBlock,
          administrativeScope: response.user.administrativeScope,
          staffIdentifier: response.user.staffIdentifier,
        });
        setLanguage(response.user.language);
        if (response.user.role === 'patient') {
          setActivePatientId(response.user.id);
        }

        // Background sync to pull newest updates from other devices
        syncEngine.syncNow().catch((syncErr) => {
          logger.warn('useAuth', 'Notice syncing in background after session restoration', { error: String(syncErr) });
        });
      } else {
        setAuthenticated(false, null);
        setActivePatientId(null);
      }
    } catch (err) {
      logger.error('useAuth', 'Failed during session restoration', { error: String(err) });
      // Transient failures must not wipe previously valid credentials
      if (!useSessionStore.getState().isAuthenticated) {
        useSessionStore.getState().setAuthStatus('AUTH_ERROR');
      }
    }
  }, [setUserProfile, setLanguage, setAuthenticated, setActivePatientId]);

  /**
   * OPTION A: Patient ID (JA-RG-XXXXXX) + 6-digit PIN login.
   */
  const loginWithPatientId = async (input: PatientIdAuthInput): Promise<boolean> => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    setIsLoading(true);
    setAuthError(null);
    setRequiresFamilySelection(false);
    try {
      const response = await authService.signInWithPatientId(input);

      // Discard mutation if epoch changed during async resolution
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding loginWithPatientId result due to session epoch change');
        return false;
      }

      if (response.error || !response.user) {
        setAuthError(response.error ?? 'Authentication failed');
        return false;
      }

      const activePatId = response.linkedPatients?.[0]?.id || response.user.id;

      setUserProfile({
        id: response.user.id,
        role: 'patient',
        name: response.user.name,
        facilityId: response.user.facilityId,
        assignedBlock: response.user.assignedBlock,
      });
      setLanguage(response.user.language);

      if (response.linkedPatients && response.linkedPatients.length > 0) {
        setActivePatientId(response.linkedPatients[0].id);
      }

      // Automatically bootstrap patient records from cloud to local SQLite
      initialCloudHydrationService.bootstrapNewDevice({
        userId: response.user.id,
        role: 'patient',
        facilityId: response.user.facilityId,
        patientId: activePatId,
      }).catch((hydrErr) => {
        logger.warn('useAuth', 'Notice bootstrapping patient data from cloud', { error: String(hydrErr) });
      });

      return true;
    } catch (err) {
      setAuthError('An unexpected error occurred. Please try again.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * OPTION B: Registered Mobile Number (+91XXXXXXXXXX) + 6-digit PIN login.
   */
  const loginWithPhoneAndPin = async (input: PatientPhonePinAuthInput): Promise<{
    success: boolean;
    requiresFamilySelection?: boolean;
    matchedPatients?: Patient[];
  }> => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    setIsLoading(true);
    setAuthError(null);
    setRequiresFamilySelection(false);
    try {
      const response = await authService.signInWithPhoneAndPin(input);

      // Discard mutation if epoch changed during async resolution
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding loginWithPhoneAndPin result due to session epoch change');
        return { success: false };
      }

      if (response.error) {
        setAuthError(response.error);
        return { success: false };
      }

      if (response.requiresFamilySelection && response.matchedPatients) {
        setRequiresFamilySelection(true);
        setMatchedPatients(response.matchedPatients);
        setPendingPhone(response.phone || input.phone);
        return {
          success: true,
          requiresFamilySelection: true,
          matchedPatients: response.matchedPatients,
        };
      }

      if (!response.user) {
        setAuthError('Authentication failed');
        return { success: false };
      }

      const activePatId = response.linkedPatients?.[0]?.id || response.user.id;

      setUserProfile({
        id: response.user.id,
        role: 'patient',
        name: response.user.name,
        facilityId: response.user.facilityId,
        assignedBlock: response.user.assignedBlock,
      });
      setLanguage(response.user.language);

      if (response.linkedPatients && response.linkedPatients.length > 0) {
        setActivePatientId(response.linkedPatients[0].id);
      }

      // Automatically bootstrap patient records from cloud to local SQLite
      initialCloudHydrationService.bootstrapNewDevice({
        userId: response.user.id,
        role: 'patient',
        facilityId: response.user.facilityId,
        patientId: activePatId,
      }).catch((hydrErr) => {
        logger.warn('useAuth', 'Notice bootstrapping patient data from cloud', { error: String(hydrErr) });
      });

      return { success: true };
    } catch (err) {
      setAuthError('An unexpected error occurred. Please try again.');
      return { success: false };
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Select a specific family member profile on shared household phone.
   */
  const selectFamilyMember = async (patientId: string): Promise<boolean> => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    setIsLoading(true);
    setAuthError(null);
    try {
      const response = await authService.confirmFamilyMemberSelection(patientId, pendingPhone);

      // Discard mutation if epoch changed during async resolution
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding selectFamilyMember result due to session epoch change');
        return false;
      }

      if (response.error || !response.user) {
        setAuthError(response.error ?? 'Could not open selected profile');
        return false;
      }

      setUserProfile({
        id: response.user.id,
        role: 'patient',
        name: response.user.name,
        facilityId: response.user.facilityId,
        assignedBlock: response.user.assignedBlock,
      });
      setLanguage(response.user.language);
      setActivePatientId(patientId);

      setRequiresFamilySelection(false);
      setMatchedPatients([]);
      setPendingPhone('');

      // Automatically bootstrap patient records from cloud to local SQLite
      initialCloudHydrationService.bootstrapNewDevice({
        userId: response.user.id,
        role: 'patient',
        facilityId: response.user.facilityId,
        patientId,
      }).catch((hydrErr) => {
        logger.warn('useAuth', 'Notice bootstrapping selected family member from cloud', { error: String(hydrErr) });
      });

      return true;
    } catch (err) {
      setAuthError('Failed to confirm family member profile.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Cancel family member selection and return to login.
   */
  const cancelFamilySelection = () => {
    setRequiresFamilySelection(false);
    setMatchedPatients([]);
    setPendingPhone('');
  };

  /**
   * Dedicated Staff Authentication helper.
   */
  const signInStaff = async (input: { identifier: string; password: string; requiredRole?: any }): Promise<boolean> => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    setIsLoading(true);
    setAuthError(null);
    try {
      const response = await authService.signInStaff(input);

      // Discard mutation if epoch changed during async resolution
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding signInStaff result due to session epoch change');
        return false;
      }

      if (response.error || !response.user) {
        setAuthError(response.error ?? 'Authentication failed');
        return false;
      }

      setUserProfile({
        id: response.user.id,
        role: response.user.role,
        name: response.user.name,
        facilityId: response.user.facilityId,
        assignedCatchment: response.user.assignedCatchment,
        assignedBlock: response.user.assignedBlock,
        administrativeScope: response.user.administrativeScope,
        staffIdentifier: response.user.staffIdentifier,
      });
      setLanguage(response.user.language);

      // Automatically trigger full cloud bootstrap for new staff device
      initialCloudHydrationService.bootstrapNewDevice({
        userId: response.user.id,
        role: response.user.role,
        facilityId: response.user.facilityId,
      }).catch((hydrErr) => {
        logger.warn('useAuth', 'Notice bootstrapping staff data from cloud', { error: String(hydrErr) });
      });

      return true;
    } catch (err) {
      setAuthError('An unexpected error occurred. Please try again.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Dedicated ASHA Worker login.
   */
  const loginAsAsha = async (input: { identifier: string; password: string }): Promise<boolean> => {
    return signInStaff({
      identifier: input.identifier,
      password: input.password,
      requiredRole: 'asha',
    });
  };

  /**
   * Dedicated Doctor login.
   */
  const loginAsDoctor = async (input: { identifier: string; password: string }): Promise<boolean> => {
    return signInStaff({
      identifier: input.identifier,
      password: input.password,
      requiredRole: 'doctor',
    });
  };

  /**
   * Protected Admin Console login.
   */
  const loginAsAdmin = async (input: { email: string; password: string }): Promise<boolean> => {
    return signInStaff({
      identifier: input.email,
      password: input.password,
      requiredRole: 'admin',
    });
  };

  /**
   * Dedicated Pharmacist / Chemist login.
   */
  const loginAsChemist = async (input: { identifier: string; password: string }): Promise<boolean> => {
    return signInStaff({
      identifier: input.identifier,
      password: input.password,
      requiredRole: 'chemist',
    });
  };

  /**
   * Real Supabase Email and Password login for Staff.
   */
  const loginWithEmail = async (input: EmailAuthInput) => {
    return signInStaff({
      identifier: input.email,
      password: input.password,
    });
  };

  /**
   * Register a new user profile.
   */
  const register = async (input: UserRegistrationInput): Promise<boolean> => {
    const currentEpoch = useSessionStore.getState().sessionEpoch;
    setIsLoading(true);
    setAuthError(null);
    try {
      const response = await authService.registerUser(input);

      // Discard mutation if epoch changed during async resolution
      if (useSessionStore.getState().sessionEpoch !== currentEpoch) {
        logger.info('useAuth', 'Discarding register result due to session epoch change');
        return false;
      }

      if (response.error || !response.user) {
        setAuthError(response.error ?? 'Registration failed');
        return false;
      }

      setUserProfile({
        id: response.user.id,
        role: response.user.role,
        name: response.user.name,
        facilityId: response.user.facilityId,
        assignedCatchment: response.user.assignedCatchment,
        assignedBlock: response.user.assignedBlock,
        administrativeScope: response.user.administrativeScope,
        staffIdentifier: response.user.staffIdentifier,
      });
      setLanguage(response.user.language);
      return true;
    } catch (err) {
      setAuthError('An unexpected error occurred during registration.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Universal Sign Out with strict epoch invalidation.
   */
  const logout = async () => {
    setIsLoading(true);
    useSessionStore.getState().setAuthStatus('SIGNING_OUT');
    useSessionStore.getState().incrementSessionEpoch();
    try {
      await authService.signOut();
      resetSession();
      setRequiresFamilySelection(false);
      setMatchedPatients([]);
    } catch (err) {
      logger.error('useAuth', 'Failed during logout', { error: String(err) });
      resetSession();
    } finally {
      setIsLoading(false);
    }
  };

  return {
    isAuthenticated,
    isInitializing,
    isLoading,
    authError,
    currentRole,
    userId,
    userName,
    facilityId,
    requiresFamilySelection,
    matchedPatients,
    pendingPhone,
    loginWithPatientId,
    loginWithPhoneAndPin,
    selectFamilyMember,
    cancelFamilySelection,
    loginWithEmail,
    loginAsAsha,
    loginAsDoctor,
    loginAsChemist,
    loginAsAdmin,
    signInStaff,
    register,
    restoreSession,
    logout,
  };
}
