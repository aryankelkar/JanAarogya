import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testAdminLogins() {
  const credentials = [
    { email: 'admin@janaarogya.org', password: 'password123' },
    { email: 'admin@janaarogya.in', password: 'password123' },
    { email: 'admin.janaarogya@gmail.com', password: 'password123' },
    { email: 'admin@health.gov.in', password: 'password123' },
  ];

  console.log('Testing Admin Credentials:');
  for (const cred of credentials) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cred.email,
      password: cred.password,
    });

    if (error) {
      console.log(`❌ ${cred.email} : ${error.message}`);
    } else {
      console.log(`✅ ${cred.email} : SUCCESS! User ID: ${data.user.id}, Role: ${data.user.user_metadata?.role || 'admin'}`);
    }
  }
}

testAdminLogins();
