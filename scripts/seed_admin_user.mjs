import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testEmails() {
  const candidates = [
    'admin@janaarogya.in',
    'admin@janaarogya.org',
    'admin.janaarogya@gmail.com',
    'admin@health.gov.in',
  ];

  for (const email of candidates) {
    console.log(`\nTesting: ${email}`);
    const { data, error } = await supabase.auth.signUp({
      email,
      password: 'password123',
      options: {
        data: {
          name: 'District Health Administrator',
          role: 'admin',
        },
      },
    });

    if (error) {
      console.log(`Failed for ${email}: ${error.message}`);
    } else {
      console.log(`SUCCESS for ${email}! User ID: ${data.user?.id}, Confirmed: ${data.user?.confirmed_at || 'Auto-confirm pending'}`);
    }
  }
}

testEmails();
