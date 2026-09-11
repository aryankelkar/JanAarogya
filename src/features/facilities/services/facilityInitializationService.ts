/**
 * JAN-AAROGYA: Authoritative Facility Catalogue Initialization Service
 *
 * Implements:
 * 1. Single-flight singleton deduplication (only one initialization promise in flight).
 * 2. SQLite write transaction mutex (prevents concurrent transaction collisions).
 * 3. Idempotent check (zero re-imports when catalogue is already initialized).
 * 4. Explicit transaction ownership (no nested BEGIN/ROLLBACK).
 * 5. Structured DEV trace logging (operation, caller, start time, finish time, transaction state).
 * 6. Clean separation: Application bootstrap initializes; screens perform pure read queries.
 */

import { getDatabase } from '../../../storage/database';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { runFacilityImportPipeline } from '../../../core/facilityImportPipeline';
import {
  MAHARASHTRA_VERIFIED_FACILITY_DATA,
  MAHARASHTRA_FACILITY_CAPABILITIES_DATA,
  MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA,
} from '../../../core/maharashtraFacilityData';
import { resolveFacilityId } from '../../../core/facilityIdentity';
import { logger } from '../../../core/logger';

export interface FacilityCatalogueInitResult {
  success: boolean;
  alreadyInitialized: boolean;
  facilitiesCount: number;
  capabilitiesCount: number;
  capacitiesCount: number;
  approvedRawCount: number;
  rejectedRawCount: number;
  durationMs: number;
  caller: string;
}

/**
 * Standard FIFO Async Mutex for SQLite write transactions.
 * Guarantees zero concurrent transactions against the native database connection.
 */
class AsyncMutex {
  private _locked = false;
  private _waiting: Array<() => void> = [];

  async acquire(): Promise<() => void> {
    if (this._locked) {
      await new Promise<void>((resolve) => this._waiting.push(resolve));
    }
    this._locked = true;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this._locked = false;
      const next = this._waiting.shift();
      if (next) {
        next();
      }
    };
  }

  isLocked(): boolean {
    return this._locked;
  }
}

// Module-level singleton state
let facilityInitializationPromise: Promise<FacilityCatalogueInitResult> | null = null;
let isCatalogueInitializedInMemory = false;
const catalogueMutex = new AsyncMutex();

/**
 * Check if the facility catalogue is already completely populated in SQLite.
 */
async function checkCatalogueCompleteness(): Promise<{
  isComplete: boolean;
  facilitiesCount: number;
  capabilitiesCount: number;
  capacitiesCount: number;
}> {
  const db = await getDatabase();
  try {
    const [facRow, capRow, bedRow] = await Promise.all([
      db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM facilities;'),
      db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM facility_capabilities;'),
      db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM facility_capacity;'),
    ]);

    const facilitiesCount = facRow?.count ?? 0;
    const capabilitiesCount = capRow?.count ?? 0;
    const capacitiesCount = bedRow?.count ?? 0;

    const isComplete =
      facilitiesCount >= MAHARASHTRA_VERIFIED_FACILITY_DATA.length &&
      capabilitiesCount >= MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length &&
      capacitiesCount >= MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA.length;

    return { isComplete, facilitiesCount, capabilitiesCount, capacitiesCount };
  } catch (err) {
    logger.warn('FacilityCatalogueInit', 'Database check notice', { error: String(err) });
    return { isComplete: false, facilitiesCount: 0, capabilitiesCount: 0, capacitiesCount: 0 };
  }
}

/**
 * Core single-flight execution body protected by mutex.
 */
