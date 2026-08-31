import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ENTITY_PRIORITY_WEIGHTS = {
  patients: 10,
  encounters: 20,
  vitals: 30,
  symptoms: 30,
  risk_assessments: 30,
  referrals: 40,
  care_gaps: 40,
  followups: 40,
  prescriptions: 40,
  consultation_messages: 40,
};

const REMOTE_TABLE_COLUMNS = {
  patients: ['id', 'demographics', 'registered_by_asha_id', 'household_id', 'created_at', 'updated_at'],
  encounters: ['id', 'patient_id', 'type', 'performed_by', 'status', 'created_at', 'updated_at'],
  vitals: ['id', 'patient_id', 'encounter_id', 'recorded_by', 'values', 'recorded_at'],
  symptoms: ['id', 'patient_id', 'encounter_id', 'description', 'severity', 'duration_days', 'recorded_at'],
  risk_assessments: ['id', 'patient_id', 'encounter_id', 'tier', 'explanation', 'triggered_rules', 'created_at'],
  referrals: ['id', 'patient_id', 'created_by', 'from_facility', 'to_facility', 'reason', 'status', 'status_history', 'created_at', 'updated_at'],
};

function sanitizeRemotePayload(table, payload) {
  const allowed = REMOTE_TABLE_COLUMNS[table];
  if (!allowed) return payload;
  const sanitized = {};
  for (const col of allowed) {
    if (col in payload && payload[col] !== undefined) {
      sanitized[col] = payload[col];
    }
  }
  if (table === 'patients') {
    let demographics = payload.demographics;
    if (typeof demographics === 'string') {
      try { demographics = JSON.parse(demographics); } catch { demographics = {}; }
    }
    if (!demographics || typeof demographics !== 'object' || Object.keys(demographics).length === 0) {
      demographics = {
        firstName: payload.first_name || '',
        lastName: payload.last_name || '',
        age: payload.age || 0,
        gender: payload.gender || 'other',
        village: payload.village || '',
        district: payload.district || '',
        taluka: payload.taluka || '',
        contactNumber: payload.contact_number || null,
        abhaId: payload.abha_id || null,
      };
    }
    sanitized.demographics = demographics;
  }
  return sanitized;
}

class TestSyncEngine {
  constructor() {
    this.queue = [];
    this.nextId = 1;
  }

  enqueue(entityType, entityId, operation, payload) {
    const item = {
      id: this.nextId++,
      entity_type: entityType,
      entity_id: entityId,
      operation,
      payload,
      attempts: 0,
      last_error: null,
      created_at: new Date().toISOString(),
    };
    this.queue.push(item);
    return item.id;
  }

  getPendingItems() {
    return this.queue.filter(i => !i.last_error || (!i.last_error.startsWith('CONFLICT:') && !i.last_error.startsWith('PERMANENT:')));
  }

  getSummary() {
    let pending = 0;
    let conflict = 0;
    let permanent = 0;
    for (const item of this.queue) {
      if (item.last_error?.startsWith('CONFLICT:')) conflict++;
      else if (item.last_error?.startsWith('PERMANENT:')) permanent++;
      else pending++;
    }
    return { pending, conflict, permanent, total: this.queue.length };
  }

  async syncCycle() {
    const rawPending = this.getPendingItems();
    const sorted = [...rawPending].sort((a, b) => {
      const wA = ENTITY_PRIORITY_WEIGHTS[a.entity_type] || 50;
      const wB = ENTITY_PRIORITY_WEIGHTS[b.entity_type] || 50;
      if (wA !== wB) return wA - wB;
      return a.id - b.id;
    });

    let pushed = 0;
    let failed = 0;
    const pushSequence = [];

    for (const item of sorted) {
      const sanitized = sanitizeRemotePayload(item.entity_type, item.payload);
      pushSequence.push({ entity: item.entity_type, id: item.entity_id });

      const { error } = await supabase.from(item.entity_type).upsert(sanitized, { onConflict: 'id' });
      if (error) {
        item.attempts += 1;
        if (error.code === 'PGRST205' || item.attempts >= 5) {
          item.last_error = `PERMANENT: ${error.message}`;
        } else {
          item.last_error = error.message;
        }
        failed++;
      } else {
        this.queue = this.queue.filter(q => q.id !== item.id);
        pushed++;
      }
    }

    const summary = this.getSummary();
    let statusText = '✓ All data synced · Synced just now';
    if (summary.conflict > 0) statusText = `${summary.conflict} records need review`;
    else if (summary.permanent > 0) statusText = `${summary.permanent} items need attention`;
    else if (summary.pending > 0) statusText = `${summary.pending} items waiting to sync`;

    return { pushed, failed, summary, statusText, pushSequence };
  }
}

