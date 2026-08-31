/**
 * Medication Adherence Follow-Up & Review Service.
 *
 * Implements Phase 20 from Jan-Aarogya 10.0:
 * Evaluates patient-reported adherence responses during home/clinic visits:
 *   - 'Taking regularly' -> Adherent, no escalation.
 *   - 'Sometimes missing' -> Adherence counseling obligation.
 *   - 'Stopped' -> Clinical medication review obligation.
 *   - 'Unable to obtain' -> Stock/Pharmacy availability gap.
 *   - 'Problem / adverse issue reported' -> Doctor clinical review obligation.
 */

import { CareObligation, Patient, Prescription } from '../../../types/domain';

export type AdherenceResponse =
  | 'taking_regularly'
  | 'sometimes_missing'
  | 'stopped'
  | 'unable_to_obtain'
  | 'adverse_issue';

export interface AdherenceSurveyRecord {
  patientId: string;
  prescriptionId: string;
  response: AdherenceResponse;
  notes?: string;
  recordedBy: string;
  recordedAt: string;
}

export const medicationAdherenceService = {
  /**
   * Evaluate obligations triggered by a medication adherence report.
   */
  evaluateAdherenceObligations(
    patient: Patient,
    survey: AdherenceSurveyRecord,
    _prescription?: Prescription,
    now: Date = new Date()
  ): CareObligation[] {
    const obligations: CareObligation[] = [];

    if (survey.response === 'taking_regularly') {
      return obligations; // All good
    }

    if (survey.response === 'adverse_issue') {
      obligations.push({
        id: `obl_adh_adv_${patient.id}_${survey.prescriptionId}`,
        patientId: patient.id,
        type: 'MEDICATION_ADHERENCE',
        status: 'PENDING',
        clinicalUrgency: 'urgent',
        priority: 80,
        title: 'Medication Adverse Reaction Review',
        description: `Patient reported discomfort or issue with prescribed medications. Clinician review required.`,
        dueAt: now.toISOString(),
        facilityId: patient.primaryFacilityId,
        assignedRole: 'doctor',
        sourceEntity: 'medication_adherence',
        sourceEntityId: survey.prescriptionId,
        actionType: 'review_patient',
        actionRoute: 'DoctorConsultationWorkspace',
        metadata: { response: survey.response, notes: survey.notes },
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
    } else if (survey.response === 'stopped') {
      obligations.push({
        id: `obl_adh_stop_${patient.id}_${survey.prescriptionId}`,
        patientId: patient.id,
        type: 'MEDICATION_ADHERENCE',
        status: 'PENDING',
        clinicalUrgency: 'high',
        priority: 65,
        title: 'Discontinued Medication Follow-Up',
        description: `Patient reported stopping prescribed medications. Inquire reasons and assess clinical control.`,
        dueAt: now.toISOString(),
        facilityId: patient.primaryFacilityId,
        assignedRole: 'asha',
        sourceEntity: 'medication_adherence',
        sourceEntityId: survey.prescriptionId,
        actionType: 'record_visit',
        actionRoute: 'RecordVitals',
        metadata: { response: survey.response, notes: survey.notes },
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
    } else if (survey.response === 'unable_to_obtain') {
      obligations.push({
        id: `obl_adh_stock_${patient.id}_${survey.prescriptionId}`,
        patientId: patient.id,
        type: 'MEDICATION_ADHERENCE',
        status: 'PENDING',
        clinicalUrgency: 'routine',
        priority: 45,
        title: 'Medicine Access & Pharmacy Support',
        description: `Patient unable to obtain prescribed medicines. Assist with PHC stock verification or alternative referral.`,
        dueAt: now.toISOString(),
        facilityId: patient.primaryFacilityId,
        assignedRole: 'asha',
        sourceEntity: 'medication_adherence',
        sourceEntityId: survey.prescriptionId,
        actionType: 'contact_patient',
        metadata: { response: survey.response, notes: survey.notes },
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
    }

    return obligations;
  },
};
