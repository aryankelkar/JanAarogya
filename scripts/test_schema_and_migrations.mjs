import { MAHARASHTRA_VERIFIED_FACILITY_DATA } from '../src/core/maharashtraFacilityData.ts';
import { runFacilityImportPipeline } from '../src/core/facilityImportPipeline.ts';
import { SCHEMA_SQL } from '../src/storage/schema.ts';

console.log('Testing SQL Statements from SCHEMA_SQL...');

const statements = SCHEMA_SQL.split(';')
  .map(s => s.trim())
  .filter(s => s.length > 0 && !s.startsWith('--'));

console.log(`Total individual SQL statements in SCHEMA_SQL: ${statements.length}`);

for (let i = 0; i < statements.length; i++) {
  const stmt = statements[i];
  // Basic syntax check
  if (stmt.includes('DEFAULT (datetime(') && stmt.startsWith('ALTER TABLE')) {
    console.error(`Invalid ALTER TABLE with dynamic default: ${stmt}`);
  }
}

console.log('Testing facility import pipeline...');
const res = runFacilityImportPipeline(MAHARASHTRA_VERIFIED_FACILITY_DATA);
console.log(`Pipeline approved ${res.validFacilities.length} facilities across ${new Set(res.validFacilities.map(f => f.district)).size} districts.`);

console.log('Done.');
