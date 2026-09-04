import fs from 'fs';
import path from 'path';

const csvPath = './data/facilities/maharashtra_facilities.csv';
const csvLines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
const csvIds = new Set(csvLines.slice(1).map(line => line.split(',')[0].trim()));

console.log('CSV facility count:', csvIds.size);

const tsContent1 = fs.readFileSync('./src/core/maharashtraFacilityData.ts', 'utf8');
const tsContent2 = fs.readFileSync('./src/core/additionalMaharashtraFacilities.ts', 'utf8');
const fullTs = tsContent1 + '\n' + tsContent2;

const facilityIdRegex = /facilityId:\s*['"]([^'"]+)['"]/g;
const tsIds = [];
let match;
while ((match = facilityIdRegex.exec(fullTs)) !== null) {
  tsIds.push(match[1]);
}

console.log('TS total facilities:', tsIds.length);
const missingFromCsv = tsIds.filter(id => !csvIds.has(id));
console.log('TS facilities NOT in CSV count:', missingFromCsv.length);
console.log('Missing IDs:', missingFromCsv);
