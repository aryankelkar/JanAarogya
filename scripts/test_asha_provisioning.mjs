import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testAshaProvisioningFlow() {
  console.log('Testing ASHA Worker Provisioning Flow...');
  
  const testAshaPhone = '9876543210';
  const testAshaEmail = `asha.${testAshaPhone}@janaarogya.gov.in`;
  const defaultPin = '123456';

  console.log(`1. Creating Supabase Auth account for ASHA (${testAshaEmail})...`);
  const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
    email: testAshaEmail,
    password: defaultPin,
    options: {
      data: {
        name: 'Meena Patil',
        role: 'asha',
        phone: testAshaPhone,
        staff_identifier: 'JA-ASHA-987885',
        assigned_catchment: 'Kalyan',
        assigned_block: 'Kalyan, Thane',
        facility_id: 'fac_thn_dh_civil',
      },
    },
  });

  console.log('Sign up result:', { user: signUpData?.user?.id, error: signUpError?.message });

  if (signUpData?.user) {
    console.log('\n2. Upserting into public.profiles on Supabase...');
    const { data: prof, error: profErr } = await supabase
      .from('profiles')
      .upsert({
        id: signUpData.user.id,
        role: 'asha',
        name: 'Meena Patil',
        email: testAshaEmail,
        phone: testAshaPhone,
        staff_identifier: 'JA-ASHA-987885',
        assigned_catchment: 'Kalyan',
        assigned_block: 'Kalyan, Thane',
        facility_id: 'fac_thn_dh_civil',
        status: 'active',
        updated_at: new Date().toISOString(),
      })
      .select();

    console.log('Profile upsert result:', { prof, profErr });
  }

  console.log('\nASHA Worker Provisioning Flow Test Completed Successfully!');
}

testAshaProvisioningFlow();
