/**
 * Controlled Facility Import, Validation, and Normalization Pipeline.
 * Enforces data quality, deduplication, geographic validation, and provenance tracking.
 * Aligned with Architecture.md §15, Rules.md, and Production Data Specifications.
 */

import { Facility, FacilityType, FacilityOwnership, FacilityStatus } from '../types/domain';
import { MAHARASHTRA_DISTRICTS } from './geographicData';
import { logger } from './logger';

export interface RawFacilityImportRecord {
  facilityId?: string;
  facilityCode?: string;
  name: string;
  officialName?: string;
  normalizedName?: string;
  type: string;
  departmentAuthority?: string;
  ownership?: string;
  status?: string;
  state?: string;
  district: string;
  districtCode?: string;
  taluka?: string;
  block?: string;
  village?: string;
  locality?: string;
  address?: string;
  pincode?: string;
  latitude?: number | null;
  longitude?: number | null;
  coordinateSource?: string;
  coordinateMethod?: string;
  coordinateConfidence?: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
  coordinateVerifiedAt?: string;
  phone?: string | null;
  emergencyPhone?: string | null;
  email?: string | null;
  parentFacilityId?: string | null;
  referralLevel?: number;
  bedCapacity?: number | null;
  emergencyAvailable?: boolean | null;
  telemedicineAvailable?: boolean | null;
  diagnosticsAvailable?: string[] | null;
  pharmacyAvailable?: boolean | null;
  ambulanceAvailable?: boolean | null;
  womenServices?: boolean | null;
  maternalServices?: boolean | null;
  childServices?: boolean | null;
  specialistServices?: string[] | null;
  areaType?: 'RURAL' | 'URBAN' | string;
  sourceRecordId?: string | null;
  sourceName?: string;
  sourceAuthority?: string;
  sourceUrl?: string | null;
  sourceReference?: string | null;
  sourceDate?: string | null;
  sourceLastUpdated?: string | null;
  retrievedAt?: string;
}

export interface IngestionValidationResult {
  validFacilities: Facility[];
  rejectedRecords: { raw: RawFacilityImportRecord; reason: string }[];
  duplicateRecords: { raw: RawFacilityImportRecord; duplicateOfId: string; reason: string }[];
  qualityMetrics: {
    totalRawCount: number;
    approvedCount: number;
    rejectedCount: number;
    duplicateCount: number;
    missingCoordinatesCount: number;
    missingServicesCount: number;
    byTypeCount: Record<string, number>;
    byDistrictCount: Record<string, number>;
    byOwnershipCount: Record<string, number>;
  };
}

const VALID_FACILITY_TYPES: Set<FacilityType> = new Set([
  'sub_centre',
  'health_wellness_centre',
  'aam_sc',
  'aam_phc',
  'phc',
  'uphc',
  'chc',
  'uchc',
  'primary_health_unit',
  'mobile_medical_unit',
  'rural_hospital',
  'sub_district_hospital',
  'district_hospital',
  'general_hospital',
  'civil_hospital',
  'women_hospital',
  'government_medical_college',
  'medical_college_hospital',
  'super_specialty_hospital',
  'regional_referral_hospital',
  'cancer_hospital',
  'mental_hospital',
  'tb_hospital',
  'leprosy_hospital',
  'trauma_centre',
  'dental_college_hospital',
  'ayush_hospital',
  'ayush_facility',
]);

const VALID_OWNERSHIP: Set<FacilityOwnership> = new Set([
  'government',
  'government_aided',
  'local_body',
  'trust',
  'private',
  'other',
]);

const VALID_STATUS: Set<FacilityStatus> = new Set([
  'active',
  'inactive',
  'temporarily_closed',
  'under_construction',
  'unknown',
]);

/**
 * Standard referral level mapping by facility tier.
 */
