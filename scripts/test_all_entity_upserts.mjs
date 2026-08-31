import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function testAllEntityUpserts() {
  console.log('Testing Supabase upserts for all entity types:');

  const testId = `test_sync_${Date.now()}`;
  const testPatientId = `pat_${testId}`;
  const testEncounterId = `enc_${testId}`;
  const testReferralId = `ref_${testId}`;

  // 1. Patient
  console.log('\n1. Testing patients upsert...');
  const { error: patErr } = await supabase.from('patients').upsert({
    id: testPatientId,
    demographics: {
      firstName: 'SyncTest',
      lastName: 'User',
      age: 30,
      gender: 'female',
      village: 'TestVillage',
      contactNumber: '9999900000',
    },
    registered_by_asha_id: 'test_asha',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('patients:', patErr ? `❌ ${patErr.code} ${patErr.message}` : '✅ OK');

  // 2. Account Patients (Family Links)
  console.log('\n2. Testing account_patients upsert...');
  const { error: accPatErr } = await supabase.from('account_patients').upsert({
    id: `acc_${testId}`,
    account_id: 'acc_test_1',
    patient_id: testPatientId,
    relationship: 'self',
    is_primary: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('account_patients:', accPatErr ? `❌ ${accPatErr.code} ${accPatErr.message}` : '✅ OK');

  // 3. Encounters
  console.log('\n3. Testing encounters upsert...');
  const { error: encErr } = await supabase.from('encounters').upsert({
    id: testEncounterId,
    patient_id: testPatientId,
    type: 'screening',
    performed_by: 'test_asha',
    status: 'completed',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('encounters:', encErr ? `❌ ${encErr.code} ${encErr.message}` : '✅ OK');

  // 4. Vitals
  console.log('\n4. Testing vitals upsert...');
  const { error: vitErr } = await supabase.from('vitals').upsert({
    id: `vit_${testId}`,
    patient_id: testPatientId,
    encounter_id: testEncounterId,
    recorded_by: 'test_asha',
    values: { systolic: 120, diastolic: 80, pulse: 72 },
    recorded_at: new Date().toISOString(),
  });
  console.log('vitals:', vitErr ? `❌ ${vitErr.code} ${vitErr.message}` : '✅ OK');

  // 5. Symptoms
  console.log('\n5. Testing symptoms upsert...');
  const { error: symErr } = await supabase.from('symptoms').upsert({
    id: `sym_${testId}`,
    patient_id: testPatientId,
    encounter_id: testEncounterId,
    description: 'Mild headache',
    severity: 'mild',
    duration_days: 2,
    recorded_at: new Date().toISOString(),
  });
  console.log('symptoms:', symErr ? `❌ ${symErr.code} ${symErr.message}` : '✅ OK');

  // 6. Risk Assessments
  console.log('\n6. Testing risk_assessments upsert...');
  const { error: riskErr } = await supabase.from('risk_assessments').upsert({
    id: `risk_${testId}`,
    patient_id: testPatientId,
    encounter_id: testEncounterId,
    tier: 'LOW',
    explanation: 'Normal vitals',
    triggered_rules: [],
    created_at: new Date().toISOString(),
  });
  console.log('risk_assessments:', riskErr ? `❌ ${riskErr.code} ${riskErr.message}` : '✅ OK');

  // 7. Referrals
  console.log('\n7. Testing referrals upsert...');
  const { error: refErr } = await supabase.from('referrals').upsert({
    id: testReferralId,
    patient_id: testPatientId,
    created_by: 'test_asha',
    from_facility: 'Sub-Centre',
    to_facility: 'PHC',
    reason: 'Specialist Review',
    status: 'created',
    status_history: [{ status: 'created', timestamp: new Date().toISOString() }],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('referrals:', refErr ? `❌ ${refErr.code} ${refErr.message}` : '✅ OK');

  // 8. Referral Status History
  console.log('\n8. Testing referral_status_history upsert...');
  const { error: rshErr } = await supabase.from('referral_status_history').upsert({
    id: `rsh_${testId}`,
    referral_id: testReferralId,
    from_status: 'created',
    to_status: 'acknowledged',
    changed_by_id: 'test_doctor',
    created_at: new Date().toISOString(),
  });
  console.log('referral_status_history:', rshErr ? `❌ ${rshErr.code} ${rshErr.message}` : '✅ OK');

  // 9. Prescriptions
  console.log('\n9. Testing prescriptions upsert...');
  const { error: rxErr } = await supabase.from('prescriptions').upsert({
    id: `rx_${testId}`,
    patient_id: testPatientId,
    doctor_id: 'test_doc',
    encounter_id: testEncounterId,
    items: [{ medicine: 'Paracetamol', dosage: '500mg' }],
    notes: 'After food',
    created_at: new Date().toISOString(),
  });
  console.log('prescriptions:', rxErr ? `❌ ${rxErr.code} ${rxErr.message}` : '✅ OK');

  // 10. Followups
  console.log('\n10. Testing followups upsert...');
  const { error: flwErr } = await supabase.from('followups').upsert({
    id: `flw_${testId}`,
    patient_id: testPatientId,
    due_date: new Date().toISOString(),
    status: 'pending',
    instructions: 'Recheck BP',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  console.log('followups:', flwErr ? `❌ ${flwErr.code} ${flwErr.message}` : '✅ OK');

  // 11. Care Gaps
  console.log('\n11. Testing care_gaps upsert...');
  const { error: cgErr } = await supabase.from('care_gaps').upsert({
    id: `cg_${testId}`,
    patient_id: testPatientId,
    type: 'immunization',
    description: 'Due for booster',
    detected_at: new Date().toISOString(),
  });
  console.log('care_gaps:', cgErr ? `❌ ${cgErr.code} ${cgErr.message}` : '✅ OK');

  // 12. Consultation Messages
  console.log('\n12. Testing consultation_messages upsert...');
  const { error: msgErr } = await supabase.from('consultation_messages').upsert({
    id: `msg_${testId}`,
    patient_id: testPatientId,
    sender_id: 'test_asha',
    sender_role: 'asha',
    content: 'Patient vitals stable',
    created_at: new Date().toISOString(),
  });
  console.log('consultation_messages:', msgErr ? `❌ ${msgErr.code} ${msgErr.message}` : '✅ OK');

  // 13. Audit Events
  console.log('\n13. Testing audit_events upsert...');
  const { error: audErr } = await supabase.from('audit_events').upsert({
    id: `aud_${testId}`,
    actor_id: 'test_admin',
    actor_role: 'admin',
    event_type: 'TEST_EVENT',
    entity_type: 'patients',
    entity_id: testPatientId,
    metadata: { test: true },
    created_at: new Date().toISOString(),
  });
  console.log('audit_events:', audErr ? `❌ ${audErr.code} ${audErr.message}` : '✅ OK');

  // 14. Notification Reminders
  console.log('\n14. Testing notifications_reminders upsert...');
  const { error: notifErr } = await supabase.from('notifications_reminders').upsert({
    id: `notif_${testId}`,
    recipient_id: 'test_asha',
    patient_id: testPatientId,
    type: 'followup_due',
    title: 'Follow-up Due',
    body: 'Patient follow-up due today',
    status: 'unread',
    scheduled_for: new Date().toISOString(),
    created_at: new Date().toISOString(),
  });
  console.log('notifications_reminders:', notifErr ? `❌ ${notifErr.code} ${notifErr.message}` : '✅ OK');

  // Cleanup test records
  console.log('\nCleaning up test records...');
  await supabase.from('notifications_reminders').delete().eq('id', `notif_${testId}`);
  await supabase.from('audit_events').delete().eq('id', `aud_${testId}`);
  await supabase.from('consultation_messages').delete().eq('id', `msg_${testId}`);
  await supabase.from('care_gaps').delete().eq('id', `cg_${testId}`);
  await supabase.from('followups').delete().eq('id', `flw_${testId}`);
  await supabase.from('prescriptions').delete().eq('id', `rx_${testId}`);
  await supabase.from('referral_status_history').delete().eq('id', `rsh_${testId}`);
  await supabase.from('referrals').delete().eq('id', testReferralId);
  await supabase.from('risk_assessments').delete().eq('id', `risk_${testId}`);
  await supabase.from('symptoms').delete().eq('id', `sym_${testId}`);
  await supabase.from('vitals').delete().eq('id', `vit_${testId}`);
  await supabase.from('encounters').delete().eq('id', testEncounterId);
  await supabase.from('account_patients').delete().eq('id', `acc_${testId}`);
  await supabase.from('patients').delete().eq('id', testPatientId);
  console.log('Cleaned up.');
}

testAllEntityUpserts();
