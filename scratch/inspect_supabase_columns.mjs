import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function discoverAllTableSchemas() {
  const tableProbes = {
    patients: {
      base: { id: 'probe_pat', demographics: { firstName: 'Test' }, registered_by_asha_id: 'asha_1' },
      cols: ['primary_facility_id', 'assigned_asha_id', 'patient_identifier', 'pin_hash', 'pin_salt', 'failed_auth_attempts', 'lockout_until', 'version', 'is_deleted', 'created_at', 'updated_at', 'synced_at', 'first_name', 'last_name', 'age', 'gender', 'village', 'contact_number', 'abha_id']
    },
    encounters: {
      base: { id: 'probe_enc', patient_id: 'probe_pat', type: 'triage', performed_by: 'asha_1' },
      cols: ['status', 'actor_type', 'facility_id', 'version', 'is_deleted', 'created_at', 'updated_at', 'synced_at']
    },
    vitals: {
      base: { id: 'probe_vit', patient_id: 'probe_pat', encounter_id: 'probe_enc', recorded_by: 'asha_1', values: {} },
      cols: ['provenance', 'systolic_bp', 'diastolic_bp', 'heart_rate', 'sp_o2', 'temperature_f', 'respiratory_rate', 'blood_glucose_mg_dl', 'values_json', 'version', 'recorded_at']
    },
    symptoms: {
      base: { id: 'probe_sym', patient_id: 'probe_pat', encounter_id: 'probe_enc', description: 'Headache', severity: 'mild' },
      cols: ['duration_days', 'provenance', 'recorded_at']
    },
    risk_assessments: {
      base: { id: 'probe_tri', patient_id: 'probe_pat', encounter_id: 'probe_enc', tier: 'high', explanation: 'High BP' },
      cols: ['triggered_rules', 'provenance', 'created_at']
    },
    referrals: {
      base: { id: 'probe_ref', patient_id: 'probe_pat', created_by: 'asha_1', from_facility: 'Kashele', to_facility: 'Karjat', reason: 'High BP' },
      cols: ['encounter_id', 'from_facility_id', 'to_facility_id', 'urgency', 'status', 'status_history', 'version', 'is_deleted', 'created_at', 'updated_at']
    },
    referral_status_history: {
      base: { id: 'probe_rfh', referral_id: 'probe_ref', from_status: 'Created', to_status: 'Created', changed_by_id: 'asha_1' },
      cols: ['facility_id', 'notes', 'created_at']
    },
    prescriptions: {
      base: { id: 'probe_rx', patient_id: 'probe_pat', doctor_id: 'doc_1' },
      cols: ['encounter_id', 'facility_id', 'items', 'notes', 'version', 'created_at']
    },
    followups: {
      base: { id: 'probe_flw', patient_id: 'probe_pat', due_date: '2026-09-01' },
      cols: ['referral_id', 'assigned_asha_id', 'status', 'instructions', 'version', 'created_at', 'updated_at']
    },
    care_gaps: {
      base: { id: 'probe_cg', patient_id: 'probe_pat', type: 'missed_followup', description: 'Overdue' },
      cols: ['facility_id', 'assigned_asha_id', 'detected_at', 'resolved_at', 'resolved_by_id']
    },
    consultation_messages: {
      base: { id: 'probe_cmsg', patient_id: 'probe_pat', sender_id: 'doc_1', sender_role: 'doctor', content: 'Evaluation complete' },
      cols: ['created_at']
    }
  };

  const schemaReport = {};

  for (const [table, config] of Object.entries(tableProbes)) {
    const valid = Object.keys(config.base);
    for (const col of config.cols) {
      const payload = { ...config.base };
      payload[col] = col.includes('_at') || col === 'due_date' ? '2026-08-28T00:00:00Z' : col.includes('version') || col.includes('bp') || col.includes('rate') || col.includes('age') ? 1 : col === 'items' || col === 'triggered_rules' || col === 'status_history' ? [] : 'test';
      const { error } = await supabase.from(table).upsert(payload);
      if (!error || !error.message.includes('schema cache')) {
        valid.push(col);
      }
    }
    schemaReport[table] = valid;
  }

  console.log('--- SUPABASE REMOTE TABLE SCHEMAS ---');
  console.log(JSON.stringify(schemaReport, null, 2));
}

discoverAllTableSchemas();
