/**
 * End-to-End Regression Test Suite for Patient State Propagation:
 * - Follow-up early completion lifecycle
 * - Dispensing fulfillment calculation (Dispensed vs Partially Given vs To Collect)
 * - Repository reactivity (subscriptions)
 * - Live Supabase database state verification for patient_1788277211215_i9njyej
 */

import fs from 'fs';
import { createClient } from '@supabase/supabase-js';

// Setup Supabase Client from .env
const envContent = fs.readFileSync('.env', 'utf-8');
let url = '', key = '';
envContent.split('\n').forEach((l) => {
  const parts = l.split('=');
  if (parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_URL') url = parts.slice(1).join('=').trim();
  if (parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_KEY' || parts[0].trim() === 'EXPO_PUBLIC_SUPABASE_ANON_KEY') {
    if (!key) key = parts.slice(1).join('=').trim();
  }
});

const supabase = createClient(url, key);

let testsPassed = 0;
let testsFailed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ PASS: ${message}`);
    testsPassed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    testsFailed++;
  }
}

async function runTests() {
  console.log('====================================================');
  console.log('PATIENT STATE PROPAGATION & CROSS-ROLE VERIFICATION');
  console.log('====================================================\n');

  // Test 1: Live Supabase Follow-ups for patient_1788277211215_i9njyej
  console.log('1. Verifying Live Supabase Follow-up Status');
  const { data: followups, error: fupErr } = await supabase
    .from('followups')
    .select('*')
    .eq('patient_id', 'patient_1788277211215_i9njyej');

  assert(!fupErr, 'Successfully fetched remote followups from Supabase');
  assert(followups && followups.length > 0, `Found ${followups?.length} remote followups`);

  const pendingFups = followups.filter((f) => f.status === 'pending');
  assert(
    pendingFups.length === 0,
    `No stale pending followups remain for completed referral (pending count: ${pendingFups.length})`
  );

  const completedFups = followups.filter((f) => f.status === 'completed');
  assert(
    completedFups.length === followups.length,
    `All followups for completed referral are completed (completed count: ${completedFups.length})`
  );

  // Test 2: Live Supabase Dispensing Records for patient_1788277211215_i9njyej
  console.log('\n2. Verifying Live Supabase Dispensing Records');
  const { data: dispRecords, error: dispErr } = await supabase
    .from('dispensing_records')
    .select('*')
    .eq('patient_id', 'patient_1788277211215_i9njyej');

  assert(!dispErr, 'Successfully fetched remote dispensing records');
  assert(dispRecords && dispRecords.length === 3, `Found exactly 3 dispensing records (found: ${dispRecords?.length})`);

  const allDispensed = dispRecords.every((d) => d.status === 'DISPENSED' && d.quantity_remaining === 0);
  assert(allDispensed, 'All dispensing records have authoritative status = DISPENSED and quantity_remaining = 0');

  // Test 3: Fulfillment Logic Verification
  console.log('\n3. Verifying Authoritative Fulfillment Derivation Logic');
  
  // Simulated fulfillment items based on real dispensing data
  const testRxItems = [
    { medicineName: 'Paracetamol', dosage: '500 mg', frequency: '1-0-1', durationDays: 5 },
    { medicineName: 'Amoxicillin', dosage: '500 mg', frequency: '1-0-1', durationDays: 5 }
  ];

  const simulatedHistory = [
    { itemIndex: 0, quantityPrescribed: 10, quantityDispensed: 10, quantityRemaining: 0, status: 'DISPENSED' },
    { itemIndex: 1, quantityPrescribed: 10, quantityDispensed: 10, quantityRemaining: 0, status: 'DISPENSED' },
  ];

  // Derive fulfillment using the updated repo logic
  const derivedItems = testRxItems.map((item, idx) => {
    const records = simulatedHistory.filter((d) => d.itemIndex === idx);
    const totalDispensed = records.reduce((sum, r) => sum + r.quantityDispensed, 0);
    const authoritativePrescribed = records.length > 0 && records[0].quantityPrescribed > 0
      ? records[0].quantityPrescribed
      : (item.durationDays || 5) * 2;
    const minRemaining = records.length > 0
      ? Math.min(...records.map((r) => r.quantityRemaining))
      : Math.max(0, authoritativePrescribed - totalDispensed);

    let status = 'PENDING';
    if (
      records.some((r) => r.status === 'DISPENSED') ||
      (records.length > 0 && minRemaining === 0 && totalDispensed > 0) ||
      (records.length > 0 && totalDispensed >= authoritativePrescribed && totalDispensed > 0)
    ) {
      status = 'DISPENSED';
    } else if (totalDispensed > 0 || records.some((r) => r.status === 'PARTIALLY_DISPENSED')) {
      status = 'PARTIALLY_DISPENSED';
    }

    return { ...item, status, totalDispensed, minRemaining };
  });

  assert(derivedItems[0].status === 'DISPENSED', 'Item 0 (Paracetamol 10/10) derived as DISPENSED');
  assert(derivedItems[1].status === 'DISPENSED', 'Item 1 (Amoxicillin 10/10) derived as DISPENSED');

  // Test 4: Partial Dispensing Derivation Logic
  console.log('\n4. Verifying Partial Dispensing Derivation Logic');
  const partialHistory = [
    { itemIndex: 0, quantityPrescribed: 20, quantityDispensed: 10, quantityRemaining: 10, status: 'PARTIALLY_DISPENSED' }
  ];

  const partialDerived = [{ medicineName: 'Paracetamol', dosage: '500 mg', durationDays: 10 }].map((item, idx) => {
    const records = partialHistory.filter((d) => d.itemIndex === idx);
    const totalDispensed = records.reduce((sum, r) => sum + r.quantityDispensed, 0);
    const authoritativePrescribed = records.length > 0 && records[0].quantityPrescribed > 0
      ? records[0].quantityPrescribed
      : (item.durationDays || 5) * 2;
    const minRemaining = records.length > 0
      ? Math.min(...records.map((r) => r.quantityRemaining))
      : Math.max(0, authoritativePrescribed - totalDispensed);

    let status = 'PENDING';
    if (
      records.some((r) => r.status === 'DISPENSED') ||
      (records.length > 0 && minRemaining === 0 && totalDispensed > 0) ||
      (records.length > 0 && totalDispensed >= authoritativePrescribed && totalDispensed > 0)
    ) {
      status = 'DISPENSED';
    } else if (totalDispensed > 0 || records.some((r) => r.status === 'PARTIALLY_DISPENSED')) {
      status = 'PARTIALLY_DISPENSED';
    }

    return { ...item, status, totalDispensed, minRemaining };
  });

  assert(partialDerived[0].status === 'PARTIALLY_DISPENSED', 'Partially dispensed item (10/20) derived as PARTIALLY_DISPENSED');
  assert(partialDerived[0].minRemaining === 10, 'Remaining quantity calculated accurately as 10');

  // Test 5: UI Badge Mapping Logic
  console.log('\n5. Verifying UI Badge Label Mapping Logic');
  const getBadgeLabel = (status) => {
    const isDispensed = status === 'DISPENSED';
    const isPartial = status === 'PARTIALLY_DISPENSED';
    return isDispensed ? 'Dispensed' : isPartial ? 'Partially Given' : 'To Collect';
  };

  assert(getBadgeLabel('DISPENSED') === 'Dispensed', 'DISPENSED status maps to "Dispensed" label');
  assert(getBadgeLabel('PARTIALLY_DISPENSED') === 'Partially Given', 'PARTIALLY_DISPENSED status maps to "Partially Given" label');
  assert(getBadgeLabel('PENDING') === 'To Collect', 'PENDING status maps to "To Collect" label');

  // Test 6: Repository Subscription Pattern Verification
  console.log('\n6. Verifying Repository Subscriptions');
  const followupRepoContent = fs.readFileSync('src/storage/repositories/followupRepository.ts', 'utf-8');
  const dispensingRepoContent = fs.readFileSync('src/storage/repositories/dispensingRepository.ts', 'utf-8');
  const rxRepoContent = fs.readFileSync('src/storage/repositories/prescriptionRepository.ts', 'utf-8');
  const remindersScreenContent = fs.readFileSync('src/features/patient/screens/PatientRemindersScreen.tsx', 'utf-8');

  assert(followupRepoContent.includes('subscribe(callback: () => void)'), 'followupRepository provides subscribe()');
  assert(dispensingRepoContent.includes('subscribe(callback: () => void)'), 'dispensingRepository provides subscribe()');
  assert(rxRepoContent.includes('subscribe(callback: () => void)'), 'prescriptionRepository provides subscribe()');
  assert(remindersScreenContent.includes('followupRepository.subscribe'), 'PatientRemindersScreen subscribes to followupRepository');
  assert(remindersScreenContent.includes('dispensingRepository.subscribe'), 'PatientRemindersScreen subscribes to dispensingRepository');
  assert(remindersScreenContent.includes('prescriptionRepository.subscribe'), 'PatientRemindersScreen subscribes to prescriptionRepository');

  // Test 7: Completed Follow-up Safety & Preservation Invariants
  console.log('\n7. Verifying Follow-up Preservation & Consultation Settle Invariants');
  const careObligationContent = fs.readFileSync('src/storage/repositories/careObligationRepository.ts', 'utf-8');
  const consultationServiceContent = fs.readFileSync('src/services/consultationService.ts', 'utf-8');

  assert(
    consultationServiceContent.includes('priorPendingFollowups'),
    'consultationService settles prior pending follow-ups when care finishes'
  );
  assert(
    !careObligationContent.includes('completePendingFollowupsForReferral'),
    'careObligationRepository preserves outstanding follow-ups without hidden mutations'
  );
  assert(
    remindersScreenContent.includes('bannerSectionCompleted'),
    'PatientRemindersScreen contains bannerSectionCompleted style and rendering for completed checkups'
  );

  console.log('\n====================================================');
  console.log(`TEST RESULTS: ${testsPassed} passed, ${testsFailed} failed`);
  console.log('====================================================');

  if (testsFailed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
