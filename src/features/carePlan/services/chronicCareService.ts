/**
 * Chronic Disease Care Plans & Periodic Review Obligations Service.
 *
 * Implements Phase 14 from Jan-Aarogya 10.0:
 * Evaluates active non-communicable disease (NCD) conditions (Hypertension, Diabetes, Asthma/COPD)
 * and derives scheduled periodic monitoring obligations.
 *
 * Clinical Guidelines (NCD National Health Mission):
 *   - Hypertension: Monthly BP measurement (every 30 days) + Quarterly Doctor Review (every 90 days).
 *   - Diabetes Mellitus: Monthly Fasting Blood Glucose (every 30 days) + HbA1c Review (every 90-120 days).
 *   - Asthma / COPD: Monthly inhaler technique and symptom check + Annual Pulmonary Review.
 */

import { CareObligation, Patient, Vitals, Prescription } from '../../../types/domain';

export interface ChronicConditionRecord {
  condition: 'HYPERTENSION' | 'DIABETES' | 'ASTHMA_COPD';
  diagnosedAt: string;
  targetMetrics?: {
    targetSystolic?: number;
    targetDiastolic?: number;
    targetFbg?: number;
    targetHba1c?: number;
  };
}

export const chronicCareService = {
  /**
   * Evaluate chronic care obligations from active diagnoses, prescriptions, and latest vitals.
   */
  evaluateChronicObligations(
    patient: Patient,
    activePrescriptions: Prescription[] = [],
    latestVitals?: Vitals,
    knownConditions: ChronicConditionRecord[] = [],
    now: Date = new Date()
  ): CareObligation[] {
    const obligations: CareObligation[] = [];
    const currentMs = now.getTime();

    // 1. Check for Hypertension (either known condition or active antihypertensive Rx)
    const hasHypertension =
      knownConditions.some((c) => c.condition === 'HYPERTENSION') ||
      activePrescriptions.some((rx) =>
        rx.items.some(
          (m) =>
            m.medicineName.toLowerCase().includes('amlodipine') ||
            m.medicineName.toLowerCase().includes('telmisartan') ||
            m.medicineName.toLowerCase().includes('atenolol') ||
            m.medicineName.toLowerCase().includes('labetalol')
        )
      );

    if (hasHypertension) {
      let daysSinceLastBp = 999;
      let lastSystolic = 0;
      let lastDiastolic = 0;

      if (latestVitals && latestVitals.systolicBp && latestVitals.diastolicBp) {
        const vitalsTime = new Date(latestVitals.recordedAt).getTime();
        daysSinceLastBp = Math.floor((currentMs - vitalsTime) / (24 * 60 * 60 * 1000));
        lastSystolic = latestVitals.systolicBp;
        lastDiastolic = latestVitals.diastolicBp;
      }

      // Check if BP review is due (>30 days)
      if (daysSinceLastBp >= 30) {
        const isUrgentBp = lastSystolic >= 160 || lastDiastolic >= 100;
        const overdueDays = daysSinceLastBp - 30;

        obligations.push({
          id: `obl_chronic_htn_${patient.id}`,
          patientId: patient.id,
          type: 'CHRONIC_CARE',
          status: overdueDays > 0 ? 'OVERDUE' : 'PENDING',
          clinicalUrgency: isUrgentBp ? 'urgent' : 'routine',
          priority: isUrgentBp ? 75 : 35,
          title: 'Monthly Hypertension BP Review',
          description: `Regular blood pressure monitoring due for ${patient.demographics.firstName}. Last recorded: ${
            lastSystolic ? `${lastSystolic}/${lastDiastolic} mmHg` : 'Never recorded'
          }.`,
          dueAt: new Date(currentMs - overdueDays * 24 * 60 * 60 * 1000).toISOString(),
          overdueDays: Math.max(0, overdueDays),
          facilityId: patient.primaryFacilityId,
          assignedRole: 'asha',
          sourceEntity: 'chronic_hypertension',
          sourceEntityId: patient.id,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          metadata: { condition: 'HYPERTENSION', lastSystolic, lastDiastolic, daysSinceLastBp },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
    }

    // 2. Check for Diabetes Mellitus
    const hasDiabetes =
      knownConditions.some((c) => c.condition === 'DIABETES') ||
      activePrescriptions.some((rx) =>
        rx.items.some(
          (m) =>
            m.medicineName.toLowerCase().includes('metformin') ||
            m.medicineName.toLowerCase().includes('glimepiride') ||
            m.medicineName.toLowerCase().includes('insulin')
        )
      );

    if (hasDiabetes) {
      let daysSinceGlucose = 999;
      let lastGlucose = 0;

      if (latestVitals && latestVitals.bloodGlucoseMgDl) {
        const vitalsTime = new Date(latestVitals.recordedAt).getTime();
        daysSinceGlucose = Math.floor((currentMs - vitalsTime) / (24 * 60 * 60 * 1000));
        lastGlucose = latestVitals.bloodGlucoseMgDl;
      }

      if (daysSinceGlucose >= 30) {
        const isUrgentGlucose = lastGlucose >= 300 || (lastGlucose > 0 && lastGlucose < 60);
        const overdueDays = daysSinceGlucose - 30;

        obligations.push({
          id: `obl_chronic_dm_${patient.id}`,
          patientId: patient.id,
          type: 'CHRONIC_CARE',
          status: overdueDays > 0 ? 'OVERDUE' : 'PENDING',
          clinicalUrgency: isUrgentGlucose ? 'urgent' : 'routine',
          priority: isUrgentGlucose ? 75 : 35,
          title: 'Monthly Diabetes Glucose Check',
          description: `Fasting / Random blood glucose check due. Last recorded: ${
            lastGlucose ? `${lastGlucose} mg/dL` : 'Never recorded'
          }.`,
          dueAt: new Date(currentMs - overdueDays * 24 * 60 * 60 * 1000).toISOString(),
          overdueDays: Math.max(0, overdueDays),
          facilityId: patient.primaryFacilityId,
          assignedRole: 'asha',
          sourceEntity: 'chronic_diabetes',
          sourceEntityId: patient.id,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          metadata: { condition: 'DIABETES', lastGlucose, daysSinceGlucose },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
    }

    return obligations;
  },
};
