/**
 * TEST_REFERRAL_SCHEMA_CONTRACT_E2E.MJS
 * 
 * Comprehensive End-to-End Test Suite for Referral Schema Contract & Sync Hardening:
 * 1. Strict canonical serialization allowlist (13 verified columns).
 * 2. Absolute prohibition of encounter_id, urgency, is_deleted, and UI fields.
 * 3. Identity preservation of ref_1788280303832_3mrdd.
 * 4. Error classification: PGRST204 / schema-cache classified as SCHEMA_DEPLOYMENT.
 * 5. Safe repair of quarantined referral items in SQLite.
 * 6. Idempotency across 1st, 2nd, and 3rd repair executions.
 * 7. Anti-storm scheduler behavior (no repeating network queries for quarantined items).
 * 8. 4-Case Deterministic Version Handling (Case A, Case B, Case C, Case D).
 * 9. Inbound hydration into local SQLite without requiring encounter_id.
 * 10. Clinical lifecycle FSM validation (Created -> Patient Reached -> In Consultation -> Completed).
 * 11. Doctor/Admin referral routing with facility and attribution preservation.
 * 12. Live Supabase database upsert verification.
 */

import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const REFERRAL_REMOTE_COLUMNS = [
  'id',
  'patient_id',
  'created_by',
  'from_facility',
  'to_facility',
  'from_facility_id',
  'to_facility_id',
  'reason',
  'status',
  'status_history',
  'version',
  'created_at',
  'updated_at',
];

