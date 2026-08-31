import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testForeignKeys() {
  const dummyPatId = `pat_nonexistent_${Date.now()}`;
  const dummyEncId = `enc_nonexistent_${Date.now()}`;

  console.log('1. Testing encounter insert with nonexistent patient_id...');
  const { error: encErr } = await supabase.from('encounters').upsert({
    id: `enc_fk_test_${Date.now()}`,
    patient_id: dummyPatId,
    type: 'triage',
    status: 'completed',
    performed_by: 'asha_1',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('Encounters FK result:', encErr ? `❌ ${encErr.code} - ${encErr.message}` : '✅ Allowed (No strict FK)');

  console.log('\n2. Testing vitals insert with nonexistent encounter_id...');
  const { error: vitErr } = await supabase.from('vitals').upsert({
    id: `vit_fk_test_${Date.now()}`,
    patient_id: dummyPatId,
    encounter_id: dummyEncId,
    recorded_by: 'asha_1',
    values: { systolic: 120 },
    recorded_at: new Date().toISOString(),
  });
  console.log('Vitals FK result:', vitErr ? `❌ ${vitErr.code} - ${vitErr.message}` : '✅ Allowed (No strict FK)');

  console.log('\n3. Testing referrals insert with nonexistent patient_id...');
  const { error: refErr } = await supabase.from('referrals').upsert({
    id: `ref_fk_test_${Date.now()}`,
    patient_id: dummyPatId,
    created_by: 'asha_1',
    from_facility: 'Sub-Centre',
    to_facility: 'PHC',
    reason: 'Test',
    status: 'Created',
    status_history: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('Referrals FK result:', refErr ? `❌ ${refErr.code} - ${refErr.message}` : '✅ Allowed (No strict FK)');

  // Clean up any rows if created
  await supabase.from('encounters').delete().eq('patient_id', dummyPatId);
  await supabase.from('vitals').delete().eq('patient_id', dummyPatId);
  await supabase.from('referrals').delete().eq('patient_id', dummyPatId);
}

testForeignKeys();
