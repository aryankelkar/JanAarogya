/**
 * Automated Dataset Validation Script for Jan-Aarogya Master Facilities.
 * Aligned with Master Prompt §2, §3, §4, §18, §47, §48.
 */

import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve('data/facilities');

function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += c;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCSV(fileName, expectedCols) {
  const filePath = path.join(DATA_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`File missing: ${filePath}`);
  }
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.trim().split(/\r?\n/);
  const headers = parseCSVLine(lines[0]);

  if (expectedCols && headers.length !== expectedCols.length) {
    console.warn(`[WARN] ${fileName}: Header count ${headers.length} != expected ${expectedCols.length}`);
  }

  const records = [];
  const errors = [];

  lines.slice(1).forEach((line, idx) => {
    if (!line.trim()) return;
    const vals = parseCSVLine(line);
    if (vals.length !== headers.length) {
      errors.push({
        line: idx + 2,
        reason: `Column mismatch: expected ${headers.length}, got ${vals.length}`,
        raw: line,
      });
      return;
    }
    const row = {};
    headers.forEach((h, i) => {
      row[h] = vals[i];
    });
    row.__line = idx + 2;
    records.push(row);
  });

  return { headers, records, errors };
}

console.log('======================================================================');
console.log('JAN-AAROGYA FACILITY DATASET VALIDATION AUDIT');
console.log('======================================================================\n');

// 1. Parse all CSVs
const facilitiesRes = parseCSV('maharashtra_facilities.csv');
const capabilitiesRes = parseCSV('maharashtra_facility_capabilities.csv');
const baselineRes = parseCSV('maharashtra_facility_capacity_baseline.csv');
const locationsRes = parseCSV('maharashtra_facility_locations.csv');
const sourcesRes = parseCSV('maharashtra_facility_sources.csv');

console.log(`1. INGESTION ROW PARSING`);
console.log(`   - Facilities: ${facilitiesRes.records.length} parsed, ${facilitiesRes.errors.length} malformed`);
console.log(`   - Capabilities: ${capabilitiesRes.records.length} parsed, ${capabilitiesRes.errors.length} malformed`);
console.log(`   - Capacity Baseline: ${baselineRes.records.length} parsed, ${baselineRes.errors.length} malformed`);
console.log(`   - Locations: ${locationsRes.records.length} parsed, ${locationsRes.errors.length} malformed`);
console.log(`   - Sources: ${sourcesRes.records.length} parsed, ${sourcesRes.errors.length} malformed\n`);

if (facilitiesRes.errors.length > 0) {
  console.error('ERROR: Malformed facilities rows:', facilitiesRes.errors);
  process.exit(1);
}

// 2. Identity validation
console.log(`2. FACILITY IDENTITY INTEGRITY (§3)`);
const facIds = new Set();
const duplicateFacIds = [];
const missingIdentityFields = [];
const seenFingerprints = new Map();
const duplicateFingerprints = [];

facilitiesRes.records.forEach((f) => {
  if (facIds.has(f.facility_id)) {
    duplicateFacIds.push(f.facility_id);
  }
  facIds.add(f.facility_id);

  if (!f.facility_id || !f.official_name || !f.facility_type || !f.district || f.active === '') {
    missingIdentityFields.push({ id: f.facility_id, line: f.__line });
  }

  const fingerprint = `${(f.normalized_name || f.official_name).toLowerCase().trim()}|${f.district.toLowerCase().trim()}|${(f.taluka || '').toLowerCase().trim()}`;
  if (seenFingerprints.has(fingerprint)) {
    duplicateFingerprints.push({ id: f.facility_id, duplicateOf: seenFingerprints.get(fingerprint) });
  } else {
    seenFingerprints.set(fingerprint, f.facility_id);
  }
});

console.log(`   - Total Canonical Facilities: ${facIds.size}`);
console.log(`   - Duplicate facility_id count: ${duplicateFacIds.length}`);
console.log(`   - Duplicate name+district+taluka count: ${duplicateFingerprints.length}`);
console.log(`   - Missing mandatory identity fields count: ${missingIdentityFields.length}\n`);

