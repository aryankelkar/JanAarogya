/**
 * Canonical Health Facility Identity and Legacy Alias Resolution.
 *
 * Enforces a single canonical identity per physical healthcare facility.
 * Legacy and alternate authority identifiers are safely normalized to the
 * canonical ID without creating duplicate facility records.
 *
 * Aligned with Architecture.md §7 and Multi-Device Forensic Invariants.
 */

export const FACILITY_LEGACY_ALIASES: Record<string, string> = {
  // Alibag Government Medical College & District Civil Hospital
  'fac_rgd_gmc_alibag': 'fac_alibag_dh',
};

/**
 * Resolve any facility identifier (legacy code, source record ID, or alias)
 * to its authoritative canonical facility ID.
 */
export function resolveFacilityId(facilityId: string | null | undefined): string {
  if (!facilityId) return '';
  const trimmed = facilityId.trim();
  return FACILITY_LEGACY_ALIASES[trimmed] || trimmed;
}
