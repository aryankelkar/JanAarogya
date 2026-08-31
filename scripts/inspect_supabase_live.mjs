import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

console.log('--- SUPABASE DIAGNOSTIC INSPECTION ---');
console.log('Supabase URL:', SUPABASE_URL);
console.log('Supabase Key configured:', !!SUPABASE_ANON_KEY, '(Length:', SUPABASE_ANON_KEY?.length, ')');

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function inspectSupabase() {
  try {
    // 1. Check patients table
    const { data: patients, error: patErr } = await supabase
      .from('patients')
      .select('*')
      .limit(5);

    if (patErr) {
      console.error('Error querying public.patients:', patErr);
    } else {
      console.log('Successfully queried public.patients!');
      console.log('Found', patients.length, 'sample patients in Supabase:');
      for (const p of patients) {
        console.log({
          id: p.id,
          patient_identifier: p.patient_identifier,
          first_name: p.first_name,
          last_name: p.last_name,
          contact_number: p.contact_number,
          has_demographics: !!p.demographics,
          demographics: p.demographics,
          has_pin_hash: !!p.pin_hash,
          has_pin_salt: !!p.pin_salt,
          created_at: p.created_at,
        });
      }
    }

    // 2. Test inserting a patient with full columns
    const testId = `diag_test_${Date.now()}`;
    const { data: insData, error: insErr } = await supabase
      .from('patients')
      .upsert({
        id: testId,
        patient_identifier: 'JA-TST-999999',
        first_name: 'Test',
        last_name: 'Patient',
        age: 30,
        gender: 'female',
        village: 'Kashele',
        contact_number: '9876543210',
        demographics: {
          firstName: 'Test',
          lastName: 'Patient',
          age: 30,
          gender: 'female',
          village: 'Kashele',
          district: 'Raigad',
          taluka: 'Karjat',
          contactNumber: '9876543210',
        },
        registered_by_asha_id: 'test_asha',
        pin_hash: 'testhash',
        pin_salt: 'testsalt',
      })
      .select();

    if (insErr) {
      console.error('Insert with all columns error:', insErr);
    } else {
      console.log('Successfully inserted patient with all columns in Supabase! Result:', insData);
      // Clean up
      await supabase.from('patients').delete().eq('id', testId);
      console.log('Cleaned up diagnostic test row.');
    }
  } catch (err) {
    console.error('Diagnostic error:', err);
  }
}

inspectSupabase();
