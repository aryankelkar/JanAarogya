import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function check() {
  try {
    const { data: profiles, error } = await supabase.from('profiles').select('*');
    console.log('--- PROFILES TABLE ---');
    console.log(JSON.stringify(profiles, null, 2));
    if (error) console.error('Error fetching profiles:', error);
  } catch (err) {
    console.error(err);
  }
}

check();
