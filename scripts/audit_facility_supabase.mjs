import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function checkTable(tableName) {
  const { data, error, count } = await supabase.from(tableName).select('*', { count: 'exact' }).limit(3);
  if (error) {
    console.log(`Table '${tableName}': ERROR -> ${error.message} (${error.code})`);
    return null;
  }
  console.log(`Table '${tableName}': OK (${count} rows)`);
  if (data && data.length > 0) {
    console.log(`  Sample keys for '${tableName}':`, Object.keys(data[0]).join(', '));
  }
  return data;
}

async function run() {
  console.log('--- AUDITING SUPABASE FACILITY TABLES ---');
  await checkTable('facilities');
  await checkTable('facility_capabilities');
  await checkTable('facility_capacity');
  await checkTable('facility_locations');
  await checkTable('facility_sources');
  await checkTable('facility_source_records');
}

run();