async function executeCatalogueInitialization(caller: string): Promise<FacilityCatalogueInitResult> {
  const startTime = Date.now();
  const startIso = new Date(startTime).toISOString();

  logger.info(
    'FacilityCatalogueInit',
    `[DEV_TRACE] START operation="initialize" caller="${caller}" startTime="${startIso}" txState="IDLE"`
  );

  const release = await catalogueMutex.acquire();

  try {
    // 1. Fast idempotency check under lock
    const completeness = await checkCatalogueCompleteness();
    if (completeness.isComplete) {
      const durationMs = Date.now() - startTime;
      isCatalogueInitializedInMemory = true;
      logger.info(
        'FacilityCatalogueInit',
        `[DEV_TRACE] FINISH operation="initialize" caller="${caller}" durationMs=${durationMs} status="ALREADY_COMPLETE" facilities=${completeness.facilitiesCount} capabilities=${completeness.capabilitiesCount} capacities=${completeness.capacitiesCount} txState="NONE"`
      );
      return {
        success: true,
        alreadyInitialized: true,
        facilitiesCount: completeness.facilitiesCount,
        capabilitiesCount: completeness.capabilitiesCount,
        capacitiesCount: completeness.capacitiesCount,
        approvedRawCount: MAHARASHTRA_VERIFIED_FACILITY_DATA.length,
        rejectedRawCount: 0,
        durationMs,
        caller,
      };
    }

    const db = await getDatabase();

    // 2. Validate raw facilities through controlled pipeline
    logger.info('FacilityCatalogueInit', `Executing controlled facility import pipeline for ${MAHARASHTRA_VERIFIED_FACILITY_DATA.length} canonical records`);
    const pipelineResult = runFacilityImportPipeline(MAHARASHTRA_VERIFIED_FACILITY_DATA);

    logger.info(
      'FacilityCatalogueInit',
      `Pipeline validation result: approved=${pipelineResult.validFacilities.length}, rejected=${pipelineResult.rejectedRecords.length}, duplicates=${pipelineResult.duplicateRecords.length}`
    );

    if (pipelineResult.rejectedRecords.length > 0) {
      pipelineResult.rejectedRecords.forEach((r, idx) => {
        logger.warn('FacilityCatalogueInit', `Rejected record #${idx + 1}: ${r.raw.facilityId || r.raw.name} - Reason: ${r.reason}`);
      });
    }

    // 3. Sequential, atomic SQLite ingestion (One transaction per stage, zero nested transactions)
    // STAGE 1: FACILITIES
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 1/3: Ingesting ${pipelineResult.validFacilities.length} facilities txState="BEGIN_FACILITIES"`);
    await db.withTransactionAsync(async () => {
      for (const fac of pipelineResult.validFacilities) {
        // Direct upsert with skipNotification = true to prevent recursive listener storms
        await facilityRepository.upsert(fac, true);
      }
    });
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 1/3: Facilities committed txState="COMMITTED_FACILITIES"`);

    // Verify parent facilities in SQLite before child capability ingestion
    const existingFacilities = await db.getAllAsync<{ id: string }>('SELECT id FROM facilities;');
    const existingFacilityIdSet = new Set(existingFacilities.map((f) => f.id));

    // STAGE 2: CAPABILITIES (FK depends on facilities)
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 2/3: Ingesting ${MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length} capabilities txState="BEGIN_CAPABILITIES"`);
    const nowIso = new Date().toISOString();
    await db.withTransactionAsync(async () => {
      for (const item of MAHARASHTRA_FACILITY_CAPABILITIES_DATA) {
        const canonicalFacilityId = resolveFacilityId(item.facilityId);
        const id = `cap_${canonicalFacilityId}_${item.code.toLowerCase()}`;

        // Invariant: Verify parent exists before insertion to ensure strict FK compliance
        if (!existingFacilityIdSet.has(canonicalFacilityId)) {
          const errDetails = {
            capabilityId: id,
            facilityId: item.facilityId,
            canonicalFacilityId,
            sourceDataset: 'MAHARASHTRA_FACILITY_CAPABILITIES_DATA',
            version: '1.0.0',
            type: item.type,
            code: item.code,
          };
          logger.error('FacilityCatalogueInit', 'CRITICAL FOREIGN KEY ORPHAN INVARIANT VIOLATION', errDetails);
          throw new Error(
            `Orphan capability detected: Capability ${id} references non-existent parent facility ${canonicalFacilityId} (raw: ${item.facilityId}). Aborting initialization to preserve relational integrity.`
          );
        }

        await db.runAsync(
          `INSERT OR REPLACE INTO facility_capabilities (
            id, facility_id, capability_type, capability_code, available,
            source_url, source_date, verified_at, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
          id,
          canonicalFacilityId,
          item.type,
          item.code,
          item.available ? 1 : 0,
          item.sourceUrl || 'https://arogya.maharashtra.gov.in',
          item.sourceDate || '2026-08-01',
          item.verifiedAt || nowIso,
          nowIso,
          nowIso
        );
      }
    });
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 2/3: Capabilities committed txState="COMMITTED_CAPABILITIES"`);

    // STAGE 3: CAPACITY BASELINE (FK depends on facilities)
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 3/3: Ingesting ${MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA.length} capacity baselines txState="BEGIN_CAPACITY"`);
    const karjatReportedAt = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    const alibagReportedAt = new Date(Date.now() - 105 * 60 * 1000).toISOString();

    await db.withTransactionAsync(async () => {
      for (const item of MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA) {
        const canonicalFacilityId = resolveFacilityId(item.facilityId);
        if (!existingFacilityIdSet.has(canonicalFacilityId)) {
          logger.warn('FacilityCatalogueInit', `Skipping capacity baseline for missing parent facility: ${canonicalFacilityId}`);
          continue;
        }

        const id = `cap_${canonicalFacilityId}_${item.capacityType.toLowerCase()}`;
        let reportedAvailable: number | null = null;
        let status = 'UNKNOWN';
        let receivingStatus = 'UNKNOWN';
        let reportedAt = item.baselineDate || '2026-08-01T00:00:00Z';
        let reportedBy: string | null = null;

        if (canonicalFacilityId === 'fac_karjat_sdh' && item.capacityType === 'GENERAL_BED') {
          reportedAvailable = 8;
          status = 'AVAILABLE';
          receivingStatus = 'ACCEPTING';
          reportedAt = karjatReportedAt;
          reportedBy = 'DOC-MH-PUN-001';
        } else if (canonicalFacilityId === 'fac_alibag_dh' && item.capacityType === 'ICU_BED') {
          reportedAvailable = 3;
          status = 'AVAILABLE';
          receivingStatus = 'ACCEPTING';
          reportedAt = alibagReportedAt;
          reportedBy = 'DOC-ALIBAG-002';
        }

        const occupied = 0;
        const reserved = 0;
        const blocked = 0;
        const available = reportedAvailable !== null ? reportedAvailable : Math.max(0, item.total - occupied - reserved - blocked);

        await db.runAsync(
          `INSERT OR REPLACE INTO facility_capacity (
            id, facility_id, capacity_type, total, occupied, reserved, blocked,
            reported_available, status, receiving_status, reported_at, reported_by,
            source, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'official_dmer_audit', 1, ?, ?);`,
          id,
          canonicalFacilityId,
          item.capacityType,
          item.total,
          occupied,
          reserved,
          blocked,
          available,
          status,
          receivingStatus,
          reportedAt,
          reportedBy,
          nowIso,
          nowIso
        );
      }
    });
    logger.info('FacilityCatalogueInit', `[DEV_TRACE] STAGE 3/3: Capacity committed txState="COMMITTED_CAPACITY"`);

    isCatalogueInitializedInMemory = true;
    const durationMs = Date.now() - startTime;

    logger.info(
      'FacilityCatalogueInit',
      `[DEV_TRACE] FINISH operation="initialize" caller="${caller}" durationMs=${durationMs} status="SUCCESS" facilities=${pipelineResult.validFacilities.length} capabilities=${MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length} capacities=${MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA.length} txState="ALL_COMMITTED"`
    );

    // Broadcast a single batch completion notification to UI listeners
    facilityRepository.emitFacilityChange();

    return {
      success: true,
      alreadyInitialized: false,
      facilitiesCount: pipelineResult.validFacilities.length,
      capabilitiesCount: MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length,
      capacitiesCount: MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA.length,
      approvedRawCount: pipelineResult.validFacilities.length,
      rejectedRawCount: pipelineResult.rejectedRecords.length,
      durationMs,
      caller,
    };
  } finally {
    release();
  }
}

