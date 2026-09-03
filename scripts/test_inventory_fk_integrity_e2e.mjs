/**
 * Jan-Aarogya Pharmacy Foreign Key Integrity E2E Suite.
 *
 * Real SQLite Engine Integration Test (node:sqlite) with PRAGMA foreign_keys = ON.
 * Verifies foreign key relational constraints rejecting orphan dispensing
 * records, orphan facility inventory entries, and orphan stock movements.
 */

import assert from 'assert';
import { DatabaseSync } from 'node:sqlite';

console.log('======================================================================');
console.log('JAN-AAROGYA: INVENTORY FOREIGN KEY INTEGRITY REAL SQLITE SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

async function runTests() {
  console.log('--- TEST 1: INITIALIZE REAL SQLITE DATABASE WITH PRAGMA FOREIGN_KEYS = ON ---');
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  // Create real relational schema matching src/storage/schema.ts
  db.exec(`
    CREATE TABLE facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      block TEXT NOT NULL,
      district TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE medicines (
      id TEXT PRIMARY KEY,
      generic_name TEXT NOT NULL,
      brand_name TEXT,
      strength TEXT NOT NULL,
      dosage_form TEXT NOT NULL,
      category TEXT NOT NULL,
      therapeutic_class TEXT,
      is_essential INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE patients (
      id TEXT PRIMARY KEY,
      first_name TEXT,
      last_name TEXT,
      age INTEGER,
      gender TEXT,
      village TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE encounters (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE prescriptions (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      doctor_id TEXT NOT NULL,
      items TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE facility_medicines (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
      quantity_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
      reorder_level INTEGER NOT NULL DEFAULT 20 CHECK (reorder_level >= 0),
      available_quantity INTEGER NOT NULL DEFAULT 0,
      availability_status TEXT NOT NULL DEFAULT 'AVAILABLE',
      last_updated_at TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'pharmacy_portal',
      is_active INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(facility_id, medicine_id)
    );

    CREATE TABLE dispensing_records (
      id TEXT PRIMARY KEY,
      prescription_id TEXT NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
      item_index INTEGER NOT NULL DEFAULT 0,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
      quantity_prescribed INTEGER NOT NULL CHECK (quantity_prescribed > 0),
      quantity_dispensed INTEGER NOT NULL CHECK (quantity_dispensed >= 0),
      quantity_remaining INTEGER NOT NULL CHECK (quantity_remaining >= 0),
      status TEXT NOT NULL,
      dispensed_by_id TEXT NOT NULL,
      dispensed_by_name TEXT,
      idempotency_key TEXT UNIQUE,
      notes TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE medicine_stock_transactions (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL REFERENCES facilities(id) ON DELETE CASCADE,
      medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
      transaction_type TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      quantity_before INTEGER NOT NULL CHECK (quantity_before >= 0),
      quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
      reference_id TEXT,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      device_id TEXT,
      idempotency_key TEXT UNIQUE,
      notes TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
  `);

  console.log('  ✓ Created real in-memory SQLite schema with foreign_keys = ON and CHECK constraints');
  console.log('[PASS] Real SQLite schema initialization verified.\n');

  console.log('--- TEST 2: REJECTION OF ORPHAN FACILITY MEDICINE RECORD (REAL SQLITE ENGINE) ---');
  let orphanFacError = null;
  try {
    db.prepare(`
      INSERT INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, reorder_level, available_quantity, availability_status, last_updated_at, source, is_active, version, updated_at)
      VALUES ('fm_orphan_1', 'fac_nonexistent_999', 'med_pcm_500', 50, 20, 50, 'AVAILABLE', datetime('now'), 'test', 1, 1, datetime('now'));
    `).run();
  } catch (err) {
    orphanFacError = err;
  }
  assert.ok(orphanFacError, 'Real SQLite must throw FK constraint error on nonexistent facility_id');
  assert.match(orphanFacError.message, /FOREIGN KEY constraint failed/i);
  console.log('  ✓ Real SQLite engine rejected orphan facility_id: "FOREIGN KEY constraint failed"');

  // Insert valid parent facility
  db.prepare(`
    INSERT INTO facilities (id, name, type, block, district, created_at)
    VALUES ('fac_karjat_sdh', 'Karjat SDH', 'sub_district_hospital', 'Karjat', 'Raigad', datetime('now'));
  `).run();

  let orphanMedError = null;
  try {
    db.prepare(`
      INSERT INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, reorder_level, available_quantity, availability_status, last_updated_at, source, is_active, version, updated_at)
      VALUES ('fm_orphan_2', 'fac_karjat_sdh', 'med_nonexistent_999', 50, 20, 50, 'AVAILABLE', datetime('now'), 'test', 1, 1, datetime('now'));
    `).run();
  } catch (err) {
    orphanMedError = err;
  }
  assert.ok(orphanMedError, 'Real SQLite must throw FK constraint error on nonexistent medicine_id');
  assert.match(orphanMedError.message, /FOREIGN KEY constraint failed/i);
  console.log('  ✓ Real SQLite engine rejected orphan medicine_id: "FOREIGN KEY constraint failed"');
  console.log('[PASS] Facility medicine FK protection verified.\n');

  console.log('--- TEST 3: REJECTION OF ORPHAN DISPENSING RECORD ---');
  // Insert valid medicine
  db.prepare(`
    INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential, created_at, updated_at)
    VALUES ('med_pcm_500', 'Paracetamol', 'Calpol', '500mg', 'tablet', 'Analgesic', 'Analgesic', 1, datetime('now'), datetime('now'));
  `).run();

  let orphanDispError = null;
  try {
    db.prepare(`
      INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, created_at, updated_at)
      VALUES ('disp_orphan_1', 'rx_nonexistent_999', 0, 'pat_nonexistent_999', 'fac_karjat_sdh', 'med_pcm_500', 10, 10, 0, 'DISPENSED', 'usr_chemist_01', datetime('now'), datetime('now'));
    `).run();
  } catch (err) {
    orphanDispError = err;
  }
  assert.ok(orphanDispError, 'Real SQLite must throw FK error on nonexistent prescription/patient');
  assert.match(orphanDispError.message, /FOREIGN KEY constraint failed/i);
  console.log('  ✓ Real SQLite engine rejected orphan dispensing record: "FOREIGN KEY constraint failed"');
  console.log('[PASS] Dispensing record FK protection verified.\n');

  console.log('--- TEST 4: SUCCESSFUL FULL INTEGRATION INSERTION GRAPH ---');
  // 1. Insert patient
  db.prepare(`INSERT INTO patients (id, first_name, last_name, age, gender, village, created_at, updated_at) VALUES ('pat_001', 'Sunita', 'Patil', 32, 'female', 'Karjat', datetime('now'), datetime('now'));`).run();
  // 2. Insert encounter
  db.prepare(`INSERT INTO encounters (id, patient_id, type, status, created_at) VALUES ('enc_001', 'pat_001', 'consultation', 'completed', datetime('now'));`).run();
  // 3. Insert prescription
  db.prepare(`INSERT INTO prescriptions (id, patient_id, encounter_id, doctor_id, items, created_at) VALUES ('rx_001', 'pat_001', 'enc_001', 'doc_001', '[]', datetime('now'));`).run();
  // 4. Insert facility medicine
  db.prepare(`INSERT INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, reorder_level, available_quantity, availability_status, last_updated_at, source, is_active, version, updated_at) VALUES ('fm_001', 'fac_karjat_sdh', 'med_pcm_500', 100, 20, 100, 'AVAILABLE', datetime('now'), 'pharmacy_portal', 1, 1, datetime('now'));`).run();
  // 5. Insert valid dispensing record
  db.prepare(`INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, created_at, updated_at) VALUES ('disp_001', 'rx_001', 0, 'pat_001', 'fac_karjat_sdh', 'med_pcm_500', 10, 10, 0, 'DISPENSED', 'usr_chemist_01', datetime('now'), datetime('now'));`).run();
  // 6. Insert valid stock transaction
  db.prepare(`INSERT INTO medicine_stock_transactions (id, facility_id, medicine_id, transaction_type, quantity, quantity_before, quantity_after, reference_id, actor_id, actor_role, created_at) VALUES ('stx_001', 'fac_karjat_sdh', 'med_pcm_500', 'DISPENSE', -10, 100, 90, 'disp_001', 'usr_chemist_01', 'chemist', datetime('now'));`).run();

  const count = db.prepare('SELECT COUNT(*) as c FROM dispensing_records;').get().c;
  assert.strictEqual(count, 1, 'Exactly 1 dispensing record must be stored');
  console.log('  ✓ Full relational entity graph inserted successfully into real SQLite engine with zero orphan records');
  console.log('[PASS] Full relational graph verification verified.\n');

  console.log('============================================================');
  console.log('INVENTORY FK INTEGRITY: ALL 4 / 4 TESTS PASSED (100% REAL SQLITE)');
  console.log('============================================================\n');
}

runTests().catch((err) => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