// 3. Foreign Key Relationship validation
console.log(`3. RELATIONAL FOREIGN KEY VALIDATION (§3)`);
const orphanCaps = capabilitiesRes.records.filter((c) => !facIds.has(c.facility_id));
const orphanBases = baselineRes.records.filter((b) => !facIds.has(b.facility_id));
const orphanLocs = locationsRes.records.filter((l) => !facIds.has(l.facility_id));
const orphanSrcs = sourcesRes.records.filter((s) => !facIds.has(s.facility_id));

console.log(`   - Capabilities with orphan facility_id: ${orphanCaps.length}`);
console.log(`   - Capacity baselines with orphan facility_id: ${orphanBases.length}`);
console.log(`   - Locations with orphan facility_id: ${orphanLocs.length}`);
console.log(`   - Sources with orphan facility_id: ${orphanSrcs.length}\n`);

// 4. Duplicate checks within tables
console.log(`4. RELATIONAL TABLE DUPLICATE VALIDATION (§3)`);
const seenCapKeys = new Set();
const duplicateCaps = [];
capabilitiesRes.records.forEach((c) => {
  const key = `${c.facility_id}|${c.capability_type}|${c.capability_code}`;
  if (seenCapKeys.has(key)) duplicateCaps.push(key);
  seenCapKeys.add(key);
});

const seenBaseKeys = new Set();
const duplicateBases = [];
baselineRes.records.forEach((b) => {
  const key = `${b.facility_id}|${b.capacity_type}`;
  if (seenBaseKeys.has(key)) duplicateBases.push(key);
  seenBaseKeys.add(key);
});

const seenLocKeys = new Set();
const duplicateLocs = [];
locationsRes.records.forEach((l) => {
  if (seenLocKeys.has(l.facility_id)) duplicateLocs.push(l.facility_id);
  seenLocKeys.add(l.facility_id);
});

const seenSrcKeys = new Set();
const duplicateSrcs = [];
sourcesRes.records.forEach((s) => {
  if (seenSrcKeys.has(s.facility_id)) duplicateSrcs.push(s.facility_id);
  seenSrcKeys.add(s.facility_id);
});

console.log(`   - Duplicate capability records: ${duplicateCaps.length}`);
console.log(`   - Duplicate capacity baselines: ${duplicateBases.length}`);
console.log(`   - Duplicate location records: ${duplicateLocs.length}`);
console.log(`   - Duplicate source records: ${duplicateSrcs.length}\n`);

// 5. Geographic & Coordinates validation
console.log(`5. GEOGRAPHIC COORDINATES VALIDATION (§17, §18)`);
let verifiedCoordsCount = 0;
let invalidCoordsCount = 0;
let missingCoordsCount = 0;

locationsRes.records.forEach((loc) => {
  const lat = parseFloat(loc.latitude);
  const lon = parseFloat(loc.longitude);
  if (!loc.latitude || !loc.longitude || isNaN(lat) || isNaN(lon)) {
    missingCoordsCount++;
  } else if (lat < 15.0 || lat > 23.0 || lon < 72.0 || lon > 81.5) {
    invalidCoordsCount++;
  } else {
    verifiedCoordsCount++;
  }
});

console.log(`   - Facilities with verified coordinates: ${verifiedCoordsCount}`);
console.log(`   - Facilities with missing coordinates: ${missingCoordsCount}`);
console.log(`   - Facilities with out-of-bounds coordinates: ${invalidCoordsCount}\n`);

// 6. Summary check
const allValid =
  duplicateFacIds.length === 0 &&
  duplicateFingerprints.length === 0 &&
  missingIdentityFields.length === 0 &&
  orphanCaps.length === 0 &&
  orphanBases.length === 0 &&
  orphanLocs.length === 0 &&
  orphanSrcs.length === 0 &&
  duplicateCaps.length === 0 &&
  duplicateBases.length === 0 &&
  duplicateLocs.length === 0 &&
  duplicateSrcs.length === 0 &&
  invalidCoordsCount === 0;

if (allValid) {
  console.log('======================================================================');
  console.log('DATASET VALIDATION AUDIT PASSED: 100% CANONICAL INTEGRITY');
  console.log('======================================================================');
} else {
  console.error('DATASET VALIDATION AUDIT FOUND INTEGRITY ISSUES');
  process.exit(1);
}