/**
 * Authoritative public entry point: Ensure the facility catalogue is initialized.
 *
 * Implements single-flight deduplication:
 * - If already initialized in memory, returns immediately without SQLite overhead.
 * - If initialization is currently in-flight, joins the existing Promise.
 * - If not yet initialized, initiates one mutex-protected initialization and stores the Promise.
 * - On failure, clears the stored Promise so future retries can run, and rethrows.
 */
export async function ensureFacilityCatalogueInitialized(
  caller: string = 'unknown'
): Promise<FacilityCatalogueInitResult> {
  if (isCatalogueInitializedInMemory) {
    return {
      success: true,
      alreadyInitialized: true,
      facilitiesCount: MAHARASHTRA_VERIFIED_FACILITY_DATA.length,
      capabilitiesCount: MAHARASHTRA_FACILITY_CAPABILITIES_DATA.length,
      capacitiesCount: MAHARASHTRA_FACILITY_CAPACITY_BASELINE_DATA.length,
      approvedRawCount: MAHARASHTRA_VERIFIED_FACILITY_DATA.length,
      rejectedRawCount: 0,
      durationMs: 0,
      caller,
    };
  }

  if (facilityInitializationPromise) {
    logger.debug('FacilityCatalogueInit', `Joining existing in-flight initialization promise [caller="${caller}"]`);
    return facilityInitializationPromise;
  }

  facilityInitializationPromise = (async () => {
    try {
      const res = await executeCatalogueInitialization(caller);
      return res;
    } catch (err) {
      // Clear promise on failure so future retry is possible
      facilityInitializationPromise = null;
      isCatalogueInitializedInMemory = false;
      logger.error('FacilityCatalogueInit', `Initialization failed [caller="${caller}"]`, { error: String(err) });
      throw err;
    }
  })();

  return facilityInitializationPromise;
}

/**
 * Fast synchronous check for catalogue memory readiness.
 */
export function isFacilityCatalogueReady(): boolean {
  return isCatalogueInitializedInMemory;
}

/**
 * Reset in-memory initialization state (Used in test suites only).
 */
export function resetFacilityCatalogueInitState(): void {
  facilityInitializationPromise = null;
  isCatalogueInitializedInMemory = false;
}
