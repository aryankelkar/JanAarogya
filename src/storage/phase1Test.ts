/**
 * Phase 1 Acceptance Test:
 * Verifies normalized repositories, atomic local transactions, master facilities,
 * family account mapping, typed vitals/symptoms, and normalized referral status history.
 */

import { runMigrations } from './migrations';
import { facilityRepository } from './repositories/facilityRepository';
import { patientRepository } from './repositories/patientRepository';
import { accountPatientRepository } from './repositories/accountPatientRepository';
import { encounterRepository } from './repositories/encounterRepository';
import { referralRepository } from './repositories/referralRepository';
import { referralStatusHistoryRepository } from './repositories/referralStatusHistoryRepository';
import { auditEventRepository } from './repositories/auditEventRepository';
import { notificationReminderRepository } from './repositories/notificationReminderRepository';

export async function testPhase1Repositories(): Promise<{
  success: boolean;
  facilitiesCount: number;
  createdPatientId: string;
  familyCount: number;
  encounterId: string;
  referralStatus: string;
  historyEntriesCount: number;
  auditEventId: string;
  reminderId: string;
  error?: string;
}> {
  try {
    // 0. Ensure schema & master seeds are applied
    await runMigrations();

    // 1. Verify Facility Repository
    const facilities = await facilityRepository.getAll();
    if (facilities.length === 0) {
      throw new Error('Master facilities table is empty');
    }

    const targetFacility = facilities[0];

    // 2. Verify Patient Repository with Typed Relational Fields
    const testPatient = await patientRepository.create({
      demographics: {
        firstName: 'Geeta',
        lastName: 'Patil',
        age: 28,
        gender: 'female',
        village: 'Khandas',
        contactNumber: '9876543299',
      },
      registeredByAshaId: 'test_asha_01',
      primaryFacilityId: targetFacility.id,
      assignedAshaId: 'test_asha_01',
    });

    // 3. Verify Account-to-Patient Mapping (Shared Family Phone)
    const testAccountId = 'auth_user_head_of_household';
    await accountPatientRepository.linkPatient({
      accountId: testAccountId,
      patientId: testPatient.id,
      relationship: 'spouse',
      isPrimary: true,
    });

    const familyMembers = await accountPatientRepository.getPatientsByAccountId(testAccountId);
    if (familyMembers.length === 0) {
      throw new Error('Failed to retrieve linked family members from account_patients');
    }

    // 4. Verify Encounter Repository with Typed Vitals & Symptoms Atomicity
    const { encounter, vitalsRecord, symptomRecords } = await encounterRepository.createEncounter({
      patientId: testPatient.id,
      type: 'triage',
      performedBy: 'test_asha_01',
      facilityId: targetFacility.id,
      actorType: 'asha',
      provenance: 'asha_entered',
      vitals: {
        systolicBp: 140,
        diastolicBp: 90,
        heartRate: 84,
        spO2: 98,
        temperatureFahrenheit: 98.6,
        bloodGlucoseMgDl: 110,
      },
      symptoms: [
        {
          description: 'Mild headache and fatigue',
          severity: 'mild',
          durationDays: 2,
        },
      ],
    });

    if (!encounter || !vitalsRecord || symptomRecords.length === 0) {
      throw new Error('Atomic encounter creation failed to persist vitals or symptoms');
    }

    // 5. Verify Referral & Normalized Status History
    const referral = await referralRepository.create({
      patientId: testPatient.id,
      encounterId: encounter.id,
      createdBy: 'test_asha_01',
      role: 'asha',
      fromFacility: 'Shivajinagar Sub-Centre',
      toFacility: targetFacility.name,
      fromFacilityId: 'fac_shivajinagar_sc',
      toFacilityId: targetFacility.id,
      urgency: 'urgent',
      reason: 'Stage 1 Hypertension check',
      initialNotes: 'Referred for physician evaluation',
    });

    // Advance status to 'Accepted'
    const updateResult = await referralRepository.updateStatus(
      referral.id,
      'Accepted',
      'test_doctor_01',
      'doctor',
      'Case accepted by Dr. Sharma at SDH',
      targetFacility.id
    );

    if (!updateResult.success || !updateResult.referral) {
      throw new Error(`Referral status transition failed: ${updateResult.error}`);
    }

    // Verify normalized status history
    const historyEntries = await referralStatusHistoryRepository.getByReferralId(referral.id);
    if (historyEntries.length < 2) {
      throw new Error(`Expected at least 2 normalized status history entries, found: ${historyEntries.length}`);
    }

    // 6. Verify Audit Event Logger
    const auditEvent = await auditEventRepository.logEvent({
      actorId: 'test_asha_01',
      actorRole: 'asha',
      eventType: 'triage_evaluated',
      entityType: 'encounters',
      entityId: encounter.id,
      facilityId: targetFacility.id,
      metadata: { riskTier: 'medium', bp: '140/90' },
    });

    // 7. Verify Notification Reminder Repository
    const reminder = await notificationReminderRepository.create({
      recipientId: 'test_asha_01',
      patientId: testPatient.id,
      type: 'referral_update',
      title: 'Referral Accepted',
      body: `Geeta Patil's referral was accepted at ${targetFacility.name}`,
    });

    await notificationReminderRepository.markAsRead(reminder.id);

    return {
      success: true,
      facilitiesCount: facilities.length,
      createdPatientId: testPatient.id,
      familyCount: familyMembers.length,
      encounterId: encounter.id,
      referralStatus: updateResult.referral.status,
      historyEntriesCount: historyEntries.length,
      auditEventId: auditEvent.id,
      reminderId: reminder.id,
    };
  } catch (err) {
    return {
      success: false,
      facilitiesCount: 0,
      createdPatientId: '',
      familyCount: 0,
      encounterId: '',
      referralStatus: '',
      historyEntriesCount: 0,
      auditEventId: '',
      reminderId: '',
      error: String(err),
    };
  }
}
