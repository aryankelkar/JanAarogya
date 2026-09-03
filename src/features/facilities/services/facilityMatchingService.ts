/**
 * Deterministic, Explainable Facility Matching Engine.
 *
 * Implements strict multi-tier clinical suitability ranking:
 * 1. Required emergency capability
 * 2. Required service match
 * 3. Required specialty match
 * 4. Required resources match (Oxygen, Ventilator, Dialysis)
 * 5. Required bed type match
 * 6. Facility receiving status (ACCEPTING > LIMITED > UNKNOWN > NOT_ACCEPTING)
 * 7. Operational capacity freshness / confidence (FRESH > AGING > STALE > UNKNOWN)
 * 8. Distance / Accessibility (Straight-line km where coordinates exist)
 *
 * Enforces "Unknown != Available", zero fake coordinates, zero unreviewable LLM black boxes,
 * and transparent human-readable explanations.
 * Aligned with Architecture.md §15, PRD.md §10, and Rules.md §3.
 */

import {
  Facility,
  FacilityCapability,
  FacilityCapacity,
  CareNeed,
  FacilityMatchCandidate,
  ReceivingStatus,
  CapacityStatus,
} from '../../../types/domain';
import {
  classifyFreshness,
  formatFreshnessLabel,
  getFreshnessWarning,
} from './capacityFreshness';

/**
 * Calculate straight-line geographic distance using the Haversine formula.
 * Returns null if either point lacks valid coordinates.
 */
