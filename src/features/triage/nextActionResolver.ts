/**
 * Pure Domain Next Action Resolver for Jan-Aarogya.
 * 
 * CRITICAL ARCHITECTURAL INVARIANTS:
 * 1. Single authoritative clinical source: Consumes RiskAssessmentResult from triageEngine.
 * 2. MUST NOT independently evaluate physiological thresholds (BP >= X, SpO2 < Y, etc.).
 * 3. Derives canonical NextActionType and localized presentation keys from clinical tier and workflow context.
 * 4. UI components consume the derived result; UI state is never the clinical source of truth.
 */

import { RiskAssessmentResult } from './riskEngine';
import { AccessBarrierType } from '../../types/domain';
import { CheckingReason } from '../patient/config/visitFocusConfig';

export type NextActionType =
  | 'EMERGENCY_ESCALATION'
  | 'DOCTOR_REVIEW'
  | 'FACILITY_REFERRAL'
  | 'ASHA_TASK'
  | 'FOLLOW_UP'
  | 'COMMUNITY_MONITORING';

export interface NextActionContext {
  hasInputs: boolean;
  isSufficientForLowRisk: boolean;
  visitFocus: CheckingReason;
  hasTargetedTask?: boolean;
  hasTargetedFollowup?: boolean;
  accessBarriers?: AccessBarrierType[];
}

export interface DerivedNextAction {
  type: NextActionType;
  titleKey: string;
  titleDefault: string;
  descriptionKey: string;
  descriptionDefault: string;
  buttonTextKey: string;
  buttonTextDefault: string;
  buttonVariant: 'primary' | 'danger' | 'warning' | 'outline';
  isEmergency: boolean;
  isReferralRecommended: boolean;
  isTaskCompletion: boolean;
}

export function resolveNextAction(
  assessment: RiskAssessmentResult,
  context: NextActionContext
): DerivedNextAction {
  // 1. Unassessed state: No observations recorded yet
  if (!context.hasInputs) {
    return {
      type: 'COMMUNITY_MONITORING',
      titleKey: 'triage.actions.unassessedTitle',
      titleDefault: 'Assessment Incomplete',
      descriptionKey: 'triage.actions.unassessedDesc',
      descriptionDefault: 'Enter physiological measurements or reported symptoms to evaluate clinical protocol guidance.',
      buttonTextKey: 'patient.saveRecordBtn',
      buttonTextDefault: 'Save Visit Record',
      buttonVariant: 'primary',
      isEmergency: false,
      isReferralRecommended: false,
      isTaskCompletion: false,
    };
  }

  // 2. Emergency Escalation (Authoritative triage tier: emergency)
  if (assessment.tier === 'emergency') {
    return {
      type: 'EMERGENCY_ESCALATION',
      titleKey: 'triage.actions.emergencyTitle',
      titleDefault: 'Immediate Medical Assessment',
      descriptionKey: 'triage.actions.emergencyDesc',
      descriptionDefault: 'Immediate clinical evaluation is recommended based on detected physiological red flags.',
      buttonTextKey: 'triage.actions.emergencyBtn',
      buttonTextDefault: 'Emergency Escalation',
      buttonVariant: 'danger',
      isEmergency: true,
      isReferralRecommended: false,
      isTaskCompletion: false,
    };
  }

  // 3. High Risk: Doctor Review / Facility Referral
  if (assessment.tier === 'high') {
    const hasSpecialistBarrier = context.accessBarriers?.includes('SPECIALIST_UNAVAILABLE');
    const hasDiagnosticBarrier = context.accessBarriers?.includes('DIAGNOSTIC_UNAVAILABLE');
    const isFacilityReferral = hasSpecialistBarrier || hasDiagnosticBarrier;

    return {
      type: isFacilityReferral ? 'FACILITY_REFERRAL' : 'DOCTOR_REVIEW',
      titleKey: isFacilityReferral ? 'triage.actions.facilityReferralTitle' : 'triage.actions.doctorReviewTitle',
      titleDefault: isFacilityReferral ? 'Facility Referral Recommended' : 'Doctor Review Recommended',
      descriptionKey: isFacilityReferral ? 'triage.actions.facilityReferralDesc' : 'triage.actions.doctorReviewDesc',
      descriptionDefault: isFacilityReferral
        ? "Specialized facility referral recommended based on today's clinical screening and local resource constraints."
        : "Today's findings should be reviewed by a medical officer at the Primary Health Centre.",
      buttonTextKey: 'referral.createReferralBtn',
      buttonTextDefault: 'Refer to Doctor',
      buttonVariant: 'warning',
      isEmergency: false,
      isReferralRecommended: true,
      isTaskCompletion: false,
    };
  }

  // 4. Moderate Risk (tier: medium)
  if (assessment.tier === 'medium') {
    if (context.visitFocus === 'FOLLOWUP' && (context.hasTargetedTask || context.hasTargetedFollowup)) {
      return {
        type: 'ASHA_TASK',
        titleKey: 'triage.actions.followupUpdateTitle',
        titleDefault: 'Update Follow-up Care Plan',
        descriptionKey: 'triage.actions.followupUpdateDesc',
        descriptionDefault: 'Moderate symptoms observed during follow-up. Record progress and monitor closely.',
        buttonTextKey: 'asha.updateTaskBtn',
        buttonTextDefault: 'Save & Update Task',
        buttonVariant: 'primary',
        isEmergency: false,
        isReferralRecommended: false,
        isTaskCompletion: true,
      };
    }

    return {
      type: 'DOCTOR_REVIEW',
      titleKey: 'triage.actions.doctorReviewTitle',
      titleDefault: 'Doctor Review Recommended',
      descriptionKey: 'triage.actions.moderateReviewDesc',
      descriptionDefault: 'Moderate physiological variation or symptoms detected. Clinical review advised.',
      buttonTextKey: 'referral.createReferralBtn',
      buttonTextDefault: 'Refer to Doctor',
      buttonVariant: 'warning',
      isEmergency: false,
      isReferralRecommended: true,
      isTaskCompletion: false,
    };
  }

  // 5. Low Risk / Normal Limits (tier: low)
  if (context.visitFocus === 'FOLLOWUP' && (context.hasTargetedTask || context.hasTargetedFollowup)) {
    return {
      type: 'ASHA_TASK',
      titleKey: 'triage.actions.completeTaskTitle',
      titleDefault: 'Complete Prescribed Task',
      descriptionKey: 'triage.actions.completeTaskDesc',
      descriptionDefault: 'Follow-up observations are within expected parameters. Mark task completed in care plan.',
      buttonTextKey: 'asha.completeTaskBtn',
      buttonTextDefault: 'Complete Task & Save',
      buttonVariant: 'primary',
      isEmergency: false,
      isReferralRecommended: false,
      isTaskCompletion: true,
    };
  }

  return {
    type: 'COMMUNITY_MONITORING',
    titleKey: 'triage.actions.communityMonitoringTitle',
    titleDefault: 'Community Health Monitoring',
    descriptionKey: 'triage.actions.communityMonitoringDesc',
    descriptionDefault: 'Measurements are within expected ranges. Continue routine community monitoring and health education.',
    buttonTextKey: 'patient.saveRecordBtn',
    buttonTextDefault: 'Save Visit Record',
    buttonVariant: 'primary',
    isEmergency: false,
    isReferralRecommended: false,
    isTaskCompletion: false,
  };
}
