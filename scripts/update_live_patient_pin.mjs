import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPin(pin, salt) {
  return crypto.pbkdf2Sync(pin, salt, 1000, 32, 'sha256').toString('hex');
}

async function updateAryanPin() {
  const pin = '181818';
  const salt = generateSalt();
  const pinHash = hashPin(pin, salt);

  console.log('Fetching patient_1787942723731_ujlgku9 from Supabase...');
  const { data: patient, error: fetchErr } = await supabase
    .from('patients')
    .select('*')
    .eq('id', 'patient_1787942723731_ujlgku9')
    .single();

  if (fetchErr) {
    console.error('Error fetching patient:', fetchErr);
    return;
  }

  const updatedDemographics = {
    ...patient.demographics,
    patientIdentifier: 'JA-THN-836914',
    pinHash,
    pinSalt: salt,
    failedAuthAttempts: 0,
    lockoutUntil: null,
  };

  const { data: updateRes, error: updateErr } = await supabase
    .from('patients')
    .update({
      demographics: updatedDemographics,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 'patient_1787942723731_ujlgku9')
    .select();

  if (updateErr) {
    console.error('Error updating patient:', updateErr);
    return;
  }

  console.log('Successfully updated Aryan Kelkar PIN (181818) in Supabase:', updateRes);
}

updateAryanPin();
