import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function hashPin(pin, salt) {
  return crypto.pbkdf2Sync(pin, salt, 1000, 32, 'sha256').toString('hex');
}

function verifyPin(pin, salt, expectedHash) {
  return hashPin(pin, salt) === expectedHash;
}

async function testAryanWebLogin() {
  const phone = '8369144798';
  const pin = '181818';

  console.log(`[TEST] Simulating Web Login on Laptop for ${phone} with PIN ${pin}...`);

  const rawDigits = phone.replace(/\D/g, '');
  const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

  const { data, error } = await supabase
    .from('patients')
    .select('*')
    .or(`demographics->>contactNumber.eq.${tenDigits},demographics->>contactNumber.eq.+91${tenDigits},demographics->>contactNumber.like.%${tenDigits}`);

  if (error || !data || data.length === 0) {
    console.error('FAILED: Patient not found in Supabase:', error);
    return;
  }

  const patientRow = data[0];
  console.log('Found Patient in Supabase:', {
    id: patientRow.id,
    name: `${patientRow.demographics.firstName} ${patientRow.demographics.lastName}`,
    contact: patientRow.demographics.contactNumber,
    has_pin_hash: !!patientRow.demographics.pinHash,
  });

  const pinHash = patientRow.demographics.pinHash;
  const pinSalt = patientRow.demographics.pinSalt;

  if (!pinHash || !pinSalt) {
    console.error('FAILED: PIN not configured on Supabase');
    return;
  }

  const isValid = verifyPin(pin, pinSalt, pinHash);
  console.log('PIN Verification Result:', isValid ? '✅ VALID (MATCHED)' : '❌ INVALID');

  if (isValid) {
    console.log('🎉 SUCCESS: Web Login on Laptop is 100% working for Aryan Kelkar!');
  } else {
    console.error('FAILED: PIN did not match hash');
  }
}

testAryanWebLogin();
