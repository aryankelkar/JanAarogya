import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

async function test() {
  console.log('Testing Supabase Auth SignUp for sanjeevrai@gmail.com...');
  const { data, error } = await client.auth.signUp({
    email: 'sanjeevrai@gmail.com',
    password: 'sanjeevrai@gmail.com',
    options: {
      data: {
        name: 'Dr. Sanjeev Rai',
        role: 'doctor',
        facility_id: 'fac_karjat_sdh'
      }
    }
  });

  console.log('SignUp Result:', { user: data?.user?.id, session: !!data?.session, error });

  if (!error && data?.user) {
    console.log('Testing immediate SignIn for sanjeevrai@gmail.com...');
    const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
      email: 'sanjeevrai@gmail.com',
      password: 'sanjeevrai@gmail.com'
    });
    console.log('SignIn Result:', { user: signInData?.user?.id, session: !!signInData?.session, error: signInErr });
  }
}

test();
