/**
 * Medicine Master Catalog & Facility Stock Availability Repository — Version 5.0.
 *
 * Implements offline-first medicine search, facility stock status, freshness calculation,
 * stock transaction ledger, and bidirectional outbox synchronization.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { getDatabase, withTransaction } from '../database';
import {
  Medicine,
  FacilityMedicine,
  MedicineAvailabilityStatus,
  MedicineAvailabilitySearchResult,
  MedicineStockTransaction,
  StockTransactionType,
  UserRole,
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { logger } from '../../core/logger';
import { resolveFacilityId } from '../../core/facilityIdentity';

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

export function deriveAvailabilityStatus(quantityOnHand: number, reorderLevel: number = 20): MedicineAvailabilityStatus {
  if (quantityOnHand <= 0) return 'OUT_OF_STOCK';
  if (quantityOnHand <= reorderLevel) return 'LOW_STOCK';
  return 'AVAILABLE';
}

export const medicineRepository = {
  /**
   * Seed baseline essential medicines and sample facility stock if missing.
   * Required essential medicines catalog is seeded unconditionally.
   * Optional facility stock verifies parent facility existence before insertion
   * to guarantee absolute foreign-key compliance under all device states.
   */
  async seedBaseline(): Promise<void> {
    const db = await getDatabase();

    // 1. Seed master catalog essential medicines (Required Reference Data)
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

    // 2. Optional sample pilot facility stock
    const sampleStocks = [
      { id: 'fm_fac_karjat_sdh_med_pcm_500', facilityId: 'fac_karjat_sdh', medicineId: 'med_pcm_500', qty: 120, reorder: 20 },
      { id: 'fm_fac_karjat_sdh_med_amlo_5', facilityId: 'fac_karjat_sdh', medicineId: 'med_amlo_5', qty: 85, reorder: 20 },
      { id: 'fm_fac_karjat_sdh_med_metf_500', facilityId: 'fac_karjat_sdh', medicineId: 'med_metf_500', qty: 45, reorder: 20 },
      { id: 'fm_fac_karjat_sdh_med_amox_500', facilityId: 'fac_karjat_sdh', medicineId: 'med_amox_500', qty: 8, reorder: 20 },
      { id: 'fm_fac_karjat_sdh_med_ors_pkt', facilityId: 'fac_karjat_sdh', medicineId: 'med_ors_pkt', qty: 200, reorder: 30 },
      { id: 'fm_fac_karjat_sdh_med_azith_500', facilityId: 'fac_karjat_sdh', medicineId: 'med_azith_500', qty: 0, reorder: 15 },
      { id: 'fm_fac_khandas_phc_med_pcm_500', facilityId: 'fac_khandas_phc', medicineId: 'med_pcm_500', qty: 50, reorder: 15 },
      { id: 'fm_fac_khandas_phc_med_amox_500', facilityId: 'fac_khandas_phc', medicineId: 'med_amox_500', qty: 0, reorder: 15 },
      { id: 'fm_fac_alibag_dh_med_pcm_500', facilityId: 'fac_alibag_dh', medicineId: 'med_pcm_500', qty: 500, reorder: 50 },
    ];

    const now = new Date().toISOString();
    for (const s of sampleStocks) {
      const canonicalFacilityId = resolveFacilityId(s.facilityId);

      // Verify parent facility exists in SQLite prior to child insertion
      const parentFac = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM facilities WHERE id = ?;',
        canonicalFacilityId
      );

      if (!parentFac) {
        logger.warn('MedicineRepository', `Parent facility not present in SQLite; skipping baseline stock for ${canonicalFacilityId}`);
        continue;
      }

      const status = deriveAvailabilityStatus(s.qty, s.reorder);
      const stockRowId = `fm_${canonicalFacilityId}_${s.medicineId}`;

      await db.runAsync(
        `INSERT OR IGNORE INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, reorder_level, available_quantity, availability_status, last_updated_at, source, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pharmacy_portal', 1);`,
        stockRowId,
        canonicalFacilityId,
        s.medicineId,
        s.qty,
        s.reorder,
        s.qty,
        status,
        now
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
   * Get medicine by ID.
   */
  async getMedicineById(medicineId: string): Promise<Medicine | null> {
    await this.seedBaseline();
    const db = await getDatabase();
    const r = await db.getFirstAsync<any>('SELECT * FROM medicines WHERE id = ?;', medicineId);
    if (!r) return null;
    return {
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
    };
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
        fm.id AS fm_id, fm.quantity_on_hand, fm.available_quantity, fm.reorder_level, fm.availability_status, fm.last_updated_at, fm.source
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
      const qtyOnHand = r.quantity_on_hand ?? r.available_quantity ?? 0;
      const reorderLevel = r.reorder_level ?? 20;
      const rawStatus: MedicineAvailabilityStatus = deriveAvailabilityStatus(qtyOnHand, reorderLevel);
      const lastUpdated = r.last_updated_at || '';
      const { freshnessText, isStale } = calculateFreshness(lastUpdated);

      let displayStatus = rawStatus;
      if (rawStatus !== 'UNKNOWN' && isStale && qtyOnHand > 0) {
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
        availableQuantity: qtyOnHand,
        lastUpdatedAt: lastUpdated,
        freshnessText,
        isStale,
      };
    });
  },

  /**
   * Get specific facility stock row for a medicine.
   */
  async getFacilityStock(facilityId: string, medicineId: string): Promise<FacilityMedicine | null> {
    await this.seedBaseline();
    const db = await getDatabase();
    const row = await db.getFirstAsync<any>(
      `SELECT fm.*, m.generic_name, m.brand_name, m.strength, m.dosage_form, m.category
       FROM facility_medicines fm
       JOIN medicines m ON m.id = fm.medicine_id
       WHERE fm.facility_id = ? AND fm.medicine_id = ?;`,
      facilityId,
      medicineId
    );

    if (!row) {
      // Return 0-quantity virtual record if registered in catalogue
      const med = await this.getMedicineById(medicineId);
      if (!med) return null;
      return {
        id: `fm_${facilityId}_${medicineId}`,
        facilityId,
        medicineId,
        quantityOnHand: 0,
        availableQuantity: 0,
        reorderLevel: 20,
        availabilityStatus: 'OUT_OF_STOCK',
        lastUpdatedAt: new Date().toISOString(),
        source: 'pharmacy_portal',
        isActive: true,
        medicine: med,
      };
    }

    const qty = row.quantity_on_hand ?? row.available_quantity ?? 0;
    const reorder = row.reorder_level ?? 20;

    return {
      id: row.id,
      facilityId: row.facility_id,
      medicineId: row.medicine_id,
      quantityOnHand: qty,
      availableQuantity: qty,
      reorderLevel: reorder,
      availabilityStatus: deriveAvailabilityStatus(qty, reorder),
      lastUpdatedAt: row.last_updated_at,
      source: row.source,
      isActive: row.is_active === 1,
      version: row.version ?? 1,
      medicine: {
        id: row.medicine_id,
        genericName: row.generic_name,
        brandName: row.brand_name,
        strength: row.strength,
        dosageForm: row.dosage_form,
        category: row.category,
        isEssential: true,
      },
    };
  },

  /**
   * List entire inventory for a facility with optional search filter.
   */
  async listFacilityInventory(
    facilityId: string,
    options?: { search?: string; status?: MedicineAvailabilityStatus }
  ): Promise<FacilityMedicine[]> {
    await this.seedBaseline();
    const db = await getDatabase();

    let sql = `
      SELECT 
        m.id AS med_id, m.generic_name, m.brand_name, m.strength, m.dosage_form, m.category, m.therapeutic_class,
        fm.id AS fm_id, fm.quantity_on_hand, fm.available_quantity, fm.reorder_level, fm.availability_status, fm.last_updated_at, fm.source, fm.version
      FROM medicines m
      LEFT JOIN facility_medicines fm ON fm.medicine_id = m.id AND fm.facility_id = ?
      WHERE 1=1
    `;
    const params: any[] = [facilityId];

    if (options?.search && options.search.trim()) {
      const q = `%${options.search.trim()}%`;
      sql += ` AND (m.generic_name LIKE ? OR m.brand_name LIKE ? OR m.category LIKE ?)`;
      params.push(q, q, q);
    }

    sql += ` ORDER BY m.generic_name ASC;`;

    const rows = await db.getAllAsync<any>(sql, ...params);

    const results: FacilityMedicine[] = rows.map((r) => {
      const qty = r.quantity_on_hand ?? r.available_quantity ?? 0;
      const reorder = r.reorder_level ?? 20;
      const status = deriveAvailabilityStatus(qty, reorder);

      return {
        id: r.fm_id || `fm_${facilityId}_${r.med_id}`,
        facilityId,
        medicineId: r.med_id,
        quantityOnHand: qty,
        availableQuantity: qty,
        reorderLevel: reorder,
        availabilityStatus: status,
        lastUpdatedAt: r.last_updated_at || new Date().toISOString(),
        source: r.source || 'pharmacy_portal',
        isActive: true,
        version: r.version || 1,
        medicine: {
          id: r.med_id,
          genericName: r.generic_name,
          brandName: r.brand_name,
          strength: r.strength,
          dosageForm: r.dosage_form,
          category: r.category,
          therapeuticClass: r.therapeutic_class,
          isEssential: true,
        },
      };
    });

    if (options?.status) {
      return results.filter((item) => item.availabilityStatus === options.status);
    }

    return results;
  },

  /**
   * Adjust or receive facility stock with atomic SQLite ledger transaction.
   */
  async adjustFacilityStock(params: {
    facilityId: string;
    medicineId: string;
    adjustmentType: StockTransactionType;
    quantityDelta: number;
    actorId: string;
    actorRole: UserRole | string;
    notes?: string;
    idempotencyKey?: string;
  }): Promise<{ stock: FacilityMedicine; transaction: MedicineStockTransaction }> {
    const now = new Date().toISOString();
    const fmId = `fm_${params.facilityId}_${params.medicineId}`;
    const txId = `stx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const idempotencyKey = params.idempotencyKey || `idem_tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    let updatedStock!: FacilityMedicine;
    let createdTx!: MedicineStockTransaction;

    await withTransaction(async (txDb) => {
      // 1. Fetch current stock
      const currentRow = await txDb.getFirstAsync<any>(
        'SELECT * FROM facility_medicines WHERE facility_id = ? AND medicine_id = ?;',
        params.facilityId,
        params.medicineId
      );

      const qtyBefore = currentRow ? (currentRow.quantity_on_hand ?? currentRow.available_quantity ?? 0) : 0;
      const reorderLevel = currentRow?.reorder_level ?? 20;
      const qtyAfter = qtyBefore + params.quantityDelta;

      if (qtyAfter < 0) {
        throw new Error(`NEGATIVE_STOCK_FORBIDDEN: Adjustment would result in negative stock balance (${qtyAfter}).`);
      }

      const newStatus = deriveAvailabilityStatus(qtyAfter, reorderLevel);
      const newVersion = (currentRow?.version ?? 0) + 1;

      // 2. Update/Insert Facility Stock Row
      await txDb.runAsync(
        `INSERT INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, available_quantity, reorder_level, availability_status, last_updated_at, source, is_active, version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pharmacy_portal', 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           quantity_on_hand = excluded.quantity_on_hand,
           available_quantity = excluded.available_quantity,
           reorder_level = excluded.reorder_level,
           availability_status = excluded.availability_status,
           last_updated_at = excluded.last_updated_at,
           version = excluded.version,
           updated_at = excluded.updated_at;`,
        fmId,
        params.facilityId,
        params.medicineId,
        qtyAfter,
        qtyAfter,
        reorderLevel,
        newStatus,
        now,
        newVersion,
        now
      );

      // 3. Record Stock Transaction Ledger Entry
      await txDb.runAsync(
        `INSERT INTO medicine_stock_transactions (id, facility_id, medicine_id, transaction_type, quantity, quantity_before, quantity_after, actor_id, actor_role, idempotency_key, notes, version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?);`,
        txId,
        params.facilityId,
        params.medicineId,
        params.adjustmentType,
        params.quantityDelta,
        qtyBefore,
        qtyAfter,
        params.actorId,
        String(params.actorRole),
        idempotencyKey,
        params.notes || null,
        now
      );

      // 4. Enqueue single authoritative transaction mutation to sync_queue
      await syncQueueRepository.enqueue(
        {
          entityType: 'medicine_stock_transactions',
          entityId: txId,
          operation: 'insert',
          payload: {
            id: txId,
            facility_id: params.facilityId,
            medicine_id: params.medicineId,
            transaction_type: params.adjustmentType,
            quantity: params.quantityDelta,
            quantity_before: qtyBefore,
            quantity_after: qtyAfter,
            actor_id: params.actorId,
            actor_role: params.actorRole,
            idempotency_key: idempotencyKey,
            notes: params.notes || null,
            created_at: now,
          },
          userId: params.actorId,
        },
        txDb
      );

      updatedStock = {
        id: fmId,
        facilityId: params.facilityId,
        medicineId: params.medicineId,
        quantityOnHand: qtyAfter,
        availableQuantity: qtyAfter,
        reorderLevel,
        availabilityStatus: newStatus,
        lastUpdatedAt: now,
        source: 'pharmacy_portal',
        isActive: true,
        version: newVersion,
      };

      createdTx = {
        id: txId,
        facilityId: params.facilityId,
        medicineId: params.medicineId,
        transactionType: params.adjustmentType,
        quantity: params.quantityDelta,
        quantityBefore: qtyBefore,
        quantityAfter: qtyAfter,
        actorId: params.actorId,
        actorRole: params.actorRole,
        idempotencyKey,
        notes: params.notes,
        version: 1,
        createdAt: now,
      };
    });

    logger.info('MedicineRepository', 'Stock adjusted', {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      delta: params.quantityDelta,
      newQuantity: updatedStock.quantityOnHand,
    });

    return { stock: updatedStock, transaction: createdTx };
  },

  /**
   * Direct stock update for medicine availability service.
   */
  async updateFacilityStock(params: {
    facilityId: string;
    medicineId: string;
    status: MedicineAvailabilityStatus;
    quantity?: number;
    userId?: string;
  }): Promise<FacilityMedicine> {
    const current = await this.getFacilityStock(params.facilityId, params.medicineId);
    const currentQty = current?.quantityOnHand ?? 0;
    const targetQty = params.quantity !== undefined ? params.quantity : params.status === 'AVAILABLE' ? 100 : params.status === 'LOW_STOCK' ? 10 : 0;
    const delta = targetQty - currentQty;

    const res = await this.adjustFacilityStock({
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      adjustmentType: 'ADJUSTMENT',
      quantityDelta: delta,
      actorId: params.userId || 'system',
      actorRole: 'system',
      notes: `Stock status updated to ${params.status}`,
    });

    return res.stock;
  },

  /**
   * Get stock transaction ledger history for facility/medicine.
   */
  async getStockTransactions(facilityId: string, medicineId?: string): Promise<MedicineStockTransaction[]> {
    const db = await getDatabase();
    let sql = `
      SELECT st.*, m.generic_name, m.brand_name, m.strength
      FROM medicine_stock_transactions st
      JOIN medicines m ON m.id = st.medicine_id
      WHERE st.facility_id = ?
    `;
    const params: any[] = [facilityId];

    if (medicineId) {
      sql += ` AND st.medicine_id = ?`;
      params.push(medicineId);
    }

    sql += ` ORDER BY st.created_at DESC LIMIT 100;`;

    const rows = await db.getAllAsync<any>(sql, ...params);
    return rows.map((r) => ({
      id: r.id,
      facilityId: r.facility_id,
      medicineId: r.medicine_id,
      transactionType: r.transaction_type as StockTransactionType,
      quantity: r.quantity,
      quantityBefore: r.quantity_before,
      quantityAfter: r.quantity_after,
      referenceId: r.reference_id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      deviceId: r.device_id,
      idempotencyKey: r.idempotency_key,
      notes: r.notes,
      version: r.version,
      createdAt: r.created_at,
      medicine: {
        id: r.medicine_id,
        genericName: r.generic_name,
        brandName: r.brand_name,
        strength: r.strength,
        dosageForm: '',
        category: '',
        isEssential: true,
      },
    }));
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

  /**
   * Apply remote master medicine catalogue record from Supabase inbound sync.
   */
  async applyRemoteMedicine(remoteRow: any): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         generic_name = excluded.generic_name,
         brand_name = excluded.brand_name,
         strength = excluded.strength,
         dosage_form = excluded.dosage_form,
         category = excluded.category,
         therapeutic_class = excluded.therapeutic_class,
         is_essential = excluded.is_essential,
         updated_at = excluded.updated_at;`,
      remoteRow.id,
      remoteRow.generic_name,
      remoteRow.brand_name || null,
      remoteRow.strength,
      remoteRow.dosage_form || 'tablet',
      remoteRow.category || 'General',
      remoteRow.therapeutic_class || null,
      remoteRow.is_essential ? 1 : 0,
      remoteRow.created_at || new Date().toISOString(),
      remoteRow.updated_at || new Date().toISOString()
    );
  },

  /**
   * Apply remote update from Supabase inbound sync.
   */
  async applyRemoteUpdate(remoteRow: any): Promise<void> {
    const db = await getDatabase();
    const qty = remoteRow.quantity_on_hand ?? remoteRow.available_quantity ?? 0;
    const reorder = remoteRow.reorder_level ?? 20;
    const status = deriveAvailabilityStatus(qty, reorder);

    await db.runAsync(
      `INSERT INTO facility_medicines (id, facility_id, medicine_id, quantity_on_hand, available_quantity, reorder_level, availability_status, last_updated_at, source, is_active, version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         quantity_on_hand = excluded.quantity_on_hand,
         available_quantity = excluded.available_quantity,
         reorder_level = excluded.reorder_level,
         availability_status = excluded.availability_status,
         last_updated_at = excluded.last_updated_at,
         version = excluded.version,
         updated_at = excluded.updated_at;`,
      remoteRow.id,
      remoteRow.facility_id,
      remoteRow.medicine_id,
      qty,
      qty,
      reorder,
      status,
      remoteRow.last_updated_at || new Date().toISOString(),
      remoteRow.source || 'pharmacy_portal',
      remoteRow.is_active ?? 1,
      remoteRow.version ?? 1,
      remoteRow.updated_at || new Date().toISOString()
    );
  },

  /**
   * Apply remote transaction ledger row from Supabase inbound sync.
   */
  async applyRemoteTransaction(remoteRow: any): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT OR IGNORE INTO medicine_stock_transactions (id, facility_id, medicine_id, transaction_type, quantity, quantity_before, quantity_after, reference_id, actor_id, actor_role, device_id, idempotency_key, notes, version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      remoteRow.id,
      remoteRow.facility_id,
      remoteRow.medicine_id,
      remoteRow.transaction_type,
      remoteRow.quantity,
      remoteRow.quantity_before ?? 0,
      remoteRow.quantity_after ?? 0,
      remoteRow.reference_id || null,
      remoteRow.actor_id,
      remoteRow.actor_role,
      remoteRow.device_id || null,
      remoteRow.idempotency_key || null,
      remoteRow.notes || null,
      remoteRow.version ?? 1,
      remoteRow.created_at || new Date().toISOString()
    );
  },
};
