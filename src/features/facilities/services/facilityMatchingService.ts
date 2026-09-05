/**
 * Deterministic, Explainable Facility Matching Engine.
 *
 * Implements strict multi-tier clinical suitability ranking:
 * 1. Required emergency capability
 * 2. Required service match (with normalized service/specialty taxonomy)
 * 3. Required specialty match
 * 4. Required resources match (Oxygen, Ventilator, Dialysis)
 * 5. Required bed type match
 * 6. Facility receiving status (ACCEPTING > LIMITED > UNKNOWN > NOT_ACCEPTING)
 * 7. Operational capacity freshness / confidence (FRESH > AGING > STALE > UNKNOWN)
 * 8. Distance / Accessibility (Straight-line km where coordinates exist)
 *
 * Enforces:
 *   - "Unknown != Available", "Stale != Unsuitable"
 *   - Zero fake "0 km" coordinates (Nearby < 500m / Nearby < 1km)
 *   - Role-aware available actions attached to each candidate
 *   - Transparent human-readable explanations
 *
 * Aligned with Architecture.md §15, PRD.md §10, and Architectural Refinements #6, #7, #13, #14, #17, #18.
 */

import {
  Facility,
  FacilityCapability,
  FacilityCapacity,
  CareNeed,
  FacilityMatchCandidate,
  ReceivingStatus,
  CapacityStatus,
  LocationConfidence,
  UserRole,
} from '../../../types/domain';
import {
  classifyFreshness,
  formatFreshnessLabel,
  getFreshnessWarning,
} from './capacityFreshness';
import { locationService } from '../../../services/locationService';
import { facilityActionService } from './facilityActionService';

export interface MatchOptions {
  originCoords?: { latitude: number; longitude: number } | null;
  originConfidence?: LocationConfidence;
  userRole?: UserRole;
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
    const userRole = options.userRole || 'patient';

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
      if (fac.status !== 'active') continue; // Exclude inactive or temporarily closed facilities

      const facCaps = capMap.get(fac.id) || [];
      const facCapacities = capacityMap.get(fac.id) || [];

      // Helper to check capability presence across aliases
      const hasCap = (type: string, code: string): boolean => {
        return facCaps.some(
          (c) => c.capabilityType === type && c.capabilityCode.toUpperCase() === code.toUpperCase() && c.available
        );
      };

      // 1. Evaluate Capability Matches with Normalized Taxonomy
      const emergencyRequired = careNeed.emergencyRequired || careNeed.urgency === 'emergency';
      const emergencyMatch = !emergencyRequired || hasCap('SERVICE', 'EMERGENCY') || Boolean(fac.emergencyAvailable);

      const serviceMatch =
        hasCap('SERVICE', careNeed.requiredService) ||
        (careNeed.requiredService === 'MEDICINE' &&
          (hasCap('SERVICE', 'MEDICINE') ||
            hasCap('SERVICE', 'GENERAL_INPATIENT') ||
            hasCap('SPECIALTY', 'GENERAL_MEDICINE') ||
            hasCap('SPECIALTY', 'MEDICINE')));

      const specialtyMatch =
        hasCap('SPECIALTY', careNeed.requiredSpecialty) ||
        (careNeed.requiredSpecialty === 'GENERAL_MEDICINE' &&
          (hasCap('SPECIALTY', 'GENERAL_MEDICINE') || hasCap('SPECIALTY', 'MEDICINE'))) ||
        (careNeed.requiredSpecialty === 'OBSTETRICS_GYNECOLOGY' &&
          (hasCap('SPECIALTY', 'OBSTETRICS_GYNECOLOGY') || hasCap('SPECIALTY', 'GYNECOLOGY') || Boolean(fac.maternalServices)));

      let resourcesMatch = true;
      if (careNeed.oxygenRequired && !hasCap('RESOURCE', 'OXYGEN')) resourcesMatch = false;
      if (careNeed.ventilatorRequired && !hasCap('RESOURCE', 'VENTILATOR')) resourcesMatch = false;
      if (careNeed.dialysisRequired && !hasCap('RESOURCE', 'DIALYSIS')) resourcesMatch = false;

