import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testEdgeFunctionCall() {
  console.log('1. Signing in as admin...');
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: 'admin@janaarogya.in',
    password: 'password123',
  });

  if (authError || !authData.session) {
    console.error('Sign in failed:', authError);
    return;
  }

  console.log('Sign in successful. User ID:', authData.user.id);
  console.log('JWT Token:', authData.session.access_token.slice(0, 20) + '...');

  // Check if admin user has profile in public.profiles
  console.log('\n2. Checking admin profile in public.profiles...');
  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', authData.user.id);

  console.log('Admin profile check:', { profile, profileErr });

  console.log('\n3. Invoking create-staff-account Edge Function...');
  const { data, error } = await supabase.functions.invoke('create-staff-account', {
    body: {
      name: 'Meena Patil',
      email: 'asha.meena.patil@janaarogya.gov.in',
      phone: '9876543210',
      role: 'asha',
      staffIdentifier: 'JA-ASHA-987885',
      assignedCatchment: 'Kalyan',
      assignedBlock: 'Kalyan, Thane',
      temporaryPassword: 'Password@123',
    },
  });

  console.log('Edge Function Response data:', data);
  console.log('Edge Function Response error:', error);
  if (error && error.context) {
    try {
      const errBody = await error.context.text();
      console.log('Edge Function Response body text:', errBody);
    } catch (e) {
      console.log('Could not read error body:', e);
    }
  }
}

testEdgeFunctionCall();
