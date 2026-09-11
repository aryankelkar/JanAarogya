import fs from 'fs';
import readline from 'readline';

async function audit() {
  const fileStream = fs.createReadStream('src/core/maharashtraFacilityData.ts');
  const rl = readline.createInterface({
    input: fileStream,
    crlfDelay: Infinity
  });

  let currentSection = null;
  const facilityIds = new Set();
  const facilityList = [];
  const capabilityList = [];
  const capabilityFacilityIds = new Set();

  const capacityList = [];
  const capacityFacilityIds = new Set();

  for await (const line of rl) {
    if (line.includes('export const MAHARASHTRA_VERIFIED_FACILITY_DATA')) {
      currentSection = 'facilities';
      continue;
    }
    if (line.includes('export const MAHARASHTRA_FACILITY_CAPABILITIES_DATA')) {
      currentSection = 'capabilities';
      continue;
    }
    if (line.includes('export const MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA')) {
      currentSection = 'capacities';
      continue;
    }

    if (currentSection === 'facilities') {
      const match = line.match(/"facilityId":\s*"([^"]+)"/);
      if (match) {
        facilityIds.add(match[1]);
        facilityList.push(match[1]);
      }
    } else if (currentSection === 'capabilities') {
      const match = line.match(/"facilityId":\s*"([^"]+)"/);
      if (match) {
        capabilityFacilityIds.add(match[1]);
        capabilityList.push(match[1]);
      }
    } else if (currentSection === 'capacities') {
      const match = line.match(/"facilityId":\s*"([^"]+)"/);
      if (match) {
        capacityFacilityIds.add(match[1]);
        capacityList.push(match[1]);
      }
    }
  }

  console.log(`Facility IDs extracted: ${facilityList.length} (Unique: ${facilityIds.size})`);
  console.log(`Capability records extracted: ${capabilityList.length} (Unique facility IDs: ${capabilityFacilityIds.size})`);
  console.log(`Capacity records extracted: ${capacityList.length} (Unique facility IDs: ${capacityFacilityIds.size})`);

  const orphanCaps = [];
  const distinctOrphanCapabilityFacilityIds = new Set();
  for (const facId of capabilityList) {
    if (!facilityIds.has(facId)) {
      orphanCaps.push(facId);
      distinctOrphanCapabilityFacilityIds.add(facId);
    }
  }

  const orphanCapacities = [];
  const distinctOrphanCapacityFacilityIds = new Set();
  for (const facId of capacityList) {
    if (!facilityIds.has(facId)) {
      orphanCapacities.push(facId);
      distinctOrphanCapacityFacilityIds.add(facId);
    }
  }

  console.log(`Total orphan capabilities: ${orphanCaps.length}`);
  console.log(`Distinct orphan capability facility IDs (${distinctOrphanCapabilityFacilityIds.size}):`, Array.from(distinctOrphanCapabilityFacilityIds));

  console.log(`Total orphan capacities: ${orphanCapacities.length}`);
  console.log(`Distinct orphan capacity facility IDs (${distinctOrphanCapacityFacilityIds.size}):`, Array.from(distinctOrphanCapacityFacilityIds));
}

audit();
