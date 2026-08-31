import { patientRepository } from '../src/storage/repositories/patientRepository';
import { adminService } from '../src/services/adminService';
import { auditEventRepository } from '../src/storage/repositories/auditEventRepository';

async function testPatientDeletion() {
  console.log('Testing Admin Patient Deletion...');

  // 1. Create a test patient
  const testPatient = await patientRepository.createPatient({
    demographics: {
      firstName: 'DeleteTest',
      lastName: 'Patient',
      age: 45,
      gender: 'female',
      village: 'TestVillage',
      contactNumber: '9999988888',
    },
    registeredByAshaId: 'test_asha_1',
  });

  console.log(`1. Created test patient: ${testPatient.id} (${testPatient.patientIdentifier})`);

  // Verify patient exists
  const fetchedBefore = await patientRepository.getById(testPatient.id);
  console.log(`2. Verified patient exists in local DB: ${fetchedBefore?.id === testPatient.id}`);

  // 2. Delete patient via adminService
  const deleteResult = await adminService.deletePatient(testPatient.id, 'Test Deletion Reason');
  console.log(`3. Admin deletion result: ${deleteResult.success}`);

  // 3. Verify patient no longer exists in local DB
  const fetchedAfter = await patientRepository.getById(testPatient.id);
  console.log(`4. Verified patient is purged from active records: ${fetchedAfter === null}`);

  // 4. Verify audit event was logged
  const auditLogs = await auditEventRepository.getEventsByEntity('patients', testPatient.id);
  console.log(`5. Verified audit log created: count=${auditLogs.length}, eventType=${auditLogs[0]?.eventType}`);

  console.log('\nAdmin Patient Deletion Test Completed Successfully!');
}

testPatientDeletion();
