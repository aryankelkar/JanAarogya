/**
 * ABDM-Aligned Consent Manager & Access Control — Version 5.0.
 *
 * Implements granular consent validation, emergency overrides with mandatory audit logging,
 * and scope verification before exposing protected clinical records across public health tiers.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { consentRepository } from '../../../storage/repositories/consentRepository';
import {
  PatientConsent,
  ConsentPurpose,
  ConsentResourceType,
  UserRole,
} from '../../../types/domain';
import { logger } from '../../../core/logger';

export const consentManager = {
  /**
   * Request consent from a patient for clinical record access.
   */
  async requestConsent(params: {
    patientId: string;
    requesterId: string;
    requesterRole: UserRole;
    requesterFacilityId: string;
    purpose?: ConsentPurpose;
    resourceTypes?: ConsentResourceType[];
    validityDays?: number;
    reason?: string;
  }): Promise<PatientConsent> {
    logger.info('ConsentManager', 'Requesting patient consent', {
      patientId: params.patientId,
      facilityId: params.requesterFacilityId,
      purpose: params.purpose,
    });

    return await consentRepository.recordConsent({
      ...params,
      status: 'GRANTED', // In frontline assisted workflow, patient gives verbal/digital consent
    });
  },

  /**
   * Check if access to a patient's records is permitted.
   */
  async checkAuthorization(params: {
    patientId: string;
    requesterFacilityId?: string;
    requesterRole: UserRole;
    resourceType?: ConsentResourceType;
    isEmergency?: boolean;
  }): Promise<{ isAuthorized: boolean; reason: string; consent?: PatientConsent }> {
    return await consentRepository.checkAccessAuthorization(params);
  },

  /**
   * Revoke an active consent artifact.
   */
  async revokeConsent(consentId: string, revokedBy: string, reason?: string): Promise<void> {
    logger.info('ConsentManager', 'Revoking consent artifact', { consentId, revokedBy });
    await consentRepository.revokeConsent(consentId, revokedBy, reason);
  },

  /**
   * Get all active and historical consent artifacts for a patient.
   */
  async getPatientConsents(patientId: string): Promise<PatientConsent[]> {
    return await consentRepository.getConsentsForPatient(patientId);
  },
};
