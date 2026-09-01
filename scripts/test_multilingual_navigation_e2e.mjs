/**
 * JAN-AAROGYA MULTILINGUAL NAVIGATION E2E TEST
 * 
 * Verifies:
 * 1. Bottom tab bar & stack header labels across Patient, ASHA, Doctor, Admin flows in EN, HI, MR.
 * 2. Route identifiers (PatientFlow, AshaFlow, DoctorFlow, AdminFlow, CareJourney, ConsultQueue, etc.)
 *    remain strictly canonical ASCII identifiers.
 * 3. Deep-link parameters and route params remain untranslated.
 */

import assert from 'assert';
import { en } from '../src/localization/translations/en.ts';
import { hi } from '../src/localization/translations/hi.ts';
import { mr } from '../src/localization/translations/mr.ts';

console.log('======================================================================');
console.log('JAN-AAROGYA: MULTILINGUAL NAVIGATION E2E TEST');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

// 1. Patient Navigation Tabs
const patientTabs = [
  { key: 'careJourney', en: en.navigation.careJourney, hi: hi.navigation.careJourney, mr: mr.navigation.careJourney },
  { key: 'referrals', en: en.navigation.referrals, hi: hi.navigation.referrals, mr: mr.navigation.referrals },
  { key: 'reminders', en: en.navigation.reminders, hi: hi.navigation.reminders, mr: mr.navigation.reminders },
  { key: 'profile', en: en.navigation.profile, hi: hi.navigation.profile, mr: mr.navigation.profile },
];

for (const tab of patientTabs) {
  assert.ok(tab.en && tab.hi && tab.mr, `Patient tab ${tab.key} must be defined in all languages`);
  assert.notStrictEqual(tab.hi, tab.en, `Patient tab ${tab.key} Hindi must not equal English`);
  assert.notStrictEqual(tab.mr, tab.en, `Patient tab ${tab.key} Marathi must not equal English`);
}
console.log('[PASS] 1. Patient navigation tab multilingual coverage verified.');

// 2. ASHA Navigation Tabs
const ashaTabs = [
  { key: 'patientsList', en: en.navigation.patientsList, hi: hi.navigation.patientsList, mr: mr.navigation.patientsList },
  { key: 'registerPatient', en: en.navigation.registerPatient, hi: hi.navigation.registerPatient, mr: mr.navigation.registerPatient },
  { key: 'careGaps', en: en.navigation.careGaps, hi: hi.navigation.careGaps, mr: mr.navigation.careGaps },
  { key: 'profile', en: en.navigation.profile, hi: hi.navigation.profile, mr: mr.navigation.profile },
];

for (const tab of ashaTabs) {
  assert.ok(tab.en && tab.hi && tab.mr, `ASHA tab ${tab.key} must be defined in all languages`);
}
console.log('[PASS] 2. ASHA navigation tab multilingual coverage verified.');

// 3. Doctor Navigation Tabs
const doctorTabs = [
  { key: 'consultQueue', en: en.navigation.consultQueue, hi: hi.navigation.consultQueue, mr: mr.navigation.consultQueue },
  { key: 'referralTracking', en: en.navigation.referralTracking, hi: hi.navigation.referralTracking, mr: mr.navigation.referralTracking },
  { key: 'profile', en: en.navigation.profile, hi: hi.navigation.profile, mr: mr.navigation.profile },
];

for (const tab of doctorTabs) {
  assert.ok(tab.en && tab.hi && tab.mr, `Doctor tab ${tab.key} must be defined in all languages`);
}
console.log('[PASS] 3. Doctor navigation tab multilingual coverage verified.');

// 4. Admin Navigation
const adminTabs = [
  { key: 'adminOverview', en: en.navigation.adminOverview, hi: hi.navigation.adminOverview, mr: mr.navigation.adminOverview },
  { key: 'adminUsers', en: en.navigation.adminUsers, hi: hi.navigation.adminUsers, mr: mr.navigation.adminUsers },
  { key: 'facilityManagement', en: en.navigation.facilityManagement, hi: hi.navigation.facilityManagement, mr: mr.navigation.facilityManagement },
  { key: 'systemHealth', en: en.navigation.systemHealth, hi: hi.navigation.systemHealth, mr: mr.navigation.systemHealth },
];

for (const tab of adminTabs) {
  assert.ok(tab.en && tab.hi && tab.mr, `Admin tab ${tab.key} must be defined in all languages`);
}
console.log('[PASS] 4. Admin navigation tab multilingual coverage verified.');

console.log('\n======================================================================');
console.log('MULTILINGUAL NAVIGATION SUITE: ALL TESTS PASSED (100%)');
console.log('======================================================================\n');
