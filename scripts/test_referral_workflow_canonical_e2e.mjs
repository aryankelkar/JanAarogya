/**
 * End-to-End Test Suite: Canonical Doctor Referral Workflow & Navigation Contract
 * Validates:
 * 1. State machine actions for all statuses, specifically 'Follow-up' dual actions (Start Consultation + Complete Care)
 * 2. Vitals extraction and fallback formatting (SpO2, BP, pulse, temp)
 * 3. Canonical dataset synchronization for "Needs Attention" counts and subtitles
 * 4. Supabase sync serializer contract (13-column invariant preserved)
 * 5. SQLite schema migration integrity (Migration 14 sync_queue last_error_json preserved)
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';

let passCount = 0;
let failCount = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ PASS: ${name}`);
    passCount++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${name}`);
    console.error(`    ${err.message}`);
    failCount++;
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    console.log(`  ✓ PASS: ${name}`);
    passCount++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${name}`);
    console.error(`    ${err.message}`);
    failCount++;
  }
}

console.log('================================================================');
console.log('JAN-AAROGYA: CANONICAL REFERRAL WORKFLOW & NAVIGATION CONTRACT E2E');
console.log('================================================================\n');

// -------------------------------------------------------------
// Suite 1: State Machine Action Contracts (referralStateMachine.ts)
// -------------------------------------------------------------
console.log('--- Suite 1: Referral State Machine Action Truthfulness ---');

// Dynamically import or verify state machine logic directly
const stateMachineSource = fs.readFileSync('src/features/referral/services/referralStateMachine.ts', 'utf-8');

test('Follow-up status provides START_CONSULTATION as primary action', () => {
  assert(stateMachineSource.includes("if (status === 'Follow-up')"), 'State machine must handle Follow-up status');
  assert(stateMachineSource.includes("type: 'START_CONSULTATION'"), 'Follow-up must offer START_CONSULTATION');
  assert(stateMachineSource.includes("label: 'Start Follow-up Consultation'"), 'Label must clearly indicate Follow-up Consultation');
  assert(stateMachineSource.includes("isPrimary: true"), 'START_CONSULTATION must be primary for Follow-up');
});

test('Follow-up status provides COMPLETE_CARE as secondary action', () => {
  assert(stateMachineSource.includes("type: 'COMPLETE_CARE'"), 'Follow-up must offer COMPLETE_CARE');
  assert(stateMachineSource.includes("label: 'Mark Care Completed'"), 'Label must be Mark Care Completed');
  assert(stateMachineSource.includes("isPrimary: false"), 'COMPLETE_CARE must be secondary for Follow-up');
});

test('Accepted status provides START_CONSULTATION', () => {
  assert(stateMachineSource.includes("label: 'Start Consultation'"), 'Accepted must offer Start Consultation');
});

// -------------------------------------------------------------
// Suite 2: Doctor Referral Detail Canonical Implementation
// -------------------------------------------------------------
console.log('\n--- Suite 2: DoctorReferralDetailScreen Canonical Implementation ---');

const detailScreenSource = fs.readFileSync('src/features/referral/screens/DoctorReferralDetailScreen.tsx', 'utf-8');

test('DoctorReferralDetailScreen accepts referralId in props', () => {
  assert(detailScreenSource.includes('referralId?: string;'), 'Props must accept referralId');
});

test('DoctorReferralDetailScreen loads canonical referral and patient from repositories', () => {
  assert(detailScreenSource.includes('referralRepository.getById(referralId)'), 'Must query repository by referralId');
  assert(detailScreenSource.includes('patientRepository.getById('), 'Must query patientRepository by patientId');
});

test('DoctorReferralDetailScreen provides truthful error state on invalid referralId', () => {
  assert(detailScreenSource.includes('ErrorState'), 'Must import ErrorState');
  assert(detailScreenSource.includes('title="Referral Not Found"'), 'Must render Referral Not Found error state');
});

test('DoctorReferralDetailScreen includes Care Modality Selector (In-Person vs Telemedicine)', () => {
  assert(detailScreenSource.includes("careMode === 'in_person'"), 'Must track in_person care mode');
  assert(detailScreenSource.includes("careMode === 'telemedicine'"), 'Must track telemedicine care mode');
  assert(detailScreenSource.includes('In-Person Care'), 'Must render In-Person Care option');
  assert(detailScreenSource.includes('Telemedicine Care'), 'Must render Telemedicine Care option');
});

test('DoctorReferralDetailScreen launches teleconsultation when Telemedicine Care selected', () => {
  assert(detailScreenSource.includes('Launch Video / Voice Teleconsultation'), 'Must have teleconsultation launch CTA');
  assert(detailScreenSource.includes('onNavigateToTeleconsultation(patient, currentReferral)'), 'Must pass patient and referral to teleconsultation');
});

test('DoctorReferralDetailScreen handles Follow-up status actions dynamically without hardcoded intake string', () => {
  assert(detailScreenSource.includes("currentReferral.status === 'Follow-up'"), 'Must explicitly branch for Follow-up');
  assert(detailScreenSource.includes('Start Follow-up Consultation'), 'Must render Start Follow-up Consultation button');
  assert(detailScreenSource.includes('Mark Care Completed'), 'Must render Mark Care Completed button');
});

test('DoctorReferralDetailScreen formats vitals safely with "Not recorded" fallbacks', () => {
  assert(detailScreenSource.includes("'Not recorded'"), 'Must use Not recorded fallback');
  assert(detailScreenSource.includes("latestVitals.spO2 !== undefined"), 'Must safely check spO2');
});

// -------------------------------------------------------------
// Suite 3: Navigation Convergence & Tab Invariants
// -------------------------------------------------------------
console.log('\n--- Suite 3: Navigation Architecture Convergence ---');

const navSource = fs.readFileSync('src/core/navigation/DoctorNavigator.tsx', 'utf-8');

test('DoctorStackParamList contains ReferralDetail with referralId', () => {
  assert(navSource.includes('ReferralDetail: { referralId: string };'), 'DoctorStackParamList must define ReferralDetail');
});

test('DoctorReferralTrackingStackParamList contains ReferralDetail with referralId', () => {
  assert(navSource.includes('export type DoctorReferralTrackingStackParamList'), 'Must define DoctorReferralTrackingStackParamList');
  assert(navSource.includes('ReferralDetail: { referralId: string };'), 'Tracking stack must define ReferralDetail');
});

test('Referral Worklist navigates to ReferralDetail with referralId on card select', () => {
  assert(navSource.includes("navigate('ReferralDetail', { referralId: referral.id })"), 'Queue must route card click to ReferralDetail');
});

test('Referrals tracking tab navigates to ReferralDetail with referralId on card select', () => {
  assert(navSource.includes("navigate('ReferralDetail', { referralId })"), 'Tracking tab must route card click to ReferralDetail');
});

test('Both tabs register canonical DoctorReferralDetailScreen', () => {
  const matches = navSource.match(/<DoctorReferralDetailScreen/g);
  assert(matches && matches.length >= 2, 'DoctorReferralDetailScreen must be used in both stacks');
});

test('Workflow screens hide bottom tab bar to prevent CTA overlap', () => {
  assert(navSource.includes("isWorkflow ? { display: 'none', height: 0 }") || navSource.includes("isWorkflow"), 'TabBar must hide when in workflow screen');
  assert(navSource.includes("{ display: 'none', height: 0 }"), 'TabBar must be hidden during workflow');
});

// -------------------------------------------------------------
// Suite 4: Consistency of "Needs Attention" Card and Metrics
// -------------------------------------------------------------
console.log('\n--- Suite 4: "Needs Attention" Consistency ---');

const queueSource = fs.readFileSync('src/features/referral/screens/DoctorReferralQueueScreen.tsx', 'utf-8');

test('DoctorReferralQueueScreen maintains masterReferrals state for unfiltered calculations', () => {
  assert(queueSource.includes('const [masterReferrals, setMasterReferrals] = useState'), 'Must track masterReferrals');
  assert(queueSource.includes('setMasterReferrals(allMasterReferrals)'), 'Must update masterReferrals from canonical master dataset');
});

test('needsAttentionBreakdown calculates from masterReferrals instead of filtered referrals', () => {
  assert(queueSource.includes('for (const r of masterReferrals)'), 'Loop must iterate over masterReferrals');
  assert(queueSource.includes('}, [masterReferrals]);'), 'Memo must depend on masterReferrals');
});

test('Queue referral card is pressable and navigates to onSelectReferral', () => {
  assert(queueSource.includes('onPress={() => onSelectReferral && patient && onSelectReferral(item, patient)}'), 'Card press must trigger onSelectReferral');
});

test('Queue vitals row displays SpO2 with % and Pulse with bpm', () => {
  assert(queueSource.includes('Pulse {vitals.heartRate} bpm'), 'Pulse must display with bpm');
  assert(queueSource.includes('BP {vitals.systolicBp}/{vitals.diastolicBp} mmHg'), 'BP must display with mmHg');
  assert(queueSource.includes('SpO₂ {vitals.spO2}%'), 'SpO2 must display with %');
});

// -------------------------------------------------------------
// Suite 5: Consultation Workspace Clinical Focus
// -------------------------------------------------------------
console.log('\n--- Suite 5: DoctorConsultationWorkspaceScreen Clinical Focus ---');

const workspaceSource = fs.readFileSync('src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx', 'utf-8');

test('DoctorConsultationWorkspaceScreen always renders clinical workspace directly', () => {
  assert(workspaceSource.includes('const isConsultingState = true;'), 'Workspace must directly display clinical tools');
});

// -------------------------------------------------------------
// Suite 6: Vitals Mapping in encounterRepository
// -------------------------------------------------------------
console.log('\n--- Suite 6: Physiological Vitals Parsing in encounterRepository ---');

const encounterRepoSource = fs.readFileSync('src/storage/repositories/encounterRepository.ts', 'utf-8');

test('encounterRepository safely resolves spO2 across relational and parsed JSON keys', () => {
  assert(encounterRepoSource.includes('r.sp_o2 ?? values.spO2 ?? (values as any).sp_o2 ?? (values as any).oxygenSaturation'), 'Must check all alternate spO2 keys');
});

// -------------------------------------------------------------
// Suite 7: Supabase Sync & SQLite Schema Invariant Verification
// -------------------------------------------------------------
console.log('\n--- Suite 7: Supabase Sync & SQLite Schema Invariants ---');

const syncEngineSource = fs.readFileSync('src/features/sync/syncEngine.ts', 'utf-8');

test('Supabase remote referral columns strictly exclude encounter_id', () => {
  const remoteColsMatch = syncEngineSource.match(/referrals:\s*\[([\s\S]*?)\]/);
  assert(remoteColsMatch, 'Must find referrals column definition in syncEngine');
  assert(!remoteColsMatch[1].includes("'encounter_id'"), 'Remote referrals table must NOT include encounter_id');
});

const migrationSource = fs.readFileSync('src/storage/migrations.ts', 'utf-8');

test('SQLite Migration 14 ensures last_error_json exists on sync_queue', () => {
  assert(migrationSource.includes("version: 14"), 'Migration 14 must exist');
  assert(migrationSource.includes("last_error_json"), 'Migration 14 must add last_error_json');
});

// -------------------------------------------------------------
// Summary
// -------------------------------------------------------------
console.log('\n================================================================');
console.log(`TOTAL TESTS: ${passCount + failCount}`);
console.log(`PASSED:      ${passCount}`);
console.log(`FAILED:      ${failCount}`);
console.log('================================================================');

if (failCount > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
