/**
 * Canonical Finite State Machine & Action Availability Engine for Closed-Loop Referral Lifecycle.
 *
 * Sequence:
 *   CREATED -> ROUTED -> ACCEPTED -> PATIENT_ARRIVED -> IN_CONSULTATION -> CONSULTATION_COMPLETED -> TREATMENT_RECORDED -> [FOLLOW_UP_SCHEDULED (Optional)] -> COMPLETED
 *
 * Exceptions:
 *   REJECTED (Requires clinical/operational reason)
 *   CANCELLED (Requires cancellation reason)
 *
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Workflow Standards.
 */

import { Referral, ReferralStatus, UserRole } from '../../../types/domain';

/**
 * Strict transition map defining valid forward progression and operational safeguards.
 */
const VALID_TRANSITIONS: Record<ReferralStatus, ReferralStatus[]> = {
  Created: ['Routed', 'Accepted', 'Patient Reached', 'In Consultation', 'Cancelled'],
  Routed: ['Accepted', 'Patient Reached', 'In Consultation', 'Rejected', 'Cancelled'],
  Accepted: ['Patient Reached', 'In Consultation', 'Cancelled'],
  'Patient Reached': ['In Consultation', 'Cancelled'],
  'In Consultation': ['Consultation Completed', 'Consulted', 'Treatment Recorded', 'Treatment', 'Follow-up', 'Completed'],
  'Consultation Completed': ['Treatment Recorded', 'Treatment', 'Follow-up', 'Completed'],
  'Treatment Recorded': ['Follow-up', 'Completed'],
  Consulted: ['Treatment', 'Follow-up', 'Completed'],
  Treatment: ['Follow-up', 'Completed'],
  'Follow-up': ['Completed', 'In Consultation'],
  Completed: [],
  Rejected: [],
  Cancelled: [],
};

export interface ReferralAction {
  type:
    | 'INTAKE_PATIENT'
    | 'ROUTE_PATIENT'
    | 'ACCEPT'
    | 'REJECT'
    | 'CONFIRM_ARRIVAL'
    | 'START_CONSULTATION'
    | 'CONTINUE_CONSULTATION'
    | 'RECORD_TREATMENT'
    | 'SCHEDULE_FOLLOW_UP'
    | 'COMPLETE_CARE'
    | 'VIEW_SUMMARY'
    | 'CANCEL';
  label: string;
  targetStatus: ReferralStatus;
  isPrimary: boolean;
  variant?: 'primary' | 'outline' | 'danger';
}

