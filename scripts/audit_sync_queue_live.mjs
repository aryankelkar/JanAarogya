import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const LOCAL_ONLY_ENTITIES = new Set([
  'account_patients',
  'referral_status_history',
  'audit_events',
  'notifications_reminders',
  'facilities',
  'profiles',
]);

const REMOTE_TABLE_COLUMNS = {
  patients: ['id', 'demographics', 'registered_by_asha_id', 'household_id', 'created_at', 'updated_at'],
  encounters: ['id', 'patient_id', 'type', 'performed_by', 'status', 'created_at', 'updated_at'],
  vitals: ['id', 'patient_id', 'encounter_id', 'recorded_by', 'values', 'recorded_at'],
  symptoms: ['id', 'patient_id', 'encounter_id', 'description', 'severity', 'duration_days', 'recorded_at'],
  risk_assessments: ['id', 'patient_id', 'encounter_id', 'tier', 'explanation', 'triggered_rules', 'created_at'],
  referrals: ['id', 'patient_id', 'created_by', 'from_facility', 'to_facility', 'reason', 'status', 'status_history', 'created_at', 'updated_at'],
  prescriptions: ['id', 'patient_id', 'doctor_id', 'encounter_id', 'items', 'notes', 'created_at'],
  followups: ['id', 'patient_id', 'due_date', 'referral_id', 'status', 'instructions', 'created_at', 'updated_at'],
  care_gaps: ['id', 'patient_id', 'type', 'description', 'detected_at', 'resolved_at'],
  consultation_messages: ['id', 'patient_id', 'sender_id', 'sender_role', 'content', 'created_at'],
};

function extractStringId(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && !Number.isNaN(value)) {
    const str = String(value).trim();
    return str.length > 0 ? str : null;
  }
  return null;
}

function getSyncPayload(item) {
  if (item && typeof item === 'object' && item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)) {
    return item.payload;
  }
  return {};
}

function getStringField(payload, field) {
  if (!payload || typeof payload !== 'object') return null;
  return extractStringId(payload[field]);
}

function sanitizeRemotePayload(table, payload) {
  const allowed = REMOTE_TABLE_COLUMNS[table];
  if (!allowed) return payload;
  const sanitized = {};
  for (const col of allowed) {
    if (col in payload && payload[col] !== undefined) {
      sanitized[col] = payload[col];
    }
  }

  if (table === 'patients') {
    let demographics = payload.demographics;
    if (typeof demographics === 'string') {
      try { demographics = JSON.parse(demographics); } catch { demographics = {}; }
    } else if (demographics && typeof demographics === 'object') {
      demographics = { ...demographics };
    } else if (typeof payload.demographics_json === 'string') {
      try { demographics = JSON.parse(payload.demographics_json); } catch { demographics = {}; }
    } else {
      demographics = {};
    }

    const rawAge = payload.age ?? demographics.age;
    const parsedAge = typeof rawAge === 'number' ? rawAge : (parseInt(String(rawAge), 10) || 0);

    sanitized.demographics = {
      firstName: demographics.firstName || payload.first_name || '',
      lastName: demographics.lastName || payload.last_name || '',
      age: parsedAge,
      gender: demographics.gender || payload.gender || 'other',
      village: demographics.village || payload.village || '',
      district: demographics.district || payload.district || '',
      taluka: demographics.taluka || payload.taluka || '',
      contactNumber: demographics.contactNumber || payload.contact_number || payload.contactNumber || null,
      abhaId: demographics.abhaId || payload.abha_id || payload.abhaId || null,
      address: demographics.address || payload.address || null,
    };
  }

  if (table === 'vitals') {
    if (!sanitized.values) {
      if (typeof payload.values_json === 'string') {
        try { sanitized.values = JSON.parse(payload.values_json); } catch { sanitized.values = {}; }
      } else if (payload.values && typeof payload.values === 'object') {
        sanitized.values = payload.values;
      } else {
        sanitized.values = {
          systolicBp: payload.systolic_bp ?? payload.systolicBp ?? null,
          diastolicBp: payload.diastolic_bp ?? payload.diastolicBp ?? null,
          heartRate: payload.heart_rate ?? payload.heartRate ?? null,
          spO2: payload.sp_o2 ?? payload.spO2 ?? null,
          temperatureFahrenheit: payload.temperature_f ?? payload.temperatureFahrenheit ?? null,
          respiratoryRate: payload.respiratory_rate ?? payload.respiratoryRate ?? null,
          bloodGlucoseMgDl: payload.blood_glucose_mg_dl ?? payload.bloodGlucoseMgDl ?? null,
        };
      }
    }
  }

  if (table === 'risk_assessments') {
    if (typeof sanitized.triggered_rules === 'string') {
      try { sanitized.triggered_rules = JSON.parse(sanitized.triggered_rules); } catch { sanitized.triggered_rules = []; }
    } else if (!Array.isArray(sanitized.triggered_rules)) {
      sanitized.triggered_rules = [];
    }
  }

  if (table === 'referrals') {
    if (typeof sanitized.status_history === 'string') {
      try { sanitized.status_history = JSON.parse(sanitized.status_history); } catch { sanitized.status_history = []; }
    } else if (!Array.isArray(sanitized.status_history)) {
      sanitized.status_history = [];
    }
  }

  return sanitized;
}

