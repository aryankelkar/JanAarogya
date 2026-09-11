/**
 * Deterministic Reference Data Initialization Service.
 *
 * Strictly separated from schema DDL migrations (PRAGMA user_version).
 *
 * Sequence:
 *   runMigrations() (Pure DDL)
 *       ↓
 *   migrations complete
 *       ↓
 *   initializeReferenceData()
 *       ↓
 *   1. Canonical reference facilities (DEFAULT_FACILITIES)
 *       ↓
 *   2. State-wide verified facilities (229 records)
 *       ↓
 *   3. Facility capabilities (1476 records, FK verified)
 *       ↓
 *   4. Facility capacity baseline (bed/ICU metadata)
 *       ↓
 *   5. Essential medicines catalog & baseline facility stock
 *       ↓
 *   6. Essential diagnostic tests catalog
 *       ↓
 *   auth / bootstrap / sync
 *
 * Characteristics:
 * - Single-flight (in-memory lock prevents concurrent redundant runs)
 * - Idempotent (fast skip if complete, safe INSERT OR REPLACE / IGNORE)
 * - FK-safe (always parents before children, canonical IDs resolved)
 * - Deterministic (bundled local reference data, zero network requirement)
 * - Independently retryable
 */

import { getDatabase } from './database';
import { logger } from '../core/logger';
import { seedCanonicalReferenceFacilities } from './migrations';
import { ensureFacilityCatalogueInitialized } from '../features/facilities/services/facilityInitializationService';
import { medicineRepository } from './repositories/medicineRepository';
import { diagnosticRepository } from './repositories/diagnosticRepository';

let referenceDataInitInFlight: Promise<void> | null = null;

export async function initializeReferenceData(caller: string = 'AppStartup'): Promise<void> {
  if (referenceDataInitInFlight) {
    logger.info('ReferenceDataInit', `initializeReferenceData already in flight (caller="${caller}"). Awaiting active execution.`);
    return referenceDataInitInFlight;
  }

  referenceDataInitInFlight = (async () => {
    const startTime = Date.now();
    logger.info('ReferenceDataInit', `[START] Reference data initialization started by "${caller}"`);

    try {
      const db = await getDatabase();

      // 1. Canonical Reference Facilities (guarantees parent existence for pilot / core facilities)
      logger.info('ReferenceDataInit', 'Stage 1/4: Seeding canonical reference facilities');
      await seedCanonicalReferenceFacilities(db);

      // 2. State-wide Verified Facilities (229), Capabilities (1476), & Capacity Baseline
      logger.info('ReferenceDataInit', 'Stage 2/4: Ensuring full statewide facility & capability catalogue');
      const catResult = await ensureFacilityCatalogueInitialized(`initializeReferenceData:${caller}`);
      logger.info('ReferenceDataInit', 'Statewide facility catalogue check complete', {
        facilities: catResult.facilitiesCount,
        capabilities: catResult.capabilitiesCount,
        capacities: catResult.capacitiesCount,
        alreadyInitialized: catResult.alreadyInitialized,
      });

      // 3. Essential Medicines Master Catalog & Baseline Facility Stocks
      logger.info('ReferenceDataInit', 'Stage 3/4: Seeding essential medicines & baseline inventory');
      await medicineRepository.seedBaseline();

      // 4. Essential Diagnostic Tests Catalog
      logger.info('ReferenceDataInit', 'Stage 4/4: Seeding essential diagnostic tests catalogue');
      await diagnosticRepository.seedBaseline();

      const durationMs = Date.now() - startTime;
      logger.info('ReferenceDataInit', `[SUCCESS] Reference data initialization completed successfully in ${durationMs}ms`);
    } catch (error) {
      logger.error('ReferenceDataInit', `[FAILED] Reference data initialization failed: ${error}`, { error: String(error) });
      throw error;
    } finally {
      referenceDataInitInFlight = null;
    }
  })();

  return referenceDataInitInFlight;
}
