import { createClient } from '@supabase/supabase-js';
import { generateSalt, hashPin, verifyPin } from '../src/core/pinCrypto.ts';
import { normalizePhoneNumber } from '../src/core/phoneUtils.ts';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testFreshPatientFlow() {
  console.log('============================================================');
  console.log('TESTING FRESH CONTROLLED PATIENT CROSS-DEVICE LOGIN FLOW');
  console.log('============================================================\n');

  const testPhone = '9820011999';
  const testPin = '321654';
  const testPatientId = `pat_fresh_${Date.now()}`;
  const testPatientIdentifier = 'JA-RGD-321654';

  const salt = generateSalt();
  const pinHash = hashPin(testPin, salt);

  const payload = {
    id: testPatientId,
    demographics: {
      patientIdentifier: testPatientIdentifier,
      firstName: 'Cross Device',
      lastName: 'Verification Patient',
      age: 35,
      gender: 'male',
      village: 'Karjat',
      district: 'Raigad',
      taluka: 'Karjat',
      contactNumber: `+91${testPhone}`,
      pinHash,
      pinSalt: salt,
      failedAuthAttempts: 0,
      lockoutUntil: null,
    },
    registered_by_asha_id: 'user_asha_01',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Step 1: Upload to Supabase (simulating mobile device online sync)
  console.log('[STEP 1] Syncing fresh patient from Mobile to Supabase...');
  const { data: upsertData, error: upsertErr } = await supabase
    .from('patients')
    .upsert(payload, { onConflict: 'id' })
    .select();

  if (upsertErr) {
    throw new Error(`Failed to upsert to Supabase: ${upsertErr.message}`);
  }
  console.log('  • Upsert successful. Confirmed row:', upsertData[0].id);

  // Step 2: Simulate Web Laptop Login
  console.log('\n[STEP 2] Simulating Laptop Web Login for new patient...');
  const rawPhone = testPhone;
  const rawDigits = rawPhone.replace(/\D/g, '');
  const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

  const { data: queryRows, error: queryErr } = await supabase
    .from('patients')
    .select('*')
    .or(`demographics->>contactNumber.eq.${tenDigits},demographics->>contactNumber.eq.+91${tenDigits},demographics->>contactNumber.like.%${tenDigits}`);

  if (queryErr || !queryRows || queryRows.length === 0) {
    throw new Error(`Web lookup failed: ${queryErr?.message || 'No rows returned'}`);
  }

  const fetched = queryRows[0];
  console.log('  • Remote patient retrieved on Laptop:');
  console.log(`    - ID: ${fetched.id}`);
  console.log(`    - Name: ${fetched.demographics.firstName} ${fetched.demographics.lastName}`);
  console.log(`    - Has Salt: ${!!fetched.demographics.pinSalt}`);
  console.log(`    - Has PIN Hash: ${!!fetched.demographics.pinHash}`);

  // Step 3: PIN Verification
  const pinValid = verifyPin(testPin, fetched.demographics.pinSalt, fetched.demographics.pinHash);
  console.log(`\n[STEP 3] PIN Verification on Laptop: ${pinValid ? '✅ PASS' : '❌ FAIL'}`);

  if (!pinValid) {
    throw new Error('PIN verification failed');
  }

  // Cleanup
  console.log('\n--- CLEANING UP FRESH TEST RECORD ---');
  await supabase.from('patients').delete().eq('id', testPatientId);
  console.log('Cleanup complete.\n');

  console.log('============================================================');
  console.log('🎉 ALL FRESH PATIENT CROSS-DEVICE TESTS PASSED 100%');
  console.log('============================================================');
}

testFreshPatientFlow().catch((err) => {
  console.error('\n❌ TEST FAILED:', err);
  process.exit(1);
});