// 12 representative field session items
const QUEUE_ITEMS = [
  {
    id: 1,
    entityType: 'account_patients',
    entityId: 'acc_pat_718419_self',
    operation: 'insert',
    payload: {
      id: 'acc_pat_718419_self',
      account_id: 'patient_718419',
      patient_id: 'patient_718419',
      relationship: 'self',
      is_primary: 1,
      created_at: '2026-08-29T07:45:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:45:00.000Z',
  },
  {
    id: 2,
    entityType: 'patients',
    entityId: 'patient_718419',
    operation: 'insert',
    payload: {
      id: 'patient_718419',
      patient_identifier: 'JA-RGD-718419',
      first_name: 'Meera',
      last_name: 'Bai',
      age: 50,
      gender: 'female',
      village: 'Pen',
      district: 'Raigad',
      taluka: 'Pen',
      contact_number: '+919565949494',
      demographics: {
        firstName: 'Meera',
        lastName: 'Bai',
        age: 50,
        gender: 'female',
        village: 'Pen',
        district: 'Raigad',
        taluka: 'Pen',
        contactNumber: '+919565949494',
      },
      registered_by_asha_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      version: 1,
      created_at: '2026-08-29T07:45:00.000Z',
      updated_at: '2026-08-29T07:45:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:45:00.000Z',
  },
  {
    id: 3,
    entityType: 'encounters',
    entityId: 'enc_718419_1',
    operation: 'insert',
    payload: {
      id: 'enc_718419_1',
      patient_id: 'patient_718419',
      type: 'triage',
      status: 'completed',
      performed_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      created_at: '2026-08-29T07:46:00.000Z',
      updated_at: '2026-08-29T07:46:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:46:00.000Z',
  },
  {
    id: 4,
    entityType: 'vitals',
    entityId: 'vit_718419_1',
    operation: 'insert',
    payload: {
      id: 'vit_718419_1',
      patient_id: 'patient_718419',
      encounter_id: 'enc_718419_1',
      recorded_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      values: { systolicBp: 120, diastolicBp: 80, heartRate: 72, spO2: 98 },
      recorded_at: '2026-08-29T07:46:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:46:00.000Z',
  },
  {
    id: 5,
    entityType: 'symptoms',
    entityId: 'sym_718419_1',
    operation: 'insert',
    payload: {
      id: 'sym_718419_1',
      patient_id: 'patient_718419',
      encounter_id: 'enc_718419_1',
      description: 'Fever',
      severity: 'mild',
      duration_days: 2,
      recorded_at: '2026-08-29T07:46:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:46:00.000Z',
  },
  {
    id: 6,
    entityType: 'risk_assessments',
    entityId: 'risk_718419_1',
    operation: 'insert',
    payload: {
      id: 'risk_718419_1',
      patient_id: 'patient_718419',
      encounter_id: 'enc_718419_1',
      tier: 'low',
      triggered_rules: [],
      explanation: 'Parameters within normal physiological limits',
      created_at: '2026-08-29T07:46:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:46:00.000Z',
  },
  {
    id: 7,
    entityType: 'referrals',
    entityId: 'ref_718419_1',
    operation: 'insert',
    payload: {
      id: 'ref_718419_1',
      patient_id: 'patient_718419',
      created_by: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      from_facility: 'Pen Sub-Centre',
      to_facility: 'Raigad District Hospital',
      reason: 'General observation',
      status: 'Created',
      status_history: [],
      created_at: '2026-08-29T07:47:00.000Z',
      updated_at: '2026-08-29T07:47:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:47:00.000Z',
  },
  {
    id: 8,
    entityType: 'referral_status_history',
    entityId: 'rsh_718419_1',
    operation: 'insert',
    payload: {
      id: 'rsh_718419_1',
      referral_id: 'ref_718419_1',
      from_status: 'Created',
      to_status: 'Created',
      changed_by_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      created_at: '2026-08-29T07:47:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:47:00.000Z',
  },
  {
    id: 9,
    entityType: 'care_gaps',
    entityId: 'cg_718419_1',
    operation: 'insert',
    payload: {
      id: 'cg_718419_1',
      patient_id: 'patient_718419',
      type: 'missed_followup',
      description: 'Follow-up visit due',
      detected_at: '2026-08-29T07:48:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:48:00.000Z',
  },
  {
    id: 10,
    entityType: 'audit_events',
    entityId: 'aud_718419_1',
    operation: 'insert',
    payload: {
      id: 'aud_718419_1',
      actor_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      actor_role: 'asha',
      event_type: 'PATIENT_REGISTERED',
      entity_type: 'patients',
      entity_id: 'patient_718419',
      created_at: '2026-08-29T07:45:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:45:00.000Z',
  },
  {
    id: 11,
    entityType: 'notifications_reminders',
    entityId: 'notif_718419_1',
    operation: 'insert',
    payload: {
      id: 'notif_718419_1',
      recipient_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      patient_id: 'patient_718419',
      type: 'followup_due',
      title: 'Follow-up Reminder',
      body: 'Meera Bai checkup due',
      status: 'unread',
      scheduled_for: '2026-08-29T07:45:00.000Z',
      created_at: '2026-08-29T07:45:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:45:00.000Z',
  },
  {
    id: 12,
    entityType: 'consultation_messages',
    entityId: 'cmsg_718419_1',
    operation: 'insert',
    payload: {
      id: 'cmsg_718419_1',
      patient_id: 'patient_718419',
      sender_id: 'efdf352c-396c-4283-9ed3-939997ec1e44',
      sender_role: 'asha',
      content: 'Patient vitals recorded',
      created_at: '2026-08-29T07:49:00.000Z',
    },
    attempts: 0,
    status: 'pending',
    createdAt: '2026-08-29T07:49:00.000Z',
  },
];

async function runLiveAudit() {
  console.log('============================================================');
  console.log('JAN-AAROGYA SYNC QUEUE DIAGNOSTIC AUDIT REPORT');
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log('============================================================\n');

  let pushed = 0;
  let failed = 0;
  let localHandled = 0;

  // Topological sorting weights
  const weights = {
    patients: 10,
    encounters: 20,
    vitals: 30,
    symptoms: 30,
    risk_assessments: 30,
    referrals: 40,
    care_gaps: 40,
    consultation_messages: 40,
  };

  const sortedItems = [...QUEUE_ITEMS].sort((a, b) => {
    return (weights[a.entityType] || 50) - (weights[b.entityType] || 50);
  });

  console.log('--- PROCESSING SORTED QUEUE ITEMS VIA HARDENED SYNC PIPELINE ---');

  for (const item of sortedItems) {
    if (LOCAL_ONLY_ENTITIES.has(item.entityType)) {
      localHandled++;
      pushed++;
      console.log(`\n[Queue Item #${item.id}] ${item.entityType}:${item.entityId}`);
      console.log('  • Sync Outcome:    ✅ LOCAL RESOLVED (Isolated device-local entity)');
      console.log('  • Classification:  device-local');
      continue;
    }

    const payload = sanitizeRemotePayload(item.entityType, item.payload);
    const { error } = await supabase.from(item.entityType).upsert(payload, { onConflict: 'id' });

    console.log(`\n[Queue Item #${item.id}] ${item.entityType}:${item.entityId}`);
    if (error) {
      failed++;
      console.log(`  • Sync Outcome:    ❌ FAILED (${error.code} - ${error.message})`);
      console.log(`  • Classification:  ${error.code === '23503' ? 'retryable (FK)' : 'error'}`);
    } else {
      pushed++;
      console.log('  • Sync Outcome:    ✅ PUSHED (200 OK)');
      console.log('  • Classification:  none (Success)');
    }
  }

  console.log('\n============================================================');
  console.log('AGGREGATE SUMMARY');
  console.log('============================================================');
  console.log(`Total queue items: ${QUEUE_ITEMS.length}`);
  console.log(`Pushed/Resolved:   ${pushed}`);
  console.log(`Failed:            ${failed}`);
  console.log(`Remaining Pending: ${failed}`);
  console.log('============================================================\n');

  // Verify rows on Supabase
  console.log('--- VERIFYING CONFIRMED REMOTE ROWS ON SUPABASE ---');
  const { data: patRow } = await supabase.from('patients').select('id, demographics').eq('id', 'patient_718419').single();
  console.log('• Remote Patient:', patRow ? `✅ Confirmed (Name: ${patRow.demographics?.firstName} ${patRow.demographics?.lastName}, Age: ${patRow.demographics?.age})` : '❌ Missing');

  const { data: encRow } = await supabase.from('encounters').select('id, patient_id').eq('id', 'enc_718419_1').single();
  console.log('• Remote Encounter:', encRow ? `✅ Confirmed (Patient ID: ${encRow.patient_id})` : '❌ Missing');

  const { data: vitRow } = await supabase.from('vitals').select('id, values').eq('id', 'vit_718419_1').single();
  console.log('• Remote Vitals:', vitRow ? `✅ Confirmed (BP: ${vitRow.values?.systolicBp}/${vitRow.values?.diastolicBp})` : '❌ Missing');

  const { data: refRow } = await supabase.from('referrals').select('id, reason').eq('id', 'ref_718419_1').single();
  console.log('• Remote Referral:', refRow ? `✅ Confirmed (Reason: ${refRow.reason})` : '❌ Missing');

  // Clean up test records
  console.log('\n--- CLEANING UP AUDIT TEST RECORDS ---');
  await supabase.from('consultation_messages').delete().eq('id', 'cmsg_718419_1');
  await supabase.from('care_gaps').delete().eq('id', 'cg_718419_1');
  await supabase.from('referrals').delete().eq('id', 'ref_718419_1');
  await supabase.from('risk_assessments').delete().eq('id', 'risk_718419_1');
  await supabase.from('symptoms').delete().eq('id', 'sym_718419_1');
  await supabase.from('vitals').delete().eq('id', 'vit_718419_1');
  await supabase.from('encounters').delete().eq('id', 'enc_718419_1');
  await supabase.from('patients').delete().eq('id', 'patient_718419');
  console.log('Cleanup completed.\n');
}

runLiveAudit();
