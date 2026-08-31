import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function inspectSupabaseTables() {
  const candidateTables = [
    'profiles',
    'patients',
    'account_patients',
    'facilities',
    'encounters',
    'vitals',
    'symptoms',
    'risk_assessments',
    'referrals',
    'referral_status_history',
    'prescriptions',
    'followups',
    'care_gaps',
    'consultation_messages',
    'audit_events',
    'notifications_reminders',
  ];

  console.log('Inspecting Supabase Tables:');
  for (const table of candidateTables) {
    const { error, count } = await supabase.from(table).select('*', { count: 'exact', head: true });
    if (error) {
      console.log(`❌ ${table}: ${error.code} - ${error.message}`);
    } else {
      console.log(`✅ ${table}: table exists (count: ${count})`);
    }
  }
}

inspectSupabaseTables();
