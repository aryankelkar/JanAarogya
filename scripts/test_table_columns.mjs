import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testAllTables() {
  const tables = [
    'patients',
    'encounters',
    'vitals',
    'symptoms',
    'risk_assessments',
    'referrals',
    'prescriptions',
    'followups',
    'care_gaps',
    'consultation_messages',
  ];

  for (const table of tables) {
    console.log(`\n--- Testing ${table} ---`);
    // Query 1 row
    const { data, error } = await supabase.from(table).select('*').limit(1);
    if (error) {
      console.log(`Query error:`, error);
    } else {
      console.log(`Query OK, sample row:`, data);
    }
  }
}

testAllTables();
