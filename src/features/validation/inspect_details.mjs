import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function inspectRowDetails() {
  console.log('=== INSPECTING ROW DETAILS ===');

  const { data: users } = await supabase.from('users').select('*');
  console.log('USERS:', JSON.stringify(users, null, 2));

  const { data: patients } = await supabase.from('patients').select('*');
  console.log('PATIENTS:', JSON.stringify(patients, null, 2));

  const { data: encounters } = await supabase.from('encounters').select('*');
  console.log('ENCOUNTERS:', JSON.stringify(encounters, null, 2));

  const { data: prescriptions } = await supabase.from('prescriptions').select('*');
  console.log('PRESCRIPTIONS:', JSON.stringify(prescriptions, null, 2));

  const { data: referrals } = await supabase.from('referrals').select('*');
  console.log('REFERRALS:', JSON.stringify(referrals, null, 2));
}

inspectRowDetails();
