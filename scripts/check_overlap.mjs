import fs from 'fs';

const csvPath = './data/facilities/maharashtra_facilities.csv';
const csvLines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
const csvIds = csvLines.slice(1).map(line => line.split(',')[0].trim());

const tsContent1 = fs.readFileSync('./src/core/maharashtraFacilityData.ts', 'utf8');
const tsContent2 = fs.readFileSync('./src/core/additionalMaharashtraFacilities.ts', 'utf8');
const fullTs = tsContent1 + '\n' + tsContent2;

const facilityIdRegex = /facilityId:\s*['"]([^'"]+)['"]/g;
const tsIds = new Set();
let match;
while ((match = facilityIdRegex.exec(fullTs)) !== null) {
  tsIds.add(match[1]);
}

const overlap = csvIds.filter(id => tsIds.has(id));
const csvOnly = csvIds.filter(id => !tsIds.has(id));

console.log('CSV total:', csvIds.length);
console.log('TS total unique:', tsIds.size);
console.log('Overlap count:', overlap.length);
console.log('CSV only count:', csvOnly.length);
console.log('CSV only IDs:', csvOnly);
