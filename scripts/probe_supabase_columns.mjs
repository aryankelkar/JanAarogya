import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function probeColumns() {
  const candidateCols = [
    'id',
    'demographics',
    'registered_by_asha_id',
    'household_id',
    'created_at',
    'updated_at',
    'pin_hash',
    'pin_salt',
    'failed_auth_attempts',
    'lockout_until',
    'patient_identifier',
    'first_name',
    'last_name',
    'age',
    'gender',
    'village',
    'contact_number',
    'abha_id',
    'primary_facility_id',
    'assigned_asha_id',
    'version',
    'is_deleted'
  ];

  console.log('Probing Supabase columns for patients table...');
  const workingCols = [];

  for (const col of candidateCols) {
    const { error } = await supabase.from('patients').select(col).limit(1);
    if (!error) {
      workingCols.push(col);
    } else {
      console.log(`  ❌ Column '${col}' does not exist: ${error.message}`);
    }
  }

  console.log('\nVerified columns on public.patients:', workingCols);
}

probeColumns();
