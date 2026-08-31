import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testAuth() {
  console.log('Testing Supabase Auth...');
  
  // Test accounts
  const testAccounts = [
    { email: 'asha.kopri@janaarogya.gov.in', password: 'Password@123', role: 'asha' },
    { email: 'doctor.karjat@janaarogya.gov.in', password: 'Password@123', role: 'doctor' },
    { email: 'admin@janaarogya.gov.in', password: 'Password@123', role: 'admin' },
    { email: 'patient.sunita@janaarogya.gov.in', password: 'Password@123', role: 'patient' },
  ];

  for (const acc of testAccounts) {
    console.log(`\n--- Testing ${acc.role}: ${acc.email} ---`);
    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
      email: acc.email,
      password: acc.password,
    });

    if (signInErr) {
      console.log(`Sign-in failed: ${signInErr.message} (code: ${signInErr.code || signInErr.status})`);
      
      // Try sign-up if user does not exist
      if (signInErr.message.includes('Invalid login credentials') || signInErr.message.includes('Email not confirmed')) {
        console.log(`Attempting signUp for ${acc.email}...`);
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: acc.email,
          password: acc.password,
          options: {
            data: {
              name: acc.role === 'asha' ? 'Sunita Shinde (ASHA)' : acc.role === 'doctor' ? 'Dr. Ananya Deshmukh' : acc.role === 'admin' ? 'District Administrator' : 'Sunita Patil',
              role: acc.role,
            }
          }
        });
        if (signUpErr) {
          console.log(`Sign-up error: ${signUpErr.message}`);
        } else {
          console.log(`Sign-up result: user ID=${signUpData.user?.id}, confirmed=${signUpData.user?.confirmed_at || 'unconfirmed'}`);
        }
      }
    } else {
      console.log(`Sign-in SUCCESS: user ID=${signInData.user?.id}, email=${signInData.user?.email}`);
    }
  }
}

testAuth();
