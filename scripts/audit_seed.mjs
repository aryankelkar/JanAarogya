import fs from 'fs';
import path from 'path';

const csvPath = path.resolve('data/facilities/maharashtra_facilities.csv');
const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
const headers = lines[0].split(',').map(h => h.trim());
console.log('Existing Headers:', headers);
console.log('Existing Record Count:', lines.length - 1);

const existingFacilities = lines.slice(1).map(l => {
  const parts = l.split(',').map(p => p.trim());
  const obj = {};
  headers.forEach((h, i) => obj[h] = parts[i]);
  return obj;
});

const byType = {};
const byDistrict = {};
let ruralCount = 0;
let urbanCount = 0;

existingFacilities.forEach(f => {
  byType[f.facility_type] = (byType[f.facility_type] || 0) + 1;
  byDistrict[f.district] = (byDistrict[f.district] || 0) + 1;
  // If area_type column isn't there, check taluka or type
  const isRural = ['aam_sc', 'sub_centre', 'phc', 'chc', 'rural_hospital'].includes(f.facility_type) || f.taluka === 'Karjat';
  if (isRural) ruralCount++;
  else urbanCount++;
});

console.log('Existing by Type:', byType);
console.log(`Rural: ${ruralCount}, Urban: ${urbanCount}`);
