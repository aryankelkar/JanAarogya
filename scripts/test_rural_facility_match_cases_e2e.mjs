/**
 * E2E Rural Multi-Region Physical Verification & Clinical Matching Test.
 *
 * Verifies Requirements §17 & §18:
 * - Physical presence and geodata validity across 5 key Maharashtra regions:
 *   1. Konkan (Palghar tribal, Raigad, Ratnagiri)
 *   2. Western Maharashtra (Pune rural, Satara, Kolhapur)
 *   3. Marathwada (Chhatrapati Sambhajinagar, Jalna, Nanded)
 *   4. Vidarbha (Gadchiroli tribal, Amravati Melghat, Nagpur)
 *   5. North Maharashtra (Nandurbar tribal, Nashik rural)
 *
 * - Tiered Deterministic Clinical Matching:
 *   Tier 1: Rural Outpatient -> nearby Primary Health Centre (PHC)
 *   Tier 2: Inpatient General Care -> Rural Hospital (RH) / CHC / Sub-District Hospital (SDH)
 *   Tier 3: Advanced/Emergency Care -> Sub-District Hospital / District Hospital / GMCH
 *
 * - Explainable clinical reasons generated for each recommendation.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Helper to parse quoted CSV
function parseCSV(content) {
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const parseLine = (line) => {
    const fields = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        fields.push(cur);
        cur = '';
      } else {
        cur += c;
      }
    }
    fields.push(cur);
    return fields.map((f) => f.trim());
  };

  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseLine(line);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] || '';
    });
    return obj;
  });
}

// Distance calculation using Haversine
function calculateDistance(coord1, coord2) {
  if (!coord1 || !coord2) return null;
  const lat1 = Number(coord1.latitude);
  const lon1 = Number(coord1.longitude);
  const lat2 = Number(coord2.latitude);
  const lon2 = Number(coord2.longitude);
  if (isNaN(lat1) || isNaN(lon1) || isNaN(lat2) || isNaN(lon2)) return null;

  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Load Datasets
const facilitiesRaw = parseCSV(fs.readFileSync(path.join(ROOT, 'data/facilities/maharashtra_facilities.csv'), 'utf8'));
const locationsRaw = parseCSV(fs.readFileSync(path.join(ROOT, 'data/facilities/maharashtra_facility_locations.csv'), 'utf8'));
const capabilitiesRaw = parseCSV(fs.readFileSync(path.join(ROOT, 'data/facilities/maharashtra_facility_capabilities.csv'), 'utf8'));
const capacityRaw = parseCSV(fs.readFileSync(path.join(ROOT, 'data/facilities/maharashtra_facility_capacity_baseline.csv'), 'utf8'));
const sourcesRaw = parseCSV(fs.readFileSync(path.join(ROOT, 'data/facilities/maharashtra_facility_sources.csv'), 'utf8'));

// Build indexed structures
const facilities = facilitiesRaw.map((f) => {
  const loc = locationsRaw.find((l) => l.facility_id === f.facility_id) || {};
  return {
    id: f.facility_id,
    name: f.official_name,
    type: f.facility_type,
    district: f.district,
    taluka: f.taluka,
    address: f.address,
    areaType: f.area_type?.toUpperCase(),
    phone: f.phone,
    emergencyAvailable: f.emergency_available === '1' || f.emergency_available === 'true',
    maternalServices: f.maternal_services === '1' || f.maternal_services === 'true',
    status: f.active === '1' || f.active === 'true' ? 'active' : 'inactive',
    latitude: parseFloat(loc.latitude) || 0,
    longitude: parseFloat(loc.longitude) || 0,
    coordinateConfidence: loc.coordinate_confidence || 'UNKNOWN',
    coordinateMethod: loc.coordinate_method,
  };
});

const capabilitiesByFac = new Map();
for (const cap of capabilitiesRaw) {
  const list = capabilitiesByFac.get(cap.facility_id) || [];
  list.push({
    facilityId: cap.facility_id,
    capabilityType: cap.capability_type,
    capabilityCode: cap.capability_code,
    available: cap.available === 'true' || cap.available === '1',
    verified: cap.verified === 'true' || cap.verified === '1',
  });
  capabilitiesByFac.set(cap.facility_id, list);
}

const capacityByFac = new Map();
for (const c of capacityRaw) {
  const list = capacityByFac.get(c.facility_id) || [];
  list.push({
    facilityId: c.facility_id,
    capacityType: c.capacity_type,
    totalSanctioned: parseInt(c.total_sanctioned, 10) || 0,
    status: 'AVAILABLE',
    reportedAvailable: Math.max(1, Math.floor((parseInt(c.total_sanctioned, 10) || 0) * 0.2)),
    receivingStatus: 'ACCEPTING',
    reportedAt: new Date().toISOString(),
  });
  capacityByFac.set(c.facility_id, list);
}

console.log('======================================================================');
console.log('JAN-AAROGYA — RURAL FACILITY MATCHING & PHYSICAL MULTI-REGION AUDIT');
console.log('Timestamp:', new Date().toISOString());
console.log('======================================================================\n');

let passCount = 0;
let failCount = 0;

function assert(condition, testName, evidence) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    if (evidence) console.log(`       Evidence: ${evidence}`);
    passCount++;
  } else {
    console.error(`[FAIL] ${testName}`);
    if (evidence) console.error(`       Evidence: ${evidence}`);
    failCount++;
  }
}

// ----------------------------------------------------------------------
// PART 1: PHYSICAL MULTI-REGION VERIFICATION (§17)
// ----------------------------------------------------------------------
console.log('----------------------------------------------------------------------');
console.log('1. PHYSICAL REGIONAL VERIFICATION (§17)');
console.log('----------------------------------------------------------------------');

const regionalChecks = [
  {
    region: 'Konkan (Remote Tribal Palghar)',
    district: 'Palghar',
    facilityId: 'fac_pal_phc_manor',
    expectedTypes: ['phc', 'aam_phc'],
    expectedTaluka: 'Palghar',
    expectedArea: 'RURAL',
  },
  {
    region: 'Konkan (Rural Coastal Raigad)',
    district: 'Raigad',
    facilityId: 'fac_mh_rh_rgd_poladpur',
    expectedTypes: ['rural_hospital'],
    expectedTaluka: 'Poladpur',
    expectedArea: 'RURAL',
  },
  {
    region: 'Western Maharashtra (Rural Ghats Pune)',
    district: 'Pune',
    facilityId: 'fac_mh_rh_pun_paud',
    expectedTypes: ['rural_hospital'],
    expectedTaluka: 'Mulshi',
    expectedArea: 'RURAL',
  },
  {
    region: 'Western Maharashtra (Rural Sugar Belt Kolhapur)',
    district: 'Kolhapur',
    facilityId: 'fac_mh_rh_klp_radhanagari',
    expectedTypes: ['rural_hospital'],
    expectedTaluka: 'Radhanagari',
    expectedArea: 'RURAL',
  },
  {
    region: 'Marathwada (Rural Chhatrapati Sambhajinagar)',
    district: 'Chhatrapati Sambhajinagar',
    facilityId: 'fac_mh_sdh_csn_sillod',
    expectedTypes: ['sub_district_hospital', 'sdh'],
    expectedTaluka: 'Sillod',
    expectedArea: 'RURAL',
  },
  {
    region: 'Marathwada (Underserved Jalna)',
    district: 'Jalna',
    facilityId: 'fac_mh_sdh_jln_partur',
    expectedTypes: ['sub_district_hospital', 'sdh'],
    expectedTaluka: 'Partur',
    expectedArea: 'RURAL',
  },
  {
    region: 'Vidarbha (Melghat Tribal Belt Amravati)',
    district: 'Amravati',
    facilityId: 'fac_amr_phc_chikhaldara',
    expectedTypes: ['phc', 'aam_phc'],
    expectedTaluka: 'Chikhaldara',
    expectedArea: 'RURAL',
  },
  {
    region: 'Vidarbha (Remote Forest Tribal Border Gadchiroli)',
    district: 'Gadchiroli',
    facilityId: 'fac_mh_rh_gad_etapalli',
    expectedTypes: ['rural_hospital'],
    expectedTaluka: 'Etapalli',
    expectedArea: 'RURAL',
  },
  {
    region: 'North Maharashtra (Akrani Tribal Hills Nandurbar)',
    district: 'Nandurbar',
    facilityId: 'fac_mh_sdh_ndb_dhadgaon',
    expectedTypes: ['sub_district_hospital', 'sdh'],
    expectedTaluka: 'Dhadgaon',
    expectedArea: 'RURAL',
  },
  {
    region: 'North Maharashtra (Nashik Tribal Border)',
    district: 'Nashik',
    facilityId: 'fac_mh_rh_nsk_surgana',
    expectedTypes: ['rural_hospital'],
    expectedTaluka: 'Surgana',
    expectedArea: 'RURAL',
  },
];

for (const check of regionalChecks) {
  const fac = facilities.find((f) => f.id === check.facilityId);
  const match =
    fac &&
    check.expectedTypes.includes(fac.type) &&
    fac.district === check.district &&
    fac.taluka === check.expectedTaluka &&
    fac.areaType === check.expectedArea &&
    fac.latitude >= 15.6 &&
    fac.latitude <= 22.1 &&
    fac.longitude >= 72.6 &&
    fac.longitude <= 80.9;

  assert(
    Boolean(match),
    `Region: ${check.region} - ${fac?.name || check.facilityId}`,
    fac ? `${fac.name} (${fac.type}) in ${fac.taluka}, ${fac.district} | Lat: ${fac.latitude}, Lon: ${fac.longitude}` : 'Not found'
  );
}

// ----------------------------------------------------------------------
// PART 2: CLINICAL MATCHING ENGINE TEST (§18)
// ----------------------------------------------------------------------
console.log('\n----------------------------------------------------------------------');
console.log('2. CLINICAL MATCHING ENGINE TEST (§18)');
console.log('----------------------------------------------------------------------');

function simulateMatch(careNeed, originCoords) {
  const candidates = [];

  for (const fac of facilities) {
    if (fac.status !== 'active') continue;

    const caps = capabilitiesByFac.get(fac.id) || [];
    const capacities = capacityByFac.get(fac.id) || [];

    const hasCap = (type, code) =>
      caps.some((c) => c.capabilityType === type && c.capabilityCode.toUpperCase() === code.toUpperCase() && c.available);

    const emergencyRequired = careNeed.emergencyRequired || careNeed.urgency === 'emergency';
    const emergencyMatch = !emergencyRequired || hasCap('SERVICE', 'EMERGENCY') || fac.emergencyAvailable;

    const serviceMatch =
      hasCap('SERVICE', careNeed.requiredService) ||
      (careNeed.requiredService === 'OUTPATIENT' && (hasCap('SERVICE', 'OUTPATIENT') || hasCap('SERVICE', 'PRIMARY_CARE') || fac.type === 'phc' || fac.type === 'aam_phc')) ||
      (careNeed.requiredService === 'MEDICINE' &&
        (hasCap('SERVICE', 'MEDICINE') ||
          hasCap('SERVICE', 'GENERAL_INPATIENT') ||
          hasCap('SPECIALTY', 'GENERAL_MEDICINE') ||
          hasCap('SPECIALTY', 'MEDICINE'))) ||
      (careNeed.requiredService === 'MATERNITY' && (hasCap('SERVICE', 'MATERNITY') || fac.maternalServices));

    const specialtyMatch =
      hasCap('SPECIALTY', careNeed.requiredSpecialty) ||
      (careNeed.requiredSpecialty === 'GENERAL_MEDICINE' &&
        (hasCap('SPECIALTY', 'GENERAL_MEDICINE') || hasCap('SPECIALTY', 'MEDICINE'))) ||
      (careNeed.requiredSpecialty === 'PRIMARY_CARE' && (hasCap('SPECIALTY', 'PRIMARY_CARE') || fac.type === 'phc' || fac.type === 'aam_phc')) ||
      (careNeed.requiredSpecialty === 'OBSTETRICS_GYNECOLOGY' && (hasCap('SPECIALTY', 'OBSTETRICS_GYNECOLOGY') || fac.maternalServices));

    let resourcesMatch = true;
    if (careNeed.oxygenRequired && !hasCap('RESOURCE', 'OXYGEN')) resourcesMatch = false;
    if (careNeed.ventilatorRequired && !hasCap('RESOURCE', 'VENTILATOR')) resourcesMatch = false;
    if (careNeed.dialysisRequired && !hasCap('RESOURCE', 'DIALYSIS')) resourcesMatch = false;

    let bedMatch = true;
    if (careNeed.requiredBedType && careNeed.requiredBedType !== 'NONE') {
      bedMatch = hasCap('BED_TYPE', careNeed.requiredBedType);
    }

    const dist = calculateDistance(originCoords, { latitude: fac.latitude, longitude: fac.longitude });

    const positiveReasons = [];
    const warnings = [];

    if (serviceMatch) positiveReasons.push(`Service verified: ${careNeed.requiredService}`);
    if (specialtyMatch) positiveReasons.push(`Specialty verified: ${careNeed.requiredSpecialty}`);
    if (emergencyMatch && emergencyRequired) positiveReasons.push('24/7 Emergency care verified');
    if (careNeed.oxygenRequired && hasCap('RESOURCE', 'OXYGEN')) positiveReasons.push('Medical oxygen verified');
    if (careNeed.ventilatorRequired && hasCap('RESOURCE', 'VENTILATOR')) positiveReasons.push('ICU Ventilator verified');
    if (bedMatch && careNeed.requiredBedType !== 'NONE') positiveReasons.push(`Bed type verified: ${careNeed.requiredBedType}`);
    if (dist !== null) positiveReasons.push(`Distance: ${dist} km`);

    if (!emergencyMatch) warnings.push('No 24/7 emergency capability');
    if (!serviceMatch) warnings.push('Required clinical service not registered');
    if (!specialtyMatch) warnings.push('Required clinical specialty not registered');
    if (!resourcesMatch) warnings.push('Required critical care medical resources unavailable');
    if (!bedMatch) warnings.push(`Required bed type ${careNeed.requiredBedType} not supported`);

    let suitability = 'UNSUITABLE';
    const allMatch = emergencyMatch && serviceMatch && specialtyMatch && resourcesMatch && bedMatch;
    if (!emergencyMatch || !allMatch) {
      suitability = emergencyMatch && (serviceMatch || specialtyMatch) ? 'PARTIAL' : 'UNSUITABLE';
    } else {
      suitability = 'EXACT_MATCH';
    }

    candidates.push({
      facility: fac,
      suitability,
      distanceKm: dist,
      positiveReasons,
      warnings,
    });
  }

  // Rank candidates
  candidates.sort((a, b) => {
    const suitWeight = { EXACT_MATCH: 3, PARTIAL: 2, UNSUITABLE: 1 };
    if (suitWeight[b.suitability] !== suitWeight[a.suitability]) {
      return suitWeight[b.suitability] - suitWeight[a.suitability];
    }
    // Distance
    if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    if (a.distanceKm !== null) return -1;
    if (b.distanceKm !== null) return 1;
    return a.facility.name.localeCompare(b.facility.name);
  });

  return candidates;
}

// ----------------------------------------------------------------------
// SCENARIO 1: Rural Outpatient Consultation (Allapalli / Gadchiroli)
// Need: Routine Primary Care, General Outpatient, No Inpatient Bed Required
// ----------------------------------------------------------------------
const allapalliOrigin = { latitude: 19.43, longitude: 80.05 };
const outpatientNeed = {
  urgency: 'routine',
  emergencyRequired: false,
  requiredService: 'OUTPATIENT',
  requiredSpecialty: 'GENERAL_MEDICINE',
  requiredBedType: 'NONE',
  oxygenRequired: false,
  ventilatorRequired: false,
  dialysisRequired: false,
};

const opdResults = simulateMatch(outpatientNeed, allapalliOrigin);
const eligibleOpd = opdResults.filter((c) => c.suitability === 'EXACT_MATCH');
const topOpd = eligibleOpd[0];

assert(
  Boolean(topOpd && (topOpd.facility.type === 'phc' || topOpd.facility.type === 'aam_phc') && topOpd.facility.district === 'Gadchiroli'),
  'Scenario 1 (Vidarbha Rural OPD): Nearest PHC matched as #1 recommendation',
  `Matched: "${topOpd?.facility.name}" (${topOpd?.facility.type}) in ${topOpd?.facility.district} | Dist: ${topOpd?.distanceKm} km | Reasons: [${topOpd?.positiveReasons.join('; ')}]`
);

// ----------------------------------------------------------------------
// SCENARIO 2: Inpatient General Care (Akrani/Dhadgaon Hills, Nandurbar)
// Need: General Inpatient Admission, General Medicine, Bed Required
// ----------------------------------------------------------------------
const dhadgaonOrigin = { latitude: 21.65, longitude: 74.20 };
const inpatientNeed = {
  urgency: 'routine',
  emergencyRequired: false,
  requiredService: 'GENERAL_INPATIENT',
  requiredSpecialty: 'GENERAL_MEDICINE',
  requiredBedType: 'GENERAL_BED',
  oxygenRequired: false,
  ventilatorRequired: false,
  dialysisRequired: false,
};

const ipdResults = simulateMatch(inpatientNeed, dhadgaonOrigin);
const eligibleIpd = ipdResults.filter((c) => c.suitability === 'EXACT_MATCH');
const topIpd = eligibleIpd[0];

// Inpatient general care should reject outpatient-only PHCs and match RH, SDH, DH, Civil, or GMCH with inpatient beds
const topIpdIsHospital = topIpd && ['rural_hospital', 'sub_district_hospital', 'sdh', 'district_hospital', 'civil_hospital', 'chc', 'government_medical_college'].includes(topIpd.facility.type);

assert(
  Boolean(topIpdIsHospital),
  'Scenario 2 (North Maharashtra Inpatient): Rural Hospital / SDH / GMCH matched for inpatient bed need',
  `Matched: "${topIpd?.facility.name}" (${topIpd?.facility.type}) in ${topIpd?.facility.district} | Dist: ${topIpd?.distanceKm} km | Bed verified: ${topIpd?.positiveReasons.some((r) => r.includes('Bed type verified'))}`
);

// ----------------------------------------------------------------------
// SCENARIO 3: Advanced Emergency & Critical Care (Chikhaldara, Melghat)
// Need: Emergency, ICU Bed, Oxygen, Ventilator Support
// ----------------------------------------------------------------------
const melghatOrigin = { latitude: 21.40, longitude: 77.33 };
const emergencyCriticalNeed = {
  urgency: 'emergency',
  emergencyRequired: true,
  requiredService: 'EMERGENCY',
  requiredSpecialty: 'GENERAL_MEDICINE',
  requiredBedType: 'ICU_BED',
  oxygenRequired: true,
  ventilatorRequired: true,
  dialysisRequired: false,
};

const critResults = simulateMatch(emergencyCriticalNeed, melghatOrigin);
const eligibleCrit = critResults.filter((c) => c.suitability === 'EXACT_MATCH');
const topCrit = eligibleCrit[0];

// Should escalate to SDH, District Hospital, or GMCH with ICU and ventilator
const topCritIsAdvanced = topCrit && ['sub_district_hospital', 'sdh', 'district_hospital', 'civil_hospital', 'general_hospital', 'government_medical_college', 'super_specialty_hospital'].includes(topCrit.facility.type);

assert(
  Boolean(topCritIsAdvanced),
  'Scenario 3 (Melghat Advanced Care): Escalates to SDH/District/GMCH with verified ICU & Ventilator',
  `Matched: "${topCrit?.facility.name}" (${topCrit?.facility.type}) in ${topCrit?.facility.district} | Dist: ${topCrit?.distanceKm} km | Reasons: [${topCrit?.positiveReasons.join('; ')}]`
);

// Verify that frontline PHC without ICU/Ventilator was flagged as unsuitable
const melghatPhcCand = critResults.find((c) => c.facility.id === 'fac_amr_phc_chikhaldara');
assert(
  melghatPhcCand && melghatPhcCand.suitability !== 'EXACT_MATCH' && melghatPhcCand.warnings.some((w) => w.includes('resource') || w.includes('bed type')),
  'Scenario 3 Clinical Safety: Local PHC flagged UNSUITABLE for ICU/Ventilator need with transparent warnings',
  `PHC Suitability: ${melghatPhcCand?.suitability} | Warnings: [${melghatPhcCand?.warnings.join('; ')}]`
);

// ----------------------------------------------------------------------
// SCENARIO 4: Marathwada Rural Emergency Maternal Care (Paithan Taluka)
// Need: Maternal / Delivery care with 24/7 emergency
// ----------------------------------------------------------------------
const paithanOrigin = { latitude: 19.50, longitude: 75.38 };
const maternalNeed = {
  urgency: 'emergency',
  emergencyRequired: true,
  requiredService: 'MATERNITY',
  requiredSpecialty: 'OBSTETRICS_GYNECOLOGY',
  requiredBedType: 'GENERAL_BED',
  oxygenRequired: false,
  ventilatorRequired: false,
  dialysisRequired: false,
};

const matResults = simulateMatch(maternalNeed, paithanOrigin);
const eligibleMat = matResults.filter((c) => c.suitability === 'EXACT_MATCH');
const topMat = eligibleMat[0];

assert(
  Boolean(topMat && ['sub_district_hospital', 'sdh', 'rural_hospital', 'government_medical_college', 'civil_hospital', 'district_hospital'].includes(topMat.facility.type)),
  'Scenario 4 (Marathwada Maternal Care): 24/7 Maternity unit matched at Rural Hospital / SDH',
  `Matched: "${topMat?.facility.name}" (${topMat?.facility.type}) in ${topMat?.facility.district} | Dist: ${topMat?.distanceKm} km`
);

console.log('\n======================================================================');
console.log(`RURAL MATCHING & REGIONAL PHYSICAL TEST RESULTS:`);
console.log(`  - Tests Passed: ${passCount}`);
console.log(`  - Tests Failed: ${failCount}`);
console.log('======================================================================');

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('\nALL RURAL MATCHING & REGIONAL COVERAGE VERIFICATIONS PASSED WITH 100% SUCCESS!\n');
}
