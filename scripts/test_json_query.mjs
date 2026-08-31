import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testJsonQuery() {
  console.log('Testing Supabase JSON filtering on public.patients...');

  // Query by demographics contactNumber
  const phone = '+918369144798';
  const { data: res1, error: err1 } = await supabase
    .from('patients')
    .select('*')
    .eq('demographics->>contactNumber', phone);

  console.log('Query by exact phone (+918369144798):', {
    count: res1?.length,
    matchedId: res1?.[0]?.id,
    demographics: res1?.[0]?.demographics,
    error: err1,
  });

  // Query with OR condition (phone with/without +91)
  const rawDigits = '8369144798';
  const { data: res2, error: err2 } = await supabase
    .from('patients')
    .select('*')
    .or(`demographics->>contactNumber.eq.${rawDigits},demographics->>contactNumber.eq.+91${rawDigits},demographics->>contactNumber.like.%${rawDigits}`);

  console.log('Query with OR condition (rawDigits 8369144798):', {
    count: res2?.length,
    matchedId: res2?.[0]?.id,
    error: err2,
  });
}

testJsonQuery();
