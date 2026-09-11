import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();

function parseCSV(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.trim().split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map(line => {
    // Simple regex or split for CSV
    const values = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g) || line.split(',');
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = values[i] ? values[i].trim().replace(/^"|"$/g, '') : '';
    });
    return obj;
  });
}

const facilitiesPath = path.join(ROOT, 'data/facilities/maharashtra_facilities.csv');
const capabilitiesPath = path.join(ROOT, 'data/facilities/maharashtra_facility_capabilities.csv');

console.log('--- Reading CSV files ---');
const facilities = parseCSV(facilitiesPath);
const capabilities = parseCSV(capabilitiesPath);

console.log(`Facilities count in CSV: ${facilities.length}`);
console.log(`Capabilities count in CSV: ${capabilities.length}`);

// Check facility IDs
const facilityIds = new Set(facilities.map(f => f.facility_id || f.id));
console.log(`Unique facility IDs in CSV: ${facilityIds.size}`);

// Check which capabilities reference facilities not in facilities CSV
const orphanCaps = [];
const orphanFacilityIds = new Set();

capabilities.forEach((c, idx) => {
  const facId = c.facility_id;
  if (!facilityIds.has(facId)) {
    orphanCaps.push({ idx, cap: c });
    orphanFacilityIds.add(facId);
  }
});

console.log(`Orphan capabilities in CSV: ${orphanCaps.length}`);
console.log('Orphan Facility IDs referenced in CSV:', Array.from(orphanFacilityIds));