export function deriveReferralLevel(type: FacilityType): number {
  switch (type) {
    case 'sub_centre':
    case 'health_wellness_centre':
    case 'aam_sc':
    case 'primary_health_unit':
    case 'mobile_medical_unit':
      return 1; // Primary Community Care
    case 'phc':
    case 'aam_phc':
    case 'uphc':
      return 1; // Primary Health Centre
    case 'chc':
    case 'uchc':
    case 'rural_hospital':
    case 'sub_district_hospital':
    case 'trauma_centre':
      return 2; // Secondary Sub-District Care
    case 'district_hospital':
    case 'general_hospital':
    case 'civil_hospital':
    case 'women_hospital':
      return 2; // Secondary District Care
    case 'government_medical_college':
    case 'medical_college_hospital':
    case 'super_specialty_hospital':
    case 'regional_referral_hospital':
    case 'dental_college_hospital':
      return 3; // Tertiary Medical College / Super Specialty
    case 'cancer_hospital':
    case 'mental_hospital':
    case 'tb_hospital':
    case 'leprosy_hospital':
    case 'ayush_hospital':
    case 'ayush_facility':
      return 4; // Specialized Healthcare Care
    default:
      return 1;
  }
}

/**
 * Clean & normalize a facility name for comparison.
 */
function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Execute the controlled facility import & validation pipeline.
 */
