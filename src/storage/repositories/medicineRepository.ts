/**
 * Medicine Master Catalog & Facility Stock Availability Repository — Version 5.0.
 *
 * Implements offline-first medicine search, facility stock status, freshness calculation,
 * alternative facility stock discovery, and outbox synchronization.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { getDatabase } from '../database';
import {
  Medicine,
  FacilityMedicine,
  MedicineAvailabilityStatus,
  MedicineAvailabilitySearchResult,
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { logger } from '../../core/logger';

export const DEFAULT_ESSENTIAL_MEDICINES: Medicine[] = [
  { id: 'med_pcm_500', genericName: 'Paracetamol', brandName: 'Crocin / Calpol', strength: '500 mg', dosageForm: 'tablet', category: 'Analgesic / Antipyretic', therapeuticClass: 'Analgesic', isEssential: true },
  { id: 'med_amlo_5', genericName: 'Amlodipine', brandName: 'Norvasc / Amlong', strength: '5 mg', dosageForm: 'tablet', category: 'Antihypertensive', therapeuticClass: 'Calcium Channel Blocker', isEssential: true },
  { id: 'med_metf_500', genericName: 'Metformin', brandName: 'Glycomet', strength: '500 mg', dosageForm: 'tablet', category: 'Antidiabetic', therapeuticClass: 'Biguanide', isEssential: true },
  { id: 'med_amox_500', genericName: 'Amoxicillin', brandName: 'Novamox / Mox', strength: '500 mg', dosageForm: 'tablet', category: 'Antibiotic', therapeuticClass: 'Penicillin', isEssential: true },
  { id: 'med_ors_pkt', genericName: 'Oral Rehydration Salts (ORS)', brandName: 'Electral', strength: '21.8 g sachet', dosageForm: 'sachet', category: 'Gastrointestinal / Rehydration', therapeuticClass: 'Electrolyte', isEssential: true },
  { id: 'med_ifa_tab', genericName: 'Iron & Folic Acid (IFA)', brandName: 'National Health Mission IFA', strength: '100 mg elemental Iron + 500 mcg FA', dosageForm: 'tablet', category: 'Maternal & Child Health', therapeuticClass: 'Mineral & Vitamin', isEssential: true },
  { id: 'med_cet_10', genericName: 'Cetirizine', brandName: 'Cetzine / Alerid', strength: '10 mg', dosageForm: 'tablet', category: 'Antiallergic', therapeuticClass: 'Antihistamine', isEssential: true },
  { id: 'med_aten_50', genericName: 'Atenolol', brandName: 'Aten', strength: '50 mg', dosageForm: 'tablet', category: 'Antihypertensive', therapeuticClass: 'Beta Blocker', isEssential: true },
  { id: 'med_azith_500', genericName: 'Azithromycin', brandName: 'Azee / Azithral', strength: '500 mg', dosageForm: 'tablet', category: 'Antibiotic', therapeuticClass: 'Macrolide', isEssential: true },
  { id: 'med_salb_inh', genericName: 'Salbutamol Inhaler', brandName: 'Asthalin', strength: '100 mcg / dose', dosageForm: 'inhaler', category: 'Respiratory', therapeuticClass: 'Bronchodilator', isEssential: true },
  { id: 'med_cipro_500', genericName: 'Ciprofloxacin', brandName: 'Ciplox', strength: '500 mg', dosageForm: 'tablet', category: 'Antibiotic', therapeuticClass: 'Fluoroquinolone', isEssential: true },
  { id: 'med_panto_40', genericName: 'Pantoprazole', brandName: 'Pan 40', strength: '40 mg', dosageForm: 'tablet', category: 'Gastrointestinal', therapeuticClass: 'Proton Pump Inhibitor', isEssential: true },
  { id: 'med_alben_400', genericName: 'Albendazole', brandName: 'Zentel / Bandy', strength: '400 mg', dosageForm: 'tablet', category: 'Antiparasitic / Deworming', therapeuticClass: 'Anthelmintic', isEssential: true },
  { id: 'med_calc_d3', genericName: 'Calcium Carbonate + Vitamin D3', brandName: 'Shelcal 500', strength: '500 mg + 250 IU', dosageForm: 'tablet', category: 'Maternal & Bone Health', therapeuticClass: 'Mineral Supplement', isEssential: true },
  { id: 'med_enal_5', genericName: 'Enalapril', brandName: 'Envas', strength: '5 mg', dosageForm: 'tablet', category: 'Antihypertensive', therapeuticClass: 'ACE Inhibitor', isEssential: true },
];

export function calculateFreshness(lastUpdatedAt: string): { freshnessText: string; isStale: boolean } {
  if (!lastUpdatedAt) {
    return { freshnessText: 'Unknown freshness', isStale: true };
  }
  const diffMs = Date.now() - new Date(lastUpdatedAt).getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));

  if (diffMins < 1) return { freshnessText: 'Just now', isStale: false };
  if (diffMins < 60) return { freshnessText: `${diffMins}m ago`, isStale: false };
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    const isStale = diffHours >= 6; // Fresh if within 6 hours
    return {
      freshnessText: `${diffHours}h ago${isStale ? ' (May have changed)' : ''}`,
      isStale,
    };
  }
  const diffDays = Math.floor(diffHours / 24);
  return {
    freshnessText: `Stale (${diffDays}d ago)`,
    isStale: true,
  };
}

export const medicineRepository = {
  /**
   * Seed baseline essential medicines and sample facility stock if missing.
   */
  async seedBaseline(): Promise<void> {
    const db = await getDatabase();
    for (const med of DEFAULT_ESSENTIAL_MEDICINES) {
      await db.runAsync(
        `INSERT OR IGNORE INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        med.id,
        med.genericName,
        med.brandName || null,
        med.strength,
        med.dosageForm,
        med.category,
        med.therapeuticClass || null,
        med.isEssential ? 1 : 0
      );
    }
  },

  /**
   * Get all registered medicines in the master catalog.
   */
  async getAllMedicines(): Promise<Medicine[]> {
    await this.seedBaseline();
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>('SELECT * FROM medicines ORDER BY generic_name ASC;');
    return rows.map((r) => ({
      id: r.id,
      genericName: r.generic_name,
      brandName: r.brand_name,
      strength: r.strength,
      dosageForm: r.dosage_form,
      category: r.category,
      therapeuticClass: r.therapeutic_class,
      isEssential: r.is_essential === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  },

  /**
   * Search medicine availability across facilities with freshness calculation.
   */
  async searchAvailability(
    query?: string,
    facilityId?: string
  ): Promise<MedicineAvailabilitySearchResult[]> {
    await this.seedBaseline();
    const db = await getDatabase();

    let sql = `
      SELECT 
        m.id AS med_id, m.generic_name, m.brand_name, m.strength, m.dosage_form, m.category, m.is_essential,
        f.id AS fac_id, f.name AS fac_name, f.type AS fac_type, f.block AS fac_block, f.district AS fac_district,
        fm.id AS fm_id, fm.available_quantity, fm.availability_status, fm.last_updated_at, fm.source
      FROM medicines m
      JOIN facilities f ON f.status = 'active'
      LEFT JOIN facility_medicines fm ON fm.medicine_id = m.id AND fm.facility_id = f.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (query && query.trim()) {
      const q = `%${query.trim()}%`;
      sql += ` AND (m.generic_name LIKE ? OR m.brand_name LIKE ? OR m.category LIKE ?)`;
      params.push(q, q, q);
    }

    if (facilityId) {
      sql += ` AND f.id = ?`;
      params.push(facilityId);
    }

    sql += ` ORDER BY m.generic_name ASC, f.referral_level DESC LIMIT 100;`;

    const rows = await db.getAllAsync<any>(sql, ...params);

    return rows.map((r) => {
      const rawStatus: MedicineAvailabilityStatus = r.availability_status || 'UNKNOWN';
      const lastUpdated = r.last_updated_at || '';
      const { freshnessText, isStale } = calculateFreshness(lastUpdated);

      // Rule: Stale records flag as STALE unless explicitly UNKNOWN
      let displayStatus = rawStatus;
      if (rawStatus !== 'UNKNOWN' && isStale) {
        displayStatus = 'STALE';
      }

      return {
        medicine: {
          id: r.med_id,
          genericName: r.generic_name,
          brandName: r.brand_name,
          strength: r.strength,
          dosageForm: r.dosage_form,
          category: r.category,
          isEssential: r.is_essential === 1,
        },
        facilityId: r.fac_id,
        facilityName: r.fac_name,
        facilityType: r.fac_type,
        facilityBlock: r.fac_block,
        facilityDistrict: r.fac_district,
        status: displayStatus,
        availableQuantity: r.available_quantity,
        lastUpdatedAt: lastUpdated,
        freshnessText,
        isStale,
      };
    });
  },

  /**
   * Update or report facility stock status with sync outbox staging.
   */
  async updateFacilityStock(params: {
    facilityId: string;
    medicineId: string;
    status: MedicineAvailabilityStatus;
    quantity?: number;
    userId?: string;
    source?: 'pharmacy_portal' | 'asha_reported' | 'district_sync';
  }): Promise<FacilityMedicine> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const id = `fm_${params.facilityId}_${params.medicineId}`;
    const source = params.source || 'pharmacy_portal';

    await db.runAsync(
      `INSERT INTO facility_medicines (id, facility_id, medicine_id, available_quantity, availability_status, last_updated_at, source, is_active, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET
         available_quantity = excluded.available_quantity,
         availability_status = excluded.availability_status,
         last_updated_at = excluded.last_updated_at,
         source = excluded.source,
         updated_at = excluded.updated_at;`,
      id,
      params.facilityId,
      params.medicineId,
      params.quantity ?? null,
      params.status,
      now,
      source,
      now
    );

    // Stage in sync queue for Supabase replication
    await syncQueueRepository.enqueue({
      entityType: 'facility_medicines',
      entityId: id,
      operation: 'update',
      payload: {
        id,
        facility_id: params.facilityId,
        medicine_id: params.medicineId,
        available_quantity: params.quantity ?? null,
        availability_status: params.status,
        last_updated_at: now,
        source,
      },
      userId: params.userId,
    });

    logger.info('MedicineRepository', 'Facility stock updated', {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      status: params.status,
      quantity: params.quantity,
    });

    return {
      id,
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      availableQuantity: params.quantity ?? null,
      availabilityStatus: params.status,
      lastUpdatedAt: now,
      source,
      isActive: true,
    };
  },

  /**
   * Find alternative facilities with medicine currently in stock.
   */
  async findAlternativeFacilities(medicineId: string, currentFacilityId: string): Promise<MedicineAvailabilitySearchResult[]> {
    const all = await this.searchAvailability(undefined, undefined);
    return all.filter(
      (res) =>
        res.medicine.id === medicineId &&
        res.facilityId !== currentFacilityId &&
        (res.status === 'AVAILABLE' || res.status === 'LOW_STOCK')
    );
  },
};
