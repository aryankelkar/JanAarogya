/**
 * JAN-AAROGYA LOCALIZATION COMPLETENESS E2E TEST
 * 
 * Verifies:
 * 1. 100% parity between Canonical English (en.ts), Hindi (hi.ts), and Marathi (mr.ts).
 * 2. Every single key defined in English must exist with a valid translated string in Hindi and Marathi.
 * 3. No empty strings, undefined keys, or null translations.
 */

import assert from 'assert';
import { en } from '../src/localization/translations/en.ts';
import { hi } from '../src/localization/translations/hi.ts';
import { mr } from '../src/localization/translations/mr.ts';

console.log('======================================================================');
console.log('JAN-AAROGYA: LOCALIZATION COMPLETENESS E2E TEST');
console.log(`Execution Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

function flattenKeys(obj, prefix = '') {
  let keys = [];
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      keys = keys.concat(flattenKeys(val, fullKey));
    } else {
      keys.push({ key: fullKey, value: val });
    }
  }
  return keys;
}

function getValueByPath(obj, path) {
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

const enEntries = flattenKeys(en);
const totalEnKeys = enEntries.length;

console.log(`Total canonical English keys discovered: ${totalEnKeys}`);

let hiMissing = [];
let mrMissing = [];
let hiEmpty = [];
let mrEmpty = [];

for (const { key, value } of enEntries) {
  const hiVal = getValueByPath(hi, key);
  const mrVal = getValueByPath(mr, key);

  if (hiVal === undefined) {
    hiMissing.push(key);
  } else if (typeof hiVal !== 'string' || hiVal.trim() === '') {
    hiEmpty.push(key);
  }

  if (mrVal === undefined) {
    mrMissing.push(key);
  } else if (typeof mrVal !== 'string' || mrVal.trim() === '') {
    mrEmpty.push(key);
  }
}

assert.strictEqual(hiMissing.length, 0, `Hindi dictionary is missing keys: ${hiMissing.join(', ')}`);
assert.strictEqual(mrMissing.length, 0, `Marathi dictionary is missing keys: ${mrMissing.join(', ')}`);
assert.strictEqual(hiEmpty.length, 0, `Hindi dictionary has empty keys: ${hiEmpty.join(', ')}`);
assert.strictEqual(mrEmpty.length, 0, `Marathi dictionary has empty keys: ${mrEmpty.join(', ')}`);

const hiCoverage = (((totalEnKeys - hiMissing.length) / totalEnKeys) * 100).toFixed(2);
const mrCoverage = (((totalEnKeys - mrMissing.length) / totalEnKeys) * 100).toFixed(2);

console.log(`[PASS] 1. English Canonical Keys: ${totalEnKeys} keys verified.`);
console.log(`[PASS] 2. Hindi Translation Coverage: ${hiCoverage}% (0 missing, 0 empty).`);
console.log(`[PASS] 3. Marathi Translation Coverage: ${mrCoverage}% (0 missing, 0 empty).`);
console.log('\n======================================================================');
console.log('LOCALIZATION COMPLETENESS SUITE: ALL TESTS PASSED (100%)');
console.log('======================================================================\n');
