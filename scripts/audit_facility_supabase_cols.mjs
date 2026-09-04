import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function probeTableCols(tableName, candidateCols) {
  console.log(`\nProbing columns for '${tableName}'...`);
  const workingCols = [];
  for (const col of candidateCols) {
    const { error } = await supabase.from(tableName).select(col).limit(1);
    if (!error) {
      workingCols.push(col);
    } else {
      // console.log(`  ❌ ${col}: ${error.message}`);
    }
  }
  console.log(`Verified columns on public.${tableName} (${workingCols.length}):`, workingCols.join(', '));
}

async function run() {
  const facCols = [
    'id', 'name', 'official_name', 'normalized_name', 'facility_code', 'type',
    'department_authority', 'ownership', 'status', 'state', 'district', 'district_code',
    'taluka', 'block', 'village', 'locality', 'address', 'pincode', 'latitude', 'longitude',
    'coordinate_source', 'coordinate_method', 'coordinate_confidence', 'coordinate_verified_at',
    'phone', 'emergency_phone', 'email', 'parent_facility_id', 'referral_level', 'bed_capacity',
    'emergency_available', 'telemedicine_available', 'diagnostics_available', 'pharmacy_available',
    'ambulance_available', 'women_services', 'maternal_services', 'child_services',
    'specialist_services', 'source_name', 'source_authority', 'source_url', 'source_reference',
    'source_date', 'source_last_updated', 'imported_at', 'retrieved_at', 'verified_at',
    'version', 'created_at', 'updated_at'
  ];

  const capCols = [
    'id', 'facility_id', 'capability_type', 'capability_code', 'available',
    'source_url', 'source_date', 'verified_at', 'version', 'created_at', 'updated_at'
  ];

  await probeTableCols('facilities', facCols);
  await probeTableCols('facility_capabilities', capCols);
}

run();
