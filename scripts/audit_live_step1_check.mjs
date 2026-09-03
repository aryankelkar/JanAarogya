import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

const envContent = fs.readFileSync('.env', 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k) env[k.trim()] = v.join('=').trim();
});

const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_KEY;

const supabase = createClient(url, key);

async function checkLive() {
  console.log('=== STEP 1: LIVE SUPABASE STATE AUDIT ===\n');

  // 1 & 2: public.users
  const { data: uData, error: uErr, count: uCount } = await supabase
    .from('users')
    .select('*', { count: 'exact' })
    .limit(1);

  if (uErr) {
    console.log('1. public.users:', uErr.message);
  } else {
    console.log(`1. public.users: EXISTS (count: ${uCount})`);
    if (uData.length > 0) {
      console.log('   Columns in users:', Object.keys(uData[0]));
    } else {
      // Test columns by selecting known names
      const cols = ['id', 'name', 'role', 'phone', 'email', 'staff_identifier', 'facility_id', 'assigned_catchment', 'assigned_block', 'administrative_scope', 'status', 'created_at', 'updated_at'];
      const { data: testCols, error: tcErr } = await supabase.from('users').select(cols.join(',')).limit(0);
      if (!tcErr) {
        console.log('   Columns in users verified:', cols.join(', '));
      } else {
        console.log('   Column check error:', tcErr.message);
      }
    }
  }

  // 3 & 4: public.profiles
  const { data: pData, error: pErr, count: pCount } = await supabase
    .from('profiles')
    .select('*', { count: 'exact' })
    .limit(1);

  if (pErr) {
    console.log('3. public.profiles:', pErr.message);
  } else {
    console.log(`3. public.profiles: EXISTS (count: ${pCount})`);
    const pCols = ['id', 'role', 'name', 'email', 'phone', 'staff_identifier', 'specialization', 'facility_id', 'assigned_catchment', 'assigned_block', 'administrative_scope', 'status', 'created_at', 'updated_at'];
    const { data: testPCols, error: tpErr } = await supabase.from('profiles').select(pCols.join(',')).limit(0);
    if (!tpErr) {
      console.log('   Canonical columns in profiles verified:', pCols.join(', '));
    } else {
      console.log('   Profile column check notice:', tpErr.message);
    }
  }

  // 6 & 7 & 13: clinical_documents
  const { data: cdData, error: cdErr, count: cdCount } = await supabase
    .from('clinical_documents')
    .select('*', { count: 'exact' });

  if (cdErr) {
    console.log(`6. clinical_documents: DOES NOT EXIST or query error (${cdErr.code}): ${cdErr.message}`);
  } else {
    console.log(`6. clinical_documents: EXISTS (Row count: ${cdCount})`);
    const cdCols = ['id', 'patient_id', 'encounter_id', 'prescription_id', 'document_type', 'local_path', 'remote_storage_key', 'mime_type', 'file_size', 'checksum', 'captured_by', 'facility_id', 'version', 'is_deleted', 'created_at', 'updated_at'];
    const { error: cdColErr } = await supabase.from('clinical_documents').select(cdCols.join(',')).limit(0);
    if (!cdColErr) {
      console.log('   All 16 columns verified in clinical_documents');
    } else {
      console.log('   Column check notice in clinical_documents:', cdColErr.message);
    }
  }

  // 9, 10, 14: storage bucket 'clinical-documents'
  console.log('\n--- STORAGE BUCKET AUDIT ---');
  const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
  if (bErr) {
    console.log('Error listing buckets:', bErr.message);
  } else {
    const cdBucket = buckets.find(b => b.id === 'clinical-documents' || b.name === 'clinical-documents');
    if (cdBucket) {
      console.log(`9. Bucket 'clinical-documents': EXISTS`);
      console.log(`10. Bucket is public: ${cdBucket.public} (Private = ${!cdBucket.public})`);
    } else {
      console.log(`9. Bucket 'clinical-documents': DOES NOT EXIST in buckets list. Available buckets:`, buckets.map(b => b.id));
    }
  }

  // 14. Check if objects exist in bucket
  const { data: objects, error: objErr } = await supabase.storage.from('clinical-documents').list();
  if (objErr) {
    console.log('14. Listing objects in clinical-documents:', objErr.message);
  } else {
    console.log(`14. Objects count in root of clinical-documents: ${objects.length}`);
  }
}

checkLive().catch(console.error);
