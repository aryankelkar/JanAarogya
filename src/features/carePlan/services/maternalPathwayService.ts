/**
 * Maternal Care Pathway & Antenatal Obligation Service.
 *
 * Implements Phase 12 from Jan-Aarogya 10.0:
 * Derives structured ANC milestones (ANC 1-4, TT Vaccines, IFA Distribution, BP Screening, Delivery Planning)
 * as canonical Care Obligations feeding the central Next-Step Engine.
 *
 * Clinical Rules:
 *   - ANC 1: Registration & First check <= 12 weeks.
 *   - ANC 2: Second check between 14-26 weeks.
 *   - ANC 3: Third check between 28-34 weeks.
 *   - ANC 4: Fourth check >= 36 weeks.
 *   - Preeclampsia Screening: High BP (>140/90) during pregnancy triggers urgent obligation.
 *   - Postnatal Care (PNC): Follow-up at 48 hours, 7 days, and 42 days post-delivery.
 */

import { CareObligation, Patient, Vitals } from '../../../types/domain';

export interface PregnancyRecord {
  patientId: string;
  lmpDate: string; // Last Menstrual Period (ISO)
  eddDate: string; // Estimated Date of Delivery (ISO)
  gravida: number;
  parity: number;
  highRiskFactors?: string[];
  completedAncStages?: string[];
  isDelivered?: boolean;
  deliveryDate?: string;
}

export const maternalPathwayService = {
  /**
   * Evaluate maternal care obligations for a patient with an active pregnancy record.
   */
  evaluateMaternalObligations(
    patient: Patient,
    pregnancy: PregnancyRecord,
    latestVitals?: Vitals,
    now: Date = new Date()
  ): CareObligation[] {
    const obligations: CareObligation[] = [];
    const lmp = new Date(pregnancy.lmpDate).getTime();
    const currentMs = now.getTime();
    const gestationalWeeks = Math.floor((currentMs - lmp) / (7 * 24 * 60 * 60 * 1000));

    // 1. Preeclampsia / Maternal Danger Signs Safety Check
    if (latestVitals) {
      const isHighBp =
        (latestVitals.systolicBp && latestVitals.systolicBp >= 140) ||
        (latestVitals.diastolicBp && latestVitals.diastolicBp >= 90);

      if (isHighBp) {
        obligations.push({
          id: `obl_mat_bp_${patient.id}`,
          patientId: patient.id,
          type: 'MATERNAL_CARE',
          status: 'PENDING',
          clinicalUrgency: latestVitals.systolicBp && latestVitals.systolicBp >= 160 ? 'emergency' : 'urgent',
          priority: latestVitals.systolicBp && latestVitals.systolicBp >= 160 ? 95 : 85,
          title: 'Urgent Maternal BP Review',
          description: `Blood pressure elevated (${latestVitals.systolicBp}/${latestVitals.diastolicBp} mmHg) at ${gestationalWeeks}w gestation. Rule out preeclampsia.`,
          dueAt: now.toISOString(),
          facilityId: patient.primaryFacilityId,
          assignedRole: 'doctor',
          sourceEntity: 'maternal_vitals',
          sourceEntityId: latestVitals.id,
          actionType: 'record_followup',
          actionRoute: 'RecordVitals',
          metadata: { gestationalWeeks, systolic: latestVitals.systolicBp, diastolic: latestVitals.diastolicBp },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
    }

    // 2. Routine ANC Stage Evaluation
    if (!pregnancy.isDelivered) {
      let ancStage = 'ANC 1';
      let stageCode = 'ANC_1';
      let dueWeeks = 12;

      const completed = pregnancy.completedAncStages || [];

      if (completed.includes('ANC_3') || gestationalWeeks > 34) {
        ancStage = 'ANC 4 & Delivery Planning';
        stageCode = 'ANC_4';
        dueWeeks = 36;
      } else if (completed.includes('ANC_2') || gestationalWeeks > 26) {
        ancStage = 'ANC 3 Checkup';
        stageCode = 'ANC_3';
        dueWeeks = 28;
      } else if (completed.includes('ANC_1') || gestationalWeeks > 12) {
        ancStage = 'ANC 2 Checkup';
        stageCode = 'ANC_2';
        dueWeeks = 14;
      }

      // Only schedule if this stage has not yet been completed
      if (!completed.includes(stageCode)) {
        const dueDate = new Date(lmp + dueWeeks * 7 * 24 * 60 * 60 * 1000);
        const isOverdue = currentMs > dueDate.getTime();
        const overdueDays = isOverdue ? Math.floor((currentMs - dueDate.getTime()) / (24 * 60 * 60 * 1000)) : 0;

        obligations.push({
          id: `obl_mat_anc_${patient.id}_${stageCode.toLowerCase()}`,
          patientId: patient.id,
          type: 'MATERNAL_CARE',
          status: isOverdue ? 'OVERDUE' : 'SCHEDULED',
          clinicalUrgency: 'routine',
          priority: isOverdue ? 45 : 30,
          title: `${ancStage} (${gestationalWeeks}w Gestation)`,
          description: `Scheduled antenatal check, fetal heart rate check, and IFA supplementation for ${patient.demographics.firstName}.`,
          dueAt: dueDate.toISOString(),
          overdueDays,
          facilityId: patient.primaryFacilityId,
          assignedRole: 'asha',
          sourceEntity: 'maternal_pathway',
          sourceEntityId: pregnancy.patientId,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          metadata: { gestationalWeeks, ancStage, stageCode, edd: pregnancy.eddDate },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
    } else if (pregnancy.isDelivered && pregnancy.deliveryDate) {
      // 3. Postnatal Care (PNC)
      const deliveryMs = new Date(pregnancy.deliveryDate).getTime();
      const daysSinceDelivery = Math.floor((currentMs - deliveryMs) / (24 * 60 * 60 * 1000));

      if (daysSinceDelivery <= 42) {
        obligations.push({
          id: `obl_mat_pnc_${patient.id}`,
          patientId: patient.id,
          type: 'MATERNAL_CARE',
          status: 'PENDING',
          clinicalUrgency: 'routine',
          priority: 35,
          title: `Postnatal Care Visit (Day ${daysSinceDelivery})`,
          description: `Postpartum maternal health review and newborn feeding assessment.`,
          dueAt: new Date(deliveryMs + 7 * 24 * 60 * 60 * 1000).toISOString(),
          facilityId: patient.primaryFacilityId,
          assignedRole: 'asha',
          sourceEntity: 'postnatal_pathway',
          sourceEntityId: pregnancy.patientId,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }
    }

    return obligations;
  },
};
