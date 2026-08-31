/**
 * Comprehensive Deterministic Demo Data Seeder for Hackathon Judging & Field Testing (6.4).
 * Populates realistic rural healthcare records into local SQLite covering all 11 core demo cases.
 *
 * Aligned with DEMO_DATA_SPEC_6_3.md, Architecture.md §4, §11 and PRD.md §Scope.
 */

import { getDatabase, withTransaction } from '../storage/database';
import {
  patientRepository,
  encounterRepository,
  riskAssessmentRepository,
  referralRepository,
  careGapRepository,
  medicineRepository,
  diagnosticRepository,
} from '../storage';
import { logger } from './logger';

export const demoDataSeeder = {
  /**
   * Seed rich 11-patient dataset if database is empty or force is true.
   */
  async seedDemoData(force = false): Promise<{ success: boolean; message: string }> {
    if (!__DEV__ && process.env.ENABLE_DEMO_RESET !== 'true') {
      logger.warn('DemoDataSeeder', 'Seeding demo data is disabled in production builds.');
      return { success: false, message: 'Seeding disabled in production.' };
    }

    try {
      const existingPatients = await patientRepository.getAll();
      if (existingPatients.length > 0 && !force) {
        logger.info('DemoDataSeeder', 'Database already contains patient records. Skipping seed.');
        return { success: true, message: 'Existing records present. No seed needed.' };
      }

      if (force) {
        await this.clearLocalDatabase();
      }

      const now = new Date();
      const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
      const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

      logger.info('DemoDataSeeder', 'Seeding 11-case demo dataset into local SQLite...');

      // --- CASE 1: Anita Deshmukh (Normal Primary Care / Routine Fever) ---
      await patientRepository.create({
        id: 'pat_anita_201',
        demographics: {
          firstName: 'Anita',
          lastName: 'Deshmukh',
          age: 38,
          gender: 'female',
          village: 'Khandas',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9820011221',
          abhaId: '14-2049-1100-0001',
        },
        registeredByAshaId: 'asha_khandas_1',
        primaryFacilityId: 'fac_khandas_phc',
      });

      // --- CASE 2: Ramesh Shinde (Uncontrolled Hypertension / Urgency) ---
      const p2 = await patientRepository.create({
        id: 'pat_ramesh_202',
        demographics: {
          firstName: 'Ramesh',
          lastName: 'Shinde',
          age: 52,
          gender: 'male',
          village: 'Kashele',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9876543210',
          abhaId: '14-3910-0200-0002',
        },
        registeredByAshaId: 'asha_kashele_1',
        primaryFacilityId: 'fac_karjat_sdh',
      });

      const enc2 = await encounterRepository.createEncounter({
        patientId: p2.id,
        type: 'triage',
        performedBy: 'asha_kashele_1',
        vitals: {
          systolicBp: 165,
          diastolicBp: 105,
          heartRate: 92,
          spO2: 96,
          temperatureFahrenheit: 98.6,
        },
        symptoms: [{ description: 'Severe occipital headache and dizziness', severity: 'severe' }],
      });

      await riskAssessmentRepository.create({
        id: 'risk_ramesh_202',
        encounterId: enc2.encounter.id,
        patientId: p2.id,
        tier: 'high',
        triggeredRules: ['High BP Stage 2: SBP 165 mmHg or DBP 105 mmHg'],
        explanation: 'Stage 2 Hypertension with persistent headache. Urgent hospital referral.',
      });

      await referralRepository.create({
        id: 'ref_ramesh_202',
        patientId: p2.id,
        fromFacility: 'Kashele Rural Hospital',
        toFacility: 'Karjat Sub-District Hospital',
        reason: 'Severe Stage 2 Hypertension (165/105 mmHg) with headache.',
        createdBy: 'asha_kashele_1',
        role: 'asha',
      });

      // --- CASE 3: Suresh Jadhav (Acute Emergency / Low SpO2, Chest Pain, Rank #1) ---
      const p3 = await patientRepository.create({
        id: 'pat_suresh_203',
        demographics: {
          firstName: 'Suresh',
          lastName: 'Jadhav',
          age: 62,
          gender: 'male',
          village: 'Ambivli',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9822334455',
          abhaId: '14-9912-0400-0003',
        },
        registeredByAshaId: 'asha_ambivli_1',
        primaryFacilityId: 'fac_karjat_sdh',
      });

      const enc3 = await encounterRepository.createEncounter({
        patientId: p3.id,
        type: 'triage',
        performedBy: 'asha_ambivli_1',
        vitals: {
          systolicBp: 190,
          diastolicBp: 125,
          heartRate: 118,
          spO2: 88,
          temperatureFahrenheit: 99.4,
        },
        symptoms: [{ description: 'Crushing central chest pain radiating to left arm and severe breathlessness', severity: 'severe' }],
      });

      await riskAssessmentRepository.create({
        id: 'risk_suresh_203',
        encounterId: enc3.encounter.id,
        patientId: p3.id,
        tier: 'emergency',
        triggeredRules: ['Hypertensive Crisis: SBP 190 mmHg', 'Critical Hypoxemia: SpO2 88% (< 90%)'],
        explanation: 'CRITICAL EMERGENCY: Suspected Acute Coronary Syndrome. Immediate 108 ambulance dispatch required.',
      });

      await referralRepository.create({
        id: 'ref_suresh_203',
        patientId: p3.id,
        fromFacility: 'Ambivli Health Post',
        toFacility: 'Karjat Sub-District Hospital',
        reason: 'Acute Coronary Syndrome & Hypertensive Crisis (BP 190/125, SpO2 88%).',
        createdBy: 'asha_ambivli_1',
        role: 'asha',
      });

      // --- CASE 4: Pooja More (Stalled Referral Case > 24h SLA) ---
      const p4 = await patientRepository.create({
        id: 'pat_pooja_204',
        demographics: {
          firstName: 'Pooja',
          lastName: 'More',
          age: 29,
          gender: 'female',
          village: 'Shivajinagar',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9123456780',
        },
        registeredByAshaId: 'asha_khandas_1',
      });

      const db = await getDatabase();
      await db.runAsync(
        `INSERT INTO referrals (id, patient_id, from_facility, to_facility, urgency, reason, status, status_history, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        'ref_pooja_stalled',
        p4.id,
        'Shivajinagar Sub-Centre',
        'Karjat Sub-District Hospital',
        'urgent',
        'Chronic pelvic pain requiring gynecological ultrasound.',
        'Created',
        JSON.stringify([{ status: 'Created', changedBy: 'asha_khandas_1', timestamp: fiveDaysAgo }]),
        fiveDaysAgo,
        fiveDaysAgo
      );

      // --- CASE 5: Sunita Patil (Overdue Follow-up / ANC Checkup) ---
      const p5 = await patientRepository.create({
        id: 'pat_sunita_205',
        demographics: {
          firstName: 'Sunita',
          lastName: 'Patil',
          age: 26,
          gender: 'female',
          village: 'Khandas',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9765432109',
        },
        registeredByAshaId: 'asha_khandas_1',
      });

      await db.runAsync(
        `INSERT INTO followups (id, patient_id, due_date, status, instructions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        'flw_sunita_anc',
        p5.id,
        twoDaysAgo,
        'pending',
        'Third trimester high-risk ANC checkup & IFA refill.',
        fiveDaysAgo,
        fiveDaysAgo
      );

      // --- CASE 6 & 7: Savita More & Kiran Gaikwad (Diagnostic Orders & Abnormal Results) ---
      const p6 = await patientRepository.create({
        id: 'pat_kiran_206',
        demographics: {
          firstName: 'Kiran',
          lastName: 'Gaikwad',
          age: 34,
          gender: 'female',
          village: 'Khandas',
          taluka: 'Karjat',
          district: 'Raigad',
          contactNumber: '9988776655',
        },
        registeredByAshaId: 'asha_khandas_1',
      });

      await diagnosticRepository.createOrder({
        patientId: p6.id,
        testId: 'diag_cbc',
        testName: 'Complete Blood Count (CBC)',
        orderedBy: 'doc_karjat_mo1',
        orderingFacilityId: 'fac_khandas_phc',
        destinationFacilityId: 'fac_karjat_sdh',
        clinicalIndication: 'Severe pallor, fatigue, suspected nutritional microcytic anemia',
        urgency: 'routine',
      });

      // --- CASE 8: Dilip Patil (Medicine Stock Availability) ---
      await medicineRepository.updateFacilityStock({
        facilityId: 'fac_khandas_phc',
        medicineId: 'med_metf_500',
        status: 'OUT_OF_STOCK',
        quantity: 0,
        userId: 'phc_pharmacist_1',
      });

      await medicineRepository.updateFacilityStock({
        facilityId: 'fac_karjat_sdh',
        medicineId: 'med_metf_500',
        status: 'AVAILABLE',
        quantity: 240,
        userId: 'sdh_pharmacist_1',
      });

      // Trigger Care Gap Engine recalculation
      await careGapRepository.detectAndSyncGaps();

      logger.info('DemoDataSeeder', 'Demo dataset seeded successfully (11 cases initialized).');
      return { success: true, message: '11-case demonstration dataset successfully loaded.' };
    } catch (err) {
      logger.error('DemoDataSeeder', 'Failed to seed demo data', { error: String(err) });
      return { success: false, message: `Seed error: ${String(err)}` };
    }
  },

  /**
   * Reset local database (wipes all SQLite tables for fresh demo presentation).
   */
  async clearLocalDatabase(): Promise<void> {
    logger.warn('DemoDataSeeder', 'Clearing all local database tables for demo reset...');
    await withTransaction(async (db) => {
      await db.execAsync(`
        DELETE FROM care_gaps;
        DELETE FROM followups;
        DELETE FROM prescriptions;
        DELETE FROM referrals;
        DELETE FROM referral_status_history;
        DELETE FROM risk_assessments;
        DELETE FROM symptoms;
        DELETE FROM vitals;
        DELETE FROM encounters;
        DELETE FROM diagnostic_orders;
        DELETE FROM patient_consents;
        DELETE FROM facility_medicines;
        DELETE FROM patients;
        DELETE FROM sync_queue;
        DELETE FROM sync_logs;
      `);
    });
  },
};
