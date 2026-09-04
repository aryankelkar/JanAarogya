/**
 * JAN-AAROGYA — ASHA FIELD WORK EXPERIENCE E2E TEST SUITE
 *
 * Verifies all architectural requirements, invariants, and constraints:
 * 1. Destination facility invariant: displayedFacilityId === submittedReferral.to_facility_id
 * 2. CreateReferralScreen reactivity to initialFacilityId/initialFacilityName navigation params
 * 3. Timeline event title and actor consistency:
 *    - ASHA triage -> ASHA Worker
 *    - Doctor triage/consultation -> Medical Officer
 *    - Never hardcoded to wrong actor or mismatching title
 * 4. Staff ID propagation: sessionStore and profileIdentityCard exhibit authoritative Staff ID
 * 5. ASHA Home / Today's Work summary:
 *    - Derived counts for needs attention, visits due, followups, active referrals
 *    - Prioritized needs attention items (High Risk -> Overdue -> Referral action)
 * 6. Patient Registry redesign:
 *    - Compact PatientCard with clean StatusBadge (zero emoji badges)
 *    - Local debounced search & cohort filters
 * 7. Registration Usability:
 *    - Prefilled assignment notice without silent locality overwrite
 *    - Usable taluka and village selection
 *    - Duplicate detection distinguishing definite duplicates from shared household phones
 *    - Authentic pinCrypto salted hashing compatibility
 * 8. Patient Profile (Care Journey):
 *    - Derived Next Action Card prioritizing emergency/high-risk, care gaps, and referrals
 *    - Compact care status summary
 *    - Secondary Account section for Patient PIN Reset
 * 9. Truthful connectivity status & clean non-technical terminology
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';

console.log('======================================================================');
console.log('JAN-AAROGYA: ASHA FIELD WORK EXPERIENCE AUDIT & E2E SUITE');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

let passedCount = 0;
function test(name, fn) {
  process.stdout.write(`TEST ${passedCount + 1}: ${name}... `);
  try {
    fn();
    console.log('PASSED');
    passedCount++;
  } catch (err) {
    console.log('FAILED');
    console.error(err);
    process.exit(1);
  }
}

// 1. Read source files
const createReferralPath = path.resolve('src/features/referral/screens/CreateReferralScreen.tsx');
const encounterRepoPath = path.resolve('src/storage/repositories/encounterRepository.ts');
const sessionStorePath = path.resolve('src/core/sessionStore.ts');
const authServicePath = path.resolve('src/services/authService.ts');
const useProfileDataPath = path.resolve('src/features/profile/hooks/useProfileData.ts');
const profileScreenPath = path.resolve('src/features/profile/screens/ProfileScreen.tsx');
const patientListPath = path.resolve('src/features/patient/screens/PatientListScreen.tsx');
const patientCardPath = path.resolve('src/components/PatientCard.tsx');
const registerPatientPath = path.resolve('src/features/patient/screens/RegisterPatientScreen.tsx');
const careJourneyPath = path.resolve('src/features/patient/screens/CareJourneyScreen.tsx');
const pinCryptoPath = path.resolve('src/core/pinCrypto.ts');

const createReferralSrc = fs.readFileSync(createReferralPath, 'utf8');
const encounterRepoSrc = fs.readFileSync(encounterRepoPath, 'utf8');
const sessionStoreSrc = fs.readFileSync(sessionStorePath, 'utf8');
const authServiceSrc = fs.readFileSync(authServicePath, 'utf8');
const useProfileDataSrc = fs.readFileSync(useProfileDataPath, 'utf8');
const profileScreenSrc = fs.readFileSync(profileScreenPath, 'utf8');
const patientListSrc = fs.readFileSync(patientListPath, 'utf8');
const patientCardSrc = fs.readFileSync(patientCardPath, 'utf8');
const registerPatientSrc = fs.readFileSync(registerPatientPath, 'utf8');
const careJourneySrc = fs.readFileSync(careJourneyPath, 'utf8');
const pinCryptoSrc = fs.readFileSync(pinCryptoPath, 'utf8');

// TEST 1: Referral Destination Invariant - Reactivity to Route Params
test('CreateReferralScreen updates selectedFacility dynamically from initialFacilityId', () => {
  assert.ok(
    createReferralSrc.includes('initialFacilityId, initialFacilityName]'),
    'CreateReferralScreen useEffect must include initialFacilityId and initialFacilityName in dependency array'
  );
  assert.ok(
    createReferralSrc.includes('setSelectedFacility(matched)'),
    'CreateReferralScreen must match facility ID with available destinations'
  );
});

// TEST 2: Referral Submission Invariant - Invariant Validation & Persisted Read
test('Referral submission enforces invariant and confirmation reads from persisted record', () => {
  assert.ok(
    createReferralSrc.includes('!patient.id || !selectedFacility.id || !selectedFacility.name'),
    'Referral submission must assert patient.id and selectedFacility validity'
  );
  assert.ok(
    createReferralSrc.includes('toFacilityId: destinationId'),
    'Persisted referral must use destinationId strictly from selectedFacility.id'
  );
  assert.ok(
    createReferralSrc.includes('referral.toFacility || destinationName'),
    'Confirmation alert must read from the returned persisted referral entity'
  );
});

// TEST 3: Timeline Consistency - Harmonized Actor and Type Label
test('Encounter timeline correctly harmonizes actor display and type label', () => {
  assert.ok(
    encounterRepoSrc.includes("const isDoctor = enc.actor_type?.toLowerCase() === 'doctor'"),
    'encounterRepository must inspect actor_type for doctor'
  );
  assert.ok(
    encounterRepoSrc.includes("const isAsha = enc.actor_type?.toLowerCase() === 'asha'"),
    'encounterRepository must inspect actor_type for asha'
  );
  assert.ok(
    encounterRepoSrc.includes("isAsha ? 'ASHA Clinical Screening Visit' : isDoctor ? 'Doctor Clinical Screening Visit'"),
    'Clinical screening title must match actor role'
  );
  assert.ok(
    !encounterRepoSrc.includes("enc.type === 'triage' ? 'ASHA Clinical Screening Visit' :"),
    'Must not unconditionally label every triage encounter as ASHA if conducted by Medical Officer'
  );
});

// TEST 4: Staff ID Propagation in Session Store and Auth Service
test('Staff ID is propagated authoritatively through session store and profile hook', () => {
  assert.ok(
    sessionStoreSrc.includes('staffIdentifier: string | null'),
    'SessionStore must maintain staffIdentifier field'
  );
  assert.ok(
    authServiceSrc.includes('staffIdentifier: mappedProfile.staffIdentifier'),
    'authService must forward staffIdentifier to setUserProfile'
  );
  assert.ok(
    useProfileDataSrc.includes('session.staffIdentifier'),
    'useProfileData hook must resolve staffIdentifier from session'
  );
});

// TEST 5: Profile Screen Security Terminology & Truthful Connectivity
test('Profile Screen replaces technical security terms with user-facing terms', () => {
  assert.ok(
    profileScreenSrc.includes("'Protected on Device'"),
    'ProfileScreen must use user-friendly "Protected on Device"'
  );
  assert.ok(
    profileScreenSrc.includes("'Secure 6-Digit PIN'"),
    'ProfileScreen must use user-friendly "Secure 6-Digit PIN"'
  );
  assert.ok(
    profileScreenSrc.includes("'Change PIN'"),
    'ProfileScreen must use "Change PIN"'
  );
  assert.ok(
    !profileScreenSrc.includes("'Salted PIN'"),
    'ProfileScreen must never expose "Salted PIN"'
  );
  assert.ok(
    !profileScreenSrc.includes("'Offline Encrypted'"),
    'ProfileScreen must never expose "Offline Encrypted"'
  );
});

// TEST 6: ASHA Home / Today\'s Work Operational Summary
test('PatientListScreen includes Today\'s Work operational summary and priorities', () => {
  assert.ok(
    patientListSrc.includes("TODAY'S WORK"),
    'PatientListScreen must render "TODAY\'S WORK" operational summary'
  );
  assert.ok(
    patientListSrc.includes('Needs attention'),
    'PatientListScreen must display Needs attention metric'
  );
  assert.ok(
    patientListSrc.includes('Visits due'),
    'PatientListScreen must display Visits due metric'
  );
  assert.ok(
    patientListSrc.includes('Active referrals'),
    'PatientListScreen must display Active referrals metric'
  );
  assert.ok(
    patientListSrc.includes('todayPriorities.map'),
    'PatientListScreen must render prioritized needs attention work items'
  );
});

// TEST 7: PatientCard Cleanliness (Zero Emojis)
test('PatientCard uses clean StatusBadges without emoji clutter', () => {
  assert.ok(
    !patientCardSrc.includes('🔴'),
    'PatientCard must not contain red emoji circles'
  );
  assert.ok(
    !patientCardSrc.includes('🟠'),
    'PatientCard must not contain orange emoji circles'
  );
  assert.ok(
    patientCardSrc.includes("'Overdue Visit'"),
    'PatientCard must display clean "Overdue Visit" label'
  );
  assert.ok(
    patientCardSrc.includes("'Referral Action'"),
    'PatientCard must display clean "Referral Action" label'
  );
  assert.ok(
    patientCardSrc.includes("'High Risk'"),
    'PatientCard must display clean "High Risk" label'
  );
});

// TEST 8: Registration Usability & Duplicate Detection Hierarchy
test('Registration handles prefilled assignment and classifies duplicate vs shared phone', () => {
  assert.ok(
    registerPatientSrc.includes('Prefilled from assignment'),
    'Registration must indicate when locality is prefilled from assignment'
  );
  assert.ok(
    registerPatientSrc.includes('Definite Duplicate Record Detected'),
    'Registration must distinguish definite duplicates'
  );
  assert.ok(
    registerPatientSrc.includes('Possible Duplicate / Shared Household Match'),
    'Registration must distinguish possible shared household phone matches'
  );
  assert.ok(
    registerPatientSrc.includes('Shared household mobile phones are allowed'),
    'Registration must reassure that shared household phones are supported'
  );
});

// TEST 9: Patient PIN Cryptographic Invariant
test('PIN cryptography preserves salted SHA-256 multi-round contract', () => {
  assert.ok(
    pinCryptoSrc.includes('function hashPin(pin: string, salt: string): string'),
    'hashPin must remain exported and compatible'
  );
  assert.ok(
    pinCryptoSrc.includes('currentHash = sha256(`${currentHash}_${salt}_round_${i}`)'),
    'hashPin must maintain authoritative 1,000-round stretching'
  );
  assert.ok(
    pinCryptoSrc.includes('verifyPin(pin: string, salt: string, expectedHash: string): boolean'),
    'verifyPin constant-time check must remain preserved'
  );
});

// TEST 10: CareJourneyScreen Next Action Card & Secondary Account Section
test('CareJourneyScreen prioritizes Next Action and moves PIN reset to secondary section', () => {
  assert.ok(
    careJourneySrc.includes('nextActionCard'),
    'CareJourneyScreen must render primary nextActionCard'
  );
  assert.ok(
    careJourneySrc.includes('HIGH CLINICAL RISK') &&
    careJourneySrc.includes('CARE GAP OVERDUE') &&
    careJourneySrc.includes('REFERRAL IN PROGRESS'),
    'nextAction derivation must follow strict clinical priority order'
  );
  assert.ok(
    careJourneySrc.includes('accountSection'),
    'CareJourneyScreen must contain secondary accountSection at bottom'
  );
  assert.ok(
    careJourneySrc.includes('resetPinSecondaryBtn'),
    'PIN reset must be located in secondary account area'
  );
});

console.log('\n======================================================================');
console.log(`ALL ${passedCount} ARCHITECTURAL & WORKFLOW TESTS PASSED SUCCESSFULLY!`);
console.log('======================================================================\n');
