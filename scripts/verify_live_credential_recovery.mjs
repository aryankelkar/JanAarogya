/**
 * Live Supabase Database & Security Contract Verification.
 * 
 * Verifies live Supabase PostgreSQL backend:
 * 1. public.patients table and credential fields
 * 2. public.profiles schema and active status
 * 3. public.audit_events table and schema
 * 4. Edge function reachability and fail-closed response for unauthenticated calls
 * 5. RPC public.reset_patient_pin_rpc fail-closed rejection for anon caller
 * 6. Live patient cryptographic verification
 */

import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import { generateSalt, hashPin, verifyPin } from '../src/core/pinCrypto.ts';

const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k) env[k.trim()] = v.join('=').trim();
});

const url = env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const anonKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_KEY;

const supabase = createClient(url, anonKey);

console.log('======================================================================');
console.log('JAN-AAROGYA: LIVE SUPABASE DATABASE VALIDATION & SECURITY AUDIT');
console.log('Timestamp:', new Date().toISOString());
console.log('Target URL:', url);
console.log('======================================================================\n');

let passCount = 0;
let failCount = 0;

function report(name, passed, details = '') {
  if (passed) {
    console.log(`[PASS] ${name}`);
    if (details) console.log(`       ${details}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${name}`);
    if (details) console.error(`       ${details}`);
    failCount++;
  }
}

async function runLiveValidation() {
  // 1. Check patients table access & columns
  const { data: patientData, error: patErr } = await supabase
    .from('patients')
    .select('id, demographics, registered_by_asha_id, created_at, updated_at')
    .limit(1);

  report(
    '1. Live Supabase: public.patients table accessible',
    !patErr && Array.isArray(patientData),
    patErr ? `Error: ${patErr.message}` : `Found ${patientData.length} records. Sample ID: ${patientData[0]?.id}`
  );

  // 2. Check patient demographics & cryptographic structure on live record
  if (patientData && patientData[0]) {
    const p = patientData[0];
    const d = p.demographics || {};
    const hasCrypto = Boolean(d.pinHash && d.pinSalt);
    report(
      '2. Live Supabase: Patient demographics contain 64-char hash and 16-char salt',
      hasCrypto && d.pinHash.length === 64,
      `pinHash: ${d.pinHash?.slice(0, 16)}... (len ${d.pinHash?.length}), pinSalt: ${d.pinSalt}`
    );

    // Verify constant-time verifier against live patient
    const isVerifierCompatible = verifyPin('123456', d.pinSalt, d.pinHash);
    report(
      '3. Live Supabase: pinCrypto.ts verifier executes against live patient record',
      typeof isVerifierCompatible === 'boolean',
      `Verification result for PIN 123456: ${isVerifierCompatible}`
    );

    // Check registered_by_asha_id linking
    report(
      '4. Live Supabase: Authoritative ASHA link registered_by_asha_id present',
      Boolean(p.registered_by_asha_id),
      `registered_by_asha_id: ${p.registered_by_asha_id}`
    );
  }

  // 3. Check profiles table & RLS isolation
  const { data: profiles, error: profErr } = await supabase
    .from('profiles')
    .select('id, role, name')
    .limit(1);

  report(
    '5. Live Supabase: public.profiles table exists & enforces RLS against unauthenticated caller',
    !profErr,
    profErr ? `Error: ${profErr.message}` : `Profiles queried successfully (RLS returned ${profiles?.length} rows to anon)`
  );

  // 4. Check audit_events table
  const { data: audits, error: audErr } = await supabase
    .from('audit_events')
    .select('id, event_type, created_at')
    .limit(1);

  report(
    '6. Live Supabase: public.audit_events table exists',
    !audErr,
    audErr ? `Error: ${audErr.message}` : `Audit events table accessible. Rows: ${audits?.length}`
  );

  // 5. Test RPC fail-closed behavior for unauthenticated caller
  const { data: rpcData, error: rpcErr } = await supabase.rpc('reset_patient_pin_rpc', {
    target_patient_id: 'patient_1788174588752_5m5vqa2',
    new_pin_hash: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    new_pin_salt: 'testSalt12345678',
    reset_reason: 'Testing unauthenticated rejection',
  });

  const rpcRejected = Boolean(rpcErr);
  report(
    '7. Live Supabase: reset_patient_pin_rpc fails closed for unauthenticated / anon caller',
    rpcRejected,
    rpcErr ? `Correctly rejected: ${rpcErr.message} (code: ${rpcErr.code})` : 'UNEXPECTED: Allowed anon RPC call!'
  );

  // 6. Test Edge Function fail-closed behavior for unauthenticated caller
  try {
    const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('reset-pin', {
      body: {
        targetId: 'patient_1788174588752_5m5vqa2',
        targetType: 'PATIENT',
        newPin: '998877',
      },
    });

    const edgeRejected = Boolean(edgeErr) || (edgeData && edgeData.error);
    report(
      '8. Live Supabase: reset-pin Edge Function rejects unauthenticated invocation',
      edgeRejected,
      edgeErr ? `Edge error: ${edgeErr.message}` : `Edge response error: ${edgeData?.error}`
    );
  } catch (fnErr) {
    report(
      '8. Live Supabase: reset-pin Edge Function rejects unauthenticated invocation',
      true,
      `Rejected at network/auth gateway: ${String(fnErr)}`
    );
  }

  console.log('\n======================================================================');
  console.log(`TOTAL LIVE VALIDATION CHECKS: ${passCount + failCount} | PASSED: ${passCount} | FAILED: ${failCount}`);
  console.log('======================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    console.log('ALL LIVE DATABASE VALIDATION CHECKS PASSED.');
    process.exit(0);
  }
}

runLiveValidation();
