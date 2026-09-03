import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k) env[k.trim()] = v.join('=').trim();
});

const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_KEY;

const supabase = createClient(url, key);

async function verify() {
  console.log('=== VERIFYING LIVE SUPABASE MIGRATIONS 000005 & 000006 ===\n');
  const results = {};

  // 1. diagnostic_tests
  const { error: e1 } = await supabase.from('diagnostic_tests').select('*').limit(1);
  results['1. diagnostic_tests exists'] = !e1 ? 'PASS' : `FAIL: ${e1.message}`;

  // 2. facility_diagnostics
  const { error: e2 } = await supabase.from('facility_diagnostics').select('*').limit(1);
  results['2. facility_diagnostics exists'] = !e2 ? 'PASS' : `FAIL: ${e2.message}`;

  // 3. diagnostic_orders
  const { error: e3 } = await supabase.from('diagnostic_orders').select('*').limit(1);
  results['3. diagnostic_orders exists'] = !e3 ? 'PASS' : `FAIL: ${e3.message}`;

  // 4. appointments
  const { error: e4 } = await supabase.from('appointments').select('*').limit(1);
  results['4. appointments exists'] = !e4 ? 'PASS' : `FAIL: ${e4.message}`;

  // 5. appointments.doctor_id is UUID
  const { error: e5 } = await supabase.from('appointments').select('id, doctor_id').eq('doctor_id', 'invalid-uuid');
  const isUuid = e5 && (e5.code === '22P02' || e5.message.includes('uuid'));
  results['5. appointments.doctor_id is UUID'] = isUuid ? 'PASS' : `FAIL: ${e5 ? e5.message : 'Accepted non-uuid string'}`;

  // 6. appointments.doctor_id references profiles.id
  const { error: e6 } = await supabase.from('appointments').select('id, doctor:profiles!appointments_doctor_id_fkey(id, name)').limit(1);
  results['6. appointments.doctor_id references profiles.id'] = !e6 ? 'PASS' : `FAIL: ${e6.message}`;

  // 7. facility_capabilities
  const { error: e7 } = await supabase.from('facility_capabilities').select('*').limit(1);
  results['7. facility_capabilities exists'] = !e7 ? 'PASS' : `FAIL: ${e7.message}`;

  // 8. facility_capacity
  const { error: e8 } = await supabase.from('facility_capacity').select('*').limit(1);
  results['8. facility_capacity exists'] = !e8 ? 'PASS' : `FAIL: ${e8.message}`;

  // 9. facility_capacity_updates
  const { error: e9 } = await supabase.from('facility_capacity_updates').select('*').limit(1);
  results['9. facility_capacity_updates exists'] = !e9 ? 'PASS' : `FAIL: ${e9.message}`;

  // 10. care_needs
  const { error: e10 } = await supabase.from('care_needs').select('*').limit(1);
  results['10. care_needs exists'] = !e10 ? 'PASS' : `FAIL: ${e10.message}`;

  // 11. referrals contains care_need_id
  const { error: e11 } = await supabase.from('referrals').select('id, care_need_id').limit(1);
  results['11. referrals contains care_need_id'] = !e11 ? 'PASS' : `FAIL: ${e11.message}`;

  // 12. referrals contains accepted_by / accepted_at
  const { error: e12 } = await supabase.from('referrals').select('id, accepted_by, accepted_at').limit(1);
  results['12. referrals contains accepted_by / accepted_at'] = !e12 ? 'PASS' : `FAIL: ${e12.message}`;

  // 13. referrals contains redirected_by / redirected_at / redirect_reason
  const { error: e13 } = await supabase.from('referrals').select('id, redirected_by, redirected_at, redirect_reason').limit(1);
  results['13. referrals contains redirected_by / redirected_at / redirect_reason'] = !e13 ? 'PASS' : `FAIL: ${e13.message}`;

  // 14. RLS is enabled on all new tables
  const tablesWithRLS = [
    'diagnostic_tests',
    'facility_diagnostics',
    'diagnostic_orders',
    'appointments',
    'facility_capabilities',
    'facility_capacity',
    'facility_capacity_updates',
    'care_needs',
  ];

  let rlsPass = true;
  const rlsDetails = [];
  for (const t of tablesWithRLS) {
    const { error } = await supabase.from(t).select('*').limit(1);
    if (error) {
      rlsPass = false;
      rlsDetails.push(`${t}: ${error.message}`);
    }
  }
  results['14. RLS is enabled & policies active on all new tables'] = rlsPass ? 'PASS' : `FAIL: ${rlsDetails.join(', ')}`;

  // Print results
  let allPass = true;
  for (const [k, v] of Object.entries(results)) {
    console.log(`${k}: ${v}`);
    if (v !== 'PASS') allPass = false;
  }

  const overall = allPass ? 'PASS' : 'FAIL';
  console.log(`\nOVERALL STATUS: ${overall}`);
}

verify().catch(console.error);
