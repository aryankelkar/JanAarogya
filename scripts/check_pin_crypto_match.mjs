import { generateSalt, hashPin, verifyPin } from '../src/core/pinCrypto.ts';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function checkHash() {
  const pin = '181818';
  const salt = generateSalt();
  const properAppHash = hashPin(pin, salt);

  console.log('Proper App Hash using pinCrypto.ts:', properAppHash);
  console.log('Verify against properAppHash:', verifyPin(pin, salt, properAppHash));

  // Let's check what is in Supabase for Aryan
  const { data } = await supabase.from('patients').select('*').eq('id', 'patient_1787942723731_ujlgku9').single();
  console.log('Supabase Aryan Demographics:', data.demographics);
  console.log('Does PIN 181818 match current Supabase hash using pinCrypto.ts verifyPin?');
  const matches = verifyPin(pin, data.demographics.pinSalt, data.demographics.pinHash);
  console.log('Matches:', matches);
}

checkHash();
