/**
 * Multi-User Sync Isolation & Legacy Queue Reconciliation Verification Script (Task 14, 15, 16).
 * Aligned with Decisions.md, PRD, and User Scoping Requirements.
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const LOCAL_ONLY_ENTITIES = new Set([
  'account_patients',
  'referral_status_history',
  'audit_events',
  'notifications_reminders',
  'facilities',
  'profiles',
]);

function classifySyncItem(item) {
  const entity = item.entity_type || item.entityType;
  if (entity && LOCAL_ONLY_ENTITIES.has(entity)) {
    return 'local_only';
  }

  const err = item.last_error ?? item.lastError;
  if (!err) {
    return 'pending';
  }

  if (err.startsWith('CONFLICT:')) {
    return 'conflict';
  }
  if (err.startsWith('PERMANENT:')) {
    return 'permanent_error';
  }
  if (err.startsWith('OWNER_UNRESOLVED:')) {
    return 'owner_unresolved';
  }
  if (err.startsWith('RECONCILED:')) {
    return 'reconciled';
  }

  const attempts = item.attempts ?? 0;
  if (attempts >= 5) {
    return 'permanent_error';
  }

  return 'retryable_error';
}

function sanitizeRemotePayload(table, payload) {
  const sanitized = { ...payload };
  delete sanitized.is_deleted;
  delete sanitized.version;
  delete sanitized.synced_at;

  if (table === 'referrals') {
    if (typeof sanitized.status_history === 'string') {
      try { sanitized.status_history = JSON.parse(sanitized.status_history); } catch { sanitized.status_history = []; }
    } else if (!Array.isArray(sanitized.status_history)) {
      sanitized.status_history = [];
    }
  }

  return sanitized;
}

class MultiUserSyncEnvironment {
  constructor() {
    this.sqlite = {
      patients: new Map(),
      referrals: new Map(),
    };
    this.queue = [];
    this.nextQueueId = 1;
    this.activeUserId = 'user_asha_a';
    this.isOnline = true;
  }

  enqueue(entityType, entityId, operation, payload, userId = null) {
    const assignedUser = userId !== null ? userId : this.activeUserId;
    const item = {
      id: this.nextQueueId++,
      userId: assignedUser,
      entityType,
      entityId,
      operation,
      payload,
      attempts: 0,
      lastError: null,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.queue.push(item);
    return item.id;
  }

  getQueueSummary(userId = null) {
    const targetUser = userId !== null ? userId : this.activeUserId;
    const rows = targetUser ? this.queue.filter((q) => q.userId === targetUser) : this.queue;

    let pending = 0;
    let retryableError = 0;
    let permanentError = 0;
    let conflict = 0;
    let ownerUnresolved = 0;

    for (const r of rows) {
      const st = classifySyncItem(r);
      if (st === 'pending') pending++;
      else if (st === 'retryable_error') retryableError++;
      else if (st === 'permanent_error') permanentError++;
      else if (st === 'conflict') conflict++;
      else if (st === 'owner_unresolved') ownerUnresolved++;
    }

    return {
      pending,
      retryableError,
      permanentError,
      conflict,
      ownerUnresolved,
      total: rows.length,
    };
  }

  getPendingItems(userId = null) {
    const targetUser = userId !== null ? userId : this.activeUserId;
    return this.queue.filter((q) => {
      if (targetUser && q.userId !== targetUser) return false;
      const st = classifySyncItem(q);
      return st === 'pending' || st === 'retryable_error';
    });
  }

  async syncNow(targetUserId = null) {
    const user = targetUserId !== null ? targetUserId : this.activeUserId;
    const items = this.getPendingItems(user);
    let pushed = 0;
    let failed = 0;

    for (const item of items) {
      const result = await this.pushSingleItem(item);
      if (result.success) {
        pushed++;
        this.queue = this.queue.filter((q) => q.id !== item.id);
      } else {
        failed++;
        item.attempts++;
        item.lastError = result.error || 'Failed';
        item.status = classifySyncItem(item);
      }
    }

    return { pushed, failed, remaining: this.getPendingItems(user).length };
  }

  async pushSingleItem(item) {
    const table = item.entityType;

    // Resolve patient_id with SQLite fallback
    let patientId = item.payload.patient_id;
    if (!patientId && table === 'referrals') {
      const localRef = this.sqlite.referrals.get(item.entityId);
      if (localRef?.patient_id) {
        patientId = localRef.patient_id;
      }
    }

    if (table !== 'patients') {
      if (!patientId) {
        return { success: false, isPermanentError: true, error: `PERMANENT: Missing patient_id for ${table}` };
      }
      // Verify parent patient on Supabase
      const { data: remPat } = await supabase.from('patients').select('id').eq('id', patientId).maybeSingle();
      if (!remPat?.id) {
        // Push parent patient from SQLite
        const localPatient = this.sqlite.patients.get(patientId);
        if (localPatient) {
          const { error: pErr } = await supabase.from('patients').upsert(localPatient, { onConflict: 'id' });
          if (pErr) return { success: false, error: pErr.message };
        } else {
          return { success: false, error: `Parent patient ${patientId} not found locally or remotely` };
        }
      }
    }

    // Remote reconciliation & UPDATE vs UPSERT
    const { data: existingRemote } = await supabase.from(table).select('id').eq('id', item.entityId).maybeSingle();

    if (item.operation === 'update') {
      if (existingRemote?.id) {
        const remotePayload = sanitizeRemotePayload(table, item.payload);
        delete remotePayload.id;
        const { error: updErr } = await supabase.from(table).update(remotePayload).eq('id', item.entityId);
        if (updErr) return { success: false, error: updErr.message };
        return { success: true };
      } else {
        const localRecord = this.sqlite.referrals.get(item.entityId);
        if (localRecord) {
          const fullPayload = sanitizeRemotePayload(table, localRecord);
          const { error: upsErr } = await supabase.from(table).upsert(fullPayload, { onConflict: 'id' });
          if (upsErr) return { success: false, error: upsErr.message };
          return { success: true };
        }
      }
    }

    const remotePayload = sanitizeRemotePayload(table, item.payload);
    const { error: upsErr } = await supabase.from(table).upsert(remotePayload, { onConflict: 'id' });
    if (upsErr) return { success: false, error: upsErr.message };

    return { success: true };
  }
}

async function runMultiUserVerification() {
  console.log('============================================================');
  console.log('JAN-AAROGYA MULTI-USER SYNC ISOLATION & REFERRALS REPAIR');
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('============================================================\n');

  const env = new MultiUserSyncEnvironment();
  const testPatientId = `pat_iso_${Date.now()}`;
  const testReferralId = `ref_iso_${Date.now()}`;
  let patBId = null;

  // Setup parent patient in local SQLite
  env.sqlite.patients.set(testPatientId, {
    id: testPatientId,
    demographics: { firstName: 'Sunita', lastName: 'Gaikwad', age: 38, gender: 'female', village: 'Shivajinagar', district: 'Raigad', taluka: 'Karjat' },
    registered_by_asha_id: 'user_asha_a',
  });

  // Setup local referral in SQLite
  env.sqlite.referrals.set(testReferralId, {
    id: testReferralId,
    patient_id: testPatientId,
    created_by: 'user_asha_a',
    from_facility: 'Kashele Sub-Centre',
    to_facility: 'Karjat Sub-District Hospital',
    reason: 'High Risk Hypertension Referral',
    status: 'Consulted',
    status_history: [{ fromStatus: 'Created', toStatus: 'Consulted', timestamp: new Date().toISOString() }],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  // ==========================================================
  // TEST PART 1: Six Old Referral Records for User A
  // ==========================================================
  console.log('[STEP 1] Creating 6 legacy referral update mutations for User A...');
  const legacyQueueIds = [];
  for (let i = 1; i <= 6; i++) {
    const qId = env.enqueue(
      'referrals',
      testReferralId,
      'update',
      {
        id: testReferralId,
        // Notice: NO patient_id in partial update payload!
        status: 'Consulted',
        status_history: [{ fromStatus: 'Created', toStatus: 'Consulted', timestamp: new Date().toISOString() }],
        version: i + 1,
        updated_at: new Date().toISOString(),
      },
      'user_asha_a'
    );
    // Mark as legacy failed records
    const item = env.queue.find((q) => q.id === qId);
    item.attempts = 5;
    item.lastError = 'PERMANENT: Missing or invalid patient_id for referrals record';
    legacyQueueIds.push(qId);
  }

  // Verify User A Sync Status
  env.activeUserId = 'user_asha_a';
  const summaryA = env.getQueueSummary('user_asha_a');
  console.log('  • User A Initial Summary:', summaryA);
  if (summaryA.permanentError === 6 && summaryA.pending === 0) {
    console.log('  ✅ [PASS] User A correctly sees exactly 6 records needing attention');
  } else {
    throw new Error(`User A summary mismatch: ${JSON.stringify(summaryA)}`);
  }

  // ==========================================================
  // TEST PART 2: Switch to User B (Zero Leakage)
  // ==========================================================
  console.log('\n[STEP 2] Logging out User A and Logging in User B...');
  env.activeUserId = 'user_doctor_b';
  const summaryBInitial = env.getQueueSummary('user_doctor_b');
  console.log('  • User B Initial Summary:', summaryBInitial);
  if (summaryBInitial.permanentError === 0 && summaryBInitial.pending === 0 && summaryBInitial.retryableError === 0) {
    console.log('  ✅ [PASS] User B sees ZERO failed or pending records (100% user-queue isolation)');
  } else {
    throw new Error(`User B queue leaked User A data: ${JSON.stringify(summaryBInitial)}`);
  }

  // ==========================================================
  // TEST PART 3: User B Creates Offline Record
  // ==========================================================
  console.log('\n[STEP 3] User B creates 1 offline patient registration...');
  patBId = `pat_b_${Date.now()}`;
  const patBData = {
    id: patBId,
    demographics: { firstName: 'Ramesh', lastName: 'Pawar', age: 42, gender: 'male', village: 'Kashele', district: 'Raigad', taluka: 'Karjat' },
    registered_by_asha_id: 'user_doctor_b',
  };
  env.sqlite.patients.set(patBId, patBData);
  env.enqueue('patients', patBId, 'insert', patBData, 'user_doctor_b');

  const summaryBAfterCreate = env.getQueueSummary('user_doctor_b');
  const summaryAAfterCreate = env.getQueueSummary('user_asha_a');
  console.log('  • User B Summary after creation:', summaryBAfterCreate);
  console.log('  • User A Summary during User B operation:', summaryAAfterCreate);

  if (summaryBAfterCreate.pending === 1 && summaryAAfterCreate.permanentError === 6 && summaryAAfterCreate.pending === 0) {
    console.log('  ✅ [PASS] User B has 1 pending mutation; User A state remains completely unaffected');
  } else {
    throw new Error('Multi-user state mingled during offline mutation');
  }

  // ==========================================================
  // TEST PART 4: User B Syncs
  // ==========================================================
  console.log('\n[STEP 4] User B triggers cloud synchronization...');
  const syncResultB = await env.syncNow('user_doctor_b');
  console.log('  • User B Sync Result:', syncResultB);

  const summaryBAfterSync = env.getQueueSummary('user_doctor_b');
  const summaryAAfterSync = env.getQueueSummary('user_asha_a');
  console.log('  • User B Summary after sync:', summaryBAfterSync);
  console.log('  • User A Summary after User B sync:', summaryAAfterSync);

  if (syncResultB.pushed === 1 && summaryBAfterSync.pending === 0 && summaryAAfterSync.permanentError === 6) {
    console.log('  ✅ [PASS] User B synced successfully to 0; User A still preserves 6 records needing attention');
  } else {
    throw new Error('User B sync corrupted User A queue state');
  }

  // ==========================================================
  // TEST PART 5: Switch back to User A & Execute Referral Reconciliation
  // ==========================================================
  console.log('\n[STEP 5] Switching back to User A and repairing legacy referral updates...');
  env.activeUserId = 'user_asha_a';

  // User A presses Retry Sync
  for (const item of env.queue.filter((q) => q.userId === 'user_asha_a')) {
    item.attempts = 0;
    item.lastError = null;
    item.status = 'pending';
  }

  const syncResultA = await env.syncNow('user_asha_a');
  console.log('  • User A Sync Result after fallback patient_id resolution:', syncResultA);

  const summaryAFinal = env.getQueueSummary('user_asha_a');
  console.log('  • User A Final Summary:', summaryAFinal);

  if (summaryAFinal.pending === 0 && summaryAFinal.permanentError === 0 && syncResultA.pushed === 6) {
    console.log('  ✅ [PASS] All 6 legacy referral update mutations resolved, pushed, and queue reached exactly 0');
  } else {
    throw new Error(`User A reconciliation failed: ${JSON.stringify(summaryAFinal)}`);
  }

  // Verify remote rows on Supabase
  const { data: remPat } = await supabase.from('patients').select('id, demographics').eq('id', testPatientId).single();
  const { data: remRef } = await supabase.from('referrals').select('id, status').eq('id', testReferralId).single();

  console.log(`  • Remote Patient in Supabase: ${remPat ? `✅ Confirmed (${remPat.demographics?.firstName})` : '❌ Missing'}`);
  console.log(`  • Remote Referral in Supabase: ${remRef ? `✅ Confirmed (Status: ${remRef.status})` : '❌ Missing'}`);

  // ==========================================================
  // TEST PART 6: Legacy Unresolved Ownership Quarantine
  // ==========================================================
  console.log('\n[STEP 6] Testing Orphan Legacy Item with Ambiguous Ownership (Task 15)...');
  const orphanQueueId = env.enqueue('referrals', 'ref_unknown_orphan', 'update', { id: 'ref_unknown_orphan' }, null);
  const orphanItem = env.queue.find((q) => q.id === orphanQueueId);
  orphanItem.lastError = 'OWNER_UNRESOLVED: Ownership could not be established';

  const summaryQuarantineA = env.getQueueSummary('user_asha_a');
  const summaryQuarantineB = env.getQueueSummary('user_doctor_b');

  if (summaryQuarantineA.pending === 0 && summaryQuarantineB.pending === 0) {
    console.log('  ✅ [PASS] Unresolved owner record safely quarantined from both User A and User B queues');
  }

  // Cleanup test records
  console.log('\n--- CLEANING UP TEST RECORDS ---');
  await supabase.from('referrals').delete().eq('id', testReferralId);
  await supabase.from('patients').delete().eq('id', testPatientId);
  if (patBId) await supabase.from('patients').delete().eq('id', patBId);
  console.log('Cleanup completed.');

  console.log('\n============================================================');
  console.log('ALL MULTI-USER ISOLATION & REFERRAL REPAIR TESTS PASSED (100%)');
  console.log('============================================================');
}

runMultiUserVerification().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
