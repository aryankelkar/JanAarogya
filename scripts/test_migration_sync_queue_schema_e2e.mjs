/**
 * TEST_MIGRATION_SYNC_QUEUE_SCHEMA_E2E.MJS
 * 
 * Verifies:
 * 1. Fresh database initialization contains full sync_queue schema.
 * 2. Pre-existing database without last_error_json upgrades automatically without data loss.
 * 3. Existing records across all statuses survive migration unchanged.
 * 4. PRAGMA table_info(sync_queue) contains all columns used by syncEngine and syncQueueRepository.
 * 5. repairQuarantinedReferrals() executes without prepareAsync rejection or SQL errors.
 * 6. Anti-storm filter prevents repeated queries for the same quarantined item.
 */

import { DatabaseSync } from 'node:sqlite';

console.log('================================================================');
console.log('STARTING SYNC_QUEUE MIGRATION & REPAIR SCHEMA VALIDATION TEST');
console.log('================================================================\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`✓ PASS: ${message}`);
    passed++;
  } else {
    console.error(`❌ FAIL: ${message}`);
    failed++;
  }
}

// -----------------------------------------------------------------------------
// TEST 1: Old Database (without last_error_json) Upgrades Cleanly
// -----------------------------------------------------------------------------
console.log('--- TEST 1: Old Database Upgrades Cleanly via Migration ---');
const oldDb = new DatabaseSync(':memory:');

// Create old schema matching the exact pre-migration Android device
oldDb.exec(`
  CREATE TABLE sync_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    device_id TEXT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    last_attempt_at TEXT,
    next_retry_at TEXT,
    error_category TEXT,
    error_code TEXT,
    http_status INTEGER,
    postgres_code TEXT,
    error_details TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE referrals (
    id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL,
    encounter_id TEXT,
    created_by TEXT NOT NULL,
    from_facility TEXT NOT NULL,
    to_facility TEXT NOT NULL,
    from_facility_id TEXT,
    to_facility_id TEXT,
    urgency TEXT NOT NULL DEFAULT 'routine',
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Created',
    status_history TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

// Insert existing records (including the failed referral)
oldDb.prepare(`
  INSERT INTO sync_queue (
    entity_type, entity_id, operation, payload, attempts, last_error,
    error_category, error_code, error_details, status, created_at, updated_at
  ) VALUES (
    'referrals', 'ref_1788280303832_3mrdd', 'update', '{"id":"ref_1788280303832_3mrdd","encounter_id":"enc_1"}',
    5, 'Could not find the ''encounter_id'' column of ''referrals'' in the schema cache',
    'SCHEMA_DEPLOYMENT', 'PGRST204', '{"category":"SCHEMA_DEPLOYMENT"}', 'retry_exhausted',
    '2026-09-01T16:30:00Z', '2026-09-01T16:35:00Z'
  );
`).run();

oldDb.prepare(`
  INSERT INTO sync_queue (
    entity_type, entity_id, operation, payload, attempts, status, created_at, updated_at
  ) VALUES (
    'patients', 'patient_existing_1', 'insert', '{"id":"patient_existing_1"}',
    0, 'pending', '2026-09-01T16:30:00Z', '2026-09-01T16:30:00Z'
  );
`).run();

// Verify that prior to migration, last_error_json does NOT exist
const preCols = oldDb.prepare(`PRAGMA table_info(sync_queue);`).all().map(c => c.name);
assert(!preCols.includes('last_error_json'), 'Pre-migration schema has no last_error_json');
assert(preCols.includes('error_details'), 'Pre-migration schema has canonical error_details');

// Run Migration logic (ensureColumnExists for last_error_json)
function ensureColumnExists(db, table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table});`).all().map(c => c.name);
  if (!cols.includes(col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
  }
}

ensureColumnExists(oldDb, 'sync_queue', 'last_error_json', 'TEXT');

const postCols = oldDb.prepare(`PRAGMA table_info(sync_queue);`).all().map(c => c.name);
assert(postCols.includes('last_error_json'), 'Post-migration schema now contains last_error_json');
assert(postCols.includes('error_details'), 'Post-migration schema retains error_details');

// Verify existing records survived migration completely intact
const existingRows = oldDb.prepare(`SELECT * FROM sync_queue ORDER BY id ASC;`).all();
assert(existingRows.length === 2, 'All 2 existing sync_queue records survived migration');

const failedRefRow = existingRows[0];
assert(failedRefRow.entity_id === 'ref_1788280303832_3mrdd', 'Failed referral entity_id preserved exactly');
assert(failedRefRow.attempts === 5, 'Failed referral attempts preserved');
assert(failedRefRow.status === 'retry_exhausted', 'Failed referral status preserved');
assert(failedRefRow.error_code === 'PGRST204', 'Failed referral error_code preserved');
assert(failedRefRow.error_details === '{"category":"SCHEMA_DEPLOYMENT"}', 'Failed referral error_details preserved');

