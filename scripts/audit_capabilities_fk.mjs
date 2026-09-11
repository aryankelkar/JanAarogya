import { MAHARASHTRA_VERIFIED_FACILITY_DATA, MAHARASHTRA_FACILITY_CAPABILITIES_DATA } from '../src/core/maharashtraFacilityData.js';
import { runFacilityImportPipeline } from '../src/features/facilities/services/facilityImportPipeline.js';
import { CANONICAL_FACILITIES, LEGACY_FACILITY_ID_MAP, resolveFacilityId } from '../src/core/facilityIdentity.js';

console.log('=== AUDITING CAPABILITIES DATASET & FACILITY FK INTEGRITY ===');

const pipelineResult = runFacilityImportPipeline(MAHARASHTRA_VERIFIED_FACILITY_DATA);
console.log(`Pipeline Approved Facilities: ${pipelineResult.validFacilities.length}`);
console.log(`Total Capabilities: ${MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length}`);

const approvedFacilityIds = new Set(pipelineResult.validFacilities.map(f => f.id));
console.log(`Unique approved facility IDs: ${approvedFacilityIds.size}`);

const orphanCapabilities = [];
const orphanFacilityIds = new Set();

for (const cap of MAHARASHTRA_FACILITY_CAPABILITIES_DATA) {
  const facId = cap.facilityId;
  if (!approvedFacilityIds.has(facId)) {
    orphanCapabilities.push(cap);
    orphanFacilityIds.add(facId);
  }
}

console.log(`Total Orphan Capabilities: ${orphanCapabilities.length}`);
console.log(`Distinct Orphan Facility IDs (${orphanFacilityIds.size}):`, Array.from(orphanFacilityIds));

console.log('\n--- Checking if orphan IDs can be resolved via resolveFacilityId ---');
for (const orphanId of orphanFacilityIds) {
  const resolved = resolveFacilityId(orphanId);
  const existsAfterResolve = approvedFacilityIds.has(resolved);
  console.log(`  Orphan: ${orphanId} -> Resolved: ${resolved} (Exists in approved: ${existsAfterResolve})`);
}

console.log('\n--- Sample Orphan Capabilities ---');
console.log(orphanCapabilities.slice(0, 10));
