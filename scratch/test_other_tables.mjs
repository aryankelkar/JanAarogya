import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testOtherTables() {
  const tables = ['prescriptions', 'followups', 'care_gaps', 'households'];
  for (const t of tables) {
    const dummy = { id: `dummy_${Date.now()}` };
    const { data, error } = await supabase.from(t).insert(dummy).select();
    console.log(`Table ${t} insert error:`, error?.message);
    if (!error) {
      await supabase.from(t).delete().eq('id', dummy.id);
    }
  }
}

testOtherTables();
