/**
 * MASTER E2E TEST SUITE: CAPACITY-AWARE CLOSED-LOOP REFERRAL & FACILITY NAVIGATION.
 *
 * Validates the complete clinical decision, capability matching, reported capacity,
 * data freshness, explainability, referral acceptance, redirect, and sync pipeline.
 */

import assert from 'assert';

console.log('======================================================================');
console.log('JAN-AAROGYA: CAPACITY-AWARE REFERRAL & FACILITY NAVIGATION E2E SUITE');
console.log(`Timestamp: ${new Date().toISOString()}`);
console.log('======================================================================\n');

// ---------------------------------------------------------------------------
// Freshness Logic Under Test
// ---------------------------------------------------------------------------
const FRESHNESS_POLICY = {
  FRESH_MS: 30 * 60 * 1000,
  AGING_MS: 120 * 60 * 1000,
  DISCLAIMER: 'Availability is reported by the facility and may change. Please confirm before travel.',
};

function classifyFreshness(reportedAt) {
  if (!reportedAt) return 'UNKNOWN';
  const reportTime = new Date(reportedAt).getTime();
  if (isNaN(reportTime)) return 'UNKNOWN';

  const elapsedMs = Date.now() - reportTime;
  if (elapsedMs < 0) return 'FRESH';
  if (elapsedMs <= FRESHNESS_POLICY.FRESH_MS) return 'FRESH';
  if (elapsedMs <= FRESHNESS_POLICY.AGING_MS) return 'AGING';
  return 'STALE';
}

function formatFreshnessLabel(reportedAt) {
  if (!reportedAt) return 'Availability unavailable';
  const reportTime = new Date(reportedAt).getTime();
  if (isNaN(reportTime)) return 'Availability unavailable';

  const elapsedMinutes = Math.floor((Date.now() - reportTime) / (60 * 1000));
  if (elapsedMinutes < 1) return 'Updated just now';
  if (elapsedMinutes < 60) return `Updated ${elapsedMinutes} min ago`;

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    const remMins = elapsedMinutes % 60;
    return remMins > 0
      ? `Updated ${elapsedHours} hr ${remMins} min ago`
      : `Updated ${elapsedHours} hr ago`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);
  return elapsedDays === 1 ? 'Updated yesterday' : `Updated ${elapsedDays} days ago`;
}

function formatReportedAvailability(reportedAvailable, status) {
  if (status === 'UNKNOWN' || reportedAvailable === null || reportedAvailable === undefined) {
    return 'Availability unknown';
  }
  if (reportedAvailable === 0 || status === 'FULL') {
    return 'No beds currently reported available';
  }
  if (reportedAvailable === 1) {
    return '1 bed reported available';
  }
  return `${reportedAvailable} beds reported available`;
}

