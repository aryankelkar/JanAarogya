/**
 * Local-First Repository for Facility Capabilities.
 * Provides normalized capability querying, initial baseline seeding,
 * and inbound cloud synchronization for clinical services, specialties, and equipment.
 * Aligned with Architecture.md §4, §15, and PRD.md Capacity-Aware Referral Specs.
 */

import { getDatabase } from '../database';
import { FacilityCapability, CapabilityType } from '../../types/domain';

interface FacilityCapabilityRow {
  id: string;
  facility_id: string;
  capability_type: CapabilityType;
  capability_code: string;
  available: number;
  source_url: string | null;
  source_date: string | null;
  verified_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapRowToCapability(row: FacilityCapabilityRow): FacilityCapability {
  return {
    id: row.id,
    facilityId: row.facility_id,
    capabilityType: row.capability_type,
    capabilityCode: row.capability_code,
    available: row.available === 1,
    sourceUrl: row.source_url,
    sourceDate: row.source_date,
    verifiedAt: row.verified_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const facilityCapabilityRepository = {
  /**
   * Get all capabilities for a specific facility.
   */
  async getFacilityCapabilities(facilityId: string): Promise<FacilityCapability[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FacilityCapabilityRow>(
      `SELECT * FROM facility_capabilities WHERE facility_id = ? ORDER BY capability_type, capability_code;`,
      facilityId
    );
    return rows.map(mapRowToCapability);
  },

  /**
   * Get all capabilities in the local database.
   */
  async getAllCapabilities(): Promise<FacilityCapability[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FacilityCapabilityRow>(
      `SELECT * FROM facility_capabilities ORDER BY facility_id, capability_type;`
    );
    return rows.map(mapRowToCapability);
  },

  /**
   * Check if a facility has a specific capability code and is available.
   */
  async hasCapability(facilityId: string, capabilityCode: string): Promise<boolean> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ available: number }>(
      `SELECT available FROM facility_capabilities WHERE facility_id = ? AND capability_code = ?;`,
      facilityId,
      capabilityCode
    );
    return row ? row.available === 1 : false;
  },

  /**
   * Seed verified initial capabilities for primary Maharashtra facilities.
   * Delegates to the centralized, mutex-protected facilityInitializationService.
   */
  async seedInitialCapabilities(): Promise<void> {
    const { ensureFacilityCatalogueInitialized } = await import('../../features/facilities/services/facilityInitializationService');
    await ensureFacilityCatalogueInitialized('facilityCapabilityRepository.seedInitialCapabilities');
  },

  /**
   * Inbound cloud sync hydration.
   */
  async applyRemoteUpdate(remoteRow: any): Promise<void> {
    if (!remoteRow || !remoteRow.id || !remoteRow.facility_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO facility_capabilities (
        id, facility_id, capability_type, capability_code, available,
        source_url, source_date, verified_at, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        facility_id = excluded.facility_id,
        capability_type = excluded.capability_type,
        capability_code = excluded.capability_code,
        available = excluded.available,
        source_url = excluded.source_url,
        source_date = excluded.source_date,
        verified_at = excluded.verified_at,
        version = excluded.version,
        updated_at = excluded.updated_at;`,
      remoteRow.id,
      remoteRow.facility_id,
      remoteRow.capability_type,
      remoteRow.capability_code,
      remoteRow.available ? 1 : 0,
      remoteRow.source_url || null,
      remoteRow.source_date || null,
      remoteRow.verified_at || null,
      remoteRow.version || 1,
      remoteRow.created_at || now,
      remoteRow.updated_at || now
    );
  },
};