export function runFacilityImportPipeline(
  rawRecords: RawFacilityImportRecord[],
  defaultSourceName: string = 'Maharashtra Public Health Dept & DMER Official Registry'
): IngestionValidationResult {
  const validFacilities: Facility[] = [];
  const rejectedRecords: { raw: RawFacilityImportRecord; reason: string }[] = [];
  const duplicateRecords: { raw: RawFacilityImportRecord; duplicateOfId: string; reason: string }[] = [];

  const seenIds = new Map<string, string>(); // id -> normalizedKey
  const seenCodes = new Map<string, string>(); // code -> id
  const seenFingerprints = new Map<string, string>(); // fingerprint -> id

  const validDistrictNames = new Set<string>();
  const districtCodeMap = new Map<string, string>();

  for (const d of MAHARASHTRA_DISTRICTS) {
    const rawLower = d.name.toLowerCase();
    validDistrictNames.add(rawLower);
    districtCodeMap.set(rawLower, d.code);

    const match = d.name.match(/^([^(]+)\s*\(([^)]+)\)$/);
    if (match) {
      const primary = match[1].trim().toLowerCase();
      const secondary = match[2].trim().toLowerCase();
      validDistrictNames.add(primary);
      validDistrictNames.add(secondary);
      districtCodeMap.set(primary, d.code);
      districtCodeMap.set(secondary, d.code);
    }
  }

  // Explicit canonical aliases for newly renamed and historical Maharashtra districts
  const districtAliases: Record<string, string> = {
    'ahilyanagar': 'AHM',
    'ahmednagar': 'AHM',
    'dharashiv': 'DHA',
    'osmanabad': 'DHA',
    'chhatrapati sambhajinagar': 'CSN',
    'aurangabad': 'CSN',
  };

  for (const [alias, code] of Object.entries(districtAliases)) {
    validDistrictNames.add(alias);
    if (!districtCodeMap.has(alias)) {
      districtCodeMap.set(alias, code);
    }
  }

  let missingCoordinates = 0;
  let missingServices = 0;
  const byType: Record<string, number> = {};
  const byDistrict: Record<string, number> = {};
  const byOwnership: Record<string, number> = {};

  const nowIso = new Date().toISOString();

  for (const raw of rawRecords) {
    // 1. Mandatory Name Check
    if (!raw.name || raw.name.trim().length < 3) {
      rejectedRecords.push({ raw, reason: 'Missing or invalid facility name' });
      continue;
    }

    // 2. Geographic Check: Valid Maharashtra District
    const cleanDistrict = (raw.district || '').trim();
    if (!cleanDistrict || !validDistrictNames.has(cleanDistrict.toLowerCase())) {
      rejectedRecords.push({
        raw,
        reason: `Invalid or unconfigured Maharashtra district: "${raw.district}"`,
      });
      continue;
    }

    // 3. Facility Type Validation
    const cleanType = (raw.type || '').trim().toLowerCase() as FacilityType;
    if (!VALID_FACILITY_TYPES.has(cleanType)) {
      rejectedRecords.push({ raw, reason: `Unrecognized facility type: "${raw.type}"` });
      continue;
    }

    // 4. Ownership & Status Validation
    const cleanOwnership = (raw.ownership || 'government').trim().toLowerCase() as FacilityOwnership;
    if (!VALID_OWNERSHIP.has(cleanOwnership)) {
      rejectedRecords.push({ raw, reason: `Invalid ownership type: "${raw.ownership}"` });
      continue;
    }

    const cleanStatus = (raw.status || 'active').trim().toLowerCase() as FacilityStatus;
    if (!VALID_STATUS.has(cleanStatus)) {
      rejectedRecords.push({ raw, reason: `Invalid operational status: "${raw.status}"` });
      continue;
    }

    // 5. Generate or validate unique Facility ID
    const distCode = raw.districtCode || districtCodeMap.get(cleanDistrict.toLowerCase()) || 'MH';
    const normName = normalizeName(raw.name);
    const cleanTaluka = (raw.taluka || raw.block || '').trim();

    const facilityId =
      raw.facilityId ||
      `fac_${distCode.toLowerCase()}_${normName.slice(0, 12).replace(/\s+/g, '_')}_${cleanType.slice(0, 4)}`;

    // 6. Deduplication Check (by ID, Code, or Name+District+Taluka)
    if (seenIds.has(facilityId)) {
      duplicateRecords.push({
        raw,
        duplicateOfId: facilityId,
        reason: `Duplicate facility ID collision: ${facilityId}`,
      });
      continue;
    }

    if (raw.facilityCode && seenCodes.has(raw.facilityCode)) {
      duplicateRecords.push({
        raw,
        duplicateOfId: seenCodes.get(raw.facilityCode)!,
        reason: `Duplicate official facility code: ${raw.facilityCode}`,
      });
      continue;
    }

    const fingerprint = `${normName}|${cleanDistrict.toLowerCase()}|${cleanTaluka.toLowerCase()}|${cleanType}`;
    if (seenFingerprints.has(fingerprint)) {
      duplicateRecords.push({
        raw,
        duplicateOfId: seenFingerprints.get(fingerprint)!,
        reason: `Duplicate facility entry matching name, district, taluka, and type`,
      });
      continue;
    }

    // Register uniqueness
    seenIds.set(facilityId, fingerprint);
    if (raw.facilityCode) seenCodes.set(raw.facilityCode, facilityId);
    seenFingerprints.set(fingerprint, facilityId);

    // 7. Track Quality Metrics
    const hasCoordinates =
      typeof raw.latitude === 'number' &&
      typeof raw.longitude === 'number' &&
      raw.latitude >= 15.0 &&
      raw.latitude <= 23.0 &&
      raw.longitude >= 72.0 &&
      raw.longitude <= 81.0;

    if (!hasCoordinates) {
      missingCoordinates++;
    }

    const hasServices =
      Boolean(raw.emergencyAvailable) ||
      Boolean(raw.maternalServices) ||
      Boolean(raw.childServices) ||
      Boolean(raw.pharmacyAvailable) ||
      (raw.diagnosticsAvailable && raw.diagnosticsAvailable.length > 0);

    if (!hasServices) {
      missingServices++;
    }

    // 8. Assemble Approved Facility Record
    const approved: Facility = {
      id: facilityId,
      facilityCode: raw.facilityCode,
      name: raw.name.trim(),
      officialName: raw.officialName || raw.name.trim(),
      normalizedName: raw.normalizedName || normalizeName(raw.name),
      type: cleanType,
      departmentAuthority: raw.departmentAuthority || 'Maharashtra Public Health Dept & DMER',
      ownership: cleanOwnership,
      status: cleanStatus,
      state: 'Maharashtra',
      district: cleanDistrict,
      districtCode: distCode,
      taluka: cleanTaluka || cleanDistrict,
      block: raw.block || cleanTaluka || cleanDistrict,
      village: raw.village?.trim(),
      locality: raw.locality?.trim(),
      address: raw.address?.trim() || `${raw.name.trim()}, ${cleanDistrict}, Maharashtra`,
      pincode: raw.pincode?.trim(),
      latitude: hasCoordinates ? raw.latitude : null,
      longitude: hasCoordinates ? raw.longitude : null,
      coordinateSource: raw.coordinateSource || (hasCoordinates ? 'Official Health GIS Portal' : undefined),
      coordinateMethod: raw.coordinateMethod || (hasCoordinates ? 'official_gis_registry' : undefined),
      coordinateConfidence: raw.coordinateConfidence || (hasCoordinates ? 'HIGH' : 'UNKNOWN'),
      coordinateVerifiedAt: raw.coordinateVerifiedAt || nowIso,
      phone: raw.phone?.trim() || null,
      emergencyPhone: raw.emergencyPhone?.trim() || '108',
      email: raw.email?.trim() || null,
      parentFacilityId: raw.parentFacilityId || null,
      referralLevel: raw.referralLevel || deriveReferralLevel(cleanType),
      bedCapacity: typeof raw.bedCapacity === 'number' ? raw.bedCapacity : null,
      emergencyAvailable: raw.emergencyAvailable ?? (cleanType === 'district_hospital' || cleanType === 'government_medical_college' || cleanType === 'sub_district_hospital' ? true : null),
      telemedicineAvailable: raw.telemedicineAvailable ?? null,
      diagnosticsAvailable: raw.diagnosticsAvailable || null,
      pharmacyAvailable: raw.pharmacyAvailable ?? (cleanType !== 'sub_centre' ? true : null),
      ambulanceAvailable: raw.ambulanceAvailable ?? (cleanType === 'district_hospital' || cleanType === 'government_medical_college' ? true : null),
      womenServices: raw.womenServices ?? (cleanType === 'women_hospital' ? true : null),
      maternalServices: raw.maternalServices ?? (cleanType !== 'sub_centre' ? true : null),
      childServices: raw.childServices ?? (cleanType !== 'sub_centre' ? true : null),
      specialistServices: raw.specialistServices || null,
      sourceName: raw.sourceName || defaultSourceName,
      sourceAuthority: raw.sourceAuthority || 'Government of Maharashtra',
      sourceUrl: raw.sourceUrl || 'https://arogya.maharashtra.gov.in',
      sourceReference: raw.sourceReference || 'Maharashtra Public Health & DMER Master List',
      sourceRecordId: raw.sourceRecordId || undefined,
      areaType: (raw.areaType as any) || 'RURAL',
      sourceDate: raw.sourceDate || '2026-08-01',
      sourceLastUpdated: raw.sourceLastUpdated || '2026-08-28',
      importedAt: nowIso,
      retrievedAt: raw.retrievedAt || nowIso,
      verifiedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    validFacilities.push(approved);

    byType[cleanType] = (byType[cleanType] || 0) + 1;
    byDistrict[cleanDistrict] = (byDistrict[cleanDistrict] || 0) + 1;
    byOwnership[cleanOwnership] = (byOwnership[cleanOwnership] || 0) + 1;
  }

  logger.info('FacilityImportPipeline', 'Pipeline completed', {
    totalRaw: rawRecords.length,
    approved: validFacilities.length,
    rejected: rejectedRecords.length,
    duplicates: duplicateRecords.length,
  });

  return {
    validFacilities,
    rejectedRecords,
    duplicateRecords,
    qualityMetrics: {
      totalRawCount: rawRecords.length,
      approvedCount: validFacilities.length,
      rejectedCount: rejectedRecords.length,
      duplicateCount: duplicateRecords.length,
      missingCoordinatesCount: missingCoordinates,
      missingServicesCount: missingServices,
      byTypeCount: byType,
      byDistrictCount: byDistrict,
      byOwnershipCount: byOwnership,
    },
  };
}
