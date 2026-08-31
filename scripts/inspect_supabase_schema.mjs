import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function inspectTableDetails() {
  const tables = [
    'profiles',
    'patients',
    'facilities',
    'encounters',
    'vitals',
    'symptoms',
    'risk_assessments',
    'referrals',
    'prescriptions',
    'followups',
    'care_gaps',
    'consultation_messages',
    'account_patients',
    'referral_status_history',
    'audit_events',
    'notifications_reminders',
  ];

  for (const table of tables) {
    const { data, error } = await supabase.from(table).select('*').limit(1);
    if (error) {
      console.log(`❌ ${table}: ${error.code} - ${error.message}`);
    } else {
      console.log(`✅ ${table}: columns ->`, data && data.length > 0 ? Object.keys(data[0]) : '(empty table - querying rpc or columns)');
    }
  }
}

inspectTableDetails();
