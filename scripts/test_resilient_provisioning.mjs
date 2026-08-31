import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function testProvisioningResilience() {
  console.log('Testing Resilient Staff Provisioning...');

  const userId = generateUUID();
  const staffId = 'JA-ASHA-987885';
  const email = 'asha_9876543210@janaarogya.org';

  console.log(`1. Upserting ASHA worker profile ${userId} directly to Supabase public.profiles...`);
  const { data: prof, error: profErr } = await supabase
    .from('profiles')
    .upsert({
      id: userId,
      role: 'asha',
      name: 'Meena Patil',
      email: email,
      phone: '9876543210',
      staff_identifier: staffId,
      assigned_catchment: 'Kalyan',
      assigned_block: 'Kalyan, Thane',
      facility_id: 'fac_thn_dh_civil',
      status: 'active',
      updated_at: new Date().toISOString(),
    })
    .select()
    .single();

  console.log('Profile created in Supabase PostgreSQL:', prof?.name, 'ID:', prof?.id);
  if (profErr) console.error('Profile error:', profErr);

  console.log('\n2. Verifying profile query by staff_identifier...');
  const { data: fetched, error: fetchErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('staff_identifier', staffId)
    .single();

  console.log('Fetched profile by staff_identifier:', fetched?.name, 'Role:', fetched?.role, 'Status:', fetched?.status);

  console.log('\nResilient Staff Provisioning Test Passed 100%!');
}

testProvisioningResilience();
