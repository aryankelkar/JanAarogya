/**
 * Centralized Clinical Care Journey UI Configuration for Referrals.
 * Maps canonical referral state machine statuses to doctor-facing care journey descriptions,
 * next-step recommendations, visual badges, and progression indices.
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Referral 4.0 Specs.
 */

import { ReferralStatus } from '../../../types/domain';
import { StatusVariant } from '../../../components/StatusBadge';

export interface CareJourneyStateConfig {
  label: string;
  shortLabel: string;
  description: string;
  nextStep: string;
  badgeVariant: StatusVariant;
  stepIndex: number;
  isTerminal: boolean;
  isActive: boolean;
  isFollowUp: boolean;
}

export const CANONICAL_CARE_STEPS = [
  'Created',
  'Routed',
  'Accepted',
  'Patient Reached',
  'In Consultation',
  'Treatment Recorded',
  'Follow-up',
  'Completed',
] as const;

export const CARE_JOURNEY_CONFIG: Record<ReferralStatus, CareJourneyStateConfig> = {
  Created: {
    label: 'Awaiting Routing',
    shortLabel: 'Created',
    description: 'Referral created by ASHA; awaiting facility routing',
    nextStep: 'Facility assignment by triage officer',
    badgeVariant: 'warning',
    stepIndex: 1,
    isTerminal: false,
    isActive: true,
    isFollowUp: false,
  },
  Routed: {
    label: 'Awaiting Acceptance',
    shortLabel: 'Routed',
    description: 'Referral has reached your facility queue',
    nextStep: 'Physician review & case acceptance',
    badgeVariant: 'warning',
    stepIndex: 2,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  Accepted: {
    label: 'Accepted',
    shortLabel: 'Accepted',
    description: 'Patient has not yet arrived at facility',
    nextStep: 'Patient arrival and intake check-in',
    badgeVariant: 'info',
    stepIndex: 3,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  'Patient Reached': {
    label: 'Patient Arrived',
    shortLabel: 'Arrived',
    description: 'Patient is present and ready for clinical evaluation',
    nextStep: 'Start clinical consultation',
    badgeVariant: 'info',
    stepIndex: 4,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  'In Consultation': {
    label: 'In Consultation',
    shortLabel: 'Consulting',
    description: 'Physician is actively evaluating patient',
    nextStep: 'Treatment plan & medication prescription',
    badgeVariant: 'info',
    stepIndex: 5,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  Consulted: {
    label: 'In Consultation',
    shortLabel: 'Consulting',
    description: 'Physician evaluating patient',
    nextStep: 'Treatment plan & medication prescription',
    badgeVariant: 'info',
    stepIndex: 5,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  'Consultation Completed': {
    label: 'Consultation Completed',
    shortLabel: 'Evaluated',
    description: 'Assessment documented; care plan pending',
    nextStep: 'Document treatment and medications',
    badgeVariant: 'info',
    stepIndex: 5,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  'Treatment Recorded': {
    label: 'Treatment Recorded',
    shortLabel: 'Treated',
    description: 'Care plan and prescription documented',
    nextStep: 'Schedule ASHA follow-up or close case',
    badgeVariant: 'info',
    stepIndex: 6,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  Treatment: {
    label: 'Treatment Recorded',
    shortLabel: 'Treated',
    description: 'Care plan and prescription documented',
    nextStep: 'Schedule ASHA follow-up or close case',
    badgeVariant: 'info',
    stepIndex: 6,
    isActive: true,
    isTerminal: false,
    isFollowUp: false,
  },
  'Follow-up': {
    label: 'Follow-up Scheduled',
    shortLabel: 'Follow-up',
    description: 'Village ASHA assigned for post-consultation monitoring',
    nextStep: 'Home recovery verification & vitals check',
    badgeVariant: 'info',
    stepIndex: 7,
    isActive: false,
    isTerminal: false,
    isFollowUp: true,
  },
  Completed: {
    label: 'Care Completed',
    shortLabel: 'Completed',
    description: 'Clinical care closed and verified',
    nextStep: 'Case closed',
    badgeVariant: 'success',
    stepIndex: 8,
    isActive: false,
    isTerminal: true,
    isFollowUp: false,
  },
  Rejected: {
    label: 'Referral Rejected',
    shortLabel: 'Rejected',
    description: 'Referral declined with documented clinical/operational rationale',
    nextStep: 'Closed / Redirected by referring facility',
    badgeVariant: 'error',
    stepIndex: 0,
    isActive: false,
    isTerminal: true,
    isFollowUp: false,
  },
  Cancelled: {
    label: 'Referral Cancelled',
    shortLabel: 'Cancelled',
    description: 'Referral cancelled by referring health worker',
    nextStep: 'Closed',
    badgeVariant: 'neutral',
    stepIndex: 0,
    isActive: false,
    isTerminal: true,
    isFollowUp: false,
  },
};

export function getCareJourneyConfig(status: ReferralStatus): CareJourneyStateConfig {
  return (
    CARE_JOURNEY_CONFIG[status] || {
      label: status,
      shortLabel: status,
      description: `Status: ${status}`,
      nextStep: 'Pending clinical update',
      badgeVariant: 'neutral',
      stepIndex: 1,
      isActive: true,
      isTerminal: false,
      isFollowUp: false,
    }
  );
}