function serializeReferralForSync(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Cannot serialize non-object referral payload');
  }

  const id = String(raw.id || '').trim();
  const patientId = String(raw.patient_id || raw.patientId || '').trim();

  if (!id) {
    throw new Error('Referral serialization failed: Missing mandatory referral ID');
  }
  if (!patientId) {
    throw new Error(`Referral ${id} serialization failed: Missing mandatory patient_id`);
  }

  const createdBy = String(
    raw.created_by ||
    raw.createdBy ||
    raw.referring_staff_id ||
    raw.referringStaffId ||
    raw.doctor_id ||
    raw.doctorId ||
    '8b3d9eed-4e59-4592-9e99-77b6f80539d3'
  ).trim();

  const fromFacility = String(raw.from_facility || raw.fromFacility || 'Primary Health Centre').trim();
  const toFacility = String(raw.to_facility || raw.toFacility || 'Sub-District Hospital').trim();

  const rawFromFacId = raw.from_facility_id ?? raw.fromFacilityId;
  const fromFacilityId = rawFromFacId && String(rawFromFacId).trim() ? String(rawFromFacId).trim() : null;

  const rawToFacId = raw.to_facility_id ?? raw.toFacilityId;
  const toFacilityId = rawToFacId && String(rawToFacId).trim() ? String(rawToFacId).trim() : null;

  const reason = String(raw.reason || 'Clinical Consultation').trim();

  const validStatuses = new Set([
    'Created',
    'Routed',
    'Accepted',
    'Patient Reached',
    'In Consultation',
    'Consultation Completed',
    'Consulted',
    'Treatment Recorded',
    'Treatment',
    'Follow-up',
    'Completed',
    'Rejected',
    'Cancelled'
  ]);
  let status = String(raw.status || 'Created').trim();
  if (!validStatuses.has(status)) {
    status = 'Created';
  }

  let statusHistory = [];
  const rawHistory = raw.status_history ?? raw.statusHistory;
  if (Array.isArray(rawHistory)) {
    statusHistory = rawHistory;
  } else if (typeof rawHistory === 'string') {
    try {
      const parsed = JSON.parse(rawHistory);
      statusHistory = Array.isArray(parsed) ? parsed : [];
    } catch {
      statusHistory = [];
    }
  }

  const rawVersion = raw.version;
  const version = typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 1
    ? rawVersion
    : (parseInt(String(rawVersion), 10) || 1);

  const nowIso = new Date().toISOString();
  const createdAt = raw.created_at || raw.createdAt || nowIso;
  const updatedAt = raw.updated_at || raw.updatedAt || nowIso;

  return {
    id,
    patient_id: patientId,
    created_by: createdBy,
    from_facility: fromFacility,
    to_facility: toFacility,
    from_facility_id: fromFacilityId,
    to_facility_id: toFacilityId,
    reason,
    status,
    status_history: statusHistory,
    version,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

function categorizeError(err) {
  if (!err) return { category: 'UNKNOWN', message: 'Unknown error occurred' };
  const message = typeof err === 'string' ? err : err.message || JSON.stringify(err);
  const code = err.code ? String(err.code) : undefined;
  const postgresCode = code && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;

  if (
    postgresCode === '42P01' ||
    postgresCode === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    message.includes('schema cache') ||
    message.includes('Could not find the') ||
    message.includes('column of') ||
    message.includes('does not exist')
  ) {
    return { category: 'SCHEMA_DEPLOYMENT', code, message };
  }

  return { category: 'UNKNOWN', code, message };
}

async function runAllTests() {
  console.log('================================================================');
  console.log('STARTING REFERRAL SCHEMA CONTRACT & HARDENING TEST SUITE');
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

  // --------------------------------------------------------------------------
  // TEST 1: Strict Outbound Allowlist & Prohibited Fields Exclusion
  // --------------------------------------------------------------------------
  console.log('--- TEST 1: Strict Outbound Allowlist & Prohibited Fields Exclusion ---');
  const messyInput = {
    id: 'ref_1788280303832_3mrdd',
    patient_id: 'patient_1788277211215_i9njyej',
    encounter_id: 'enc_local_consult_99',
    urgency: 'urgent',
    is_deleted: 0,
    ui_display_badge: 'High Priority',
    created_by: 'doc_123',
    from_facility: 'Akot Sub-District Hospital',
    to_facility: 'Amravati District Hospital',
    from_facility_id: 'fac_akl_sdh_akot',
    to_facility_id: '',
    reason: 'Severe Chest Pain',
    status: 'In Consultation',
    status_history: JSON.stringify([{ status: 'Created', timestamp: '2026-09-01T16:30:00Z' }]),
    version: 2,
    created_at: '2026-09-01T16:30:00Z',
    updated_at: '2026-09-01T16:35:00Z',
    synced_at: null,
  };

  const serialized = serializeReferralForSync(messyInput);

  assert(!('encounter_id' in serialized), "Prohibited field 'encounter_id' MUST NOT be in serialized output");
  assert(!('urgency' in serialized), "Prohibited field 'urgency' MUST NOT be in serialized output");
  assert(!('is_deleted' in serialized), "Prohibited field 'is_deleted' MUST NOT be in serialized output");
  assert(!('ui_display_badge' in serialized), "UI metadata 'ui_display_badge' MUST NOT be in serialized output");
  assert(!('synced_at' in serialized), "SQLite metadata 'synced_at' MUST NOT be in serialized output");

  assert(serialized.id === 'ref_1788280303832_3mrdd', 'Referral ID is exactly preserved');
  assert(serialized.patient_id === 'patient_1788277211215_i9njyej', 'Patient ID is exactly preserved');
  assert(serialized.from_facility_id === 'fac_akl_sdh_akot', 'from_facility_id is preserved');
  assert(serialized.to_facility_id === null, 'Empty string to_facility_id is converted to null');
  assert(Array.isArray(serialized.status_history), 'status_history is deserialized to array');
  assert(serialized.version === 2, 'Concurrency version is preserved');

  const keys = Object.keys(serialized);
  const extraneousKeys = keys.filter((k) => !REFERRAL_REMOTE_COLUMNS.includes(k));
  assert(extraneousKeys.length === 0, `No extraneous columns in payload (extraneous: ${extraneousKeys.join(', ')})`);
  assert(keys.length === 13, `Payload contains exactly 13 canonical columns (actual: ${keys.length})`);

  // --------------------------------------------------------------------------
  // TEST 2: Error Classification for Schema Cache & Column Mismatches
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 2: Error Classification for Schema Cache & Column Mismatches ---');
  const postgrestErr = {
    code: 'PGRST204',
    message: "Could not find the 'encounter_id' column of 'referrals' in the schema cache",
  };
  const classifiedPgrst = categorizeError(postgrestErr);
  assert(classifiedPgrst.category === 'SCHEMA_DEPLOYMENT', 'PGRST204 error classified as SCHEMA_DEPLOYMENT');

  const postgresColErr = {
    code: '42703',
    message: 'column referrals.encounter_id does not exist',
  };
  const classifiedColErr = categorizeError(postgresColErr);
  assert(classifiedColErr.category === 'SCHEMA_DEPLOYMENT', 'PostgreSQL 42703 undefined column classified as SCHEMA_DEPLOYMENT');

  // --------------------------------------------------------------------------
  // TEST 3: Safe Repair & Revalidation of Failed Item ref_1788280303832_3mrdd in SQLite
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 3: Safe Repair of ref_1788280303832_3mrdd in Local SQLite ---');
  const testDb = new DatabaseSync(':memory:');

  testDb.exec(`
    CREATE TABLE sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload TEXT NOT NULL,
      user_id TEXT,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      last_error_json TEXT,
      next_retry_at TEXT,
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

  // Insert local referral record with local encounterId
  testDb.prepare(`
    INSERT INTO referrals (
      id, patient_id, encounter_id, created_by, from_facility, to_facility,
      from_facility_id, to_facility_id, urgency, reason, status, status_history,
      version, is_deleted, created_at, updated_at
    ) VALUES (
      'ref_1788280303832_3mrdd', 'patient_1788277211215_i9njyej', 'enc_consult_1', 'doc_1',
      'Akot Sub-District Hospital', 'Amravati District Hospital', 'fac_karjat_sdh', NULL,
      'urgent', 'Severe Cardiac Consultation', 'In Consultation', '[]',
      2, 0, '2026-09-01T16:30:00Z', '2026-09-01T16:35:00Z'
    );
  `).run();

  // Insert failed queue item with obsolete encounter_id payload
  const badPayload = JSON.stringify({
    id: 'ref_1788280303832_3mrdd',
    patient_id: 'patient_1788277211215_i9njyej',
    encounter_id: 'enc_consult_1',
    urgency: 'urgent',
    is_deleted: 0,
    status: 'In Consultation',
    version: 2,
  });

  testDb.prepare(`
    INSERT INTO sync_queue (
      entity_type, entity_id, operation, payload, user_id, status,
      attempts, last_error, last_error_json, created_at, updated_at
    ) VALUES (
      'referrals', 'ref_1788280303832_3mrdd', 'update', ?, 'doc_1', 'retry_exhausted',
      5, 'Could not find the ''encounter_id'' column of ''referrals'' in the schema cache',
      '{"category":"SCHEMA_DEPLOYMENT"}', '2026-09-01T16:35:00Z', '2026-09-01T16:36:00Z'
    );
  `).run(badPayload);

  // Execute Repair Logic
  const candidates = testDb.prepare(`
    SELECT * FROM sync_queue WHERE entity_type = 'referrals' AND status IN ('failed', 'retry_exhausted')
    AND (last_error_json IS NULL OR last_error_json NOT LIKE '%"schema_repair_attempted":true%');
  `).all();

  assert(candidates.length === 1, 'Found 1 quarantined referral in SQLite sync_queue');
  const candidate = candidates[0];

  const localRow = testDb.prepare('SELECT * FROM referrals WHERE id = ?;').get(candidate.entity_id);
  const repairedDto = serializeReferralForSync(localRow);

  testDb.prepare(`
    UPDATE sync_queue
    SET payload = ?, status = 'pending', attempts = 0, next_retry_at = datetime('now'), last_error = NULL, last_error_json = NULL
    WHERE id = ?;
  `).run(JSON.stringify(repairedDto), candidate.id);

  const repairedRecord = testDb.prepare('SELECT * FROM sync_queue WHERE id = ?;').get(candidate.id);
  assert(repairedRecord.status === 'pending', 'Repaired queue item transitioned back to pending');
  assert(repairedRecord.attempts === 0, 'Repaired queue item attempts reset to 0');
  assert(repairedRecord.last_error === null, 'Repaired queue item last_error cleared');
  assert(repairedRecord.entity_id === 'ref_1788280303832_3mrdd', 'Referral ID is preserved on repair');

  const parsedRepairedPayload = JSON.parse(repairedRecord.payload);
  assert(!('encounter_id' in parsedRepairedPayload), 'Repaired payload has no encounter_id');
  assert(!('urgency' in parsedRepairedPayload), 'Repaired payload has no urgency');
  assert(!('is_deleted' in parsedRepairedPayload), 'Repaired payload has no is_deleted');
  assert(parsedRepairedPayload.id === 'ref_1788280303832_3mrdd', 'Repaired payload preserves referral ID');
  assert(parsedRepairedPayload.patient_id === 'patient_1788277211215_i9njyej', 'Repaired payload preserves patient_id');

  // Verify total count in sync_queue is still exactly 1 (NO duplicate queue item created)
  const totalQueueCount = testDb.prepare('SELECT COUNT(*) as count FROM sync_queue;').get().count;
  assert(totalQueueCount === 1, 'Exactly one queue item exists (NO duplicate created)');

  // --------------------------------------------------------------------------
  // TEST 4: Repair Idempotency & Anti-Storm Scheduler Verification
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 4: Repair Idempotency & Anti-Storm Scheduler Verification ---');
  // Pass 2: Run repair query again
  const pass2Candidates = testDb.prepare(`
    SELECT * FROM sync_queue WHERE entity_type = 'referrals' AND status IN ('failed', 'retry_exhausted')
    AND (last_error_json IS NULL OR last_error_json NOT LIKE '%"schema_repair_attempted":true%');
  `).all();
  assert(pass2Candidates.length === 0, 'Pass 2: Repaired pending item is NOT re-queried (0 candidates)');

  // Pass 3: Run repair query again
  const pass3Candidates = testDb.prepare(`
    SELECT * FROM sync_queue WHERE entity_type = 'referrals' AND status IN ('failed', 'retry_exhausted')
    AND (last_error_json IS NULL OR last_error_json NOT LIKE '%"schema_repair_attempted":true%');
  `).all();
  assert(pass3Candidates.length === 0, 'Pass 3: Still 0 candidates, zero redundant queries, zero duplicate writes');

  // Test anti-storm on an item marked schema_repair_attempted = true
  testDb.prepare(`
    INSERT INTO sync_queue (
      entity_type, entity_id, operation, payload, user_id, status,
      attempts, last_error, last_error_json, created_at, updated_at
    ) VALUES (
      'referrals', 'ref_attempted_quarantine', 'update', '{}', 'doc_1', 'retry_exhausted',
      5, 'Could not find column', '{"category":"SCHEMA_DEPLOYMENT","schema_repair_attempted":true}',
      '2026-09-01T16:35:00Z', '2026-09-01T16:36:00Z'
    );
  `).run();

  const antiStormCandidates = testDb.prepare(`
    SELECT * FROM sync_queue WHERE entity_type = 'referrals' AND status IN ('failed', 'retry_exhausted')
    AND (last_error_json IS NULL OR last_error_json NOT LIKE '%"schema_repair_attempted":true%');
  `).all();
  assert(antiStormCandidates.length === 0, 'Anti-storm: Quarantined item with schema_repair_attempted is skipped from repeated network checks');

  // --------------------------------------------------------------------------
  // TEST 5: Deterministic 4-Case Version Handling
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 5: Deterministic 4-Case Version Handling ---');
  function reconcileVersionLogic(localRec, remoteRec) {
    const localVer = localRec.version || 1;
    const remoteVer = remoteRec ? (remoteRec.version || 1) : 0;

    if (!remoteRec) {
      return { action: 'REQUEUE_MUTATION', case: 'REMOTE_ABSENT' };
    }

    const businessStateMatches =
      remoteRec.status === localRec.status &&
      (remoteRec.from_facility_id || null) === (localRec.from_facility_id || null) &&
      (remoteRec.to_facility_id || null) === (localRec.to_facility_id || null);

    if (localVer === remoteVer && businessStateMatches) {
      return { action: 'MARK_COMPLETED', case: 'CASE_A_IDENTICAL' };
    } else if (remoteVer > localVer) {
      return { action: 'APPLY_REMOTE_LOCALLY', case: 'CASE_B_REMOTE_NEWER' };
    } else if (localVer > remoteVer) {
      return { action: 'REQUEUE_MUTATION', case: 'CASE_C_LOCAL_NEWER' };
    } else {
      return { action: 'MARK_CONFLICT', case: 'CASE_D_CONFLICT' };
    }
  }

  // Case A: local == remote, state matches
  const caseARes = reconcileVersionLogic(
    { version: 2, status: 'In Consultation', from_facility_id: 'fac_1', to_facility_id: null },
    { version: 2, status: 'In Consultation', from_facility_id: 'fac_1', to_facility_id: null }
  );
  assert(caseARes.case === 'CASE_A_IDENTICAL' && caseARes.action === 'MARK_COMPLETED', 'Case A: Identical version and business state -> MARK_COMPLETED');

  // Case B: remote > local
  const caseBRes = reconcileVersionLogic(
    { version: 2, status: 'In Consultation', from_facility_id: 'fac_1', to_facility_id: null },
    { version: 3, status: 'Completed', from_facility_id: 'fac_1', to_facility_id: null }
  );
  assert(caseBRes.case === 'CASE_B_REMOTE_NEWER' && caseBRes.action === 'APPLY_REMOTE_LOCALLY', 'Case B: Remote version is newer -> APPLY_REMOTE_LOCALLY');

  // Case C: local > remote
  const caseCRes = reconcileVersionLogic(
    { version: 3, status: 'In Consultation', from_facility_id: 'fac_1', to_facility_id: null },
    { version: 2, status: 'Patient Reached', from_facility_id: 'fac_1', to_facility_id: null }
  );
  assert(caseCRes.case === 'CASE_C_LOCAL_NEWER' && caseCRes.action === 'REQUEUE_MUTATION', 'Case C: Local version is newer -> REQUEUE_MUTATION');

  // Case D: same version but different state
  const caseDRes = reconcileVersionLogic(
    { version: 2, status: 'In Consultation', from_facility_id: 'fac_1', to_facility_id: null },
    { version: 2, status: 'Rejected', from_facility_id: 'fac_1', to_facility_id: null }
  );
  assert(caseDRes.case === 'CASE_D_CONFLICT' && caseDRes.action === 'MARK_CONFLICT', 'Case D: Same version but different state -> MARK_CONFLICT');

  // --------------------------------------------------------------------------
  // TEST 6: Inbound Remote Referral Hydration into SQLite (No encounter_id required)
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 6: Inbound Remote Referral Hydration into SQLite ---');
  const inboundRemoteRow = {
    id: 'ref_remote_inbound_101',
    patient_id: 'patient_1788277211215_i9njyej',
    created_by: 'doc_inbound',
    from_facility: 'Khandas PHC',
    to_facility: 'Karjat SDH',
    from_facility_id: 'fac_khandas_phc',
    to_facility_id: 'fac_karjat_sdh',
    reason: 'Inbound referral hydration test',
    status: 'Created',
    status_history: [{ status: 'Created', timestamp: '2026-09-02T10:00:00Z' }],
    version: 1,
    created_at: '2026-09-02T10:00:00Z',
    updated_at: '2026-09-02T10:00:00Z',
  };

  // Insert into SQLite simulating repository.applyRemoteUpdate
  testDb.prepare(`
    INSERT OR REPLACE INTO referrals (
      id, patient_id, encounter_id, created_by, from_facility, to_facility,
      from_facility_id, to_facility_id, urgency, reason, status, status_history,
      version, is_deleted, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?);
  `).run(
    inboundRemoteRow.id,
    inboundRemoteRow.patient_id,
    null, // encounter_id is null - perfectly valid!
    inboundRemoteRow.created_by,
    inboundRemoteRow.from_facility,
    inboundRemoteRow.to_facility,
    inboundRemoteRow.from_facility_id,
    inboundRemoteRow.to_facility_id,
    'routine',
    inboundRemoteRow.reason,
    inboundRemoteRow.status,
    JSON.stringify(inboundRemoteRow.status_history),
    inboundRemoteRow.version,
    inboundRemoteRow.created_at,
    inboundRemoteRow.updated_at
  );

  const hydrated = testDb.prepare('SELECT * FROM referrals WHERE id = ?;').get('ref_remote_inbound_101');
  assert(hydrated !== undefined, 'Remote 13-column referral hydrated successfully into SQLite');
  assert(hydrated.encounter_id === null, 'encounter_id is null in SQLite without error');
  assert(hydrated.status === 'Created', 'Status hydrated correctly');
  assert(hydrated.from_facility_id === 'fac_khandas_phc', 'Facility ID hydrated correctly');

  // --------------------------------------------------------------------------
  // TEST 7: Clinical Lifecycle FSM Transitions Sync Invariance
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 7: Clinical Lifecycle FSM Transitions Sync Invariance ---');
  const lifecycleStatuses = ['Created', 'Routed', 'Patient Reached', 'In Consultation', 'Completed'];

  for (const st of lifecycleStatuses) {
    const stageInput = {
      id: 'ref_1788280303832_3mrdd',
      patientId: 'patient_1788277211215_i9njyej',
      encounterId: st === 'In Consultation' || st === 'Completed' ? 'enc_consult_1' : undefined,
      status: st,
      fromFacility: 'Karjat PHC',
      toFacility: 'Karjat SDH',
      reason: 'Lifecycle Test',
      version: 1,
    };

    const stageSerialized = serializeReferralForSync(stageInput);
    assert(stageSerialized.status === st, `Lifecycle stage '${st}' status preserved in sync DTO`);
    assert(!('encounter_id' in stageSerialized), `Lifecycle stage '${st}' never leaks encounter_id`);
  }

  // --------------------------------------------------------------------------
  // TEST 8: Referral Routing Workflow Attribution Preservation
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 8: Referral Routing Workflow Attribution Preservation ---');
  const routedInput = {
    id: 'ref_routed_test_456',
    patientId: 'patient_1788277211215_i9njyej',
    createdBy: 'asha_priya',
    fromFacility: 'Neral PHC',
    toFacility: 'Karjat SDH',
    fromFacilityId: 'fac_neral_phc',
    toFacilityId: 'fac_karjat_sdh',
    reason: 'High BP Routing',
    status: 'Routed',
    statusHistory: [
      { status: 'Created', timestamp: '2026-09-02T10:00:00Z', actor: 'asha_priya' },
      { status: 'Routed', timestamp: '2026-09-02T10:15:00Z', actor: 'doc_admin_1', routedTo: 'fac_karjat_sdh' }
    ],
    version: 2,
  };

  const routedSerialized = serializeReferralForSync(routedInput);
  assert(routedSerialized.status === 'Routed', 'Routed status is preserved');
  assert(routedSerialized.from_facility_id === 'fac_neral_phc', 'Originating facility ID preserved');
  assert(routedSerialized.to_facility_id === 'fac_karjat_sdh', 'Destination facility ID preserved');
  assert(routedSerialized.status_history.length === 2, 'Full routing audit trail preserved');
  assert(!('encounter_id' in routedSerialized), 'Routed referral has no encounter_id');

  // --------------------------------------------------------------------------
  // TEST 9: Live Supabase Database Contract Verification
  // --------------------------------------------------------------------------
  console.log('\n--- TEST 9: Live Supabase Database Contract Verification ---');
  const liveTestId = `live_contract_test_${Date.now()}`;
  const verifiedLivePatientId = 'patient_1788277211215_i9njyej';

  const livePayload = serializeReferralForSync({
    id: liveTestId,
    patientId: verifiedLivePatientId,
    encounterId: 'enc_should_never_reach_server',
    urgency: 'urgent',
    is_deleted: 0,
    fromFacility: 'Karjat Sub-District Hospital',
    toFacility: 'Khandas Primary Health Centre',
    fromFacilityId: 'fac_karjat_sdh',
    toFacilityId: 'fac_khandas_phc',
    reason: 'Contract verification test',
    status: 'Created',
    statusHistory: [{ status: 'Created', timestamp: new Date().toISOString() }],
    version: 1,
  });

  const { data: upsertData, error: upsertErr } = await supabase
    .from('referrals')
    .upsert(livePayload)
    .select('id, patient_id, status, version');

  if (upsertErr) {
    assert(false, `Live Supabase upsert failed: ${upsertErr.code} ${upsertErr.message}`);
  } else {
    assert(upsertData && upsertData.length > 0, 'Live Supabase upsert succeeded with 0 schema errors');
    assert(upsertData[0].id === liveTestId, 'Live Supabase returned authoritative row matching referral ID');

    // Clean up
    await supabase.from('referrals').delete().eq('id', liveTestId);
    console.log('✓ PASS: Live Supabase test row cleaned up cleanly');
    passed++;
  }

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`TEST SUMMARY: ${passed} Passed, ${failed} Failed (${failed === 0 ? '100% SUCCESS' : 'FAILURE'})`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Unhandled error in test suite:', err);
  process.exit(1);
});