      let bedMatch = true;
      let relevantCapacity: FacilityCapacity | undefined;
      if (careNeed.requiredBedType !== 'NONE') {
        bedMatch = hasCap('BED_TYPE', careNeed.requiredBedType);
        relevantCapacity = facCapacities.find((c) => c.capacityType === careNeed.requiredBedType);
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

      // 3. Evaluate Distance via locationService
      const distanceKm = locationService.calculateDistance(
        options.originCoords,
        { latitude: fac.latitude, longitude: fac.longitude }
      );
      const distanceFormatted = locationService.formatDistance(distanceKm, options.originConfidence);

      // Distance threshold filter if specified
      if (options.maxDistanceKm && distanceKm !== null && distanceKm > options.maxDistanceKm) {
        continue;
      }

      // 4. Construct Explainable Positive Reasons (§5)
      const positiveReasons: string[] = [];
      if (specialtyMatch || serviceMatch) {
        positiveReasons.push(careNeed.requiredSpecialty === 'GENERAL_MEDICINE' ? 'General Medicine' : careNeed.requiredSpecialty.replace(/_/g, ' '));
      }
      if (bedMatch && careNeed.requiredBedType !== 'NONE') {
        const bedName = careNeed.requiredBedType === 'GENERAL_BED' ? 'General Ward Bed' : careNeed.requiredBedType.replace(/_/g, ' ');
        positiveReasons.push(bedName);
      }
      if (emergencyMatch && emergencyRequired) {
        positiveReasons.push('24/7 Emergency Care');
      }
      if (careNeed.oxygenRequired && hasCap('RESOURCE', 'OXYGEN')) {
        positiveReasons.push('Medical Oxygen Supply');
      }
      if (careNeed.ventilatorRequired && hasCap('RESOURCE', 'VENTILATOR')) {
        positiveReasons.push('ICU Ventilator Support');
      }
      if (careNeed.dialysisRequired && hasCap('RESOURCE', 'DIALYSIS')) {
        positiveReasons.push('Dialysis Unit');
      }
      if (distanceKm !== null) {
        positiveReasons.push(distanceFormatted);
      }
      if (reportedAvailable !== undefined && reportedAvailable !== null && reportedAvailable > 0) {
        positiveReasons.push(`${reportedAvailable} beds reported available`);
      }

      // 5. Construct Transparent, Non-Penalizing Missing Capability Explanations (§6)
      const warnings: string[] = [];
      if (receivingStatus === 'NOT_ACCEPTING') {
        warnings.push('Facility is temporarily not accepting incoming referrals');
      } else if (receivingStatus === 'LIMITED') {
        warnings.push('Facility reports limited intake capacity');
      }

      const freshWarn = getFreshnessWarning(freshness);
      if (freshWarn) {
        warnings.push(freshWarn);
      }

      if (options.originConfidence === 'LOW') {
        warnings.push('Distance is approximate');
      } else if (distanceKm === null) {
        warnings.push('Distance unavailable (facility coordinates unverified)');
      }

      if (capacityStatus === 'FULL') {
        warnings.push('Facility currently reports zero open beds');
      }

      // Explain only the specific missing clinical requirement that matters (without calling facility defective)
      if (bedMatch === false && careNeed.requiredBedType !== 'NONE') {
        const bedLabel = careNeed.requiredBedType === 'GENERAL_BED' ? 'General ward bed' : careNeed.requiredBedType.replace(/_/g, ' ').toLowerCase();
        warnings.push(`${bedLabel} care is not available at this facility`);
      }
      if (!specialtyMatch && !serviceMatch) {
        const servLabel = careNeed.requiredSpecialty ? careNeed.requiredSpecialty.replace(/_/g, ' ').toLowerCase() : 'required service';
        warnings.push(`${servLabel} is not registered at this facility`);
      }
      if (emergencyRequired && !emergencyMatch) {
        warnings.push('24/7 emergency care is not available at this facility');
      }

      // 6. Determine Clinical Suitability Tier (§4)
      // CARE NEED -> REQUIRED CAPABILITIES -> ALL ESSENTIAL SATISFIED -> RECOMMENDED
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
        distanceFormatted,
        distanceConfidence: options.originConfidence,
        positiveReasons,
        warnings,
        recommended: false,
        availableActions: facilityActionService.getAvailableActions(userRole, false),
      });
    }

    // 7. Deterministic Sorting:
    // 1. Clinical suitability tier (EXACT_MATCH > SUITABLE > PARTIAL > UNSUITABLE)
    // 2. Receiving Status (ACCEPTING > LIMITED > UNKNOWN > NOT_ACCEPTING)
    // 3. Capacity Freshness (FRESH > AGING > STALE > UNKNOWN)
    // 4. Reported Available Beds
    // 5. Distance (Closer ranks higher)
    // 6. Facility name (Stable tie-breaker)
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

    // 8. Assign Ranks and Recommendation Flag (§4: All facilities satisfying essential clinical requirements are recommended)
    return candidates.map((cand, index) => {
      const isRecommended =
        (cand.suitability === 'EXACT_MATCH' || cand.suitability === 'SUITABLE') &&
        cand.receivingStatus !== 'NOT_ACCEPTING';
      return {
        ...cand,
        rank: index + 1,
        recommended: isRecommended,
        availableActions: facilityActionService.getAvailableActions(userRole, isRecommended),
      };
    });
  },
};
