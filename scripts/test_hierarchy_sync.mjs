import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testHierarchySync() {
  const patientId = `patient_hier_${Date.now()}`;
  const encounterId = `enc_hier_${Date.now()}`;
  const vitalsId = `vit_hier_${Date.now()}`;
  const symptomId = `sym_hier_${Date.now()}`;
  const riskId = `risk_hier_${Date.now()}`;
  const referralId = `ref_hier_${Date.now()}`;
  const careGapId = `cg_hier_${Date.now()}`;

  console.log('--- Step 1: Upsert Patient ---');
  const patRes = await supabase.from('patients').upsert({
    id: patientId,
    demographics: { firstName: 'Test', lastName: 'Patient', age: 40, gender: 'female', village: 'Pen' },
    registered_by_asha_id: 'asha_test_1',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('Patient upsert:', patRes.error ? `❌ ${patRes.error.code} ${patRes.error.message}` : '✅ OK');

  console.log('--- Step 2: Upsert Encounter ---');
  const encRes = await supabase.from('encounters').upsert({
    id: encounterId,
    patient_id: patientId,
    type: 'triage',
    status: 'completed',
    performed_by: 'asha_test_1',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('Encounter upsert:', encRes.error ? `❌ ${encRes.error.code} ${encRes.error.message}` : '✅ OK');

  console.log('--- Step 3: Upsert Vitals ---');
  const vitRes = await supabase.from('vitals').upsert({
    id: vitalsId,
    patient_id: patientId,
    encounter_id: encounterId,
    recorded_by: 'asha_test_1',
    values: { systolic: 120, diastolic: 80 },
    recorded_at: new Date().toISOString(),
  });
  console.log('Vitals upsert:', vitRes.error ? `❌ ${vitRes.error.code} ${vitRes.error.message}` : '✅ OK');

  console.log('--- Step 4: Upsert Symptoms ---');
  const symRes = await supabase.from('symptoms').upsert({
    id: symptomId,
    patient_id: patientId,
    encounter_id: encounterId,
    description: 'Fever',
    severity: 'mild',
    duration_days: 2,
    recorded_at: new Date().toISOString(),
  });
  console.log('Symptoms upsert:', symRes.error ? `❌ ${symRes.error.code} ${symRes.error.message}` : '✅ OK');

  console.log('--- Step 5: Upsert Risk Assessment ---');
  const riskRes = await supabase.from('risk_assessments').upsert({
    id: riskId,
    patient_id: patientId,
    encounter_id: encounterId,
    tier: 'low',
    triggered_rules: [],
    explanation: 'Normal vitals',
    created_at: new Date().toISOString(),
  });
  console.log('Risk assessment upsert:', riskRes.error ? `❌ ${riskRes.error.code} ${riskRes.error.message}` : '✅ OK');

  console.log('--- Step 6: Upsert Referral ---');
  const refRes = await supabase.from('referrals').upsert({
    id: referralId,
    patient_id: patientId,
    created_by: 'asha_test_1',
    from_facility: 'Sub-Centre',
    to_facility: 'District Hospital',
    reason: 'Observation',
    status: 'Created',
    status_history: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('Referral upsert:', refRes.error ? `❌ ${refRes.error.code} ${refRes.error.message}` : '✅ OK');

  console.log('--- Step 7: Upsert Care Gap ---');
  const cgRes = await supabase.from('care_gaps').upsert({
    id: careGapId,
    patient_id: patientId,
    type: 'missed_followup',
    description: 'Overdue checkup',
    detected_at: new Date().toISOString(),
  });
  console.log('Care gap upsert:', cgRes.error ? `❌ ${cgRes.error.code} ${cgRes.error.message}` : '✅ OK');

  console.log('--- Cleaning Up ---');
  await supabase.from('care_gaps').delete().eq('id', careGapId);
  await supabase.from('referrals').delete().eq('id', referralId);
  await supabase.from('risk_assessments').delete().eq('id', riskId);
  await supabase.from('symptoms').delete().eq('id', symptomId);
  await supabase.from('vitals').delete().eq('id', vitalsId);
  await supabase.from('encounters').delete().eq('id', encounterId);
  await supabase.from('patients').delete().eq('id', patientId);
  console.log('Cleaned up.');
}

testHierarchySync();
