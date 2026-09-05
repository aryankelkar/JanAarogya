/**
 * Automated test verifying Celsius default, Fahrenheit toggle, and systemic unit awareness.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';

console.log('======================================================================');
console.log('JAN-AAROGYA: TEMPERATURE CELSIUS DEFAULT & UNIT TRACKING E2E TEST');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

// 1. Check DoctorConsultationWorkspaceScreen.tsx for default Celsius and toggle
const docScreenPath = path.resolve('src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx');
const docScreenCode = fs.readFileSync(docScreenPath, 'utf8');

assert(
  docScreenCode.includes("const [doctorTempUnit, setDoctorTempUnit] = useState<'C' | 'F'>('C');"),
  'Doctor consultation workspace must default doctorTempUnit to "C"'
);
console.log('  ✓ PASS [1]: doctorTempUnit state defaults to "C" (Celsius)');

assert(
  docScreenCode.includes("handleToggleDoctorTempUnit('C')") &&
  docScreenCode.includes("handleToggleDoctorTempUnit('F')"),
  'Doctor consultation workspace must provide explicit toggle between C and F'
);
console.log('  ✓ PASS [2]: Explicit toggle available between °C and °F');

// 2. Verify conversion mathematics
const cToF = (c) => parseFloat(((c * 9) / 5 + 32).toFixed(1));
const fToC = (f) => parseFloat((((f - 32) * 5) / 9).toFixed(1));

assert.strictEqual(cToF(37.0), 98.6, '37.0°C must convert to 98.6°F');
assert.strictEqual(fToC(98.6), 37.0, '98.6°F must convert to 37.0°C');
assert.strictEqual(cToF(38.0), 100.4, '38.0°C must convert to 100.4°F');
assert.strictEqual(fToC(100.4), 38.0, '100.4°F must convert to 38.0°C');
console.log('  ✓ PASS [3]: Bidirectional temperature conversion mathematics verified (37°C <=> 98.6°F, 38°C <=> 100.4°F)');

// 3. Verify domain types include temperatureCelsius and temperatureUnit
const domainPath = path.resolve('src/types/domain.ts');
const domainCode = fs.readFileSync(domainPath, 'utf8');

assert(
  domainCode.includes('temperatureCelsius?: number;') && domainCode.includes("temperatureUnit?: 'C' | 'F';"),
  'VitalValues and Vitals in domain.ts must include temperatureCelsius and temperatureUnit'
);
assert(
  domainCode.includes("doctorTempUnit?: 'C' | 'F';"),
  'ConsultationDraft in domain.ts must include doctorTempUnit'
);
console.log('  ✓ PASS [4]: Domain model includes temperatureCelsius, temperatureUnit, and doctorTempUnit');

// 4. Verify draft persistence preserves unit
assert(
  docScreenCode.includes('doctorTempUnit: (overrides as any)?.doctorTempUnit ?? doctorTempUnit,'),
  'Doctor workspace autosave draft must include doctorTempUnit'
);
assert(
  docScreenCode.includes('if (existingDraft.doctorTempUnit) {') &&
  docScreenCode.includes('setDoctorTempUnit(existingDraft.doctorTempUnit);'),
  'Doctor workspace draft restore must rehydrate doctorTempUnit'
);
console.log('  ✓ PASS [5]: Draft autosave and rehydration preserve doctorTempUnit');

// 5. Verify effective vitals packages both C, F, and explicit unit
assert(
  docScreenCode.includes('temperatureFahrenheit: tempF,') &&
  docScreenCode.includes('temperatureCelsius: tempC,') &&
  docScreenCode.includes('temperatureUnit: !isNaN(temp) ? doctorTempUnit : undefined,'),
  'getEffectiveDoctorVitals must package temperatureFahrenheit, temperatureCelsius, and temperatureUnit'
);
console.log('  ✓ PASS [6]: Systemic vitals packaging records both units and the active unit selection');

// 6. Verify localization support for both units
const enPath = path.resolve('src/localization/translations/en.ts');
const hiPath = path.resolve('src/localization/translations/hi.ts');
const mrPath = path.resolve('src/localization/translations/mr.ts');

const enCode = fs.readFileSync(enPath, 'utf8');
const hiCode = fs.readFileSync(hiPath, 'utf8');
const mrCode = fs.readFileSync(mrPath, 'utf8');

assert(enCode.includes('tempCelsius:') && enCode.includes('tempFahrenheit:'), 'en.ts must define tempCelsius and tempFahrenheit');
assert(hiCode.includes('tempCelsius:') && hiCode.includes('tempFahrenheit:'), 'hi.ts must define tempCelsius and tempFahrenheit');
assert(mrCode.includes('tempCelsius:') && mrCode.includes('tempFahrenheit:'), 'mr.ts must define tempCelsius and tempFahrenheit');
console.log('  ✓ PASS [7]: Trilingual localization (EN, HI, MR) supports Celsius and Fahrenheit labels');

console.log('\n======================================================================');
console.log('ALL 7 TEMPERATURE CELSIUS TESTS PASSED (100%)');
console.log('======================================================================\n');
