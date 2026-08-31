/**
 * Child Health & Immunization Pathway Service.
 *
 * Implements Phase 13 from Jan-Aarogya 10.0:
 * Derives structured growth monitoring and national immunization schedule milestones
 * as canonical Care Obligations feeding the Next-Step Engine.
 *
 * Schedule Milestones:
 *   - Birth: BCG, OPV-0, Hepatitis B-Birth
 *   - 6 Weeks: Pentavalent-1, OPV-1, Rota-1, PCV-1, fIPV-1
 *   - 10 Weeks: Pentavalent-2, OPV-2, Rota-2
 *   - 14 Weeks: Pentavalent-3, OPV-3, Rota-3, PCV-2, fIPV-2
 *   - 9 Months: Measles/MR-1, JE-1, PCV-Booster, Vitamin A-1
 *   - 16-24 Months: Measles/MR-2, DPT-Booster-1, OPV-Booster, JE-2, Vitamin A-2
 *   - 5-6 Years: DPT-Booster-2
 */

import { CareObligation, Patient } from '../../../types/domain';

export interface ImmunizationRecord {
  patientId: string;
  vaccineCode: string;
  administeredAt?: string;
  status: 'PENDING' | 'GIVEN' | 'MISSED';
}

export const childPathwayService = {
  /**
   * Evaluate child growth monitoring and vaccination obligations.
   */
  evaluateChildObligations(
    patient: Patient,
    administeredVaccines: string[] = [],
    now: Date = new Date()
  ): CareObligation[] {
    const obligations: CareObligation[] = [];
    const ageYears = patient.demographics.age;

    // Only applicable for pediatric patients (<= 6 years)
    if (ageYears > 6) {
      return obligations;
    }

    // Define National Immunization Milestones
    const milestones = [
      { code: 'IMM_BIRTH', name: 'BCG + OPV-0 + HepB (Birth)', minAgeMonths: 0, priority: 40 },
      { code: 'IMM_6W', name: 'Pentavalent-1 + OPV-1 + Rota-1 (6 Weeks)', minAgeMonths: 1.5, priority: 45 },
      { code: 'IMM_10W', name: 'Pentavalent-2 + OPV-2 + Rota-2 (10 Weeks)', minAgeMonths: 2.5, priority: 45 },
      { code: 'IMM_14W', name: 'Pentavalent-3 + OPV-3 + Rota-3 (14 Weeks)', minAgeMonths: 3.5, priority: 45 },
      { code: 'IMM_9M', name: 'Measles/MR-1 + Vitamin A (9 Months)', minAgeMonths: 9, priority: 50 },
      { code: 'IMM_16M', name: 'DPT-Booster-1 + MR-2 (16-24 Months)', minAgeMonths: 16, priority: 45 },
      { code: 'IMM_5Y', name: 'DPT-Booster-2 (5 Years)', minAgeMonths: 60, priority: 40 },
    ];

    // Find next pending immunization milestone
    for (const m of milestones) {
      if (!administeredVaccines.includes(m.code)) {
        obligations.push({
          id: `obl_child_${patient.id}_${m.code}`,
          patientId: patient.id,
          type: 'CHILD_CARE',
          status: 'PENDING',
          clinicalUrgency: 'routine',
          priority: m.priority,
          title: `Child Immunization: ${m.name}`,
          description: `Scheduled childhood vaccination milestone and growth monitoring check for ${patient.demographics.firstName}.`,
          dueAt: now.toISOString(),
          facilityId: patient.primaryFacilityId,
          assignedRole: 'asha',
          sourceEntity: 'child_immunization',
          sourceEntityId: m.code,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          metadata: { vaccineCode: m.code, milestoneName: m.name },
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
        break; // Only show one immediate next child milestone
      }
    }

    return obligations;
  },
};
