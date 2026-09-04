import fs from 'fs';

const csvPath = './data/facilities/maharashtra_facilities.csv';
const csvLines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
const csvHeaders = csvLines[0].split(',').map(h => h.trim());
const csvFacilities = csvLines.slice(1).map(l => {
  const parts = l.split(',').map(p => p.trim());
  const obj = {};
  csvHeaders.forEach((h, i) => obj[h] = parts[i]);
  return obj;
});

const tsContent1 = fs.readFileSync('./src/core/maharashtraFacilityData.ts', 'utf8');
const tsContent2 = fs.readFileSync('./src/core/additionalMaharashtraFacilities.ts', 'utf8');

// Parse TS facilities roughly
const tsFacilities = [];
const blocks = (tsContent1 + '\n' + tsContent2).split(/\{\s*facilityId:/);
for (let i = 1; i < blocks.length; i++) {
  const block = '{ facilityId:' + blocks[i].split(/\}\s*,/)[0] + '}';
  const idMatch = block.match(/facilityId:\s*['"]([^'"]+)['"]/);
  const nameMatch = block.match(/name:\s*['"]([^'"]+)['"]/);
  const typeMatch = block.match(/type:\s*['"]([^'"]+)['"]/);
  const distMatch = block.match(/district:\s*['"]([^'"]+)['"]/);
  const talMatch = block.match(/taluka:\s*['"]([^'"]+)['"]/);
  const latMatch = block.match(/latitude:\s*([0-9.]+)/);
  const lonMatch = block.match(/longitude:\s*([0-9.]+)/);

  if (idMatch && nameMatch) {
    tsFacilities.push({
      id: idMatch[1],
      name: nameMatch[1],
      type: typeMatch ? typeMatch[1] : '',
      district: distMatch ? distMatch[1] : '',
      taluka: talMatch ? talMatch[1] : '',
      lat: latMatch ? parseFloat(latMatch[1]) : null,
      lon: lonMatch ? parseFloat(lonMatch[1]) : null,
    });
  }
}

console.log(`Parsed ${csvFacilities.length} CSV facilities and ${tsFacilities.length} TS facilities`);

// Look for potential duplicates across CSV and TS by district and matching name keywords
const potentialDuplicates = [];
for (const cf of csvFacilities) {
  for (const tf of tsFacilities) {
    if (cf.facility_id === tf.id) continue;
    if (cf.district.toLowerCase() === tf.district.toLowerCase()) {
      const cWords = cf.official_name.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['hospital', 'district', 'government', 'medical', 'college'].includes(w));
      const tWords = tf.name.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['hospital', 'district', 'government', 'medical', 'college'].includes(w));
      const common = cWords.filter(w => tWords.includes(w));
      if (common.length >= 2 || (common.length === 1 && cf.facility_type === tf.type)) {
        potentialDuplicates.push({
          csv: { id: cf.facility_id, name: cf.official_name, type: cf.facility_type, dist: cf.district },
          ts: { id: tf.id, name: tf.name, type: tf.type, dist: tf.district },
          commonWords: common,
        });
      }
    }
  }
}

console.log('Potential duplicates across CSV and TS:', potentialDuplicates.length);
potentialDuplicates.forEach(d => {
  console.log(`CSV [${d.csv.id}] "${d.csv.name}" (${d.csv.type}) <--> TS [${d.ts.id}] "${d.ts.name}" (${d.ts.type}) | Shared: ${d.commonWords.join(', ')}`);
});
