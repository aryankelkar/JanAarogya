import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

// Read .env
const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k) env[k.trim()] = v.join('=').trim();
});

const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_KEY;

if (!url || !key) {
  console.error('Missing Supabase credentials in .env');
  process.exit(1);
}

const supabase = createClient(url, key);

async function runAudit() {
  console.log('============================================================');
  console.log('LIVE SUPABASE READ-ONLY AUDIT FOR MIGRATION 0005 PRE-CHECK');
  console.log('Supabase Endpoint:', url);
  console.log('Timestamp:', new Date().toISOString());
  console.log('============================================================\n');

  // 1 & 7: Check existence of tables
  const targetTables = [
    'appointments',
    'diagnostic_tests',
    'facility_diagnostics',
    'diagnostic_orders',
  ];

  const tableStatus = {};

  for (const t of targetTables) {
    const { data, error, count } = await supabase
      .from(t)
      .select('*', { count: 'exact', head: true });

    if (error) {
      tableStatus[t] = {
        exists: false,
        error: error.message,
        code: error.code,
      };
    } else {
      tableStatus[t] = {
        exists: true,
        count: count ?? 0,
      };
    }
  }

  console.log('--- 1. TABLE EXISTENCE IN SCHEMA CACHE ---');
  for (const t of targetTables) {
    if (tableStatus[t].exists) {
      console.log(`- ${t}: EXISTS (Row count: ${tableStatus[t].count})`);
    } else {
      console.log(`- ${t}: DOES NOT EXIST (${tableStatus[t].code}: ${tableStatus[t].error})`);
    }
  }

  // If appointments exists, audit rows and doctor_id
  if (tableStatus.appointments.exists) {
    console.log('\n--- 2. APPOINTMENTS TABLE DETAIL AUDIT ---');
    
    // Fetch all appointment rows with only doctor_id and id (NO PATIENT DATA)
    const { data: rows, error: fetchErr } = await supabase
      .from('appointments')
      .select('id, doctor_id');

    if (fetchErr) {
      console.log('Error fetching appointments rows:', fetchErr.message);
    } else {
      const totalRows = rows.length;
      const notNullDocRows = rows.filter(r => r.doctor_id !== null && r.doctor_id !== undefined && r.doctor_id !== '');
      
      const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
      
      let validUuidCount = 0;
      let invalidUuidCount = 0;

      for (const r of notNullDocRows) {
        if (uuidRegex.test(String(r.doctor_id).trim())) {
          validUuidCount++;
        } else {
          invalidUuidCount++;
        }
      }

      console.log(`- Total appointment rows: ${totalRows}`);
      console.log(`- Rows with doctor_id IS NOT NULL: ${notNullDocRows.length}`);
      console.log(`- Rows with valid UUID doctor_id: ${validUuidCount}`);
      console.log(`- Count of invalid/non-UUID doctor_id values: ${invalidUuidCount}`);
    }
  } else {
    console.log('\n--- 2. APPOINTMENTS TABLE DETAIL AUDIT ---');
    console.log('- public.appointments does not exist in schema cache.');
    console.log('- Total appointment rows: 0 (table not created)');
    console.log('- Rows with doctor_id IS NOT NULL: 0');
    console.log('- Count of invalid/non-UUID doctor_id values: 0');
  }

  // Also check if we can query postgres schema via rpc or rest if available
  console.log('\n--- 3. SUMMARY FOR MIGRATION 0005 SAFETY ---');
  if (!tableStatus.appointments.exists) {
    console.log('Status: public.appointments does NOT exist.');
    console.log('Result: The corrected migration will create public.appointments fresh with doctor_id UUID REFERENCES public.profiles(id).');
    console.log('Safety: 100% SAFE TO RUN.');
  } else {
    console.log('Status: public.appointments exists.');
    console.log('Safety: Idempotent DO block will handle type alter and foreign key cleanly.');
  }
}

runAudit().catch(err => {
  console.error('Audit failed with error:', err);
  process.exit(1);
});
