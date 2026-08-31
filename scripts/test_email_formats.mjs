import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testEmailFormats() {
  const formats = [
    'asha.9876543210@janaarogya.gov.in',
    'asha9876543210@janaarogya.in',
    'asha9876543210@janaarogya.org',
    'meena.patil@janaarogya.org',
  ];

  for (const email of formats) {
    console.log(`Testing format: ${email}...`);
    const { data, error } = await supabase.auth.signUp({
      email,
      password: 'Password@123',
    });
    if (error) {
      console.log(`  ❌ ${error.message}`);
    } else {
      console.log(`  ✅ Success! User ID: ${data.user?.id}`);
    }
  }
}

testEmailFormats();
