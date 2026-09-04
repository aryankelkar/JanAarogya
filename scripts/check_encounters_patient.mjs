import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';
const supabase = createClient(supabaseUrl, supabaseKey);

const patientId = 'patient_1788277211215_i9njyej';

async function checkEncounters() {
  const { data: encounters, error: encErr } = await supabase.from('encounters').select('*').eq('patient_id', patientId);
  console.log('Encounters for patient:', encounters, encErr);

  const { data: enc1 } = await supabase.from('encounters').select('*').eq('id', 'enc_1788280673670_12wzm');
  console.log('enc_1788280673670_12wzm:', enc1);

  const { data: enc2 } = await supabase.from('encounters').select('*').eq('id', 'enc_1788381657891_t39ez');
  console.log('enc_1788381657891_t39ez:', enc2);
}

checkEncounters().catch(console.error);