async function runEndToEndAudit() {
  console.log('============================================================');
  console.log('JAN-AAROGYA END-TO-END OFFLINE SYNC LIFECYCLE AUDIT');
  console.log('============================================================\n');

  const engine = new TestSyncEngine();
  const testBatch = `e2e_${Date.now()}`;
  const patId = `pat_${testBatch}`;
  const encId = `enc_${testBatch}`;
  const vitId = `vit_${testBatch}`;
  const symId = `sym_${testBatch}`;
  const triId = `tri_${testBatch}`;
  const refId = `ref_${testBatch}`;

  let passed = 0;
  let total = 0;

  function assert(condition, name, details) {
    total++;
    if (condition) {
      passed++;
      console.log(`[PASS] Step ${total}: ${name}`);
      if (details) console.log(`       Details: ${details}`);
    } else {
      console.error(`[FAIL] Step ${total}: ${name}`);
      if (details) console.error(`       Details: ${details}`);
    }
  }

  // 1. Offline Patient Registration with Demographics Payload
  engine.enqueue('patients', patId, 'insert', {
    id: patId,
    demographics: {
      firstName: 'Kavita',
      lastName: 'Shinde',
      age: 28,
      gender: 'female',
      village: 'Pen',
      district: 'Raigad',
      taluka: 'Pen',
      contactNumber: '+919820098200',
    },
    registered_by_asha_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  // 2. Offline Visit & Encounter
  engine.enqueue('encounters', encId, 'insert', {
    id: encId,
    patient_id: patId,
    type: 'antenatal',
    performed_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
    status: 'completed',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  // 3. Offline Vitals
  engine.enqueue('vitals', vitId, 'insert', {
    id: vitId,
    patient_id: patId,
    encounter_id: encId,
    recorded_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
    values: { systolic: 118, diastolic: 78, pulse: 74, spo2: 99 },
    recorded_at: new Date().toISOString(),
  });

  // 4. Offline Symptoms
  engine.enqueue('symptoms', symId, 'insert', {
    id: symId,
    patient_id: patId,
    encounter_id: encId,
    description: 'Routine ANC checkup',
    severity: 'mild',
    duration_days: 1,
    recorded_at: new Date().toISOString(),
  });

  // 5. Offline Decision Support / Triage
  engine.enqueue('risk_assessments', triId, 'insert', {
    id: triId,
    patient_id: patId,
    encounter_id: encId,
    tier: 'low',
    triggered_rules: [],
    explanation: 'ANC parameters normal',
    created_at: new Date().toISOString(),
  });

  // 6. Offline Facility Referral
  engine.enqueue('referrals', refId, 'insert', {
    id: refId,
    patient_id: patId,
    created_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
    from_facility: 'Pen Sub-Centre',
    to_facility: 'Pen Primary Health Centre',
    reason: 'ANC Ultrasound',
    status: 'Created',
    status_history: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const initialSummary = engine.getSummary();
  assert(initialSummary.pending === 6 && initialSummary.total === 6, 'Offline Outbox Enqueue', 'Enqueued 6 clinical domain entities');

  // 7. Execute Synchronous Push (Simulating Internet Restored & Tap Sync)
  const syncResult = await engine.syncCycle();

  // Verify Topological Push Order (Patient first, then Encounter, then Vitals/Symptoms/Triage, then Referral)
  const pushEntities = syncResult.pushSequence.map(p => p.entity);
  const patientIndex = pushEntities.indexOf('patients');
  const encounterIndex = pushEntities.indexOf('encounters');
  const vitalsIndex = pushEntities.indexOf('vitals');
  const referralIndex = pushEntities.indexOf('referrals');

  assert(
    patientIndex < encounterIndex && encounterIndex < vitalsIndex && vitalsIndex < referralIndex,
    'Topological Push Ordering',
    `Push order: ${pushEntities.join(' -> ')}`
  );

  // 8. Verify Zero Queue Count & Synced Status
  assert(
    syncResult.summary.total === 0 && syncResult.summary.pending === 0,
    'Zero Queue Count After Sync',
    `Pushed ${syncResult.pushed} items, remaining queue = 0`
  );

  assert(
    syncResult.statusText === '✓ All data synced · Synced just now',
    'Sync Status Text Transition',
    `Status message: "${syncResult.statusText}"`
  );

  // 9. Test Permanent Failure Handling (Deliberate invalid table / max attempts)
  engine.enqueue('invalid_table', 'inv_1', 'insert', { id: 'inv_1' });
  const failResult = await engine.syncCycle();

  assert(
    failResult.summary.permanent === 1 && failResult.summary.pending === 0,
    'Permanent Failure Isolation',
    `Permanent error classified correctly; pending = 0, permanent = 1`
  );

  assert(
    failResult.statusText === '1 items need attention',
    'Needs Attention Status for Permanent Failures',
    `Status message: "${failResult.statusText}" (NOT "waiting to sync")`
  );

  // CLEANUP TEST RECORDS FROM SUPABASE
  console.log('\n--- CLEANING UP TEST RECORDS ---');
  await supabase.from('referrals').delete().eq('id', refId);
  await supabase.from('risk_assessments').delete().eq('id', triId);
  await supabase.from('symptoms').delete().eq('id', symId);
  await supabase.from('vitals').delete().eq('id', vitId);
  await supabase.from('encounters').delete().eq('id', encId);
  await supabase.from('patients').delete().eq('id', patId);
  console.log('Cleanup completed.\n');

  console.log('============================================================');
  console.log(`TOTAL LIFECYCLE CHECKS: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
  console.log('============================================================\n');
}

runEndToEndAudit();
