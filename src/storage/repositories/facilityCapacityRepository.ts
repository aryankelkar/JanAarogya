/**
 * Local-First Repository for Facility Operational Capacity.
 * Manages reported bed metrics, receiving status, and audit history.
 * Enforces "Unknown != Available" and decouples operational metrics from stable master data.
 * Aligned with Architecture.md §4, §15, and PRD.md Capacity-Aware Referral Specs.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import {
  FacilityCapacity,
  CapacityType,
  CapacityStatus,
  ReceivingStatus,
} from '../../types/domain';

interface FacilityCapacityRow {
  id: string;
  facility_id: string;
  capacity_type: CapacityType;
  total: number;
  occupied: number;
  reserved: number;
  blocked: number;
  reported_available: number;
  status: CapacityStatus;
  receiving_status: ReceivingStatus;
  reported_at: string;
  reported_by: string | null;
  source: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapRowToCapacity(row: FacilityCapacityRow): FacilityCapacity {
  return {
    id: row.id,
    facilityId: row.facility_id,
    capacityType: row.capacity_type,
    total: row.total,
    occupied: row.occupied,
    reserved: row.reserved,
    blocked: row.blocked,
    reportedAvailable: row.reported_available,
    status: row.status,
    receivingStatus: row.receiving_status,
    reportedAt: row.reported_at,
    reportedBy: row.reported_by,
    source: row.source,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const facilityCapacityRepository = {
  /**
   * Get all operational capacity records across all facilities.
   */
  async getAllCapacities(): Promise<FacilityCapacity[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FacilityCapacityRow>(
      `SELECT * FROM facility_capacity ORDER BY facility_id, capacity_type;`
    );
    return rows.map(mapRowToCapacity);
  },

  /**
   * Get all capacity records for a facility.
   */
  async getFacilityCapacity(facilityId: string): Promise<FacilityCapacity[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<FacilityCapacityRow>(
      `SELECT * FROM facility_capacity WHERE facility_id = ? ORDER BY capacity_type;`,
      facilityId
    );
    return rows.map(mapRowToCapacity);
  },

  /**
   * Get capacity record for a specific bed/resource type.
   */
  async getCapacityByType(
    facilityId: string,
    capacityType: CapacityType
  ): Promise<FacilityCapacity | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<FacilityCapacityRow>(
      `SELECT * FROM facility_capacity WHERE facility_id = ? AND capacity_type = ?;`,
      facilityId,
      capacityType
    );
    return row ? mapRowToCapacity(row) : null;
  },

  /**
   * Record an operational capacity update from authorized facility staff.
   * Performs atomic SQLite write, appends immutable audit row, and queues for sync.
   */
  async recordCapacityUpdate(params: {
    facilityId: string;
    capacityType: CapacityType;
    total: number;
    occupied: number;
    reserved?: number;
    blocked?: number;
    reportedBy: string;
    receivingStatus?: ReceivingStatus;
    source?: string;
  }): Promise<FacilityCapacity> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const reserved = params.reserved || 0;
    const blocked = params.blocked || 0;
    const reportedAvailable = Math.max(0, params.total - (params.occupied + reserved + blocked));

    const status: CapacityStatus =
      reportedAvailable <= 0
        ? 'FULL'
        : reportedAvailable < 5
        ? 'LIMITED'
        : 'AVAILABLE';

    const receivingStatus = params.receivingStatus || 'ACCEPTING';
    const source = params.source || 'facility_staff';
    const id = `cap_${params.facilityId}_${params.capacityType.toLowerCase()}`;

    return await withTransaction(async () => {
      // Get previous value for audit ledger
      const prev = await db.getFirstAsync<{ reported_available: number; version: number }>(
        `SELECT reported_available, version FROM facility_capacity WHERE id = ?;`,
        id
      );

      const previousValue = prev ? prev.reported_available : 0;
      const newVersion = prev ? prev.version + 1 : 1;

      // Upsert current capacity state
      await db.runAsync(
        `INSERT INTO facility_capacity (
          id, facility_id, capacity_type, total, occupied, reserved, blocked,
          reported_available, status, receiving_status, reported_at, reported_by,
          source, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          total = excluded.total,
          occupied = excluded.occupied,
          reserved = excluded.reserved,
          blocked = excluded.blocked,
          reported_available = excluded.reported_available,
          status = excluded.status,
          receiving_status = excluded.receiving_status,
          reported_at = excluded.reported_at,
          reported_by = excluded.reported_by,
          source = excluded.source,
          version = excluded.version,
          updated_at = excluded.updated_at;`,
        id,
        params.facilityId,
        params.capacityType,
        params.total,
        params.occupied,
        reserved,
        blocked,
        reportedAvailable,
        status,
        receivingStatus,
        now,
        params.reportedBy,
        source,
        newVersion,
        now,
        now
      );

      // Append immutable audit log
      const updateId = `upd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      await db.runAsync(
        `INSERT INTO facility_capacity_updates (
          id, facility_id, capacity_type, previous_value, new_value,
          reported_by, reported_at, source, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
        updateId,
        params.facilityId,
        params.capacityType,
        previousValue,
        reportedAvailable,
        params.reportedBy,
        now,
        source,
        now
      );

      // Queue outbound mutation
      await syncQueueRepository.enqueue({
        entityType: 'facility_capacity',
        entityId: id,
        operation: 'insert',
        payload: {
          id,
          facility_id: params.facilityId,
          capacity_type: params.capacityType,
          total: params.total,
          occupied: params.occupied,
          reserved,
          blocked,
          reported_available: reportedAvailable,
          status,
          receiving_status: receivingStatus,
          reported_at: now,
          reported_by: params.reportedBy,
          source,
          version: newVersion,
          created_at: now,
          updated_at: now,
        },
      });

      return {
        id,
        facilityId: params.facilityId,
        capacityType: params.capacityType,
        total: params.total,
        occupied: params.occupied,
        reserved,
        blocked,
        reportedAvailable,
        status,
        receivingStatus,
        reportedAt: now,
        reportedBy: params.reportedBy,
        source,
        version: newVersion,
        createdAt: now,
        updatedAt: now,
      };
    });
  },

  /**
   * Seed verified initial baseline capacity for all catalogue facilities.
   * Delegates to the centralized, mutex-protected facilityInitializationService.
   */
  async seedInitialCapacity(): Promise<void> {
    const { ensureFacilityCatalogueInitialized } = await import('../../features/facilities/services/facilityInitializationService');
    await ensureFacilityCatalogueInitialized('facilityCapacityRepository.seedInitialCapacity');
  },

  /**
   * Inbound cloud sync hydration.
   */
  async applyRemoteUpdate(remoteRow: any): Promise<void> {
    if (!remoteRow || !remoteRow.id || !remoteRow.facility_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO facility_capacity (
        id, facility_id, capacity_type, total, occupied, reserved, blocked,
        reported_available, status, receiving_status, reported_at, reported_by,
        source, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        total = excluded.total,
        occupied = excluded.occupied,
        reserved = excluded.reserved,
        blocked = excluded.blocked,
        reported_available = excluded.reported_available,
        status = excluded.status,
        receiving_status = excluded.receiving_status,
        reported_at = excluded.reported_at,
        reported_by = excluded.reported_by,
        source = excluded.source,
        version = excluded.version,
        updated_at = excluded.updated_at;`,
      remoteRow.id,
      remoteRow.facility_id,
      remoteRow.capacity_type,
      remoteRow.total || 0,
      remoteRow.occupied || 0,
      remoteRow.reserved || 0,
      remoteRow.blocked || 0,
      remoteRow.reported_available || 0,
      remoteRow.status || 'UNKNOWN',
      remoteRow.receiving_status || 'UNKNOWN',
      remoteRow.reported_at || now,
      remoteRow.reported_by || null,
      remoteRow.source || 'facility_staff',
      remoteRow.version || 1,
      remoteRow.created_at || now,
      remoteRow.updated_at || now
    );
  },
};
