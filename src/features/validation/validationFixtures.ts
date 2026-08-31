/**
 * Test Fixtures & Isolated Data Generators for Phase 7 End-to-End Validation.
 * Uses dedicated UUID prefixes ('val_test_*') to ensure zero pollution of production or demo data.
 */

import { getDatabase } from '../../storage/database';
import { PatientDemographics, VitalValues } from '../../types/domain';

export const VALIDATION_FIXTURES = {
  asha: {
    id: 'val_test_asha_001',
    email: 'val.asha.sunita@janaarogya.gov.in',
    password: 'ValidationPass2026!',
    name: 'Sunita Gaikwad (ASHA)',
    role: 'asha' as const,
    phone: '+919876540001',
    facilityId: 'fac_shivajinagar_sc',
    assignedBlock: 'Karjat',
    assignedCatchment: 'Shivajinagar',
  },
  doctor: {
    id: 'val_test_doctor_001',
    email: 'val.doctor.joshi@janaarogya.gov.in',
    password: 'ValidationPass2026!',
    name: 'Dr. Vivek Joshi (MD)',
    role: 'doctor' as const,
    phone: '+919876540002',
    facilityId: 'fac_karjat_sdh',
    assignedBlock: 'Karjat',
  },
  patient: {
    id: 'val_test_patient_001',
    patientIdentifier: 'JA-RG-900001',
    pin: '246810',
    phone: '9876540003',
    demographics: {
      firstName: 'Kavita',
      lastName: 'Shinde',
      age: 29,
      gender: 'female',
      village: 'Khandas',
      contactNumber: '9876540003',
      abhaId: '99887766554433',
    } as PatientDemographics,
    vitals: {
      systolicBp: 162,
      diastolicBp: 102,
      heartRate: 88,
      spO2: 97,
      temperatureFahrenheit: 98.8,
      bloodGlucoseMgDl: 125,
    } as VitalValues,
    symptoms: [
      {
        description: 'Persistent severe headache with visual blurriness',
        severity: 'severe' as const,
        durationDays: 3,
      },
    ],
  },
};

/**
 * Clean up only validation test records from local SQLite.
 */
export async function cleanupValidationFixtures(): Promise<void> {
  const db = await getDatabase();
  const tables = [
    'sync_queue',
    'sync_log',
    'audit_events',
    'notifications_reminders',
    'referral_status_history',
    'prescriptions',
    'followups',
    'care_gaps',
    'referrals',
    'symptoms',
    'vitals',
    'risk_assessments',
    'encounters',
    'account_patients',
    'patients',
  ];

  for (const table of tables) {
    try {
      await db.runAsync(`DELETE FROM ${table} WHERE id LIKE 'val_test_%' OR id LIKE 'enc_val_%' OR id LIKE 'ref_val_%';`);
    } catch {
      // Ignore if table has no matching rows
    }
  }
}
