import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testPrescriptionWrite() {
  // Use existing patient: pat_flow_1788007700492
  const dummyRx = {
    id: `rx_test_${Date.now()}`,
    patient_id: 'pat_flow_1788007700492',
    doctor_id: 'usr_doc_karjat_01',
    encounter_id: 'enc_flow_1788007700492',
    items: [{ medicine_name: 'Amlodipine 5mg', dosage: '1-0-0', duration: '30 days' }],
    notes: 'Monitor BP daily',
    created_at: new Date().toISOString(),
  };

  const { data, error } = await supabase.from('prescriptions').upsert(dummyRx).select();
  console.log('Prescription upsert:', data, error?.message);

  if (!error) {
    // Read back
    const { data: readData, error: readErr } = await supabase.from('prescriptions').select('*').eq('id', dummyRx.id);
    console.log('Prescription read back:', readData, readErr?.message);
    // Cleanup
    await supabase.from('prescriptions').delete().eq('id', dummyRx.id);
    console.log('Cleaned up test prescription');
  }
}

testPrescriptionWrite();
