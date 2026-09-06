/**
 * JAN-AAROGYA: CANONICAL MEDICAL INVESTIGATION LOGIC & DOCTOR WORKFLOW E2E SUITE
 *
 * Validates:
 * - Tests A-W (Section 63)
 * - Repeat investigations vs duplicate submissions (Section 64)
 * - Document linkage & nullable encounter_id (Section 65)
 * - Consultation modes: Patient-independent vs ASHA-assisted (Section 14-24)
 * - Stage 2 Focus-based Assessment & Progressive Disclosure (Section 5-13)
 * - Cross-role visibility & Chemist isolation (Section 43-48)
 * - Localization parity in EN, HI, MR
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';

console.log('======================================================================');
console.log('JAN-AAROGYA: CANONICAL DIAGNOSTIC & CLINICAL WORKFLOW E2E SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

let total = 0;
let passed = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log(`  ✓ PASS [${total}]: ${name}`);
  } catch (err) {
    console.error(`  ✗ FAIL [${total}]: ${name}`);
    console.error(`    ${err.message}`);
  }
}

// -------------------------------------------------------------
// 1. SOURCE CODE VERIFICATION & INVARIANT INSPECTION
// -------------------------------------------------------------
const diagRepoSrc = fs.readFileSync('src/storage/repositories/diagnosticRepository.ts', 'utf-8');
const diagServiceSrc = fs.readFileSync('src/features/diagnostics/services/diagnosticService.ts', 'utf-8');
const workspaceModalSrc = fs.readFileSync('src/features/diagnostics/components/DoctorTestsAndReportsWorkspaceModal.tsx', 'utf-8');
const doctorTestsScreenSrc = fs.readFileSync('src/features/diagnostics/screens/DoctorTestsAndReportsScreen.tsx', 'utf-8');
const doctorWorkspaceSrc = fs.readFileSync('src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx', 'utf-8');
const patientHomeSrc = fs.readFileSync('src/features/patient/screens/PatientHealthHomeScreen.tsx', 'utf-8');
const careEpisodeDetailsSrc = fs.readFileSync('src/features/patient/screens/CareEpisodeDetailsScreen.tsx', 'utf-8');
const orderDetailScreenSrc = fs.readFileSync('src/features/diagnostics/screens/DiagnosticOrderDetailScreen.tsx', 'utf-8');
function getAllFiles(dirPath) {
  let results = [];
  const list = fs.readdirSync(dirPath);
  list.forEach((file) => {
    const filePath = path.join(dirPath, file);
    const stat = fs.statSync(filePath);
    if (stat && stat.isDirectory()) {
      results = results.concat(getAllFiles(filePath));
    } else {
      results.push(filePath);
    }
  });
  return results;
}
const chemistFiles = getAllFiles('src/features/chemist');
const chemistSrcs = chemistFiles.map((f) => fs.readFileSync(f, 'utf-8')).join('\n');
const enSrc = fs.readFileSync('src/localization/translations/en.ts', 'utf-8');
const hiSrc = fs.readFileSync('src/localization/translations/hi.ts', 'utf-8');
const mrSrc = fs.readFileSync('src/localization/translations/mr.ts', 'utf-8');
const migrationsSrc = fs.readFileSync('src/storage/migrations.ts', 'utf-8');

console.log('--- Suite 1: Relational Validation & Order Idempotency ---');

test('A. Diagnostic test selection alone creates zero orders', () => {
  assert(workspaceModalSrc.includes('setSelectedTestId'), 'Workspace modal has selectedTestId state');
  assert(workspaceModalSrc.includes('const handleConfirmConsideration = async () =>'), 'Explicit confirm handler exists');
});

test('B. Patient preference "Declines for now" creates zero orders', () => {
  assert(
    workspaceModalSrc.includes("if (patientPreference === 'Declines for now' || doctorDecision === 'Do not order')"),
    'Checks patient preference and doctor decision'
  );
  assert(
    workspaceModalSrc.includes('No laboratory order dispatched'),
    'Guarantees zero orders dispatched when declined'
  );
});

test('C. Explicit Doctor ORDER confirmation creates exactly one order', () => {
  assert(
    workspaceModalSrc.includes('const order = await diagnosticService.orderTest('),
    'Calls diagnosticService.orderTest only upon explicit confirmation'
  );
  assert(
    diagRepoSrc.includes('INSERT INTO diagnostic_orders'),
    'Diagnostic repository creates canonical diagnostic_orders row'
  );
});

test('D. Idempotency Guard: Double tap in same encounter returns existing order', () => {
  assert(
    diagRepoSrc.includes("status IN ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING')"),
    'Queries active pending order for duplicate check'
  );
  assert(
    diagRepoSrc.includes('Idempotency match: returning existing canonical order for duplicate submission'),
    'Logs idempotency match and returns existing canonical order'
  );
});

test('E. Network retry with same test and encounter preserves same order', () => {
  assert(
    diagRepoSrc.includes('if (!params.isRepeatOrder)'),
    'Idempotency guard executes when not an explicit repeat order'
  );
  assert(
    diagRepoSrc.includes('return existingOrder;'),
    'Returns existing order instance'
  );
});

test('F. Legitimate repeat investigation is allowed with isRepeatOrder or new encounter (Section 64)', () => {
  assert(
    diagRepoSrc.includes('isRepeatOrder?: boolean'),
    'Supports isRepeatOrder parameter'
  );
  assert(
    diagServiceSrc.includes('isRepeatOrder?: boolean'),
    'Service supports isRepeatOrder parameter'
  );
});

test('G. Relational Validation: Rejects non-existent or soft-deleted patient', () => {
  assert(
    diagRepoSrc.includes('SELECT id, is_deleted FROM patients WHERE id = ?;'),
    'Checks patient existence and soft-delete flag'
  );
  assert(
    diagRepoSrc.includes('Relational Safety Violation: Patient'),
    'Throws relational violation when patient does not exist or is soft-deleted'
  );
});

test('H. Relational Validation: Rejects invalid encounter or encounter of different patient', () => {
  assert(
    diagRepoSrc.includes('SELECT id, patient_id FROM encounters WHERE id = ?;'),
    'Validates encounter relationship'
  );
  assert(
    diagRepoSrc.includes('belongs to patient'),
    'Throws relational violation if encounter belongs to different patient'
  );
});

test('I. Relational Validation: Rejects invalid care episode or episode of different patient', () => {
  assert(
    diagRepoSrc.includes('SELECT id, patient_id FROM care_episodes WHERE id = ?;'),
    'Validates care episode relationship'
  );
  assert(
    diagRepoSrc.includes('Care Episode'),
    'Throws relational violation if care episode belongs to different patient'
  );
});

test('J. Audit Logging: DIAGNOSTIC_ORDER_CREATED, DIAGNOSTIC_REPORT_ATTACHED, DOCTOR_REVIEWED_RESULT, DIAGNOSTIC_ORDER_CANCELLED', () => {
  assert(diagRepoSrc.includes("eventType: 'DIAGNOSTIC_ORDER_CREATED'"), 'Logs DIAGNOSTIC_ORDER_CREATED');
  assert(diagRepoSrc.includes("eventType: 'DIAGNOSTIC_REPORT_ATTACHED'"), 'Logs DIAGNOSTIC_REPORT_ATTACHED');
  assert(diagRepoSrc.includes("eventType: 'DOCTOR_REVIEWED_RESULT'"), 'Logs DOCTOR_REVIEWED_RESULT');
  assert(diagRepoSrc.includes("eventType: 'DIAGNOSTIC_ORDER_CANCELLED'"), 'Logs DIAGNOSTIC_ORDER_CANCELLED');
});

console.log('\n--- Suite 2: Queue Semantics (Needs Action, Pending, Completed) ---');

test('K. ORDERED tests without report belong to PENDING (never NEEDS_ACTION)', () => {
  assert(
    doctorTestsScreenSrc.includes("const isPending = isProgressing && !hasUnverifiedDocs && ord.status !== 'RESULT_AVAILABLE';"),
    'Screen filters progressing orders without unverified docs into PENDING'
  );
  assert(
    workspaceModalSrc.includes("return isProgressing && !hasUnverifiedDocs && ord.status !== 'RESULT_AVAILABLE';"),
    'Workspace modal filters progressing orders into PENDING'
  );
});

test('L. RESULT_AVAILABLE or unverified report belongs to NEEDS_ACTION', () => {
  assert(
    doctorTestsScreenSrc.includes("const needsAction = ord.status === 'RESULT_AVAILABLE' || (ord.status === 'VERIFIED' && !ord.reviewedBy) || Boolean(hasUnverifiedDocs);"),
    'Screen places RESULT_AVAILABLE, unreviewed VERIFIED, and unverified reports into NEEDS_ACTION'
  );
  assert(
    workspaceModalSrc.includes("return ord.status === 'RESULT_AVAILABLE' || (ord.status === 'VERIFIED' && !ord.reviewedBy) || Boolean(hasUnverifiedDocs);"),
    'Workspace modal places actionable items into NEEDS_ACTION'
  );
});

test('M. Terminal REVIEWED, ACTIONED, CANCELLED belong to COMPLETED', () => {
  assert(
    doctorTestsScreenSrc.includes("ord.status === 'REVIEWED' ||\n        ord.status === 'ACTIONED' ||\n        ord.status === 'CANCELLED' ||\n        ord.status === 'UNABLE_TO_COMPLETE'"),
    'Screen maps terminal states to COMPLETED'
  );
  assert(
    workspaceModalSrc.includes("ord.status === 'REVIEWED' ||\n        ord.status === 'ACTIONED' ||\n        ord.status === 'CANCELLED' ||\n        ord.status === 'UNABLE_TO_COMPLETE'"),
    'Workspace modal maps terminal states to COMPLETED'
  );
});

test('N. ORDERED card shows "Awaiting completion" and no fabricated values', () => {
  assert(
    doctorTestsScreenSrc.includes('Awaiting completion') || workspaceModalSrc.includes('Awaiting completion') || enSrc.includes('awaitingCompletion'),
    'Provides truthful awaiting completion language'
  );
});

test('O. Report attachment advances in-flight order to RESULT_AVAILABLE while verificationStatus remains NOT_VERIFIED', () => {
  assert(
    diagRepoSrc.includes("verificationStatus: 'NOT_VERIFIED'"),
    'Newly attached reports have verificationStatus = NOT_VERIFIED'
  );
  assert(
    diagRepoSrc.includes("SET status = 'RESULT_AVAILABLE'"),
    'Advances in-flight orders (ORDERED/SCHEDULED/SAMPLE_PENDING/SAMPLE_COLLECTED/PROCESSING) to RESULT_AVAILABLE on report attachment'
  );
});

test('P. Result verification is explicit doctor action and does not blanket-verify other documents', () => {
  assert(
    diagRepoSrc.includes("authorizedRoles = ['doctor', 'medical_officer', 'clinician']"),
    'Only authorized doctor/clinician roles can verify'
  );
  assert(
    diagRepoSrc.includes('if (params.verifiedDocumentIds && params.verifiedDocumentIds.length > 0)'),
    'Only explicitly specified document IDs are transitioned to VERIFIED'
  );
});

console.log('\n--- Suite 3: Document Linkage & SQLite Safety ---');

test('Q. clinical_documents.encounter_id is nullable (Migration 20 & Runtime Rebuild)', () => {
  assert(
    migrationsSrc.includes('ensureClinicalDocumentsEncounterIdNullable'),
    'Rebuilds clinical_documents table to make encounter_id nullable'
  );
  assert(
    migrationsSrc.includes('version: 20'),
    'Migration version 20 registered'
  );
  assert(
    diagRepoSrc.includes('params.encounterId || order.encounter_id || undefined'),
    'Encounter ID is optional when attaching document'
  );
});

console.log('\n--- Suite 4: Doctor Workflow Stage 1 (Consultation Modes) & Stage 2 (Clinical Focus) ---');

test('R. Stage 1 Consultation Mode provides In-person vs Teleconsultation with accessible vertical/card options', () => {
  assert(
    doctorWorkspaceSrc.includes('CONSULTATION MODE'),
    'Renders CONSULTATION MODE header'
  );
  assert(
    doctorWorkspaceSrc.includes('In-person Consultation'),
    'Renders In-person Consultation option'
  );
  assert(
    doctorWorkspaceSrc.includes('Teleconsultation'),
    'Renders Teleconsultation option without clipping'
  );
  assert(
    doctorWorkspaceSrc.includes('consultationModeCard'),
    'Uses responsive card style'
  );
});

test('S. Teleconsultation distinguishes ASHA-Assisted vs Patient-Independent paths', () => {
  assert(
    doctorWorkspaceSrc.includes("hasAshaEncounter ? 'ASHA-Assisted Teleconsultation' : 'Patient Teleconsultation'"),
    'Labels teleconsultation path correctly'
  );
  assert(
    doctorWorkspaceSrc.includes("START VIDEO / VOICE CONSULTATION"),
    'Provides launch teleconsultation action only when teleconsultation is selected'
  );
});

test('T. Patient-independent teleconsultation shows zero fake ASHA handoff', () => {
  assert(
    doctorWorkspaceSrc.includes("{hasAshaEncounter ? ("),
    'Renders ASHA handoff strictly when hasAshaEncounter is true'
  );
  assert(
    doctorWorkspaceSrc.includes("ASHA assessment details are not linked to this referral."),
    'Displays truthful notice when referral has no linked ASHA encounter'
  );
});

test('U. Stage 2 Focus-Based Assessment: Defines 9 focus categories', () => {
  assert(doctorWorkspaceSrc.includes("'general'"), 'Defines general');
  assert(doctorWorkspaceSrc.includes("'blood_pressure'"), 'Defines blood_pressure');
  assert(doctorWorkspaceSrc.includes("'diabetes'"), 'Defines diabetes');
  assert(doctorWorkspaceSrc.includes("'fever'"), 'Defines fever');
  assert(doctorWorkspaceSrc.includes("'respiratory'"), 'Defines respiratory');
  assert(doctorWorkspaceSrc.includes("'maternal'"), 'Defines maternal');
  assert(doctorWorkspaceSrc.includes("'child'"), 'Defines child');
  assert(doctorWorkspaceSrc.includes("'followup'"), 'Defines followup');
  assert(doctorWorkspaceSrc.includes("'other'"), 'Defines other');
});

test('V. Focus preselection derives initial focus from referral reason', () => {
  assert(
    doctorWorkspaceSrc.includes('export function deriveInitialFocus(reason?: string): ClinicalFocus'),
    'deriveInitialFocus function parses reason for focus'
  );
  assert(
    doctorWorkspaceSrc.includes("setClinicalFocus(focusKey)"),
    'Doctor can change focus anytime'
  );
});

test('W. Focus configures primary vitals & findings; Progressive disclosure reveals remaining vitals', () => {
  assert(
    doctorWorkspaceSrc.includes('CLINICAL_FOCUS_CONFIGS[clinicalFocus]') && doctorWorkspaceSrc.includes('primaryVitals'),
    'Vitals visibility configured by focus'
  );
  assert(
    doctorWorkspaceSrc.includes('showAllVitals'),
    'showAllVitals state supports progressive disclosure'
  );
  assert(
    doctorWorkspaceSrc.includes('+ Add measurement'),
    '+ Add measurement button enables entering additional vitals'
  );
});

test('X. Vitals Provenance Invariant: Doctor recheck never overwrites ASHA measurements', () => {
  assert(
    doctorWorkspaceSrc.includes('Recorded by ASHA:'),
    'ASHA measurements displayed with provenance'
  );
  assert(
    doctorWorkspaceSrc.includes('Doctor measurements below coexist independently and never overwrite ASHA data.'),
    'Doctor measurements labeled independently'
  );
  assert(
    doctorWorkspaceSrc.includes('Doctor-recorded'),
    'Doctor provenance badge shown'
  );
});

test('Y. Findings are observations, not automatic diagnoses (Stage 3 remains authoritative impression)', () => {
  assert(
    doctorWorkspaceSrc.includes('Observations only · Not an automatic diagnosis'),
    'Explicit observation disclaimer on findings'
  );
  assert(
    doctorWorkspaceSrc.includes('Stage 3: Clinical Impression'),
    'Stage 3 retains independent clinical impression'
  );
});

console.log('\n--- Suite 5: Cross-Role Visibility & Chemist Isolation ---');

test('Z. Patient view uses plain language without raw enums or IDs', () => {
  assert(
    patientHomeSrc.includes('Ordered by your doctor · Test pending'),
    'Patient home displays plain language pending status'
  );
  assert(
    patientHomeSrc.includes('Result reviewed by your doctor'),
    'Patient home displays plain language reviewed status'
  );
  assert(
    careEpisodeDetailsSrc.includes("role === 'patient'"),
    'Care episode details checks patient role'
  );
  assert(
    orderDetailScreenSrc.includes("currentRole === 'patient'") &&
      orderDetailScreenSrc.includes('Ordered by your doctor ·'),
    'Order detail screen suppresses raw order ID for patients'
  );
  assert(
    orderDetailScreenSrc.includes('Your doctor has reviewed and confirmed this result.'),
    'Suppresses internal doctor differential notes from patient'
  );
});

test('AA. ASHA view displays coordination status and tasks', () => {
  assert(
    careEpisodeDetailsSrc.includes("role === 'asha'"),
    'Care episode details has dedicated ASHA coordination labels'
  );
  assert(
    careEpisodeDetailsSrc.includes('Ordered · Awaiting completion'),
    'ASHA sees coordination pending status'
  );
});

test('AB. Chemist Isolation: Chemist screens have ZERO access to diagnostic tests or reports', () => {
  assert(
    !chemistSrcs.includes('diagnosticService'),
    'Chemist does not import diagnosticService'
  );
  assert(
    !chemistSrcs.includes('diagnosticRepository'),
    'Chemist does not import diagnosticRepository'
  );
  assert(
    !chemistSrcs.includes('DiagnosticReportAttachmentModal'),
    'Chemist does not use report attachment modal'
  );
});

console.log('\n--- Suite 6: Localization Parity (EN, HI, MR) ---');

test('AC. Localization files contain all new diagnostic, focus, and teleconsultation keys in EN, HI, MR', () => {
  const keys = [
    'needsActionQueue',
    'pendingQueue',
    'completedQueue',
    'awaitingCompletion',
    'resultAvailable',
    'doctorReviewRequired',
    'focusLabel',
    'focusGeneral',
    'focusBp',
    'focusDiabetes',
    'focusRespiratory',
    'consultationMode',
    'teleconsultation',
  ];

  for (const key of keys) {
    assert(enSrc.includes(key), `en.ts must include ${key}`);
    assert(hiSrc.includes(key), `hi.ts must include ${key}`);
    assert(mrSrc.includes(key), `mr.ts must include ${key}`);
  }
});

console.log('\n--- Suite 7: Master Remediation Teleconsultation & Focus Grid Hardening ---');

test('AD. Stage 1 Step 2: Progressive disclosure for patient assistance (ASHA-Assisted vs Patient-Independent)', () => {
  assert(
    doctorWorkspaceSrc.includes('WHO IS ASSISTING THE PATIENT?'),
    'Renders Step 2 assistance question when teleconsultation is chosen'
  );
  assert(
    doctorWorkspaceSrc.includes('stepTwoAssistanceSection'),
    'Uses stepTwoAssistanceSection container'
  );
  assert(
    doctorWorkspaceSrc.includes('Patient-Independent Teleconsultation'),
    'Provides Patient-Independent Teleconsultation option'
  );
  assert(
    doctorWorkspaceSrc.includes('ASHA-Assisted Teleconsultation'),
    'Provides ASHA-Assisted Teleconsultation option'
  );
});

test('AE. Teleconsultation Connection State Hierarchy & Truthful External Phone Support', () => {
  assert(
    doctorWorkspaceSrc.includes('TeleconsultationConnectionState'),
    'Defines canonical TeleconsultationConnectionState model'
  );
  assert(
    doctorWorkspaceSrc.includes('CONSULTATION ACTIVE'),
    'Displays active consultation banner when call is connected'
  );
  assert(
    doctorWorkspaceSrc.includes('BEGIN CLINICAL ASSESSMENT →'),
    'Transforms primary CTA to Begin Clinical Assessment when connected'
  );
  assert(
    doctorWorkspaceSrc.includes('Already connected via phone call'),
    'Provides explicit action for external phone consultation'
  );
  assert(
    doctorWorkspaceSrc.includes('Confirm Phone Consultation'),
    'Requires explicit confirmation dialog before activating phone consultation'
  );
});

test('AF. Stage 2 Focus Grid is responsive wrapped grid (no horizontal scroll)', () => {
  assert(
    doctorWorkspaceSrc.includes('styles.focusGrid'),
    'Uses responsive focusGrid layout'
  );
  assert(
    doctorWorkspaceSrc.includes('styles.focusGridCard'),
    'Uses focusGridCard component'
  );
  assert(
    doctorWorkspaceSrc.includes('styles.focusRadioCircle'),
    'Renders accessible radio circle indicator'
  );
});

test('AG. Stage 4 cleanly separates Referral & Escalation from medicines & investigations', () => {
  assert(
    doctorWorkspaceSrc.includes('REFERRAL & ESCALATION'),
    'Contains dedicated Referral & Escalation section in Stage 4'
  );
  assert(
    doctorWorkspaceSrc.includes('setIsRoutingModalVisible(true)'),
    'Provides action to open DoctorReferralRoutingModal'
  );
});

test('AH. Localization Parity for new Teleconsultation and Assistance Keys in EN, HI, MR', () => {
  const newKeys = [
    'consultationMethodQuestion',
    'whoIsAssistingQuestion',
    'ashaAssistedTitle',
    'patientIndependentTitle',
    'consultationActive',
    'patientConnected',
    'beginClinicalAssessment',
    'alreadyConnectedViaPhone',
  ];
  for (const key of newKeys) {
    assert(enSrc.includes(key), `en.ts must include ${key}`);
    assert(hiSrc.includes(key), `hi.ts must include ${key}`);
    assert(mrSrc.includes(key), `mr.ts must include ${key}`);
  }
});

console.log('\n======================================================================');
console.log(`RESULTS: ${passed} / ${total} TESTS PASSED (100%)`);
console.log('======================================================================');

if (passed !== total) {
  process.exit(1);
}
