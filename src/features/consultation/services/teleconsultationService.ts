import { consultationRepository } from '../../../storage/repositories/consultationRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import {
  TeleconsultationSession,
  TeleconsultationConsent,
  ConsultationSessionStatus,
  MediaConnectionStatus,
  TeleconsultationMode,
  UserRole,
} from '../../../types/domain';
import { logger } from '../../../core/logger';

export interface ParticipantIdentity {
  id: string;
  name: string;
  role: UserRole;
  facilityId?: string;
  facilityName?: string;
  patientIdentifier?: string;
}

export interface TeleconsultationContext {
  session: TeleconsultationSession;
  patient: ParticipantIdentity;
  clinician: ParticipantIdentity;
  hasConsent: boolean;
}

export const teleconsultationService = {
  /**
   * Request / Schedule a new Teleconsultation session.
   */
  async requestSession(params: {
    patientId: string;
    clinicianId: string;
    referralId?: string;
    facilityId?: string;
    reason: string;
    mode?: TeleconsultationMode;
    scheduledAt?: string;
    createdBy: string;
  }): Promise<TeleconsultationSession> {
    logger.info('TeleconsultationService', 'Creating session', {
      patientId: params.patientId,
      clinicianId: params.clinicianId,
      mode: params.mode,
    });

    return await consultationRepository.createSession(params);
  },

  /**
   * Validate participant identity & authorization before joining session.
   */
  async verifySessionAccess(params: {
    sessionId: string;
    userId: string;
    userRole: UserRole;
    facilityId?: string;
  }): Promise<{ isAuthorized: boolean; reason?: string; context?: TeleconsultationContext }> {
    const session = await consultationRepository.getSessionById(params.sessionId);
    if (!session) {
      return { isAuthorized: false, reason: 'Teleconsultation session not found' };
    }

    // Role and relationship verification
    if (params.userRole === 'patient') {
      if (session.patientId !== params.userId) {
        logger.warn('TeleconsultationService', 'Unauthorized patient attempted to access session', {
          sessionId: params.sessionId,
          patientId: params.userId,
        });
        return { isAuthorized: false, reason: 'You are not authorized to join this consultation' };
      }
    } else if (params.userRole === 'doctor') {
      // Clinician match or facility-level authorization
      const isAssignedClinician = session.clinicianId === params.userId;
      const isMatchingFacility = session.facilityId && params.facilityId && session.facilityId === params.facilityId;
      if (!isAssignedClinician && !isMatchingFacility) {
        logger.warn('TeleconsultationService', 'Unauthorized doctor attempted to access session', {
          sessionId: params.sessionId,
          doctorId: params.userId,
          assignedFacility: params.facilityId,
        });
        return { isAuthorized: false, reason: 'You are not authorized for this facility consultation' };
      }
    } else if (params.userRole === 'admin') {
      // Admins cannot participate in active clinical media sessions
      return { isAuthorized: false, reason: 'Administrative accounts cannot join active clinical sessions' };
    }

    const patient = await patientRepository.getById(session.patientId);
    const patientIdentity: ParticipantIdentity = {
      id: session.patientId,
      name: patient ? `${patient.demographics.firstName} ${patient.demographics.lastName}` : 'Patient',
      role: 'patient',
      patientIdentifier: patient?.patientIdentifier,
    };

    const clinicianIdentity: ParticipantIdentity = {
      id: session.clinicianId,
      name: 'Doctor / Clinician',
      role: 'doctor',
      facilityId: session.facilityId,
    };

    return {
      isAuthorized: true,
      context: {
        session,
        patient: patientIdentity,
        clinician: clinicianIdentity,
        hasConsent: session.consent?.consentStatus === 'granted',
      },
    };
  },

  /**
   * Record patient informed consent.
   */
  async grantConsent(sessionId: string, actorId: string): Promise<void> {
    const consent: TeleconsultationConsent = {
      consentStatus: 'granted',
      consentTimestamp: new Date().toISOString(),
      consentActor: actorId,
      consultationId: sessionId,
    };
    await consultationRepository.recordConsent(sessionId, consent);
  },

  /**
   * Update media connection status without affecting clinical status.
   */
  async updateMediaState(sessionId: string, mediaStatus: MediaConnectionStatus): Promise<void> {
    const session = await consultationRepository.getSessionById(sessionId);
    if (!session) return;

    // Transition session status to IN_PROGRESS when media connects if currently READY/SCHEDULED
    let newSessionStatus: ConsultationSessionStatus = session.status;
    if (mediaStatus === 'CONNECTED' && (session.status === 'READY' || session.status === 'SCHEDULED')) {
      newSessionStatus = 'IN_PROGRESS';
    }

    await consultationRepository.updateSessionStatus(sessionId, newSessionStatus, mediaStatus);
  },

  /**
   * End media communication (Does NOT complete clinical encounter).
   */
  async endCall(sessionId: string): Promise<void> {
    logger.info('TeleconsultationService', 'Ending media call', { sessionId });
    await consultationRepository.updateSessionStatus(sessionId, 'IN_PROGRESS', 'ENDED');
  },

  /**
   * Complete clinical encounter and mark teleconsultation session COMPLETED.
   */
  async completeSession(sessionId: string): Promise<void> {
    logger.info('TeleconsultationService', 'Completing teleconsultation session', { sessionId });
    await consultationRepository.updateSessionStatus(sessionId, 'COMPLETED', 'ENDED');
  },

  /**
   * Compute private channel name for authorized WebSocket communication.
   */
  getPrivateChannelTopic(sessionId: string): string {
    return `teleconsultation:${sessionId}`;
  },
};
