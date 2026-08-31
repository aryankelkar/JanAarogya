/**
 * Live Supabase Cloud Persistence & Data Integrity Verification Script
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function testSupabase() {
  console.log('Connecting to Supabase at:', SUPABASE_URL);
  
  // Test connection on public tables
  const tables = [
    'facilities',
    'profiles',
    'patients',
    'account_patients',
    'encounters',
    'vitals',
    'symptoms',
    'risk_assessments',
    'referrals',
    'referral_status_history',
    'consultation_messages',
    'prescriptions',
    'followups',
    'care_gaps',
    'audit_events',
    'notifications_reminders',
  ];

  for (const table of tables) {
    try {
      const { data, error, count } = await supabase
        .from(table)
        .select('*', { count: 'exact', head: true });
      
      if (error) {
        console.log(`Table [${table}]: Error/RLS ->`, error.message, `(Code: ${error.code})`);
      } else {
        console.log(`Table [${table}]: OK (Row count: ${count ?? 'N/A'})`);
      }
    } catch (err) {
      console.log(`Table [${table}]: Exception ->`, err.message);
    }
  }
}

testSupabase();
