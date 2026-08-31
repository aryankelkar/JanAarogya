import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testUserColumns() {
  const possibleCols = {
    id: 'usr_test_col_check',
    role: 'doctor',
    name: 'Dr. Test',
    phone: '9876543211',
    email: 'doc.test@hospital.gov.in',
    facility_id: 'fac_karjat_sdh',
    facilityId: 'fac_karjat_sdh',
    assigned_catchment: 'Karjat',
    assigned_block: 'Karjat',
    staff_identifier: 'DOC-MH-001',
    status: 'active',
    metadata: { test: true },
  };

  for (const [k, v] of Object.entries(possibleCols)) {
    if (['id', 'role', 'name'].includes(k)) continue;
    const payload = { id: 'usr_test_col_check', role: 'doctor', name: 'Dr. Test', [k]: v };
    const { error } = await supabase.from('users').upsert(payload);
    console.log(`Column '${k}': ${error ? 'FAILED (' + error.message + ')' : 'VALID'}`);
  }

  // Clean up
  await supabase.from('users').delete().eq('id', 'usr_test_col_check');
  await supabase.from('users').delete().eq('id', 'usr_test_asha_01');
}

testUserColumns();
