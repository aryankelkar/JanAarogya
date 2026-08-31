import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

async function check() {
  console.log('Checking Supabase users for anand@gmail.com...');
  const { data: users, error } = await client.from('users').select('*').eq('email', 'anand@gmail.com');
  console.log('public.users match:', users, error);

  // Test sign in with PIN vs Password@123
  console.log('Testing signInWithPassword with Password@123...');
  const res1 = await client.auth.signInWithPassword({
    email: 'anand@gmail.com',
    password: 'Password@123'
  });
  console.log('Result with Password@123:', { user: res1.data?.user?.id, error: res1.error?.message });
}

check();
