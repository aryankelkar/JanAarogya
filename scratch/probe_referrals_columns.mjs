import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function probeReferrals() {
  const candidateCols = [
    'id',
    'patient_id',
    'encounter_id',
    'created_by',
    'from_facility',
    'to_facility',
    'from_facility_id',
    'to_facility_id',
    'urgency',
    'reason',
    'status',
    'status_history',
    'version',
    'is_deleted',
    'created_at',
    'updated_at'
  ];

  console.log('Probing Supabase columns for referrals table...');
  const workingCols = [];

  for (const col of candidateCols) {
    const { error } = await supabase.from('referrals').select(col).limit(1);
    if (!error) {
      workingCols.push(col);
    } else {
      console.log(`  ❌ Column '${col}' failed: ${error.message}`);
    }
  }

  console.log('\nVerified columns on public.referrals:', workingCols);

  // Check failed item ref_1788280303832_3mrdd on Supabase
  const { data: existingRef, error: refErr } = await supabase
    .from('referrals')
    .select('*')
    .eq('id', 'ref_1788280303832_3mrdd');
  console.log('\nExisting referral ref_1788280303832_3mrdd on Supabase:', existingRef, 'Error:', refErr);
}

probeReferrals();
