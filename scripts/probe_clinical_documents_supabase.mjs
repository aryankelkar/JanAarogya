import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function probe() {
  const candidateCols = [
    'id',
    'patient_id',
    'encounter_id',
    'prescription_id',
    'diagnostic_order_id',
    'care_episode_id',
    'document_type',
    'local_path',
    'remote_storage_key',
    'mime_type',
    'file_size',
    'checksum',
    'captured_by',
    'uploaded_role',
    'report_date',
    'source_facility_id',
    'source_facility_name',
    'verification_status',
    'attachment_group_id',
    'notes',
    'facility_id',
    'version',
    'is_deleted',
    'created_at',
    'updated_at'
  ];

  console.log('Probing Supabase columns for clinical_documents...');
  const workingCols = [];

  for (const col of candidateCols) {
    const { error } = await supabase.from('clinical_documents').select(col).limit(1);
    if (!error) {
      workingCols.push(col);
    } else {
      console.log(`  ❌ Column '${col}' does not exist: ${error.message}`);
    }
  }

  console.log('\nVerified columns on public.clinical_documents:', workingCols);

  // Check if diag_ord_1788595191872_re83q exists on remote diagnostic_orders
  const { data: order, error: orderErr } = await supabase
    .from('diagnostic_orders')
    .select('*')
    .eq('id', 'diag_ord_1788595191872_re83q');
  console.log('\nRemote diagnostic order diag_ord_1788595191872_re83q:', order, orderErr?.message);

  // Check if patient patient_1788518009621_471na5s exists on remote
  const { data: pat, error: patErr } = await supabase
    .from('patients')
    .select('id')
    .eq('id', 'patient_1788518009621_471na5s');
  console.log('Remote patient patient_1788518009621_471na5s:', pat, patErr?.message);
}

probe();
