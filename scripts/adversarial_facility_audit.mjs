import { MAHARASHTRA_VERIFIED_FACILITY_DATA } from '../src/core/maharashtraFacilityData.ts';
import { runFacilityImportPipeline } from '../src/core/facilityImportPipeline.ts';

const pipelineResult = runFacilityImportPipeline(MAHARASHTRA_VERIFIED_FACILITY_DATA);

console.log(`Total Facilities Ingested by Pipeline: ${pipelineResult.approvedCount}`);
console.log(`Duplicate Facilities Quarantined: ${pipelineResult.duplicateCount}`);
console.log(`Rejected Invalid Facilities: ${pipelineResult.rejectedCount}`);

console.log('\n--- FACILITY BREAKDOWN BY TYPE ---');
console.table(pipelineResult.qualityMetrics.byTypeCount);

console.log('\n--- FACILITY BREAKDOWN BY DISTRICT ---');
console.table(pipelineResult.qualityMetrics.byDistrictCount);

console.log('\n--- FACILITY BREAKDOWN BY OWNERSHIP ---');
console.table(pipelineResult.qualityMetrics.byOwnershipCount);

// Service Capabilities Analysis
let emTrue = 0, emFalse = 0, emNull = 0;
let teleTrue = 0, teleFalse = 0, teleNull = 0;
let xrayCount = 0, ctCount = 0, mriCount = 0, labCount = 0, bbCount = 0, dialCount = 0;

for (const f of pipelineResult.validFacilities) {
  if (f.emergencyAvailable === true) emTrue++;
  else if (f.emergencyAvailable === false) emFalse++;
  else emNull++;

  if (f.telemedicineAvailable === true) teleTrue++;
  else if (f.telemedicineAvailable === false) teleFalse++;
  else teleNull++;

  const diag = f.diagnosticsAvailable || [];
  if (diag.includes('x_ray') || diag.includes('dental_radiology') || diag.includes('digital_x_ray')) xrayCount++;
  if (diag.includes('ct_scan') || diag.includes('pet_ct')) ctCount++;
  if (diag.includes('mri')) mriCount++;
  if (diag.includes('laboratory') || diag.includes('pathology') || diag.includes('primary_lab') || diag.includes('molecular_pathology')) labCount++;
  if (diag.includes('blood_bank') || diag.includes('blood_storage')) bbCount++;
  if (diag.includes('dialysis') || f.specialistServices?.includes('nephrology')) dialCount++;
}

console.log('\n--- SERVICE CAPABILITIES AUDIT ---');
console.log(`24/7 Emergency: ${emTrue} Verified | ${emFalse} False | ${emNull} Unknown`);
console.log(`Telemedicine: ${teleTrue} Verified | ${teleFalse} False | ${teleNull} Unknown`);
console.log(`X-Ray / Radiology: ${xrayCount} Verified | ${pipelineResult.approvedCount - xrayCount} Unknown/Unlisted`);
console.log(`CT Scan / PET-CT: ${ctCount} Verified | ${pipelineResult.approvedCount - ctCount} Unknown/Unlisted`);
console.log(`MRI: ${mriCount} Verified | ${pipelineResult.approvedCount - mriCount} Unknown/Unlisted`);
console.log(`Laboratory / Pathology: ${labCount} Verified | ${pipelineResult.approvedCount - labCount} Unknown/Unlisted`);
console.log(`Blood Bank / Storage: ${bbCount} Verified | ${pipelineResult.approvedCount - bbCount} Unknown/Unlisted`);
console.log(`Dialysis / Nephrology: ${dialCount} Verified | ${pipelineResult.approvedCount - dialCount} Unknown/Unlisted`);
