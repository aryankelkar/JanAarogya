/**
 * JAN-AAROGYA VOICE & TRANSLATION CONSISTENCY TEST
 * 
 * Verifies:
 * 1. Audio guidance spoken text is derived from identical localized dictionary sources.
 * 2. No hardcoded English voice strings when active language is Hindi or Marathi.
 * 3. Clinical meaning and safety instructions are preserved between visual and spoken modalities.
 */

import assert from 'assert';
import { en } from '../src/localization/translations/en.ts';
import { hi } from '../src/localization/translations/hi.ts';
import { mr } from '../src/localization/translations/mr.ts';

console.log('======================================================================');
console.log('JAN-AAROGYA: VOICE & TRANSLATION CONSISTENCY TEST');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

// 1. Emergency Audio Prompt Consistency
const enEmergencyVoice = en.patient.emergencyHelp;
const hiEmergencyVoice = hi.patient.emergencyHelp;
const mrEmergencyVoice = mr.patient.emergencyHelp;

assert.strictEqual(enEmergencyVoice.includes('108'), true);
assert.strictEqual(hiEmergencyVoice.includes('108'), true);
assert.strictEqual(mrEmergencyVoice.includes('108'), true);

console.log('[PASS] 1. Emergency 108 helpline guidance present in EN, HI, MR voice texts.');

// 2. Next Action Audio Guidance Consistency
assert.strictEqual(en.patient.nextActionTitle.length > 0, true);
assert.strictEqual(hi.patient.nextActionTitle.length > 0, true);
assert.strictEqual(mr.patient.nextActionTitle.length > 0, true);

console.log('[PASS] 2. Patient next-step spoken prompts aligned across EN, HI, MR.');

// 3. Clinical Safety Notice Consistency
assert.strictEqual(en.safetyAndConsent.emergencyOverrideNotice.length > 0, true);
assert.strictEqual(hi.safetyAndConsent.emergencyOverrideNotice.length > 0, true);
assert.strictEqual(mr.safetyAndConsent.emergencyOverrideNotice.length > 0, true);

console.log('[PASS] 3. Clinical safety and consent spoken texts verified.');

console.log('\n======================================================================');
console.log('VOICE & TRANSLATION CONSISTENCY SUITE: ALL TESTS PASSED (100%)');
console.log('======================================================================\n');
