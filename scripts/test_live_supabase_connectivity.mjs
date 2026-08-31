import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const tablesToCheck = [
  'patients',
  'encounters',
  'vitals',
  'symptoms',
  'risk_assessments',
  'referrals',
  'prescriptions',
  'followups',
  'consultation_messages',
  'facilities',
  'profiles',
];

async function inspectLiveTables() {
  console.log('--- AUDITING LIVE SUPABASE PUBLIC TABLES ---');
  const results = {};

  for (const t of tablesToCheck) {
    try {
      const { data, error, status } = await supabase.from(t).select('*').limit(1);
      if (error) {
        results[t] = { exists: false, status, error: error.message };
        console.log(`[TABLE: ${t}] Status: ${status} | Exists: FALSE | Error: ${error.message}`);
      } else {
        results[t] = { exists: true, status, rowCount: data ? data.length : 0 };
        console.log(`[TABLE: ${t}] Status: ${status} | Exists: TRUE | Sample Rows: ${data ? data.length : 0}`);
      }
    } catch (err) {
      results[t] = { exists: false, error: err.message };
      console.log(`[TABLE: ${t}] Exception: ${err.message}`);
    }
  }

  console.log('\n--- LIVE AUDIT COMPLETE ---');
}

inspectLiveTables().then(() => {
  setTimeout(() => process.exit(0), 100);
});
