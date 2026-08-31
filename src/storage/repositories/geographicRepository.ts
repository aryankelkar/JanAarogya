/**
 * Repository for Maharashtra Geographic Reference Hierarchy.
 * Provides offline-first retrieval of Divisions, Districts, Talukas, and representative localities.
 * Aligned with Architecture.md §4, §10, PRD.md, and Maharashtra-Wide Coverage Specs.
 */

import {
  MAHARASHTRA_DIVISIONS,
  MAHARASHTRA_DISTRICTS,
  AdministrativeDivision,
  DistrictReference,
} from '../../core/geographicData';
import { logger } from '../../core/logger';

export const geographicRepository = {
  /**
   * Get all 6 official administrative divisions of Maharashtra.
   */
  async getDivisions(): Promise<AdministrativeDivision[]> {
    return MAHARASHTRA_DIVISIONS;
  },

  /**
   * Get all 36 districts of Maharashtra, optionally filtered by administrative division.
   */
  async getDistricts(divisionId?: string): Promise<DistrictReference[]> {
    if (!divisionId) {
      return MAHARASHTRA_DISTRICTS;
    }
    return MAHARASHTRA_DISTRICTS.filter(
      (d) => d.divisionId.toLowerCase() === divisionId.toLowerCase()
    );
  },

  /**
   * Find a specific district by its unique code (e.g. 'PUN', 'RGD', 'NGP') or name.
   */
  async getDistrict(codeOrName: string): Promise<DistrictReference | null> {
    const q = codeOrName.trim().toLowerCase();
    const match = MAHARASHTRA_DISTRICTS.find(
      (d) =>
        d.code.toLowerCase() === q ||
        d.name.toLowerCase() === q ||
        d.name.toLowerCase().includes(q)
    );
    return match || null;
  },

  /**
   * Get all talukas belonging to a specific district.
   */
  async getTalukas(districtCodeOrName: string): Promise<string[]> {
    const district = await geographicRepository.getDistrict(districtCodeOrName);
    if (!district) {
      logger.warn('GeographicRepository', `District not found: ${districtCodeOrName}`);
      return [];
    }
    return district.talukas;
  },

  /**
   * Search districts by query string across all divisions.
   */
  async searchDistricts(query: string): Promise<DistrictReference[]> {
    const q = query.trim().toLowerCase();
    if (!q) return MAHARASHTRA_DISTRICTS;
    return MAHARASHTRA_DISTRICTS.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q) ||
        d.headquarters.toLowerCase().includes(q)
    );
  },
};
