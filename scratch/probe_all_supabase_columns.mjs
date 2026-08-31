import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const supabaseKey = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(supabaseUrl, supabaseKey);

async function probeAllTableColumns() {
  const tables = [
    'patients',
    'encounters',
    'vitals',
    'symptoms',
    'risk_assessments',
    'referrals',
    'prescriptions',
    'followups',
    'care_gaps',
    'facility_medicines',
    'patient_consents',
    'diagnostic_orders'
  ];

  for (const t of tables) {
    const { data, error } = await supabase.from(t).select('*').limit(1);
    if (error) {
      console.log(`Table ${t}: Error ${error.code} - ${error.message}`);
    } else {
      const cols = data && data.length > 0 ? Object.keys(data[0]) : '(empty table)';
      console.log(`Table ${t} columns:`, cols);
    }
  }
}

probeAllTableColumns();