export interface ConsultationValidationInput {
  clinicalAssessment?: string;
  diagnosis?: string;
  treatmentPlan?: string;
  medications?: any[];
  followUpInterval?: string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

export const referralStateMachine = {
  /**
   * Check if a status transition is legally permitted.
   */
  canTransition(currentStatus: ReferralStatus, nextStatus: ReferralStatus): boolean {
    if (currentStatus === nextStatus) return true;
    const allowed = VALID_TRANSITIONS[currentStatus] || [];
    return allowed.includes(nextStatus);
  },

  /**
   * Retrieve list of allowable next statuses for a given status.
   */
  getAllowedNextStatuses(currentStatus: ReferralStatus): ReferralStatus[] {
    return VALID_TRANSITIONS[currentStatus] || [];
  },

  /**
   * Validate transition and throw an error if illegal.
   */
  assertValidTransition(currentStatus: ReferralStatus, nextStatus: ReferralStatus): void {
    if (!this.canTransition(currentStatus, nextStatus)) {
      throw new Error(
        `Illegal referral state transition: Cannot change status from "${currentStatus}" to "${nextStatus}". Allowed transitions: [${(
          VALID_TRANSITIONS[currentStatus] || []
        ).join(', ')}]`
      );
    }
  },

  /**
   * Centralized Action Availability Engine.
   * State Machine -> Available Actions -> UI (eliminates scattered UI status checks).
   */
  getAvailableReferralActions(
    referral: Referral,
    currentUser?: { id: string; role: UserRole; facilityId?: string }
  ): ReferralAction[] {
    const status = referral.status;
    const role = currentUser?.role || 'doctor';
    const isDestinationFacility =
      !currentUser?.facilityId ||
      !referral.toFacilityId ||
      currentUser.facilityId === 'fac_hospital_queue' ||
      currentUser.facilityId === referral.toFacilityId;

    if (role === 'doctor' || role === 'admin') {
      if (status === 'Created') {
        // Referral initiated by ASHA: Doctor can directly intake or route
        return [
          {
            type: 'INTAKE_PATIENT',
            label: 'Intake Patient',
            targetStatus: 'Patient Reached',
            isPrimary: true,
            variant: 'primary',
          },
          {
            type: 'ROUTE_PATIENT',
            label: 'Route to Facility',
            targetStatus: 'Routed',
            isPrimary: false,
            variant: 'outline',
          },
        ];
      }

      if (status === 'Routed') {
        if (!isDestinationFacility) return [];
        return [
          {
            type: 'INTAKE_PATIENT',
            label: 'Intake Patient',
            targetStatus: 'Patient Reached',
            isPrimary: true,
            variant: 'primary',
          },
          {
            type: 'ROUTE_PATIENT',
            label: 'Re-Route Facility',
            targetStatus: 'Routed',
            isPrimary: false,
            variant: 'outline',
          },
          {
            type: 'ACCEPT',
            label: 'Accept Referral',
            targetStatus: 'Accepted',
            isPrimary: false,
            variant: 'outline',
          },
          {
            type: 'REJECT',
            label: 'Reject Referral',
            targetStatus: 'Rejected',
            isPrimary: false,
            variant: 'danger',
          },
        ];
      }

      if (status === 'Accepted') {
        return [
          {
            type: 'CONFIRM_ARRIVAL',
            label: 'Confirm Patient Arrival',
            targetStatus: 'Patient Reached',
            isPrimary: false,
            variant: 'outline',
          },
          {
            type: 'START_CONSULTATION',
            label: 'Start Consultation',
            targetStatus: 'In Consultation',
            isPrimary: true,
            variant: 'primary',
          },
        ];
      }

      if (status === 'Patient Reached') {
        return [
          {
            type: 'START_CONSULTATION',
            label: 'Start Consultation',
            targetStatus: 'In Consultation',
            isPrimary: true,
            variant: 'primary',
          },
        ];
      }

      if (status === 'In Consultation' || status === 'Consulted' || status === 'Consultation Completed' || status === 'Treatment Recorded' || status === 'Treatment') {
        return [
          {
            type: 'CONTINUE_CONSULTATION',
            label: 'Open Clinical Workspace',
            targetStatus: 'In Consultation',
            isPrimary: true,
            variant: 'primary',
          },
        ];
      }

      if (status === 'Follow-up') {
        return [
          {
            type: 'START_CONSULTATION',
            label: 'Start Follow-up Consultation',
            targetStatus: 'In Consultation',
            isPrimary: true,
            variant: 'primary',
          },
          {
            type: 'COMPLETE_CARE',
            label: 'Mark Care Completed',
            targetStatus: 'Completed',
            isPrimary: false,
            variant: 'outline',
          },
        ];
      }

      if (status === 'Completed') {
        return [
          {
            type: 'VIEW_SUMMARY',
            label: 'View Care Summary',
            targetStatus: 'Completed',
            isPrimary: true,
            variant: 'outline',
          },
        ];
      }
    }

    if (role === 'asha') {
      if (status === 'Created' || status === 'Routed') {
        return [
          {
            type: 'CANCEL',
            label: 'Cancel Referral',
            targetStatus: 'Cancelled',
            isPrimary: false,
            variant: 'danger',
          },
        ];
      }
    }

    return [];
  },

  /**
   * Validate Clinical Consultation Completion.
   * - Clinical Assessment: Required
   * - Diagnosis: Required
   * - Treatment/Management Plan: Required (can be advice/procedure/observation; medication is OPTIONAL)
   * - Follow-up: Optional
   */
  validateConsultationCompletion(input: ConsultationValidationInput): ValidationResult {
    const errors: string[] = [];

    if (!input.clinicalAssessment || !input.clinicalAssessment.trim()) {
      errors.push('Clinical assessment / history notes are required.');
    }

    if (!input.diagnosis || !input.diagnosis.trim()) {
      errors.push('Provisional or confirmed diagnosis is required.');
    }

    const hasTreatmentPlan =
      (input.treatmentPlan && input.treatmentPlan.trim().length > 0) ||
      (input.medications && input.medications.length > 0);

    if (!hasTreatmentPlan) {
      errors.push('A treatment plan, management advice, or prescription is required.');
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  },

  /**
   * Get display order index for stepper UI (0 to 7).
   */
  getStepIndex(status: ReferralStatus): number {
    const steps: ReferralStatus[] = [
      'Created',
      'Routed',
      'Accepted',
      'Patient Reached',
      'In Consultation',
      'Treatment Recorded',
      'Follow-up',
      'Completed',
    ];
    if (status === 'Consultation Completed' || status === 'Consulted') return steps.indexOf('In Consultation');
    if (status === 'Treatment') return steps.indexOf('Treatment Recorded');
    const idx = steps.indexOf(status);
    return idx !== -1 ? idx : 0;
  },

  /**
   * Determine human-readable badge label and semantic variant.
   */
  getStatusMeta(status: ReferralStatus): { label: string; variant: 'warning' | 'info' | 'success' | 'error' } {
    switch (status) {
      case 'Completed':
        return { label: 'Completed', variant: 'success' };
      case 'Created':
        return { label: 'Created', variant: 'warning' };
      case 'Routed':
        return { label: 'Routed to Facility', variant: 'warning' };
      case 'Accepted':
        return { label: 'Accepted by Facility', variant: 'info' };
      case 'Patient Reached':
        return { label: 'Patient Arrived', variant: 'info' };
      case 'In Consultation':
      case 'Consultation Completed':
      case 'Consulted':
        return { label: 'In Consultation', variant: 'info' };
      case 'Treatment Recorded':
      case 'Treatment':
        return { label: 'Treatment Recorded', variant: 'info' };
      case 'Follow-up':
        return { label: 'Follow-up Scheduled', variant: 'warning' };
      case 'Rejected':
        return { label: 'Rejected', variant: 'error' };
      case 'Cancelled':
        return { label: 'Cancelled', variant: 'error' };
      default:
        return { label: status, variant: 'info' };
    }
  },
};
