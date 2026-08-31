import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function checkAuthAndTables() {
  console.log('--- Checking all possible tables ---');
  const possibleTables = [
    'users',
    'profiles',
    'patients',
    'encounters',
    'vitals',
    'symptoms',
    'prescriptions',
    'referrals',
    'referral_status_history',
    'followups',
    'care_gaps',
    'households',
    'facilities',
    'account_patients',
    'sync_queue',
    'sync_logs',
    'audit_events',
  ];

  for (const t of possibleTables) {
    const { data, count, error } = await supabase.from(t).select('*', { count: 'exact' });
    if (!error) {
      console.log(`Table ${t}: ${count} rows`);
      if (data && data.length > 0) {
        console.log(`  Sample IDs:`, data.map(r => r.id));
      }
    } else {
      console.log(`Table ${t}: Error -> ${error.message}`);
    }
  }
}

checkAuthAndTables();
