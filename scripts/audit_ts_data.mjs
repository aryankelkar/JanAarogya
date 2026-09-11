import fs from 'fs';
import path from 'path';

const content = fs.readFileSync('src/core/maharashtraFacilityData.ts', 'utf-8');

// Find MAHARASHTRA_VERIFIED_FACILITY_DATA array
// Let's count how many facilityId properties are in MAHARASHTRA_VERIFIED_FACILITY_DATA
const facDataMatch = content.match(/export const MAHARASHTRA_VERIFIED_FACILITY_DATA:[\s\S]*?=\s*\[([\s\S]*?)\];/);
if (!facDataMatch) {
  console.log('Could not find MAHARASHTRA_VERIFIED_FACILITY_DATA');
} else {
  const facArrayContent = facDataMatch[1];
  // extract all facilityId: '...'
  const idMatches = [...facArrayContent.matchAll(/facilityId:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  console.log(`Facilities in MAHARASHTRA_VERIFIED_FACILITY_DATA: ${idMatches.length}`);
  const uniqueFacIds = new Set(idMatches);
  console.log(`Unique facility IDs in TS: ${uniqueFacIds.size}`);

  // Now find MAHARASHTRA_FACILITY_CAPABILITIES_DATA
  const capDataMatch = content.match(/export const MAHARASHTRA_FACILITY_CAPABILITIES_DATA:[\s\S]*?=\s*\[([\s\S]*?)\];/);
  if (!capDataMatch) {
    console.log('Could not find MAHARASHTRA_FACILITY_CAPABILITIES_DATA');
  } else {
    const capArrayContent = capDataMatch[1];
    const capFacIds = [...capArrayContent.matchAll(/facilityId:\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    console.log(`Capabilities in MAHARASHTRA_FACILITY_CAPABILITIES_DATA: ${capFacIds.length}`);

    // Check which capability facilityIds are not in uniqueFacIds
    const orphanCaps = [];
    const orphanFacIds = new Set();
    capFacIds.forEach((facId, idx) => {
      if (!uniqueFacIds.has(facId)) {
        orphanCaps.push({ idx, facId });
        orphanFacIds.add(facId);
      }
    });

    console.log(`Orphan capabilities: ${orphanCaps.length}`);
    console.log(`Distinct orphan facility IDs in TS (${orphanFacIds.size}):`, Array.from(orphanFacIds));
  }
}
