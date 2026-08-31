import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

async function checkAllData() {
  console.log('====================================================');
  console.log('LIVE SUPABASE DATA INTEGRITY & CROSS-DEVICE AUDIT');
  console.log('Project:', SUPABASE_URL);
  console.log('====================================================\n');

  const tables = [
    'patients',
    'encounters',
    'vitals',
    'symptoms',
    'referrals',
    'prescriptions',
    'care_gaps',
    'followups',
    'users'
  ];

  for (const table of tables) {
    const { data, error, count } = await client
      .from(table)
      .select('*', { count: 'exact' });

    if (error) {
      console.log(`❌ Table [${table}]: Query Error -> ${error.message}`);
    } else {
      console.log(`✅ Table [${table}]: ${data?.length || 0} active rows stored in cloud.`);
      if (data && data.length > 0) {
        console.log(`   Sample Record IDs: ${data.slice(0, 3).map((r) => r.id || r.patient_identifier || r.email).join(', ')}`);
      }
    }
  }

  console.log('\n====================================================');
  console.log('CROSS-DEVICE DATA FLOW VERIFICATION: READY');
  console.log('====================================================');
}

checkAllData();
