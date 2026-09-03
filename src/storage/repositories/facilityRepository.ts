/**
 * Repository for Master Healthcare Facility Network.
 * Provides local-first querying, indexing, multi-tier discovery, and referral routing.
 * Aligned with Architecture.md §4, §15, PRD.md, and Maharashtra-Wide Coverage Specs.
 */

import { getDatabase } from '../database';
import { Facility, FacilityType, FacilityOwnership, FacilityStatus } from '../../types/domain';
import { MAHARASHTRA_VERIFIED_FACILITY_DATA } from '../../core/maharashtraFacilityData';
import { runFacilityImportPipeline } from '../../core/facilityImportPipeline';
import { logger } from '../../core/logger';

export interface FacilitySearchOptions {
  query?: string;
  district?: string;
  taluka?: string;
  type?: FacilityType | FacilityType[];
  ownership?: FacilityOwnership | 'all';
  status?: FacilityStatus | 'all';
  service?: 'emergency' | 'maternal' | 'child' | 'telemedicine' | 'pharmacy' | 'ambulance';
  limit?: number;
  offset?: number;
}

export interface FacilityProximityResult extends Facility {
  distanceKm?: number;
}

interface FacilityRow {
  id: string;
  facility_code: string | null;
  name: string;
  type: FacilityType;
  ownership: FacilityOwnership;
  status: FacilityStatus;
  state: string;
  district: string;
  district_code: string | null;
  taluka: string | null;
  block: string;
  village: string | null;
  locality: string | null;
  address: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  email: string | null;
  parent_facility_id: string | null;
  referral_level: number | null;
  bed_capacity: number | null;
  emergency_available: number | null;
  telemedicine_available: number | null;
  diagnostics_available: string | null;
  pharmacy_available: number | null;
  ambulance_available: number | null;
  women_services: number | null;
  maternal_services: number | null;
  child_services: number | null;
  specialist_services: string | null;
  source_name: string | null;
  source_url: string | null;
  source_reference: string | null;
  source_last_updated: string | null;
  imported_at: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapRowToFacility(row: FacilityRow): Facility {
  return {
    id: row.id,
    facilityCode: row.facility_code ?? undefined,
    name: row.name,
    type: row.type,
    ownership: row.ownership || 'government',
    status: row.status || 'active',
    state: row.state || 'Maharashtra',
    district: row.district,
    districtCode: row.district_code ?? undefined,
    taluka: row.taluka || row.block,
    block: row.block,
    village: row.village ?? undefined,
    locality: row.locality ?? undefined,
    address: row.address ?? `${row.name}, ${row.district}`,
    pincode: row.pincode ?? undefined,
    latitude: typeof row.latitude === 'number' ? row.latitude : null,
    longitude: typeof row.longitude === 'number' ? row.longitude : null,
    phone: row.phone ?? null,
    email: row.email ?? null,
    parentFacilityId: row.parent_facility_id ?? null,
    referralLevel: row.referral_level ?? 1,
    bedCapacity: typeof row.bed_capacity === 'number' ? row.bed_capacity : null,
    emergencyAvailable: row.emergency_available === 1 ? true : row.emergency_available === 0 ? false : null,
    telemedicineAvailable: row.telemedicine_available === 1 ? true : row.telemedicine_available === 0 ? false : null,
    diagnosticsAvailable: row.diagnostics_available ? JSON.parse(row.diagnostics_available) : null,
    pharmacyAvailable: row.pharmacy_available === 1 ? true : row.pharmacy_available === 0 ? false : null,
    ambulanceAvailable: row.ambulance_available === 1 ? true : row.ambulance_available === 0 ? false : null,
    womenServices: row.women_services === 1 ? true : row.women_services === 0 ? false : null,
    maternalServices: row.maternal_services === 1 ? true : row.maternal_services === 0 ? false : null,
    childServices: row.child_services === 1 ? true : row.child_services === 0 ? false : null,
    specialistServices: row.specialist_services ? JSON.parse(row.specialist_services) : null,
    sourceName: row.source_name ?? 'Maharashtra Public Health & DMER',
    sourceUrl: row.source_url ?? undefined,
    sourceReference: row.source_reference ?? undefined,
    sourceLastUpdated: row.source_last_updated ?? undefined,
    importedAt: row.imported_at ?? row.created_at,
    verifiedAt: row.verified_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Calculate Great-Circle distance in km via Haversine formula.
 */
function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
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

export const facilityRepository = {
  /**
   * Retrieve all registered healthcare facilities.
   */
  async getAll(): Promise<Facility[]> {
    const db = await getDatabase();
    let rows = await db.getAllAsync<FacilityRow>(
      'SELECT * FROM facilities ORDER BY district ASC, type ASC, name ASC;'
    );

    // If local table is empty or contains old baseline test data (< 105), auto-seed with verified master dataset
    if (!rows || rows.length < 105) {
      await facilityRepository.seedDefaultFacilities();
      rows = await db.getAllAsync<FacilityRow>(
        'SELECT * FROM facilities ORDER BY district ASC, type ASC, name ASC;'
      );
    }

    return rows.map(mapRowToFacility);
  },

  /**
   * Search and filter facilities using indexed SQL queries.
   */
  async searchFacilities(options: FacilitySearchOptions = {}): Promise<Facility[]> {
    const db = await getDatabase();
    
    // Auto-seed if local database has incomplete facility count
    const countCheck = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM facilities;');
    if (!countCheck || countCheck.count < 105) {
      await facilityRepository.seedDefaultFacilities();
    }

    const clauses: string[] = [];
    const params: any[] = [];

    if (options.district && options.district !== 'All') {
      clauses.push('LOWER(district) = LOWER(?)');
      params.push(options.district.trim());
    }

    if (options.taluka && options.taluka !== 'All') {
      clauses.push('(LOWER(taluka) = LOWER(?) OR LOWER(block) = LOWER(?))');
      params.push(options.taluka.trim(), options.taluka.trim());
    }

    if (options.ownership && options.ownership !== 'all') {
      clauses.push('ownership = ?');
      params.push(options.ownership);
    }

    if (options.status && options.status !== 'all') {
      clauses.push('status = ?');
      params.push(options.status);
    }

    if (options.type) {
      if (Array.isArray(options.type)) {
        const placeholders = options.type.map(() => '?').join(',');
        clauses.push(`type IN (${placeholders})`);
        params.push(...options.type);
      } else {
        clauses.push('type = ?');
        params.push(options.type);
      }
    }

    if (options.service) {
      switch (options.service) {
        case 'emergency':
          clauses.push('emergency_available = 1');
          break;
        case 'maternal':
          clauses.push('maternal_services = 1');
          break;
        case 'child':
          clauses.push('child_services = 1');
          break;
        case 'telemedicine':
          clauses.push('telemedicine_available = 1');
          break;
        case 'pharmacy':
          clauses.push('pharmacy_available = 1');
          break;
        case 'ambulance':
          clauses.push('ambulance_available = 1');
          break;
      }
    }

    if (options.query && options.query.trim()) {
      const q = `%${options.query.trim().toLowerCase()}%`;
      clauses.push('(LOWER(name) LIKE ? OR LOWER(district) LIKE ? OR LOWER(taluka) LIKE ? OR LOWER(facility_code) LIKE ?)');
      params.push(q, q, q, q);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = options.limit ? `LIMIT ${options.limit}` : 'LIMIT 100';
    const offsetSql = options.offset ? `OFFSET ${options.offset}` : '';

    const querySql = `SELECT * FROM facilities ${whereSql} ORDER BY district ASC, type ASC, name ASC ${limitSql} ${offsetSql};`;

    let rows = await db.getAllAsync<FacilityRow>(querySql, ...params);

    if ((!rows || rows.length === 0) && clauses.length === 0) {
      await facilityRepository.seedDefaultFacilities();
      rows = await db.getAllAsync<FacilityRow>(querySql, ...params);
    }

    return rows.map(mapRowToFacility);
  },

  /**
   * Retrieve a specific facility by its unique identifier.
   */
  async getById(id: string): Promise<Facility | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<FacilityRow>(
      'SELECT * FROM facilities WHERE id = ?;',
      id
    );
    if (row) return mapRowToFacility(row);
    return null;
  },

  /**
   * Retrieve all facilities in a district.
   */
  async getByDistrict(district: string): Promise<Facility[]> {
    return facilityRepository.searchFacilities({ district, status: 'all' });
  },

  /**
   * Retrieve nearby facilities sorted by geographic distance if coordinates are present.
   */
  async getNearbyFacilities(
    latitude: number,
    longitude: number,
    radiusKm: number = 50,
    options: Omit<FacilitySearchOptions, 'limit'> = {}
  ): Promise<FacilityProximityResult[]> {
    const facilities = await facilityRepository.searchFacilities({ ...options, limit: 200 });

    const withDistances: FacilityProximityResult[] = [];

    for (const fac of facilities) {
      if (typeof fac.latitude === 'number' && typeof fac.longitude === 'number') {
        const dist = calculateDistanceKm(latitude, longitude, fac.latitude, fac.longitude);
        if (dist <= radiusKm) {
          withDistances.push({ ...fac, distanceKm: dist });
        }
      } else {
        // Facilities with pending coordinates in the same district are included at end
        if (options.district && fac.district.toLowerCase() === options.district.toLowerCase()) {
          withDistances.push({ ...fac });
        }
      }
    }

    return withDistances.sort((a, b) => {
      if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
        return a.distanceKm - b.distanceKm;
      }
      if (a.distanceKm !== undefined) return -1;
      if (b.distanceKm !== undefined) return 1;
      return a.name.localeCompare(b.name);
    });
  },

  /**
   * Retrieve eligible active referral destination facilities for clinical escalation.
   * Prioritizes secondary and tertiary tiers in the same district, then regional centers.
   */
  async getReferralDestinations(
    patientDistrict?: string,
    currentFacilityId?: string,
    minReferralLevel: number = 2
  ): Promise<Facility[]> {
    const all = await facilityRepository.getAll();

    // Only active facilities are eligible for referrals
    const activeFacilities = all.filter(
      (f) => f.status === 'active' && (!currentFacilityId || f.id !== currentFacilityId)
    );

    // Tier filtering: Secondary (SDH, CHC, DH) and Tertiary (GMCH, Super Specialty)
    let eligible = activeFacilities.filter((f) => (f.referralLevel || 1) >= minReferralLevel);

    if (patientDistrict && patientDistrict.trim()) {
      const districtLower = patientDistrict.trim().toLowerCase();
      const inDistrict = eligible.filter((f) => f.district.toLowerCase() === districtLower);

      // Tertiary hospitals outside district for specialized tertiary escalations
      const tertiaryRegional = eligible.filter(
        (f) =>
          f.district.toLowerCase() !== districtLower &&
          (f.type === 'government_medical_college' || f.type === 'super_specialty_hospital')
      );

      return [...inDistrict, ...tertiaryRegional];
    }

    return eligible;
  },

  /**
   * Retrieve live statistical breakdown of the facility dataset.
   */
  async getStatistics(): Promise<{
    total: number;
    activeCount: number;
    inactiveCount: number;
    byType: Record<string, number>;
    byDistrict: Record<string, number>;
    byOwnership: Record<string, number>;
    lastUpdated: string;
  }> {
    const all = await facilityRepository.getAll();
    const byType: Record<string, number> = {};
    const byDistrict: Record<string, number> = {};
    const byOwnership: Record<string, number> = {};
    let activeCount = 0;
    let inactiveCount = 0;

    for (const fac of all) {
      byType[fac.type] = (byType[fac.type] || 0) + 1;
      byDistrict[fac.district] = (byDistrict[fac.district] || 0) + 1;
      const own = fac.ownership || 'government';
      byOwnership[own] = (byOwnership[own] || 0) + 1;
      if (fac.status === 'active') activeCount++;
      else inactiveCount++;
    }

    return {
      total: all.length,
      activeCount,
      inactiveCount,
      byType,
      byDistrict,
      byOwnership,
      lastUpdated: all[0]?.importedAt || new Date().toISOString(),
    };
  },

  /**
   * Ingest and upsert a validated facility record into local SQLite reference table.
   */
  async upsert(fac: Facility): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT INTO facilities (
        id, facility_code, name, type, ownership, status, state, district, district_code,
        taluka, block, village, locality, address, pincode, latitude, longitude,
        phone, email, parent_facility_id, referral_level, bed_capacity,
        emergency_available, telemedicine_available, diagnostics_available,
        pharmacy_available, ambulance_available, women_services, maternal_services,
        child_services, specialist_services, source_name, source_url, source_reference,
        source_last_updated, imported_at, verified_at, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, datetime('now'), datetime('now')
      ) ON CONFLICT (id) DO UPDATE SET
        facility_code = excluded.facility_code,
        name = excluded.name,
        type = excluded.type,
        ownership = excluded.ownership,
        status = excluded.status,
        state = excluded.state,
        district = excluded.district,
        district_code = excluded.district_code,
        taluka = excluded.taluka,
        block = excluded.block,
        village = excluded.village,
        locality = excluded.locality,
        address = excluded.address,
        pincode = excluded.pincode,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        phone = excluded.phone,
        email = excluded.email,
        parent_facility_id = excluded.parent_facility_id,
        referral_level = excluded.referral_level,
        bed_capacity = excluded.bed_capacity,
        emergency_available = excluded.emergency_available,
        telemedicine_available = excluded.telemedicine_available,
        diagnostics_available = excluded.diagnostics_available,
        pharmacy_available = excluded.pharmacy_available,
        ambulance_available = excluded.ambulance_available,
        women_services = excluded.women_services,
        maternal_services = excluded.maternal_services,
        child_services = excluded.child_services,
        specialist_services = excluded.specialist_services,
        source_name = excluded.source_name,
        source_url = excluded.source_url,
        source_reference = excluded.source_reference,
        source_last_updated = excluded.source_last_updated,
        imported_at = excluded.imported_at,
        verified_at = excluded.verified_at,
        updated_at = datetime('now');`,
      fac.id,
      fac.facilityCode || null,
      fac.name,
      fac.type,
      fac.ownership || 'government',
      fac.status || 'active',
      fac.state || 'Maharashtra',
      fac.district,
      fac.districtCode || null,
      fac.taluka || (fac as any).block || (fac as any).district || 'General',
      (fac as any).block || fac.taluka || fac.district || 'General',
      fac.village || null,
      fac.locality || null,
      fac.address || null,
      fac.pincode || null,
      fac.latitude ?? null,
      fac.longitude ?? null,
      fac.phone ?? null,
      fac.email ?? null,
      fac.parentFacilityId ?? null,
      fac.referralLevel || 1,
      fac.bedCapacity ?? null,
      fac.emergencyAvailable === true ? 1 : fac.emergencyAvailable === false ? 0 : null,
      fac.telemedicineAvailable === true ? 1 : fac.telemedicineAvailable === false ? 0 : null,
      fac.diagnosticsAvailable ? JSON.stringify(fac.diagnosticsAvailable) : null,
      fac.pharmacyAvailable === true ? 1 : fac.pharmacyAvailable === false ? 0 : null,
      fac.ambulanceAvailable === true ? 1 : fac.ambulanceAvailable === false ? 0 : null,
      fac.womenServices === true ? 1 : fac.womenServices === false ? 0 : null,
      fac.maternalServices === true ? 1 : fac.maternalServices === false ? 0 : null,
      fac.childServices === true ? 1 : fac.childServices === false ? 0 : null,
      fac.specialistServices ? JSON.stringify(fac.specialistServices) : null,
      fac.sourceName || 'Maharashtra Public Health & DMER',
      fac.sourceUrl || null,
      fac.sourceReference || null,
      fac.sourceLastUpdated || null,
      fac.importedAt || new Date().toISOString(),
      fac.verifiedAt || new Date().toISOString()
    );
  },

  /**
   * Execute the controlled pipeline and seed the master Maharashtra facility registry into SQLite.
   */
  async seedDefaultFacilities(): Promise<void> {
    logger.info('FacilityRepository', 'Starting controlled facility import pipeline for Maharashtra');

    const result = runFacilityImportPipeline(MAHARASHTRA_VERIFIED_FACILITY_DATA);

    logger.info('FacilityRepository', `Pipeline approved ${result.validFacilities.length} facilities for SQLite ingestion`);

    for (const fac of result.validFacilities) {
      await facilityRepository.upsert(fac);
    }

    logger.info('FacilityRepository', 'Statewide facility reference dataset successfully ingested and indexed');
  },

  /**
   * Retrieve verified contact information for patient post-visit help desk.
   * Enforces that only verified facility numbers are returned (never fabricated or personal doctor numbers).
   */
  async getFacilityContact(facilityId: string): Promise<{
    facilityId: string;
    facilityName: string;
    facilityType?: FacilityType;
    address?: string;
    helpPhone?: string;
    emergencyPhone: string;
    ambulanceAvailable: boolean;
    hasVerifiedContact: boolean;
  }> {
    const fac = await this.getById(facilityId);
    if (!fac) {
      return {
        facilityId,
        facilityName: 'Health Facility',
        emergencyPhone: '108',
        ambulanceAvailable: false,
        hasVerifiedContact: false,
      };
    }

    const verifiedPhone = fac.phone && fac.phone.trim().length > 0 ? fac.phone.trim() : undefined;

    return {
      facilityId: fac.id,
      facilityName: fac.name,
      facilityType: fac.type,
      address: fac.address,
      helpPhone: verifiedPhone,
      emergencyPhone: '108',
      ambulanceAvailable: fac.ambulanceAvailable === true,
      hasVerifiedContact: Boolean(verifiedPhone),
    };
  },
};
