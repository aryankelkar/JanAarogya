import fs from 'fs';

function parseCSV(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.trim().split(/\r?\n/);
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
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
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = result[idx] || '';
    });
    return row;
  });
}

const facs = parseCSV('data/facilities/maharashtra_facilities.csv');
console.log('Total facilities:', facs.length);

let rural = 0;
let urban = 0;
const typeCounts = {};
const distCounts = {};

facs.forEach((f) => {
  if (f.area_type === 'RURAL') rural++;
  else urban++;
  typeCounts[f.facility_type] = (typeCounts[f.facility_type] || 0) + 1;
  if (!distCounts[f.district]) distCounts[f.district] = { rural: 0, urban: 0, total: 0 };
  distCounts[f.district].total++;
  if (f.area_type === 'RURAL') distCounts[f.district].rural++;
  else distCounts[f.district].urban++;
});

console.log('RURAL:', rural, 'URBAN:', urban);
console.log('Types:', typeCounts);
console.log('Districts count:', Object.keys(distCounts).length);
console.log('District Summary:');
Object.entries(distCounts).sort().forEach(([d, c]) => {
  console.log(`  - ${d}: Total ${c.total} (Rural: ${c.rural}, Urban: ${c.urban})`);
});