export function calculateHaversineDistanceKm(
  lat1?: number | null,
  lon1?: number | null,
  lat2?: number | null,
  lon2?: number | null
): number | null {
  if (
    lat1 === null ||
    lat1 === undefined ||
    lon1 === null ||
    lon1 === undefined ||
    lat2 === null ||
    lat2 === undefined ||
    lon2 === null ||
    lon2 === undefined
  ) {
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
  const distance = R * c;
  return Math.round(distance * 10) / 10; // Round to 1 decimal place
}

export interface MatchOptions {
  originCoords?: { latitude: number; longitude: number } | null;
  maxDistanceKm?: number;
  excludeFacilityIds?: string[];
}

export const facilityMatchingService = {
  /**
   * Match and rank candidate facilities against a structured Care Need.
   */
  matchFacilities(
    careNeed: CareNeed,
    facilities: Facility[],
    capabilities: FacilityCapability[],
    capacities: FacilityCapacity[],
    options: MatchOptions = {}
  ): FacilityMatchCandidate[] {
    // Group capabilities and capacities by facilityId for O(1) lookup
    const capMap = new Map<string, FacilityCapability[]>();
    for (const cap of capabilities) {
      const list = capMap.get(cap.facilityId) || [];
      list.push(cap);
      capMap.set(cap.facilityId, list);
    }

    const capacityMap = new Map<string, FacilityCapacity[]>();
    for (const c of capacities) {
      const list = capacityMap.get(c.facilityId) || [];
      list.push(c);
      capacityMap.set(c.facilityId, list);
    }

    const candidates: FacilityMatchCandidate[] = [];

    for (const fac of facilities) {
      if (options.excludeFacilityIds?.includes(fac.id)) continue;

      const facCaps = capMap.get(fac.id) || [];
      const facCapacities = capacityMap.get(fac.id) || [];

      // 1. Evaluate Capability Matches
      const hasCap = (type: string, code: string): boolean => {
        return facCaps.some(
          c => c.capabilityType === type && c.capabilityCode === code && c.available
        );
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
      let relevantCapacity: FacilityCapacity | undefined;
      if (careNeed.requiredBedType !== 'NONE') {
        bedMatch = hasCap('BED_TYPE', careNeed.requiredBedType);
        relevantCapacity = facCapacities.find(c => c.capacityType === careNeed.requiredBedType);
      }

      // Fallback capacity if specific bed type is not requested
      if (!relevantCapacity && facCapacities.length > 0) {
        relevantCapacity = facCapacities[0];
      }

      // 2. Evaluate Capacity & Freshness
      const capacityStatus: CapacityStatus = relevantCapacity?.status || 'UNKNOWN';
      const reportedAvailable = relevantCapacity?.reportedAvailable;
      const receivingStatus: ReceivingStatus = relevantCapacity?.receivingStatus || 'UNKNOWN';
      const freshness = classifyFreshness(relevantCapacity?.reportedAt);
      const freshnessLabel = formatFreshnessLabel(relevantCapacity?.reportedAt);

      // 3. Evaluate Distance
      const distanceKm = calculateHaversineDistanceKm(
        options.originCoords?.latitude,
        options.originCoords?.longitude,
        fac.latitude,
        fac.longitude
      );

      // Distance threshold filter if specified
      if (options.maxDistanceKm && distanceKm !== null && distanceKm > options.maxDistanceKm) {
        continue;
      }

      // 4. Construct Explainable Positive Reasons
      const positiveReasons: string[] = [];
      if (emergencyMatch && emergencyRequired) {
        positiveReasons.push('Emergency service available');
      }
      if (serviceMatch) {
        positiveReasons.push(`${careNeed.requiredService.replace('_', ' ')} available`);
      }
      if (specialtyMatch) {
        const specName = careNeed.requiredSpecialty.charAt(0).toUpperCase() + careNeed.requiredSpecialty.slice(1).toLowerCase();
        positiveReasons.push(`${specName} specialist available`);
      }
      if (careNeed.oxygenRequired && hasCap('RESOURCE', 'OXYGEN')) {
        positiveReasons.push('Medical oxygen supply available');
      }
      if (careNeed.ventilatorRequired && hasCap('RESOURCE', 'VENTILATOR')) {
        positiveReasons.push('Ventilator support available');
      }
      if (careNeed.dialysisRequired && hasCap('RESOURCE', 'DIALYSIS')) {
        positiveReasons.push('Dialysis unit available');
      }
      if (bedMatch && careNeed.requiredBedType !== 'NONE') {
        if (reportedAvailable !== undefined && reportedAvailable > 0) {
          positiveReasons.push(`${reportedAvailable} ${careNeed.requiredBedType.toLowerCase().replace('_', ' ')}s reported available`);
        } else {
          positiveReasons.push(`${careNeed.requiredBedType.replace('_', ' ')} capability exists`);
        }
      }
      if (freshness === 'FRESH') {
        positiveReasons.push(`Capacity updated recently (${freshnessLabel.toLowerCase()})`);
      }
      if (distanceKm !== null) {
        positiveReasons.push(`${distanceKm} km away`);
      }

      // 5. Construct Transparent Warnings
      const warnings: string[] = [];
      if (receivingStatus === 'NOT_ACCEPTING') {
        warnings.push('Facility is currently not accepting incoming referrals');
      } else if (receivingStatus === 'LIMITED') {
        warnings.push('Facility reports limited intake capacity');
      }

      const freshWarn = getFreshnessWarning(freshness);
      if (freshWarn) warnings.push(freshWarn);

      if (distanceKm === null) {
        warnings.push('Distance unavailable (facility coordinates unverified)');
      }

      if (capacityStatus === 'FULL') {
        warnings.push('Facility currently reports zero available beds');
      }

      // 6. Determine Clinical Suitability Tier
      let suitability: FacilityMatchCandidate['suitability'] = 'UNSUITABLE';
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
        capabilityMatches: {
          serviceMatch,
          specialtyMatch,
          resourcesMatch,
          bedMatch,
          emergencyMatch,
        },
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

    // 7. Deterministic Sorting: Clinical Suitability > Freshness > Receiving Status > Distance
    candidates.sort((a, b) => {
      // Primary: Suitability Tier
      const suitWeight = { EXACT_MATCH: 4, SUITABLE: 3, PARTIAL: 2, UNSUITABLE: 1 };
      if (suitWeight[b.suitability] !== suitWeight[a.suitability]) {
        return suitWeight[b.suitability] - suitWeight[a.suitability];
      }

      // Secondary: Receiving Status
      const recWeight = { ACCEPTING: 4, LIMITED: 3, UNKNOWN: 2, NOT_ACCEPTING: 1 };
      if (recWeight[b.receivingStatus] !== recWeight[a.receivingStatus]) {
        return recWeight[b.receivingStatus] - recWeight[a.receivingStatus];
      }

      // Tertiary: Capacity Freshness
      const freshWeight = { FRESH: 4, AGING: 3, STALE: 2, UNKNOWN: 1 };
      if (freshWeight[b.freshness] !== freshWeight[a.freshness]) {
        return freshWeight[b.freshness] - freshWeight[a.freshness];
      }

      // Quaternary: Reported Available Beds
      const aAvail = a.reportedAvailable || 0;
      const bAvail = b.reportedAvailable || 0;
      if (bAvail !== aAvail) {
        return bAvail - aAvail;
      }

      // Quinary: Distance (Closer ranks higher)
      if (typeof a.distanceKm === 'number' && typeof b.distanceKm === 'number') {
        return a.distanceKm - b.distanceKm;
      }
      if (typeof a.distanceKm === 'number') return -1;
      if (typeof b.distanceKm === 'number') return 1;

      // Stable name sort fallback
      return a.facility.name.localeCompare(b.facility.name);
    });

    // 8. Assign Ranks and Recommendation Flag
    return candidates.map((cand, index) => ({
      ...cand,
      rank: index + 1,
      recommended: index === 0 && cand.suitability !== 'UNSUITABLE',
    }));
  },
};
