import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const TABLES = [
  'facilities',
  'profiles',
  'households',
  'patients',
  'account_patients',
  'encounters',
  'vitals',
  'symptoms',
  'risk_assessments',
  'prescriptions',
  'referrals',
  'referral_status_history',
  'followups',
  'care_gaps',
  'audit_events',
  'notifications_reminders',
  'sync_queue',
  'sync_logs',
];

async function runAudit() {
  console.log('=== AUDITING SUPABASE PUBLIC TABLES ===');
  const results = {};

  for (const table of TABLES) {
    try {
      const { data, count, error } = await supabase
        .from(table)
        .select('*', { count: 'exact' });

      if (error) {
        results[table] = { status: 'ERROR', error: error.message, code: error.code };
      } else {
        results[table] = {
          status: 'OK',
          rowCount: count ?? data?.length ?? 0,
          sample: data?.slice(0, 3),
        };
      }
    } catch (e) {
      results[table] = { status: 'EXCEPTION', error: String(e) };
    }
  }

  console.log(JSON.stringify(results, null, 2));
}

runAudit();
