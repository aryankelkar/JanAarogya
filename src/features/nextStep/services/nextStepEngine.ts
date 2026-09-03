/**
 * Deterministic Next-Step Priority Engine.
 *
 * Implements Phase 2 & Phase 3 from Jan-Aarogya 10.0:
 * Produces exactly ONE PRIMARY NextStep for every patient by evaluating all clinical obligations.
 *
 * Deterministic Hierarchy:
 *   1. Emergency Clinical Obligation (Emergency Triage / Emergency Referral)
 *   2. Urgent Clinical Obligation (Urgent Lab Finding / Adverse Reaction)
 *   3. High-Risk Unresolved Obligation (Stalled Referral / Discontinued Medication)
 *   4. Time-Critical Appointment / Diagnostic (Scheduled for Today)
 *   5. Overdue Clinical Follow-Up (Missed BP check / ANC milestone)
 *   6. Scheduled Upcoming Care (Routine follow-up / Child vaccination)
 *   7. Up to Date (No pending clinical action)
 *
 * Key Constraint:
 *   Separates CLINICAL URGENCY from OPERATIONAL DELAY.
 *   An old routine BP check (5 days overdue) does NOT become an Emergency merely because it is old.
 */

import { NextStep, UserRole } from '../../../types/domain';
import { careObligationRepository } from '../../../storage/repositories/careObligationRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';

export const nextStepEngine = {
  /**
   * Determine the single primary NextStep for a patient.
   */
  async computePrimaryNextStep(
    patientId: string,
    role: UserRole = 'patient',
    now: Date = new Date()
  ): Promise<NextStep> {
    const patient = await patientRepository.getById(patientId);
    if (!patient) {
      throw new Error(`NextStep Error: Patient ${patientId} not found`);
    }

    const obligations = await careObligationRepository.getPatientObligations(patientId, now);

    // If no active care obligations exist -> Patient is up to date
    if (!obligations || obligations.length === 0) {
      let explanation = 'No urgent clinical actions or visits are currently due.';
      try {
        const { prescriptionRepository } = await import('../../../storage/repositories/prescriptionRepository');
        const activeRx = await prescriptionRepository.getByPatient(patientId);
        if (activeRx && activeRx.length > 0) {
          explanation = 'Take your prescribed medicines according to the schedule.';
        }
      } catch {}

      return {
        patientId,
        obligationId: `uptodate_${patientId}`,
        type: 'FOLLOW_UP',
        clinicalUrgency: 'routine',
        title: "You're up to date",
        explanation,
        dueAt: now.toISOString(),
        assignedRole: role,
        sourceEntity: 'patients',
        sourceEntityId: patientId,
        actionType: 'view_summary',
        actionTitle: 'View Health Record',
        actionRoute: 'CareJourney',
        status: 'COMPLETED',
        isUpToDate: true,
      };
    }

    // Sort obligations by Deterministic Hierarchy
    const sorted = [...obligations].sort((a, b) => {
      // 1. Clinical Urgency Weight
      const urgencyWeight: Record<string, number> = {
        emergency: 4,
        urgent: 3,
        high: 2,
        routine: 1,
      };
      const weightA = urgencyWeight[a.clinicalUrgency] || 1;
      const weightB = urgencyWeight[b.clinicalUrgency] || 1;
      if (weightA !== weightB) {
        return weightB - weightA; // Higher urgency first
      }

      // 2. Numerical Priority Score
      if (a.priority !== b.priority) {
        return b.priority - a.priority;
      }

      // 3. Overdue Duration (Longest overdue first within same urgency tier)
      const overdueA = a.overdueDays || 0;
      const overdueB = b.overdueDays || 0;
      if (overdueA !== overdueB) {
        return overdueB - overdueA;
      }

      // 4. Due Date (Earliest due date first)
      const dueTimeA = new Date(a.dueAt).getTime();
      const dueTimeB = new Date(b.dueAt).getTime();
      if (dueTimeA !== dueTimeB) {
        return dueTimeA - dueTimeB;
      }

      // 5. Stable Tie-Breaker
      return a.id.localeCompare(b.id);
    });

    const primaryObligation = sorted[0];

    // Fetch facility name if available
    let facilityName: string | undefined;
    if (primaryObligation.facilityId) {
      const facility = await facilityRepository.getById(primaryObligation.facilityId);
      if (facility) facilityName = facility.name;
    }

    // Role-specific action customization
    let actionTitle = 'View Details';
    let actionRoute = primaryObligation.actionRoute || 'CareJourney';

    if (role === 'patient') {
      if (primaryObligation.type === 'APPOINTMENT') {
        actionTitle = primaryObligation.status === 'SCHEDULED' ? 'Check In for Visit' : 'View Queue Status';
      } else if (primaryObligation.type === 'REFERRAL') {
        actionTitle = 'View Referral Pass';
      } else if (primaryObligation.type === 'DIAGNOSTIC') {
        actionTitle = 'View Lab Order';
      } else if (primaryObligation.type === 'MEDICATION_ADHERENCE' || primaryObligation.type === 'MEDICATION_REVIEW') {
        actionTitle = primaryObligation.status === 'IN_PROGRESS' ? 'Collect Remaining Medicine' : 'Collect Medicine';
        actionRoute = 'Reminders';
      } else if (primaryObligation.type === 'FOLLOW_UP') {
        actionTitle = primaryObligation.status === 'OVERDUE' ? 'Follow up with Care Team' : 'View Visit Details';
        actionRoute = 'Reminders';
      } else {
        actionTitle = 'View Care Plan';
      }
    } else if (role === 'asha') {
      actionTitle = primaryObligation.actionType === 'record_visit' ? '+ Record Field Visit' : 'Contact Patient';
      actionRoute = 'RecordVitals';
    } else if (role === 'doctor') {
      if (primaryObligation.type === 'DIAGNOSTIC_REVIEW') {
        actionTitle = 'Review Lab Result';
        actionRoute = 'DoctorConsultationWorkspace';
      } else {
        actionTitle = 'Start Consultation';
        actionRoute = 'DoctorConsultationWorkspace';
      }
    }

    // Generate Human-Readable Overdue / Due Text
    let overdueText: string | undefined;
    if (primaryObligation.overdueDays && primaryObligation.overdueDays > 0) {
      overdueText = `${primaryObligation.overdueDays} days overdue`;
    } else {
      const dueMs = new Date(primaryObligation.dueAt).getTime();
      const diffDays = Math.ceil((dueMs - now.getTime()) / (24 * 60 * 60 * 1000));
      if (diffDays === 0) overdueText = 'Due today';
      else if (diffDays === 1) overdueText = 'Due tomorrow';
      else if (diffDays > 1) overdueText = `Due in ${diffDays} days`;
    }

    return {
      patientId,
      obligationId: primaryObligation.id,
      type: primaryObligation.type,
      clinicalUrgency: primaryObligation.clinicalUrgency,
      title: primaryObligation.title,
      explanation: primaryObligation.description,
      dueAt: primaryObligation.dueAt,
      overdueText,
      facilityId: primaryObligation.facilityId,
      facilityName,
      assignedRole: role,
      sourceEntity: primaryObligation.sourceEntity,
      sourceEntityId: primaryObligation.sourceEntityId,
      actionType: primaryObligation.actionType,
      actionTitle,
      actionRoute,
      status: primaryObligation.status,
      isUpToDate: false,
    };
  },
};
