import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';
const supabase = createClient(supabaseUrl, supabaseKey);

const patientId = 'patient_1788277211215_i9njyej';

async function check() {
  console.log('=== PATIENT ===');
  const { data: patient, error: patErr } = await supabase.from('patients').select('*').eq('id', patientId);
  console.log('Patient:', JSON.stringify(patient, null, 2), patErr || '');

  console.log('\n=== PRESCRIPTIONS ===');
  const { data: prescriptions, error: rxErr } = await supabase.from('prescriptions').select('*').eq('patient_id', patientId);
  console.log('Prescriptions count:', prescriptions?.length);
  console.log('Prescriptions:', JSON.stringify(prescriptions, null, 2), rxErr || '');

  console.log('\n=== DISPENSING RECORDS ===');
  const { data: dispensing, error: dispErr } = await supabase.from('dispensing_records').select('*').eq('patient_id', patientId);
  console.log('Dispensing count:', dispensing?.length);
  console.log('Dispensing:', JSON.stringify(dispensing, null, 2), dispErr || '');

  if (dispensing && dispensing.length > 0) {
    for (const d of dispensing) {
      console.log(`\n--- Dispensing Record ${d.id} ---`);
      console.log('prescription_id:', d.prescription_id);
      console.log('patient_id:', d.patient_id);
      console.log('facility_id:', d.facility_id);
      console.log('medicine_id:', d.medicine_id);
      console.log('dispensed_by_id:', d.dispensed_by_id);
      console.log('quantity_prescribed:', d.quantity_prescribed);
      console.log('quantity_dispensed:', d.quantity_dispensed);
      console.log('status:', d.status);

      const { data: rx } = await supabase.from('prescriptions').select('id, items').eq('id', d.prescription_id);
      console.log('  -> Prescription exists in Supabase?', rx?.length > 0, rx);

      const { data: fac } = await supabase.from('facilities').select('id, name').eq('id', d.facility_id);
      console.log('  -> Facility exists in Supabase?', fac?.length > 0, fac);

      const { data: med } = await supabase.from('medicines').select('id, generic_name').eq('id', d.medicine_id);
      console.log('  -> Medicine exists in Supabase?', med?.length > 0, med);

      const { data: pat } = await supabase.from('patients').select('id').eq('id', d.patient_id);
      console.log('  -> Patient exists in Supabase?', pat?.length > 0);
    }
  }
}

check().catch(console.error);