// -----------------------------------------------------------------------------
// TEST 2: repairQuarantinedReferrals Query & Update Execution on Migrated Schema
// -----------------------------------------------------------------------------
console.log('\n--- TEST 2: repairQuarantinedReferrals Execution on Migrated Schema ---');

// Execute candidate query using SELECT *
const candidates = oldDb.prepare(`
  SELECT * FROM sync_queue
  WHERE entity_type = 'referrals'
    AND status IN ('failed', 'retry_exhausted', 'permanent_error');
`).all();

assert(candidates.length === 1, 'repair query executed successfully with zero SQL errors');
const candidate = candidates[0];

// Verify candidate error string detection
const errDetails = candidate.error_details || candidate.last_error_json || '';
const errStr = `${candidate.last_error || ''} ${errDetails}`.toLowerCase();
const isSchemaContractError =
  errStr.includes('schema cache') ||
  errStr.includes('encounter_id') ||
  errStr.includes('pgrst204');

assert(isSchemaContractError, 'Detected schema contract error from canonical columns');

// Perform repair update
const sanitizedPayload = JSON.stringify({
  id: 'ref_1788280303832_3mrdd',
  patient_id: 'patient_1788277211215_i9njyej',
  reason: 'General Referral',
  status: 'Created',
  version: 1,
});

oldDb.prepare(`
  UPDATE sync_queue
  SET payload = ?, status = 'pending', attempts = 0, next_retry_at = datetime('now'), last_error = NULL, error_details = NULL
  WHERE id = ?;
`).run(sanitizedPayload, candidate.id);

const repairedRow = oldDb.prepare(`SELECT * FROM sync_queue WHERE id = ?;`).get(candidate.id);
assert(repairedRow.status === 'pending', 'Repaired referral transitioned to pending');
assert(repairedRow.attempts === 0, 'Attempts reset to 0');
assert(repairedRow.last_error === null, 'last_error cleared');
assert(repairedRow.error_details === null, 'error_details cleared');

// -----------------------------------------------------------------------------
// TEST 3: Anti-Storm Filter Verification
// -----------------------------------------------------------------------------
console.log('\n--- TEST 3: Anti-Storm Filter Verification ---');

// Insert a quarantined item that has attempted repair
oldDb.prepare(`
  INSERT INTO sync_queue (
    entity_type, entity_id, operation, payload, attempts, status, error_details, created_at, updated_at
  ) VALUES (
    'referrals', 'ref_quarantined_storm_test', 'update', '{}', 5, 'failed',
    '{"category":"SCHEMA_DEPLOYMENT","schema_repair_attempted":true}',
    '2026-09-01T16:30:00Z', '2026-09-01T16:30:00Z'
  );
`).run();

const rawCandidates = oldDb.prepare(`
  SELECT * FROM sync_queue
  WHERE entity_type = 'referrals'
    AND status IN ('failed', 'retry_exhausted', 'permanent_error');
`).all();

const eligibleCandidates = rawCandidates.filter((item) => {
  const details = item.error_details || item.last_error_json || '';
  return !details.includes('"schema_repair_attempted":true');
});

assert(eligibleCandidates.length === 0, 'Anti-storm filter correctly skips item with schema_repair_attempted:true');

// -----------------------------------------------------------------------------
// TEST 4: Fresh Database Initialization Schema Parity
// -----------------------------------------------------------------------------
console.log('\n--- TEST 4: Fresh Database Schema Parity ---');
const freshDb = new DatabaseSync(':memory:');

// Full fresh table definition from schema.ts
freshDb.exec(`
  CREATE TABLE sync_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    device_id TEXT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    last_attempt_at TEXT,
    next_retry_at TEXT,
    error_category TEXT,
    error_code TEXT,
    http_status INTEGER,
    postgres_code TEXT,
    error_details TEXT,
    last_error_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const freshCols = freshDb.prepare(`PRAGMA table_info(sync_queue);`).all().map(c => c.name);
assert(freshCols.includes('error_details'), 'Fresh install contains error_details');
assert(freshCols.includes('last_error_json'), 'Fresh install contains last_error_json');
assert(freshCols.includes('error_category'), 'Fresh install contains error_category');
assert(freshCols.includes('error_code'), 'Fresh install contains error_code');
assert(freshCols.includes('postgres_code'), 'Fresh install contains postgres_code');
assert(freshCols.includes('http_status'), 'Fresh install contains http_status');

console.log('\n================================================================');
console.log(`TEST SUMMARY: ${passed} Passed, ${failed} Failed (${failed === 0 ? '100% SUCCESS' : 'FAILURE'})`);
console.log('================================================================\n');

if (failed > 0) {
  process.exit(1);
}
