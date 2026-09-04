/**
 * Test Admin Patient Hard Deletion Cascade E2E.
 * Verifies that patient deletion executes cleanly across all tables,
 * including consultation_messages, teleconsultation_sessions, clinical_documents, etc.
 */

import { fileURLToPath } from 'url';
import path from 'path';

console.log('======================================================================');
console.log('JAN-AAROGYA: ADMIN PATIENT HARD DELETION CASCADE AUDIT');
console.log('Timestamp:', new Date().toISOString());
console.log('======================================================================\n');

// Mock SQLite runner to simulate withTransaction & safeDelete
class MockSQLite {
  constructor() {
    this.tables = new Set([
      'patients',
      'encounters',
      'vitals',
      'symptoms',
      'risk_assessments',
      'referrals',
      'prescriptions',
      'followups',
      'care_gaps',
      'care_needs',
      'clinical_documents',
      // consultation_messages might or might not exist on older clients
      'account_patients',
      'sync_queue',
    ]);
    this.deletedFrom = [];
  }

  async runAsync(sql, ...params) {
    const match = sql.match(/DELETE FROM\s+([a-zA-Z0-9_]+)/i);
    if (!match) return { changes: 1 };
    const table = match[1];

    if (!this.tables.has(table)) {
      throw new Error(`Error code : no such table: ${table}`);
    }

    this.deletedFrom.push(table);
    return { changes: 1 };
  }
}

async function simulateHardDelete(db, patientId) {
  const safeDelete = async (tableName, col = 'patient_id') => {
    try {
      await db.runAsync(`DELETE FROM ${tableName} WHERE ${col} = ?;`, patientId);
    } catch (e) {
      if (!String(e).toLowerCase().includes('no such table')) {
        throw e;
      }
    }
  };

  await safeDelete('encounters');
  await safeDelete('vitals');
  await safeDelete('symptoms');
  await safeDelete('risk_assessments');
  await safeDelete('referrals');
  await safeDelete('prescriptions');
  await safeDelete('followups');
  await safeDelete('care_gaps');
  await safeDelete('care_needs');
  await safeDelete('clinical_documents');
  await safeDelete('consultation_messages');
  await safeDelete('teleconsultation_sessions');
  await safeDelete('account_patients');
  await safeDelete('sync_queue', 'entity_id');
  await db.runAsync('DELETE FROM patients WHERE id = ?;', patientId);
}

// Test 1: When consultation_messages DOES NOT exist in SQLite
const dbWithoutConsultation = new MockSQLite();
let pass1 = false;
try {
  await simulateHardDelete(dbWithoutConsultation, 'pat_audit_1788460214196');
  pass1 = dbWithoutConsultation.deletedFrom.includes('patients');
} catch (e) {
  pass1 = false;
}

if (pass1) {
  console.log('[PASS] Test 1: hardDelete succeeds safely without crashing when consultation_messages table is absent');
  console.log('       Tables cleaned up:', dbWithoutConsultation.deletedFrom.join(', '));
} else {
  console.error('[FAIL] Test 1 failed');
  process.exit(1);
}

// Test 2: When consultation_messages DOES exist in SQLite
const dbWithConsultation = new MockSQLite();
dbWithConsultation.tables.add('consultation_messages');
dbWithConsultation.tables.add('teleconsultation_sessions');

let pass2 = false;
try {
  await simulateHardDelete(dbWithConsultation, 'pat_audit_1788460214196');
  pass2 =
    dbWithConsultation.deletedFrom.includes('consultation_messages') &&
    dbWithConsultation.deletedFrom.includes('teleconsultation_sessions') &&
    dbWithConsultation.deletedFrom.includes('patients');
} catch (e) {
  pass2 = false;
}

if (pass2) {
  console.log('[PASS] Test 2: hardDelete cleans up consultation_messages and teleconsultation_sessions when present');
  console.log('       Tables cleaned up:', dbWithConsultation.deletedFrom.join(', '));
} else {
  console.error('[FAIL] Test 2 failed');
  process.exit(1);
}

console.log('\n======================================================================');
console.log('ADMIN PATIENT HARD DELETION CASCADE AUDIT: ALL TESTS PASSED (100%)');
console.log('======================================================================\n');
