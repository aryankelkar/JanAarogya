/**
 * Pharmacy Dispensing & Prescription Fulfillment Repository.
 *
 * Implements atomic offline-first prescription medicine dispensing,
 * facility stock debit, stock transaction ledger creation,
 * idempotency token deduplication, Care Obligations integration,
 * and sync queue outbox staging.
 *
 * Aligned with Architecture.md §4, §7, §8, PRD.md §14, and Clinical Invariants.
 */

import { getDatabase, withTransaction } from '../database';
import {
  DispensingRecord,
  DispensingStatus,
  PharmacyFulfillment,
  PrescriptionItem,
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { auditEventRepository } from './auditEventRepository';
import { careObligationRepository } from './careObligationRepository';
import { deriveAvailabilityStatus } from './medicineRepository';
import { logger } from '../../core/logger';
import { supabase } from '../../services/supabaseClient';

export interface DispenseMedicineInput {
  prescriptionId: string;
  itemIndex: number;
  patientId: string;
  facilityId: string;
  medicineId: string;
  medicineName?: string;
  quantityPrescribed: number;
  quantityToDispense: number;
  chemistId: string;
  chemistName?: string;
  notes?: string;
  idempotencyKey?: string;
}

export interface DispenseMedicineResult {
  success: boolean;
  dispensingRecord?: DispensingRecord;
  remainingFacilityStock?: number;
  error?: string;
  idempotentDuplicate?: boolean;
}

const dispensingSubscribers = new Set<() => void>();

export const dispensingRepository = {
  /**
   * Subscribe to dispensing changes (local mutations and inbound sync).
   */
  subscribe(callback: () => void): () => void {
    dispensingSubscribers.add(callback);
    return () => dispensingSubscribers.delete(callback);
  },

  notifySubscribers(): void {
    dispensingSubscribers.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        logger.error('DispensingRepository', 'Subscriber callback error', { error: String(err) });
      }
    });
  },

  /**
   * Atomically dispense medication against a prescription item on device with SQLite transaction.
   */
  async dispenseMedicine(input: DispenseMedicineInput): Promise<DispenseMedicineResult> {
    const {
      prescriptionId,
      itemIndex,
      patientId,
      facilityId,
      medicineId,
      quantityPrescribed,
      quantityToDispense,
      chemistId,
      chemistName = 'Chemist',
      notes,
    } = input;

    const db = await getDatabase();
    const now = new Date().toISOString();
    const idempotencyKey = input.idempotencyKey || `idem_disp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    // 1. Pre-transaction Idempotency Check: Return existing record if already processed
    if (input.idempotencyKey) {
      const existing = await db.getFirstAsync<any>(
        'SELECT * FROM dispensing_records WHERE idempotency_key = ?;',
        input.idempotencyKey
      );
      if (existing) {
        logger.info('DispensingRepository', 'Idempotent duplicate request detected', { idempotencyKey });
        return {
          success: true,
          idempotentDuplicate: true,
          dispensingRecord: {
            id: existing.id,
            prescriptionId: existing.prescription_id,
            itemIndex: existing.item_index,
            patientId: existing.patient_id,
            facilityId: existing.facility_id,
            medicineId: existing.medicine_id,
            quantityPrescribed: existing.quantity_prescribed,
            quantityDispensed: existing.quantity_dispensed,
            quantityRemaining: existing.quantity_remaining,
            status: existing.status as DispensingStatus,
            dispensedById: existing.dispensed_by_id,
            dispensedByName: existing.dispensed_by_name,
            idempotencyKey: existing.idempotency_key,
            notes: existing.notes,
            version: existing.version,
            createdAt: existing.created_at,
            updatedAt: existing.updated_at,
          },
        };
      }
    }

    // 2. Pre-transaction Safety Verification: Patient Existence & Safety
    const patientRow = await db.getFirstAsync<{ id: string; is_deleted: number }>(
      'SELECT id, is_deleted FROM patients WHERE id = ?;',
      patientId
    );
    if (!patientRow) {
      return { success: false, error: `Wrong Patient Error: Patient ${patientId} not found in database.` };
    }
    if (patientRow.is_deleted === 1) {
      return { success: false, error: `Cannot dispense medication for deleted patient profile ${patientId}.` };
    }

    // 3. Pre-transaction Verification: Prescription Existence
    const rxRow = await db.getFirstAsync<{ id: string; patient_id: string; items: string }>(
      'SELECT id, patient_id, items FROM prescriptions WHERE id = ?;',
      prescriptionId
    );
    if (!rxRow) {
      return { success: false, error: `Prescription ${prescriptionId} does not exist.` };
    }
    if (rxRow.patient_id !== patientId) {
      return { success: false, error: `Prescription patient mismatch: ${rxRow.patient_id} vs ${patientId}.` };
    }

    const dispensingId = `dsp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const txId = `stx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const fmId = `fm_${facilityId}_${medicineId}`;

    let resultDispense!: DispensingRecord;
    let newFacilityStock = 0;

    try {
      await withTransaction(async (txDb) => {
        // 4. Fetch current facility medicine stock
        const stockRow = await txDb.getFirstAsync<any>(
          'SELECT * FROM facility_medicines WHERE facility_id = ? AND medicine_id = ?;',
          facilityId,
          medicineId
        );

        const currentStock = stockRow ? (stockRow.quantity_on_hand ?? stockRow.available_quantity ?? 0) : 0;
        const reorderLevel = stockRow?.reorder_level ?? 20;

        if (currentStock < quantityToDispense) {
          throw new Error(`INSUFFICIENT_STOCK: Requested ${quantityToDispense} units, but only ${currentStock} available on hand.`);
        }

        // 5. Calculate previous dispensations for this prescription item
        const sumRow = await txDb.getFirstAsync<{ total: number }>(
          'SELECT COALESCE(SUM(quantity_dispensed), 0) AS total FROM dispensing_records WHERE prescription_id = ? AND item_index = ?;',
          prescriptionId,
          itemIndex
        );

        const totalDispensedSoFar = sumRow?.total ?? 0;
        const newTotalDispensed = totalDispensedSoFar + quantityToDispense;

        if (newTotalDispensed > quantityPrescribed) {
          throw new Error(
            `DISPENSE_EXCEEDS_PRESCRIBED: Cannot dispense ${quantityToDispense} units. Total would be ${newTotalDispensed} / ${quantityPrescribed} prescribed.`
          );
        }

        const quantityRemaining = quantityPrescribed - newTotalDispensed;
        let dispenseStatus: DispensingStatus = 'PENDING';
        if (quantityRemaining === 0) {
          dispenseStatus = 'DISPENSED';
        } else if (quantityToDispense > 0) {
          dispenseStatus = 'PARTIALLY_DISPENSED';
        } else {
          dispenseStatus = 'UNAVAILABLE';
        }

        // 6. Deduct facility stock
        newFacilityStock = currentStock - quantityToDispense;
        const newStockStatus = deriveAvailabilityStatus(newFacilityStock, reorderLevel);
        const newStockVersion = (stockRow?.version ?? 0) + 1;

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
          facilityId,
          medicineId,
          newFacilityStock,
          newFacilityStock,
          reorderLevel,
          newStockStatus,
          now,
          newStockVersion,
          now
        );

        // 7. Insert Stock Transaction Ledger Record
        await txDb.runAsync(
          `INSERT INTO medicine_stock_transactions (id, facility_id, medicine_id, transaction_type, quantity, quantity_before, quantity_after, reference_id, actor_id, actor_role, idempotency_key, notes, version, created_at)
           VALUES (?, ?, ?, 'DISPENSE', ?, ?, ?, ?, ?, 'chemist', ?, ?, 1, ?);`,
          txId,
          facilityId,
          medicineId,
          -quantityToDispense,
          currentStock,
          newFacilityStock,
          dispensingId,
          chemistId,
          idempotencyKey,
          notes || null,
          now
        );

        // 8. Insert Dispensing Record
        await txDb.runAsync(
          `INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
          dispensingId,
          prescriptionId,
          itemIndex,
          patientId,
          facilityId,
          medicineId,
          quantityPrescribed,
          quantityToDispense,
          quantityRemaining,
          dispenseStatus,
          chemistId,
          chemistName,
          idempotencyKey,
          notes || null,
          now,
          now
        );

        // 9. Enqueue Outbound Dispensing Mutation to sync_queue
        // The authoritative server RPC (dispense_prescription_medicine) will process
        // the dispensing event and atomically update server stock and ledger.
        await syncQueueRepository.enqueue(
          {
            entityType: 'dispensing_records',
            entityId: dispensingId,
            operation: 'insert',
            payload: {
              id: dispensingId,
              prescription_id: prescriptionId,
              item_index: itemIndex,
              patient_id: patientId,
              facility_id: facilityId,
              medicine_id: medicineId,
              quantity_prescribed: quantityPrescribed,
              quantity_dispensed: quantityToDispense,
              quantity_remaining: quantityRemaining,
              status: dispenseStatus,
              dispensed_by_id: chemistId,
              dispensed_by_name: chemistName,
              idempotency_key: idempotencyKey,
              notes: notes || null,
              created_at: now,
              updated_at: now,
            },
            userId: chemistId,
          },
          txDb
        );

        resultDispense = {
          id: dispensingId,
          prescriptionId,
          itemIndex,
          patientId,
          facilityId,
          medicineId,
          quantityPrescribed,
          quantityDispensed: quantityToDispense,
          quantityRemaining,
          status: dispenseStatus,
          dispensedById: chemistId,
          dispensedByName: chemistName,
          idempotencyKey,
          notes,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
      });

      // 10. Record Audit Event
      await auditEventRepository.logEvent({
        actorId: chemistId,
        actorRole: 'chemist',
        eventType: 'MEDICINE_DISPENSED',
        entityType: 'dispensing_records',
        entityId: dispensingId,
        facilityId,
        metadata: {
          prescriptionId,
          medicineId,
          quantityDispensed: quantityToDispense,
          quantityRemaining: resultDispense.quantityRemaining,
          status: resultDispense.status,
        },
      });

      // 11. Care Obligations Integration: Deduplicated per prescription item
      const careObligationId = `obl_rx_${prescriptionId}_item_${itemIndex}`;
      if (resultDispense.status === 'PARTIALLY_DISPENSED' || resultDispense.status === 'UNAVAILABLE') {
        try {
          await careObligationRepository.upsertObligation({
            id: careObligationId,
            patientId,
            type: 'MEDICATION_ADHERENCE',
            status: 'PENDING',
            clinicalUrgency: 'high',
            priority: 60,
            title: `Medication Fulfillment Pending: ${input.medicineName || 'Prescription Item'}`,
            description: `${quantityToDispense} of ${quantityPrescribed} units dispensed. ${resultDispense.quantityRemaining} units remaining to fulfill.`,
            dueAt: new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString(),
            facilityId,
            assignedRole: 'patient',
            sourceEntity: 'dispensing_records',
            sourceEntityId: dispensingId,
            actionType: 'COMPLETE_MEDICATION_DISPENSING',
            metadata: {
              prescriptionId,
              medicineId,
              quantityRemaining: resultDispense.quantityRemaining,
            },
          });
        } catch (careErr) {
          logger.warn('DispensingRepository', 'Could not stage care obligation for partial dispensing', { error: String(careErr) });
        }
      } else if (resultDispense.status === 'DISPENSED') {
        try {
          // If a prior partial obligation existed, mark it completed
          await careObligationRepository.upsertObligation({
            id: careObligationId,
            patientId,
            type: 'MEDICATION_ADHERENCE',
            status: 'COMPLETED',
            clinicalUrgency: 'routine',
            priority: 10,
            title: `Medication Adherence Fulfilled: ${input.medicineName || 'Prescription Item'}`,
            description: `All ${quantityPrescribed} prescribed units have been dispensed.`,
            dueAt: new Date().toISOString(),
            facilityId,
            assignedRole: 'patient',
            sourceEntity: 'dispensing_records',
            sourceEntityId: dispensingId,
            actionType: 'COMPLETE_MEDICATION_DISPENSING',
          });
        } catch {
          // Non-fatal
        }
      }

      logger.info('DispensingRepository', 'Medication dispensed successfully', {
        prescriptionId,
        medicineId,
        quantityDispensed: quantityToDispense,
        status: resultDispense.status,
      });

      this.notifySubscribers();

      return {
        success: true,
        dispensingRecord: resultDispense,
        remainingFacilityStock: newFacilityStock,
      };
    } catch (err: any) {
      logger.error('DispensingRepository', 'Failed to dispense medication', { error: String(err) });
      return {
        success: false,
        error: err.message || 'Dispensing transaction failed.',
      };
    }
  },

  /**
   * Get all dispensing records for a prescription.
   */
  async getByPrescriptionId(prescriptionId: string): Promise<DispensingRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT d.*, m.generic_name, m.brand_name, m.strength
       FROM dispensing_records d
       LEFT JOIN medicines m ON m.id = d.medicine_id
       WHERE d.prescription_id = ?
       ORDER BY d.created_at ASC;`,
      prescriptionId
    );

    return rows.map((r) => ({
      id: r.id,
      prescriptionId: r.prescription_id,
      itemIndex: r.item_index,
      patientId: r.patient_id,
      facilityId: r.facility_id,
      medicineId: r.medicine_id,
      quantityPrescribed: r.quantity_prescribed,
      quantityDispensed: r.quantity_dispensed,
      quantityRemaining: r.quantity_remaining,
      status: r.status as DispensingStatus,
      dispensedById: r.dispensed_by_id,
      dispensedByName: r.dispensed_by_name,
      idempotencyKey: r.idempotency_key,
      notes: r.notes,
      version: r.version,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncedAt: r.synced_at,
      medicine: r.generic_name
        ? {
            id: r.medicine_id,
            genericName: r.generic_name,
            brandName: r.brand_name,
            strength: r.strength,
            dosageForm: '',
            category: '',
            isEssential: true,
          }
        : undefined,
    }));
  },

  /**
   * Get full fulfillment state for a prescription (comparing prescribed items vs dispensed totals).
   */
  /**
   * Batched retrieval of fulfillments for multiple prescriptions.
   */
  async getFulfillmentsForPrescriptions(prescriptionIds: string[]): Promise<Record<string, PharmacyFulfillment>> {
    const map: Record<string, PharmacyFulfillment> = {};
    if (!prescriptionIds || prescriptionIds.length === 0) return map;
    await Promise.all(
      prescriptionIds.map(async (id) => {
        try {
          const ful = await this.getPrescriptionFulfillment(id);
          if (ful) map[id] = ful;
        } catch {}
      })
    );
    return map;
  },

  async getPrescriptionFulfillment(prescriptionId: string): Promise<PharmacyFulfillment | null> {
    const db = await getDatabase();
    const rx = await db.getFirstAsync<any>('SELECT * FROM prescriptions WHERE id = ?;', prescriptionId);
    if (!rx) return null;

    let items: PrescriptionItem[] = [];
    try {
      items = JSON.parse(rx.items);
    } catch {
      items = [];
    }

    const dispensingHistory = await this.getByPrescriptionId(prescriptionId);

    const fulfillmentItems = items.map((item, idx) => {
      // Find matching dispensing records by itemIndex, medicine name, notes, or sole item
      const records = dispensingHistory.filter(
        (d) =>
          Number(d.itemIndex) === Number(idx) ||
          (item.medicineName &&
            d.medicine?.genericName &&
            d.medicine.genericName.toLowerCase().includes(item.medicineName.toLowerCase())) ||
          (item.medicineName &&
            d.notes &&
            d.notes.toLowerCase().includes(item.medicineName.toLowerCase())) ||
          (items.length === 1 && dispensingHistory.length >= 1)
      );
      const totalDispensed = records.reduce((sum, r) => sum + r.quantityDispensed, 0);

      // Determine authoritative prescribed quantity from records or item duration
      const authoritativePrescribed =
        records.length > 0 && records[0].quantityPrescribed > 0
          ? records[0].quantityPrescribed
          : (item.durationDays || 5) * 2;

      const lastRecord = records.length > 0 ? records[records.length - 1] : undefined;
      const minRemaining =
        records.length > 0
          ? Math.min(...records.map((r) => r.quantityRemaining))
          : Math.max(0, authoritativePrescribed - totalDispensed);

      let status: DispensingStatus = 'PENDING';
      if (
        records.some((r) => r.status === 'DISPENSED') ||
        (records.length > 0 && minRemaining === 0 && totalDispensed > 0) ||
        (records.length > 0 && totalDispensed >= authoritativePrescribed && totalDispensed > 0)
      ) {
        status = 'DISPENSED';
      } else if (totalDispensed > 0 || records.some((r) => r.status === 'PARTIALLY_DISPENSED')) {
        status = 'PARTIALLY_DISPENSED';
      }

      return {
        itemIndex: idx,
        medicineName: item.medicineName,
        dosage: item.dosage,
        frequency: item.frequency,
        durationDays: item.durationDays,
        instructions: item.instructions,
        quantityPrescribed: authoritativePrescribed,
        quantityDispensed: totalDispensed,
        quantityRemaining: minRemaining,
        status,
        lastDispensedAt: lastRecord?.createdAt,
        dispensedByName: lastRecord?.dispensedByName,
      };
    });

    let overallStatus: DispensingStatus = 'PENDING';
    const allDispensed = fulfillmentItems.every((i) => i.status === 'DISPENSED');
    const someDispensed = fulfillmentItems.some((i) => i.status === 'DISPENSED' || i.status === 'PARTIALLY_DISPENSED');

    if (allDispensed && fulfillmentItems.length > 0) {
      overallStatus = 'DISPENSED';
    } else if (someDispensed) {
      overallStatus = 'PARTIALLY_DISPENSED';
    }

    return {
      prescriptionId,
      patientId: rx.patient_id,
      facilityId: rx.facility_id,
      items: fulfillmentItems,
      overallStatus,
    };
  },

  /**
   * Get all pending / active prescriptions for a facility queue.
   */
  async getPrescriptionsForFacility(facilityId: string): Promise<any[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT pr.*, p.first_name, p.last_name, p.age, p.gender, p.village, p.patient_identifier, p.contact_number, p.demographics
       FROM prescriptions pr
       JOIN patients p ON p.id = pr.patient_id
       WHERE (pr.facility_id = ? OR pr.facility_id IS NULL)
       ORDER BY pr.created_at DESC;`,
      facilityId
    );

    const results = [];
    for (const row of rows) {
      let items: PrescriptionItem[] = [];
      try {
        items = JSON.parse(row.items);
      } catch {
        items = [];
      }

      let parsedDemographics: any = {};
      try {
        parsedDemographics = JSON.parse(row.demographics);
      } catch {
        parsedDemographics = {};
      }

      const fulfillment = await this.getPrescriptionFulfillment(row.id);

      results.push({
        id: row.id,
        encounterId: row.encounter_id,
        patientId: row.patient_id,
        doctorId: row.doctor_id,
        facilityId: row.facility_id,
        items,
        notes: row.notes,
        createdAt: row.created_at,
        patient: {
          id: row.patient_id,
          patientIdentifier: row.patient_identifier || parsedDemographics.patientIdentifier,
          demographics: {
            firstName: row.first_name || parsedDemographics.firstName || 'Patient',
            lastName: row.last_name || parsedDemographics.lastName || '',
            age: row.age ?? parsedDemographics.age ?? 0,
            gender: row.gender || parsedDemographics.gender || 'other',
            village: row.village || parsedDemographics.village || 'Village',
            contactNumber: row.contact_number || parsedDemographics.contactNumber,
          },
        },
        fulfillment,
      });
    }

    return results;
  },

  /**
   * Apply remote dispensing record from Supabase sync.
   */
  async applyRemoteUpdate(remoteRow: any): Promise<void> {
    if (!remoteRow || !remoteRow.id) return;
    const db = await getDatabase();

    // 1. Verify parent prescription exists in SQLite
    let rx = await db.getFirstAsync<{ id: string }>(`SELECT id FROM prescriptions WHERE id = ?;`, remoteRow.prescription_id);
    if (!rx && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteRx } = await supabase.from('prescriptions').select('*').eq('id', remoteRow.prescription_id).maybeSingle();
        if (remoteRx) {
          const { prescriptionRepository } = await import('./prescriptionRepository');
          await prescriptionRepository.applyRemoteUpdate(remoteRx);
          rx = { id: remoteRx.id };
        }
      } catch (rxErr) {
        logger.warn('DispensingRepository', `Could not resolve parent prescription ${remoteRow.prescription_id}`, { error: String(rxErr) });
      }
    }

    if (!rx) {
      logger.warn('DispensingRepository', 'Parent prescription missing for dispensing record, deferring to preserve FK integrity', {
        recordId: remoteRow.id,
        prescriptionId: remoteRow.prescription_id,
        table: 'dispensing_records',
        reason: 'DEPENDENCY_BLOCKED',
      });
      return;
    }

    // 2. Verify facility exists in SQLite
    let fac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRow.facility_id);
    if (!fac && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteFac } = await supabase.from('facilities').select('*').eq('id', remoteRow.facility_id).maybeSingle();
        if (remoteFac) {
          const { facilityRepository } = await import('./facilityRepository');
          await facilityRepository.upsert(remoteFac);
          fac = { id: remoteFac.id };
        }
      } catch (facErr) {
        logger.warn('DispensingRepository', `Could not resolve facility ${remoteRow.facility_id}`, { error: String(facErr) });
      }
    }

    if (!fac) {
      // Auto-seed default facilities if missing
      try {
        const { facilityRepository } = await import('./facilityRepository');
        await facilityRepository.seedDefaultFacilities();
        fac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRow.facility_id);
      } catch {}
    }

    // 3. Verify medicine exists in SQLite
    let med = await db.getFirstAsync<{ id: string }>(`SELECT id FROM medicines WHERE id = ?;`, remoteRow.medicine_id);
    if (!med) {
      try {
        const { medicineRepository } = await import('./medicineRepository');
        await medicineRepository.seedBaseline();
        med = await db.getFirstAsync<{ id: string }>(`SELECT id FROM medicines WHERE id = ?;`, remoteRow.medicine_id);
      } catch {}
    }

    if (!med && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteMed } = await supabase.from('medicines').select('*').eq('id', remoteRow.medicine_id).maybeSingle();
        if (remoteMed) {
          await db.runAsync(
            `INSERT OR IGNORE INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1);`,
            remoteMed.id,
            remoteMed.generic_name,
            remoteMed.brand_name || remoteMed.generic_name,
            remoteMed.strength || '500mg',
            remoteMed.dosage_form || 'tablet',
            remoteMed.category || 'general',
            remoteMed.therapeutic_class || 'General'
          );
          med = { id: remoteMed.id };
        }
      } catch (medErr) {
        logger.warn('DispensingRepository', `Could not resolve medicine ${remoteRow.medicine_id}`, { error: String(medErr) });
      }
    }

    // If facility or medicine are still genuinely missing, create minimal placeholder to preserve clinical dispensing record
    if (!fac) {
      await db.runAsync(
        `INSERT OR IGNORE INTO facilities (id, name, type, district, taluka, block)
         VALUES (?, 'Health Facility', 'SUB_DISTRICT_HOSPITAL', 'Maharashtra', 'General', 'General');`,
        remoteRow.facility_id
      );
    }

    if (!med) {
      await db.runAsync(
        `INSERT OR IGNORE INTO medicines (id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential)
         VALUES (?, 'Prescribed Medicine', 'Prescribed Medicine', 'Standard', 'tablet', 'essential', 'General', 1);`,
        remoteRow.medicine_id
      );
    }

    await db.runAsync(
      `INSERT INTO dispensing_records (id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         quantity_dispensed = excluded.quantity_dispensed,
         quantity_remaining = excluded.quantity_remaining,
         status = excluded.status,
         updated_at = excluded.updated_at,
         synced_at = excluded.synced_at;`,
      remoteRow.id,
      remoteRow.prescription_id,
      remoteRow.item_index ?? 0,
      remoteRow.patient_id,
      remoteRow.facility_id,
      remoteRow.medicine_id,
      remoteRow.quantity_prescribed,
      remoteRow.quantity_dispensed,
      remoteRow.quantity_remaining,
      remoteRow.status,
      remoteRow.dispensed_by_id,
      remoteRow.dispensed_by_name || null,
      remoteRow.idempotency_key || null,
      remoteRow.notes || null,
      remoteRow.version ?? 1,
      remoteRow.created_at || new Date().toISOString(),
      remoteRow.updated_at || new Date().toISOString(),
      new Date().toISOString()
    );
    this.notifySubscribers();
  },
};
