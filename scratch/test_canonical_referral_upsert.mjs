import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function serializeReferralForSync(raw) {
  return {
    id: raw.id,
    patient_id: raw.patient_id || raw.patientId,
    created_by: raw.created_by || raw.createdBy || '8b3d9eed-4e59-4592-9e99-77b6f80539d3',
    from_facility: raw.from_facility || raw.fromFacility || 'Primary Health Centre',
    to_facility: raw.to_facility || raw.toFacility || 'Sub-District Hospital',
    from_facility_id: (raw.from_facility_id || raw.fromFacilityId || '').trim() || null,
    to_facility_id: (raw.to_facility_id || raw.toFacilityId || '').trim() || null,
    reason: raw.reason || 'Clinical Consultation',
    status: raw.status || 'Created',
    status_history: Array.isArray(raw.status_history)
      ? raw.status_history
      : (typeof raw.status_history === 'string' ? JSON.parse(raw.status_history || '[]') : []),
    version: typeof raw.version === 'number' ? raw.version : 1,
    created_at: raw.created_at || raw.createdAt || new Date().toISOString(),
    updated_at: raw.updated_at || raw.updatedAt || new Date().toISOString(),
  };
}

async function runTest() {
  const testId = `test_ref_${Date.now()}`;
  const dummyPatientId = 'patient_1788277211215_i9njyej'; // Live patient verified on Supabase

  // Check what facilities exist
  const { data: facilities } = await supabase.from('facilities').select('id, name').limit(5);
  console.log('Available facilities on Supabase:', facilities);

  const fromFacId = facilities && facilities.length > 0 ? facilities[0].id : null;
  const toFacId = facilities && facilities.length > 1 ? facilities[1].id : fromFacId;

  const input = {
    id: testId,
    patientId: dummyPatientId,
    encounter_id: 'enc_should_be_stripped',
    urgency: 'urgent',
    is_deleted: 0,
    ui_display_label: 'Strip me',
    reason: 'Cardiac evaluation',
    status: 'Created',
    fromFacility: 'Akot Sub-District Hospital',
    toFacility: 'Amravati District Hospital',
    fromFacilityId: fromFacId,
    toFacilityId: toFacId,
    status_history: [{ status: 'Created', timestamp: new Date().toISOString() }],
  };

  const serialized = serializeReferralForSync(input);
  console.log('Serialized payload:', serialized);

  console.log('Attempting upsert to Supabase...');
  const { data, error } = await supabase.from('referrals').upsert(serialized).select();

  if (error) {
    console.error('❌ Supabase Upsert Failed:', error);
  } else {
    console.log('✅ Supabase Upsert Succeeded! Returned row:', data);

    // Clean up test record
    await supabase.from('referrals').delete().eq('id', testId);
    console.log('✅ Cleaned up test record.');
  }
}

runTest();
