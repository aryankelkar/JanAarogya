import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://nvmmggmyzivmdyiylfip.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_DhatrAH2ejn-viqci7HlSg_-RdSb7E_';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function executeCleanReset() {
  console.log('====================================================');
  console.log('JAN-AAROGYA: CLEAN SUPABASE PRODUCTION RESET');
  console.log('====================================================');

  const deletionReport = [];

  // Step 1: Delete Prescriptions
  console.log('Step 1: Deleting obsolete demo prescriptions...');
  const { data: rxBefore, error: rxErr0 } = await supabase.from('prescriptions').select('id');
  if (rxErr0) {
    console.error('Error fetching prescriptions:', rxErr0);
  } else if (rxBefore && rxBefore.length > 0) {
    const ids = rxBefore.map(r => r.id);
    const { error: rxErr } = await supabase.from('prescriptions').delete().in('id', ids);
    if (rxErr) console.error('Error deleting prescriptions:', rxErr);
    else deletionReport.push({ table: 'prescriptions', deleted: ids.length, ids });
  } else {
    deletionReport.push({ table: 'prescriptions', deleted: 0 });
  }

  // Step 2: Delete Referrals
  console.log('Step 2: Deleting obsolete demo referrals...');
  const { data: refBefore, error: refErr0 } = await supabase.from('referrals').select('id');
  if (refErr0) {
    console.error('Error fetching referrals:', refErr0);
  } else if (refBefore && refBefore.length > 0) {
    const ids = refBefore.map(r => r.id);
    const { error: refErr } = await supabase.from('referrals').delete().in('id', ids);
    if (refErr) console.error('Error deleting referrals:', refErr);
    else deletionReport.push({ table: 'referrals', deleted: ids.length, ids });
  } else {
    deletionReport.push({ table: 'referrals', deleted: 0 });
  }

  // Step 3: Delete Encounters
  console.log('Step 3: Deleting obsolete demo encounters...');
  const { data: encBefore, error: encErr0 } = await supabase.from('encounters').select('id');
  if (encErr0) {
    console.error('Error fetching encounters:', encErr0);
  } else if (encBefore && encBefore.length > 0) {
    const ids = encBefore.map(r => r.id);
    const { error: encErr } = await supabase.from('encounters').delete().in('id', ids);
    if (encErr) console.error('Error deleting encounters:', encErr);
    else deletionReport.push({ table: 'encounters', deleted: ids.length, ids });
  } else {
    deletionReport.push({ table: 'encounters', deleted: 0 });
  }

  // Step 4: Delete Patients
  console.log('Step 4: Deleting obsolete demo patients...');
  const { data: patBefore, error: patErr0 } = await supabase.from('patients').select('id');
  if (patErr0) {
    console.error('Error fetching patients:', patErr0);
  } else if (patBefore && patBefore.length > 0) {
    const ids = patBefore.map(r => r.id);
    const { error: patErr } = await supabase.from('patients').delete().in('id', ids);
    if (patErr) console.error('Error deleting patients:', patErr);
    else deletionReport.push({ table: 'patients', deleted: ids.length, ids });
  } else {
    deletionReport.push({ table: 'patients', deleted: 0 });
  }

  console.log('\n--- Deletion Summary ---');
  console.log(JSON.stringify(deletionReport, null, 2));

  // Step 5: Verify Post-Cleanup State
  console.log('\n--- Post-Cleanup Verification Audit ---');
  const auditTables = [
    'users',
    'patients',
    'encounters',
    'vitals',
    'symptoms',
    'prescriptions',
    'referrals',
    'followups',
    'care_gaps',
    'households',
  ];

  const postCounts = {};
  for (const t of auditTables) {
    const { data, count, error } = await supabase.from(t).select('*', { count: 'exact' });
    if (!error) {
      postCounts[t] = count ?? data?.length ?? 0;
    } else {
      postCounts[t] = `Error: ${error.message}`;
    }
  }

  console.log('Post-cleanup table counts:', JSON.stringify(postCounts, null, 2));
}

executeCleanReset();
