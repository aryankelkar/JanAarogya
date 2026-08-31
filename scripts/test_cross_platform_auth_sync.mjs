/**
 * Comprehensive Cross-Platform Authentication & Sync Verification Test.
 * Tests Mobile (offline-first SQLite) -> Cloud (Supabase) -> Web/Laptop (remote lookup & caching).
 */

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

function verifyPin(pin, salt, expectedHash) {
  const computed = hashPin(pin, salt);
  return computed === expectedHash;
}

function mapRemoteRowToPatient(remote) {
  let demographics;
  if (typeof remote.demographics === 'string') {
    try { demographics = JSON.parse(remote.demographics); } catch { demographics = {}; }
  } else if (remote.demographics && typeof remote.demographics === 'object') {
    demographics = remote.demographics;
  } else {
    demographics = {};
  }

  const dAny = demographics;
  const pinHash = dAny.pinHash || remote.pin_hash || undefined;
  const pinSalt = dAny.pinSalt || remote.pin_salt || undefined;
  const patientIdentifier = dAny.patientIdentifier || remote.patient_identifier || undefined;

  return {
    id: remote.id,
    patientIdentifier,
    demographics,
    firstName: demographics.firstName || '',
    lastName: demographics.lastName || '',
    age: demographics.age || 0,
    gender: demographics.gender || 'other',
    village: demographics.village || '',
    contactNumber: demographics.contactNumber || undefined,
    pinHash,
    pinSalt,
    registeredByAshaId: remote.registered_by_asha_id,
    createdAt: remote.created_at,
    updatedAt: remote.updated_at,
  };
}

class SimulatedDeviceClient {
  constructor(name) {
    this.name = name;
    this.sqlite = new Map();
    this.localStorage = new Map();
  }

  saveLocalPatient(patient) {
    this.sqlite.set(patient.id, patient);
  }

  getLocalByContact(phone) {
    const rawDigits = phone.replace(/\D/g, '');
    const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;
    const matches = [];

    for (const p of this.sqlite.values()) {
      const contact = p.demographics?.contactNumber || p.contactNumber || '';
      if (contact.includes(tenDigits) || contact === phone) {
        matches.push(p);
      }
    }
    return matches;
  }

  getLocalByIdentifier(identifier) {
    for (const p of this.sqlite.values()) {
      if (p.patientIdentifier === identifier || p.demographics?.patientIdentifier === identifier) {
        return p;
      }
    }
    return null;
  }

  async loginWithPhoneAndPin(phone, pin) {
    // Step 1: Query local SQLite
    let candidates = this.getLocalByContact(phone);

    // Step 2: Fallback to remote Supabase lookup if 0 local candidates
    if (candidates.length === 0) {
      const rawDigits = phone.replace(/\D/g, '');
      const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

      const { data, error } = await supabase
        .from('patients')
        .select('*')
        .or(`demographics->>contactNumber.eq.${tenDigits},demographics->>contactNumber.eq.+91${tenDigits},demographics->>contactNumber.like.%${tenDigits}`);

      if (!error && data && data.length > 0) {
        const remotePatients = data.map(mapRemoteRowToPatient);
        // Cache in local SQLite
        for (const rp of remotePatients) {
          this.saveLocalPatient(rp);
        }
        candidates = remotePatients;
      }
    }

    if (candidates.length === 0) {
      return { success: false, error: 'This mobile number is not registered with Jan-Aarogya. Contact your ASHA worker to register or link your account.' };
    }

    // Step 3: Verify PIN
    const validMatches = [];
    for (const p of candidates) {
      const pHash = p.pinHash || p.demographics?.pinHash;
      const pSalt = p.pinSalt || p.demographics?.pinSalt;
      if (pHash && pSalt) {
        const isValid = verifyPin(pin, pSalt, pHash);
        if (isValid) validMatches.push(p);
      }
    }

    if (validMatches.length === 0) {
      return { success: false, error: 'Patient ID/mobile number or PIN is incorrect.' };
    }

    const patient = validMatches[0];
    const session = {
      user: {
        id: patient.id,
        role: 'patient',
        name: `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim(),
        phone: patient.demographics.contactNumber,
      },
      token: `ja_token_${patient.id}`,
    };
    this.localStorage.set('session', session);

    return { success: true, session };
  }

  async loginWithPatientIdAndPin(identifier, pin) {
    let patient = this.getLocalByIdentifier(identifier);

    if (!patient) {
      const { data, error } = await supabase
        .from('patients')
        .select('*')
        .eq('demographics->>patientIdentifier', identifier)
        .maybeSingle();

      if (!error && data) {
        const remotePatient = mapRemoteRowToPatient(data);
        this.saveLocalPatient(remotePatient);
        patient = remotePatient;
      }
    }

    if (!patient) {
      return { success: false, error: 'This Patient ID was not found. Please verify the ID or contact your ASHA worker.' };
    }

    const pHash = patient.pinHash || patient.demographics?.pinHash;
    const pSalt = patient.pinSalt || patient.demographics?.pinSalt;

    if (!pHash || !pSalt || !verifyPin(pin, pSalt, pHash)) {
      return { success: false, error: 'Patient ID/mobile number or PIN is incorrect.' };
    }

    const session = {
      user: {
        id: patient.id,
        role: 'patient',
        name: `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim(),
        phone: patient.demographics.contactNumber,
      },
      token: `ja_token_${patient.id}`,
    };
    this.localStorage.set('session', session);

    return { success: true, session };
  }
}

