import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function listAllPatients() {
  console.log('Fetching all patients from Supabase...');
  const { data, error } = await supabase.from('patients').select('*');
  if (error) {
    console.error('Error fetching patients:', error);
    return;
  }
  console.log(`Found ${data.length} patients in Supabase:`);
  for (const p of data) {
    console.log(JSON.stringify(p, null, 2));
  }
}

listAllPatients();
