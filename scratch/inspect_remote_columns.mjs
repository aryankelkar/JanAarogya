import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function inspectSchema() {
  console.log('Inspecting Supabase columns & sample data...');
  const tables = ['users', 'patients', 'encounters', 'vitals', 'symptoms', 'referrals', 'prescriptions', 'followups', 'care_gaps'];
  
  for (const t of tables) {
    const { data, error } = await supabase.from(t).select('*').limit(2);
    if (error) {
      console.log(`Table ${t} error: ${error.message}`);
    } else {
      console.log(`\nTable ${t} (${data.length} sample rows):`);
      if (data.length > 0) {
        console.log('  Keys:', Object.keys(data[0]));
        console.log('  Sample 0:', JSON.stringify(data[0]));
      } else {
        console.log('  Empty table');
      }
    }
  }
}

inspectSchema();