async function runCrossPlatformAuthVerification() {
  console.log('============================================================');
  console.log('JAN-AAROGYA CROSS-PLATFORM AUTHENTICATION & SYNC VERIFICATION');
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('============================================================\n');

  const mobileClient = new SimulatedDeviceClient('Mobile Phone (Expo Native)');
  const webClient = new SimulatedDeviceClient('Laptop Browser (Expo Web)');

  const testPhone = '9988776655';
  const testPin = '741258';
  const testPatientId = `pat_xplat_${Date.now()}`;
  const testPatientIdentifier = 'JA-RGD-741258';

  const salt = generateSalt();
  const pinHash = hashPin(testPin, salt);

  const newPatientData = {
    id: testPatientId,
    patientIdentifier: testPatientIdentifier,
    pinHash,
    pinSalt: salt,
    demographics: {
      patientIdentifier: testPatientIdentifier,
      firstName: 'Kavita',
      lastName: 'Shinde',
      age: 29,
      gender: 'female',
      village: 'Kashele',
      district: 'Raigad',
      taluka: 'Karjat',
      contactNumber: `+91${testPhone}`,
      pinHash,
      pinSalt: salt,
      failedAuthAttempts: 0,
      lockoutUntil: null,
    },
    registeredByAshaId: 'user_asha_sunita',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // ==========================================================
  // TEST 1: Mobile Offline Registration & Offline Login
  // ==========================================================
  console.log('[TEST 1] Patient registered on Mobile Phone (Offline SQLite)...');
  mobileClient.saveLocalPatient(newPatientData);

  console.log('  • Attempting Mobile Phone login with registered phone + PIN while offline...');
  const mobileLoginRes = await mobileClient.loginWithPhoneAndPin(testPhone, testPin);
  console.log('  • Mobile Login Result:', { success: mobileLoginRes.success, user: mobileLoginRes.session?.user });

  if (mobileLoginRes.success && mobileLoginRes.session?.user.name === 'Kavita Shinde') {
    console.log('  ✅ [PASS] Mobile offline login succeeded from local SQLite');
  } else {
    throw new Error(`Mobile offline login failed: ${JSON.stringify(mobileLoginRes)}`);
  }

  // ==========================================================
  // TEST 2: Laptop Browser Before Cloud Sync (Expected Unregistered)
  // ==========================================================
  console.log('\n[TEST 2] Laptop/Web Browser tries logging in BEFORE cloud sync...');
  const laptopBeforeSyncRes = await webClient.loginWithPhoneAndPin(testPhone, testPin);
  console.log('  • Laptop Login Before Sync Result:', laptopBeforeSyncRes);

  if (!laptopBeforeSyncRes.success && laptopBeforeSyncRes.error?.includes('not registered')) {
    console.log('  ✅ [PASS] Laptop accurately reports not registered before remote upload');
  } else {
    throw new Error(`Expected not registered before sync, got: ${JSON.stringify(laptopBeforeSyncRes)}`);
  }

  // ==========================================================
  // TEST 3: Cloud Synchronization to Supabase
  // ==========================================================
  console.log('\n[TEST 3] Mobile comes online and syncs patient to Supabase...');
  const remotePayload = {
    id: testPatientId,
    demographics: newPatientData.demographics,
    registered_by_asha_id: newPatientData.registeredByAshaId,
    created_at: newPatientData.createdAt,
    updated_at: newPatientData.updatedAt,
  };

  const { data: upsertData, error: upsertErr } = await supabase
    .from('patients')
    .upsert(remotePayload, { onConflict: 'id' })
    .select();

  if (upsertErr) {
    throw new Error(`Supabase upload failed: ${upsertErr.message}`);
  }
  console.log('  • Uploaded patient to Supabase public.patients!');

  // Confirm remote row in Supabase
  const { data: remotePatientRow } = await supabase
    .from('patients')
    .select('*')
    .eq('id', testPatientId)
    .single();

  console.log('  • Remote Supabase Row Verified:', {
    id: remotePatientRow.id,
    demographics: remotePatientRow.demographics,
    has_pin_hash: !!remotePatientRow.demographics.pinHash,
  });

  if (remotePatientRow?.demographics?.contactNumber === `+91${testPhone}` && remotePatientRow.demographics.pinHash) {
    console.log('  ✅ [PASS] Confirmed complete patient profile and credentials in Supabase');
  } else {
    throw new Error('Supabase row missing credentials');
  }

  // ==========================================================
  // TEST 4: Laptop / Web Browser Login AFTER Sync
  // ==========================================================
  console.log('\n[TEST 4] Laptop/Web Browser logs in with SAME phone + SAME PIN...');
  const laptopAfterSyncRes = await webClient.loginWithPhoneAndPin(testPhone, testPin);
  console.log('  • Laptop Login After Sync Result:', {
    success: laptopAfterSyncRes.success,
    user: laptopAfterSyncRes.session?.user,
  });

  if (laptopAfterSyncRes.success && laptopAfterSyncRes.session?.user.name === 'Kavita Shinde') {
    console.log('  ✅ [PASS] Laptop Web Login SUCCEEDED with same phone + PIN via authoritative Supabase lookup!');
  } else {
    throw new Error(`Laptop login failed after sync: ${JSON.stringify(laptopAfterSyncRes)}`);
  }

  // ==========================================================
  // TEST 5: Laptop Patient ID Login
  // ==========================================================
  console.log('\n[TEST 5] Laptop logs in using Patient ID (JA-RGD-741258) + PIN...');
  const laptopIdLoginRes = await webClient.loginWithPatientIdAndPin(testPatientIdentifier, testPin);
  console.log('  • Laptop Patient ID Login Result:', { success: laptopIdLoginRes.success, user: laptopIdLoginRes.session?.user });

  if (laptopIdLoginRes.success && laptopIdLoginRes.session?.user.id === testPatientId) {
    console.log('  ✅ [PASS] Laptop Patient ID Login SUCCEEDED!');
  } else {
    throw new Error(`Laptop Patient ID login failed: ${JSON.stringify(laptopIdLoginRes)}`);
  }

  // ==========================================================
  // TEST 6: Wrong PIN Security Invariant
  // ==========================================================
  console.log('\n[TEST 6] Testing Security Invariant: Wrong PIN must be rejected...');
  const wrongPinRes = await webClient.loginWithPhoneAndPin(testPhone, '000000');
  console.log('  • Wrong PIN Result:', wrongPinRes);

  if (!wrongPinRes.success && wrongPinRes.error?.includes('incorrect')) {
    console.log('  ✅ [PASS] Wrong PIN securely rejected');
  } else {
    throw new Error(`Wrong PIN was not rejected: ${JSON.stringify(wrongPinRes)}`);
  }

  // ==========================================================
  // TEST 7: Cleanup
  // ==========================================================
  console.log('\n--- CLEANING UP TEST RECORDS ---');
  await supabase.from('patients').delete().eq('id', testPatientId);
  console.log('Cleanup completed.');

  console.log('\n============================================================');
  console.log('ALL CROSS-PLATFORM AUTHENTICATION & SYNC TESTS PASSED (100%)');
  console.log('============================================================');
}

runCrossPlatformAuthVerification().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
