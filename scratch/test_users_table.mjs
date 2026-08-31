import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testUsers() {
  console.log('Testing users table in Supabase...');
  
  // Check if we can read or insert into users
  const { data: selectData, error: selectErr } = await supabase.from('users').select('*').limit(1);
  console.log('Select users:', selectData, selectErr?.message);

  // Try inserting a test profile/user
  const testUser = {
    id: 'usr_test_asha_01',
    email: 'asha.kopri@janaarogya.gov.in',
    role: 'asha',
    name: 'Sunita Shinde (ASHA)',
    phone: '9876543210',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const { data: insertData, error: insertErr } = await supabase.from('users').upsert(testUser).select();
  console.log('Insert/upsert user result:', insertData, insertErr?.message);
}

testUsers();