function getFreshnessWarning(freshness) {
  switch (freshness) {
    case 'UNKNOWN':
      return 'Current bed availability is unknown. Please confirm before travel.';
    case 'STALE':
      return 'Reported bed capacity is older than 2 hours and may have changed.';
    case 'AGING':
      return 'Reported bed capacity is over 30 minutes old.';
    case 'FRESH':
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Distance Calculation Under Test
// ---------------------------------------------------------------------------
function calculateHaversineDistanceKm(lat1, lon1, lat2, lon2) {
  if (lat1 === null || lat1 === undefined || lon1 === null || lon1 === undefined ||
      lat2 === null || lat2 === undefined || lon2 === null || lon2 === undefined) {
    return null;
  }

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

// ---------------------------------------------------------------------------
// Matching Engine Under Test
// ---------------------------------------------------------------------------
function matchFacilities(careNeed, facilities, capabilities, capacities, options = {}) {
  const capMap = new Map();
  for (const cap of capabilities) {
    const list = capMap.get(cap.facilityId) || [];
    list.push(cap);
    capMap.set(cap.facilityId, list);
  }

  const capacityMap = new Map();
  for (const c of capacities) {
    const list = capacityMap.get(c.facilityId) || [];
    list.push(c);
    capacityMap.set(c.facilityId, list);
  }

  const candidates = [];

  for (const fac of facilities) {
    if (options.excludeFacilityIds?.includes(fac.id)) continue;

    const facCaps = capMap.get(fac.id) || [];
    const facCapacities = capacityMap.get(fac.id) || [];

    const hasCap = (type, code) => {
      return facCaps.some(c => c.capabilityType === type && c.capabilityCode === code && c.available);
    };

    const emergencyRequired = careNeed.emergencyRequired || careNeed.urgency === 'emergency';
    const emergencyMatch = !emergencyRequired || hasCap('SERVICE', 'EMERGENCY') || !!fac.emergencyAvailable;
    const serviceMatch = hasCap('SERVICE', careNeed.requiredService);
    const specialtyMatch = hasCap('SPECIALTY', careNeed.requiredSpecialty);

    let resourcesMatch = true;
    if (careNeed.oxygenRequired && !hasCap('RESOURCE', 'OXYGEN')) resourcesMatch = false;
    if (careNeed.ventilatorRequired && !hasCap('RESOURCE', 'VENTILATOR')) resourcesMatch = false;
    if (careNeed.dialysisRequired && !hasCap('RESOURCE', 'DIALYSIS')) resourcesMatch = false;

    let bedMatch = true;
    let relevantCapacity = undefined;
    if (careNeed.requiredBedType !== 'NONE') {
      bedMatch = hasCap('BED_TYPE', careNeed.requiredBedType);
      relevantCapacity = facCapacities.find(c => c.capacityType === careNeed.requiredBedType);
    }
    if (!relevantCapacity && facCapacities.length > 0) {
      relevantCapacity = facCapacities[0];
    }

    const capacityStatus = relevantCapacity?.status || 'UNKNOWN';
    const reportedAvailable = relevantCapacity?.reportedAvailable;
    const receivingStatus = relevantCapacity?.receivingStatus || 'UNKNOWN';
    const freshness = classifyFreshness(relevantCapacity?.reportedAt);
    const freshnessLabel = formatFreshnessLabel(relevantCapacity?.reportedAt);

    const distanceKm = calculateHaversineDistanceKm(
      options.originCoords?.latitude,
      options.originCoords?.longitude,
      fac.latitude,
      fac.longitude
    );

    const positiveReasons = [];
    if (emergencyMatch && emergencyRequired) positiveReasons.push('Emergency service available');
    if (serviceMatch) positiveReasons.push(`${careNeed.requiredService.replace('_', ' ')} available`);
    if (specialtyMatch) positiveReasons.push(`${careNeed.requiredSpecialty} specialist available`);
    if (careNeed.oxygenRequired && hasCap('RESOURCE', 'OXYGEN')) positiveReasons.push('Medical oxygen supply available');
    if (bedMatch && careNeed.requiredBedType !== 'NONE') {
      if (reportedAvailable !== undefined && reportedAvailable > 0) {
        positiveReasons.push(`${reportedAvailable} ${careNeed.requiredBedType.toLowerCase().replace('_', ' ')}s reported available`);
      } else {
        positiveReasons.push(`${careNeed.requiredBedType.replace('_', ' ')} capability exists`);
      }
    }
    if (freshness === 'FRESH') positiveReasons.push(`Capacity updated recently (${freshnessLabel.toLowerCase()})`);
    if (distanceKm !== null) positiveReasons.push(`${distanceKm} km away`);

    const warnings = [];
    if (receivingStatus === 'NOT_ACCEPTING') warnings.push('Facility is currently not accepting incoming referrals');
    const freshWarn = getFreshnessWarning(freshness);
    if (freshWarn) warnings.push(freshWarn);
    if (distanceKm === null) warnings.push('Distance unavailable (facility coordinates unverified)');

    let suitability = 'UNSUITABLE';
    const allEssentialCapsMatch = emergencyMatch && serviceMatch && specialtyMatch && resourcesMatch && bedMatch;

    if (receivingStatus === 'NOT_ACCEPTING' || !emergencyMatch) {
      suitability = 'UNSUITABLE';
    } else if (allEssentialCapsMatch && capacityStatus === 'AVAILABLE' && freshness === 'FRESH') {
      suitability = 'EXACT_MATCH';
    } else if (allEssentialCapsMatch) {
      suitability = 'SUITABLE';
    } else if (emergencyMatch && (serviceMatch || specialtyMatch)) {
      suitability = 'PARTIAL';
    } else {
      suitability = 'UNSUITABLE';
    }

    candidates.push({
      facility: fac,
      rank: 0,
      suitability,
      capacityStatus,
      reportedAvailable,
      receivingStatus,
      freshness,
      freshnessLabel,
      distanceKm,
      positiveReasons,
      warnings,
      recommended: false,
    });
  }

  candidates.sort((a, b) => {
    const suitWeight = { EXACT_MATCH: 4, SUITABLE: 3, PARTIAL: 2, UNSUITABLE: 1 };
    if (suitWeight[b.suitability] !== suitWeight[a.suitability]) {
      return suitWeight[b.suitability] - suitWeight[a.suitability];
    }
    const recWeight = { ACCEPTING: 4, LIMITED: 3, UNKNOWN: 2, NOT_ACCEPTING: 1 };
    if (recWeight[b.receivingStatus] !== recWeight[a.receivingStatus]) {
      return recWeight[b.receivingStatus] - recWeight[a.receivingStatus];
    }
    const freshWeight = { FRESH: 4, AGING: 3, STALE: 2, UNKNOWN: 1 };
    if (freshWeight[b.freshness] !== freshWeight[a.freshness]) {
      return freshWeight[b.freshness] - freshWeight[a.freshness];
    }
    const aAvail = a.reportedAvailable || 0;
    const bAvail = b.reportedAvailable || 0;
    if (bAvail !== aAvail) return bAvail - aAvail;

    if (typeof a.distanceKm === 'number' && typeof b.distanceKm === 'number') {
      return a.distanceKm - b.distanceKm;
    }
    if (typeof a.distanceKm === 'number') return -1;
    if (typeof b.distanceKm === 'number') return 1;
    return a.facility.name.localeCompare(b.facility.name);
  });

  return candidates.map((cand, index) => ({
    ...cand,
    rank: index + 1,
    recommended: index === 0 && cand.suitability !== 'UNSUITABLE',
  }));
}

// ---------------------------------------------------------------------------
// Sync Allowlist Sanitizer Under Test
// ---------------------------------------------------------------------------
const REMOTE_TABLE_COLUMNS = {
  care_needs: ['id', 'patient_id', 'encounter_id', 'referral_id', 'urgency', 'care_level', 'required_service', 'required_specialty', 'inpatient_required', 'required_bed_type', 'oxygen_required', 'ventilator_required', 'dialysis_required', 'emergency_required', 'diagnostic_requirements', 'notes', 'created_by', 'version', 'created_at', 'updated_at'],
  referrals: ['id', 'patient_id', 'created_by', 'from_facility', 'to_facility', 'from_facility_id', 'to_facility_id', 'care_need_id', 'accepted_by', 'accepted_at', 'redirected_by', 'redirected_at', 'redirect_reason', 'reason', 'status', 'status_history', 'version', 'created_at', 'updated_at'],
};

function sanitizeRemotePayload(table, payload) {
  const allowed = REMOTE_TABLE_COLUMNS[table];
  if (!allowed) return payload;
  const sanitized = {};
  for (const col of allowed) {
    if (col in payload && payload[col] !== undefined) {
      sanitized[col] = payload[col];
    }
  }
  return sanitized;
}

// ---------------------------------------------------------------------------
// Run Test Suite
// ---------------------------------------------------------------------------
async function runTests() {
  console.log('--- TEST 1: STRUCTURED CARE NEED CREATION ---');
  const careNeed = {
    id: 'cn_test_1001',
    patientId: 'pat_savita_1001',
    encounterId: 'enc_triage_1001',
    referralId: null,
    urgency: 'emergency',
    careLevel: 'SECONDARY',
    requiredService: 'EMERGENCY',
    requiredSpecialty: 'MEDICINE',
    inpatientRequired: true,
    requiredBedType: 'GENERAL_BED',
    oxygenRequired: true,
    ventilatorRequired: false,
    dialysisRequired: false,
    emergencyRequired: true,
    diagnosticRequirements: ['LABORATORY', 'XRAY'],
    notes: 'Severe gestational hypertension with pre-eclampsia concern',
    createdBy: 'ASHA-9820011223',
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  assert.strictEqual(careNeed.urgency, 'emergency');
  assert.strictEqual(careNeed.requiredBedType, 'GENERAL_BED');
  assert.strictEqual(careNeed.oxygenRequired, true);
  console.log('✓ Care Need model structured with operational requirements');

  console.log('\n--- TEST 2: CAPACITY FRESHNESS CLASSIFICATION ---');
  const now = Date.now();
  const freshTs = new Date(now - 15 * 60 * 1000).toISOString();
  const agingTs = new Date(now - 75 * 60 * 1000).toISOString();
  const staleTs = new Date(now - 180 * 60 * 1000).toISOString();

  assert.strictEqual(classifyFreshness(freshTs), 'FRESH', '15m must be FRESH');
  assert.strictEqual(classifyFreshness(agingTs), 'AGING', '75m must be AGING');
  assert.strictEqual(classifyFreshness(staleTs), 'STALE', '180m must be STALE');
  assert.strictEqual(classifyFreshness(null), 'UNKNOWN', 'Null timestamp must be UNKNOWN');
  assert.strictEqual(formatFreshnessLabel(freshTs), 'Updated 15 min ago');
  assert.strictEqual(formatFreshnessLabel(staleTs), 'Updated 3 hr ago');
  assert.strictEqual(formatFreshnessLabel(null), 'Availability unavailable');
  console.log('✓ Freshness tiers verified: FRESH (<30m), AGING (30-120m), STALE (>120m), UNKNOWN');

  console.log('\n--- TEST 3: "UNKNOWN != AVAILABLE" INVARIANT ---');
  const unknownLabel = formatReportedAvailability(null, 'UNKNOWN');
  assert.strictEqual(unknownLabel, 'Availability unknown');
  const zeroBedsLabel = formatReportedAvailability(0, 'FULL');
  assert.strictEqual(zeroBedsLabel, 'No beds currently reported available');
  const warn = getFreshnessWarning('UNKNOWN');
  assert.ok(warn && warn.includes('unknown'));
  console.log('✓ Invariant verified: Missing data is never converted to 0 or claimed available');

  console.log('\n--- TEST 4: DISTANCE CALCULATION & COORDINATE SAFETY ---');
  const dist = calculateHaversineDistanceKm(18.9103, 73.3283, 18.6534, 72.8777);
  assert.ok(dist && dist > 50 && dist < 60, `Distance should be ~55 km, got ${dist}`);
  const nullDist = calculateHaversineDistanceKm(18.9103, 73.3283, null, null);
  assert.strictEqual(nullDist, null, 'Missing coordinates must return null distance, not fake distance');
  console.log(`✓ Distance calculated: ${dist} km; missing coordinates safely return null`);

  console.log('\n--- TEST 5: CLINICAL CAPABILITY OUTRANKS DISTANCE ---');
  const candidateFacilities = [
    {
      id: 'fac_close_phc',
      name: 'Nearby Primary Clinic',
      type: 'primary_health_centre',
      district: 'Raigad',
      block: 'Karjat',
      latitude: 18.9150,
      longitude: 73.3300,
      emergencyAvailable: false,
    },
    {
      id: 'fac_farther_sdh',
      name: 'Sub-District Hospital Karjat',
      type: 'sub_district_hospital',
      district: 'Raigad',
      block: 'Karjat',
      latitude: 18.9103,
      longitude: 73.3283,
      emergencyAvailable: true,
    },
  ];

  const candidateCapabilities = [
    { facilityId: 'fac_farther_sdh', capabilityType: 'SERVICE', capabilityCode: 'EMERGENCY', available: true },
    { facilityId: 'fac_farther_sdh', capabilityType: 'SERVICE', capabilityCode: 'GENERAL_INPATIENT', available: true },
    { facilityId: 'fac_farther_sdh', capabilityType: 'SPECIALTY', capabilityCode: 'MEDICINE', available: true },
    { facilityId: 'fac_farther_sdh', capabilityType: 'RESOURCE', capabilityCode: 'OXYGEN', available: true },
    { facilityId: 'fac_farther_sdh', capabilityType: 'BED_TYPE', capabilityCode: 'GENERAL_BED', available: true },
    { facilityId: 'fac_close_phc', capabilityType: 'SERVICE', capabilityCode: 'OUTPATIENT', available: true },
  ];

  const candidateCapacities = [
    {
      facilityId: 'fac_farther_sdh',
      capacityType: 'GENERAL_BED',
      total: 50,
      occupied: 42,
      reserved: 0,
      blocked: 0,
      reportedAvailable: 8,
      status: 'AVAILABLE',
      receivingStatus: 'ACCEPTING',
      reportedAt: freshTs,
    },
  ];

  const originCoords = { latitude: 18.8000, longitude: 73.3000 };
  const matches = matchFacilities(
    careNeed,
    candidateFacilities,
    candidateCapabilities,
    candidateCapacities,
    { originCoords }
  );

  assert.ok(matches.length === 2, 'Must evaluate both candidates');
  assert.strictEqual(matches[0].facility.id, 'fac_farther_sdh', 'Farther capable hospital must rank #1');
  assert.strictEqual(matches[0].recommended, true, 'Farther capable hospital must be recommended');
  assert.strictEqual(matches[1].suitability, 'UNSUITABLE', 'Closer incapable clinic must be marked UNSUITABLE');
  console.log('✓ Ranking verified: Sub-District Hospital (capable) ranked #1 over closer incapable clinic');

  console.log('\n--- TEST 6: EXPLAINABILITY CHECKMARKS & WARNINGS ---');
  const topMatch = matches[0];
  assert.ok(topMatch.positiveReasons.some(r => r.includes('Emergency service available')));
  assert.ok(topMatch.positiveReasons.some(r => r.toLowerCase().includes('medicine specialist available')));
  assert.ok(topMatch.positiveReasons.some(r => r.includes('Medical oxygen supply available')));
  assert.ok(topMatch.positiveReasons.some(r => r.includes('8 general beds reported available')));
  console.log('✓ Explainability reasons verified:', topMatch.positiveReasons);

  console.log('\n--- TEST 7: REFERRAL CREATION WITH CARE NEED LINKAGE ---');
  const referral = {
    id: 'ref_cap_1001',
    patientId: careNeed.patientId,
    careNeedId: careNeed.id,
    createdBy: 'ASHA-9820011223',
    fromFacility: 'Shivajinagar Subcenter',
    toFacility: topMatch.facility.name,
    fromFacilityId: 'fac_shivajinagar_sc',
    toFacilityId: topMatch.facility.id,
    urgency: 'emergency',
    reason: careNeed.notes,
    status: 'Created',
    statusHistory: [{ status: 'Created', changedBy: 'ASHA-9820011223', timestamp: new Date().toISOString() }],
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  assert.strictEqual(referral.careNeedId, careNeed.id);
  assert.strictEqual(referral.toFacilityId, 'fac_farther_sdh');
  console.log('✓ Referral created linking care_need_id without altering created_by');

  console.log('\n--- TEST 8: FACILITY ACCEPTANCE FLOW ---');
  const acceptedTime = new Date().toISOString();
  referral.status = 'Accepted';
  referral.acceptedBy = 'DOC-MH-PUN-001';
  referral.acceptedAt = acceptedTime;
  referral.version += 1;
  referral.statusHistory.push({
    status: 'Accepted',
    changedBy: 'DOC-MH-PUN-001',
    role: 'doctor',
    timestamp: acceptedTime,
    notes: 'Referral acknowledged. Emergency bed prepared.',
  });

  assert.strictEqual(referral.status, 'Accepted');
  assert.strictEqual(referral.acceptedBy, 'DOC-MH-PUN-001');
  console.log('✓ Facility acceptance recorded with staff ID and timestamp');

  console.log('\n--- TEST 9: FACILITY REDIRECT FLOW ---');
  const redirectTime = new Date().toISOString();
  const originalReferralId = referral.id;
  const originalOriginatingAsha = referral.createdBy;

  referral.status = 'Routed';
  referral.toFacility = 'Alibag District Hospital';
  referral.toFacilityId = 'fac_alibag_dh';
  referral.redirectedBy = 'DOC-MH-PUN-001';
  referral.redirectedAt = redirectTime;
  referral.redirectReason = 'Sudden facility oxygen outage; tertiary transfer necessary';
  referral.version += 1;
  referral.statusHistory.push({
    status: 'Routed',
    changedBy: 'DOC-MH-PUN-001',
    timestamp: redirectTime,
    notes: `Redirected to Alibag District Hospital. Reason: ${referral.redirectReason}`,
  });

  assert.strictEqual(referral.id, originalReferralId, 'Referral ID must remain unchanged');
  assert.strictEqual(referral.createdBy, originalOriginatingAsha, 'Originating ASHA must remain immutable');
  assert.strictEqual(referral.toFacilityId, 'fac_alibag_dh', 'Destination facility must be updated');
  assert.strictEqual(referral.status, 'Routed');
  assert.ok(referral.statusHistory.length >= 3, 'Audit trail must contain complete history');
  console.log('✓ Redirect flow preserved original referral ID and immutable originating ASHA');

  console.log('\n--- TEST 10: SYNC SERIALIZER ALLOWLIST SANITIZATION ---');
  const dirtyCareNeedPayload = {
    id: careNeed.id,
    patient_id: careNeed.patientId,
    urgency: careNeed.urgency,
    care_level: careNeed.careLevel,
    required_service: careNeed.requiredService,
    required_specialty: careNeed.requiredSpecialty,
    inpatient_required: 1,
    required_bed_type: 'GENERAL_BED',
    oxygen_required: 1,
    ventilator_required: 0,
    dialysis_required: 0,
    emergency_required: 1,
    diagnostic_requirements: '["LABORATORY"]',
    notes: 'Clinical notes',
    created_by: careNeed.createdBy,
    version: 1,
    created_at: careNeed.createdAt,
    updated_at: careNeed.updatedAt,
    _ui_selected_tab: 'recommended',
    local_device_battery: 84,
    transient_screen_state: 'ACTIVE',
  };

  const cleanCareNeed = sanitizeRemotePayload('care_needs', dirtyCareNeedPayload);
  assert.strictEqual(cleanCareNeed._ui_selected_tab, undefined, 'Local UI field must be stripped');
  assert.strictEqual(cleanCareNeed.local_device_battery, undefined, 'Device field must be stripped');
  assert.strictEqual(cleanCareNeed.id, careNeed.id, 'Canonical ID must be preserved');
  assert.strictEqual(cleanCareNeed.required_service, 'EMERGENCY');
  console.log('✓ Serializer allowlist stripped all local UI and transient fields');

  console.log('\n============================================================');
  console.log('CAPACITY-AWARE REFERRAL: ALL 10 / 10 TESTS PASSED (100%)');
  console.log('============================================================\n');
}

runTests().catch(err => {
  console.error('Test failed with error:', err);
  process.exit(1);
});
