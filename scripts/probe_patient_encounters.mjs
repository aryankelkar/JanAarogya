import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function probePatient() {
  const patientId = 'patient_1788518009621_471na5s';
  console.log(`Checking encounters for ${patientId}...`);
  const { data: encounters, error } = await supabase
    .from('encounters')
    .select('*')
    .eq('patient_id', patientId);

  console.log('Encounters:', encounters, error?.message);

  const { data: prescriptions } = await supabase
    .from('prescriptions')
    .select('id, doctor_id, encounter_id, created_at')
    .eq('patient_id', patientId);
  console.log('Prescriptions:', prescriptions);

  const { data: diagOrders } = await supabase
    .from('diagnostic_orders')
    .select('*')
    .eq('patient_id', patientId);
  console.log('Diagnostic orders:', diagOrders);

  const { data: clinicalDocs } = await supabase
    .from('clinical_documents')
    .select('*')
    .eq('patient_id', patientId);
  console.log('Clinical documents:', clinicalDocs);
}

probePatient();
