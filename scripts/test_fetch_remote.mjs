import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testFetchRemote() {
  const testNumbers = ['8369144798', '+918369144798', '9292622654', '+919292622654', '9812345678', '+919812345678'];

  for (const num of testNumbers) {
    const rawDigits = num.replace(/\D/g, '');
    const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

    const filterConditions = [
      `demographics->>contactNumber.eq.${tenDigits}`,
      `demographics->>contactNumber.eq.+91${tenDigits}`,
      `demographics->>contactNumber.like.%${tenDigits}`,
    ];

    const { data, error } = await supabase
      .from('patients')
      .select('*')
      .or(filterConditions.join(','));

    console.log(`Query for "${num}":`, {
      found: data?.length,
      patient: data?.[0] ? {
        id: data[0].id,
        name: `${data[0].demographics?.firstName} ${data[0].demographics?.lastName}`,
        contactNumber: data[0].demographics?.contactNumber,
        has_pin_hash: !!data[0].demographics?.pinHash,
        pin_hash: data[0].demographics?.pinHash,
      } : null,
      error: error?.message,
    });
  }
}

testFetchRemote();
