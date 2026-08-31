/**
 * Medicine Availability & Rural Inventory Coordination Service — Version 5.0.
 *
 * Provides freshness-aware medicine stock discovery across public health facility tiers,
 * alternative facility recommendations, and offline caching.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { medicineRepository } from '../../../storage/repositories/medicineRepository';
import {
  Medicine,
  FacilityMedicine,
  MedicineAvailabilityStatus,
  MedicineAvailabilitySearchResult,
} from '../../../types/domain';
import { logger } from '../../../core/logger';

export interface MedicineSearchFilters {
  query?: string;
  facilityId?: string;
  category?: string;
  essentialOnly?: boolean;
  statusFilter?: MedicineAvailabilityStatus;
}

export const medicineAvailabilityService = {
  /**
   * Search medicines across facilities with freshness calculation.
   */
  async searchMedicines(filters: MedicineSearchFilters = {}): Promise<MedicineAvailabilitySearchResult[]> {
    logger.info('MedicineAvailabilityService', 'Searching medicines', { filters });
    let results = await medicineRepository.searchAvailability(filters.query, filters.facilityId);

    if (filters.category && filters.category !== 'All') {
      results = results.filter((r) => r.medicine.category.toLowerCase().includes(filters.category!.toLowerCase()));
    }

    if (filters.essentialOnly) {
      results = results.filter((r) => r.medicine.isEssential);
    }

    if (filters.statusFilter) {
      results = results.filter((r) => r.status === filters.statusFilter);
    }

    return results;
  },

  /**
   * Get all master medicines catalog.
   */
  async getCatalog(): Promise<Medicine[]> {
    return await medicineRepository.getAllMedicines();
  },

  /**
   * Find alternative facilities with in-stock medicines when current facility is out of stock.
   */
  async findAlternatives(medicineId: string, currentFacilityId: string): Promise<MedicineAvailabilitySearchResult[]> {
    return await medicineRepository.findAlternativeFacilities(medicineId, currentFacilityId);
  },

  /**
   * Update facility stock status.
   */
  async reportStockUpdate(params: {
    facilityId: string;
    medicineId: string;
    status: MedicineAvailabilityStatus;
    quantity?: number;
    userId?: string;
  }): Promise<FacilityMedicine> {
    return await medicineRepository.updateFacilityStock(params);
  },
};
