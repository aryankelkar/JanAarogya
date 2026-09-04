/**
 * Local-First Repository for Structured Digital Prescriptions.
 * Aligned with Architecture.md §4, §11 and Rules.md §3.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { Prescription, PrescriptionItem } from '../../types/domain';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../core/logger';

interface PrescriptionRow {
  id: string;
  encounter_id: string;
  patient_id: string;
  doctor_id: string;
  items: string;
  notes: string | null;
  created_at: string;
  synced_at: string | null;
}

function mapRowToPrescription(row: PrescriptionRow): Prescription {
  return {
    id: row.id,
    encounterId: row.encounter_id,
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    items: JSON.parse(row.items) as PrescriptionItem[],
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

const prescriptionSubscribers = new Set<() => void>();

export const prescriptionRepository = {
  /**
   * Subscribe to prescription changes (local mutations and inbound sync).
   */
  subscribe(callback: () => void): () => void {
    prescriptionSubscribers.add(callback);
    return () => prescriptionSubscribers.delete(callback);
  },

  notifySubscribers(): void {
    prescriptionSubscribers.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        logger.error('PrescriptionRepository', 'Subscriber callback error', { error: String(err) });
      }
    });
  },

  /**
   * Create and persist a structured digital prescription locally and enqueue for sync.
   */
  async create(data: {
    id?: string;
    patientId: string;
    doctorId: string;
    encounterId?: string;
    items: PrescriptionItem[];
    notes?: string;
  }): Promise<Prescription> {
    const id = data.id || `rx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    let encounterId = data.encounterId;

    const itemsJson = JSON.stringify(data.items);

    await withTransaction(async (db) => {
      // If no encounter provided, create a consultation encounter for this prescription
      if (!encounterId) {
        encounterId = `enc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await db.runAsync(
          `INSERT INTO encounters (id, patient_id, type, status, performed_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?);`,
          encounterId,
          data.patientId,
          'consultation',
          'completed',
          data.doctorId,
          now,
          now
        );

        await syncQueueRepository.enqueue(
          {
            entityType: 'encounters',
            entityId: encounterId,
            operation: 'insert',
            payload: {
              id: encounterId,
              patient_id: data.patientId,
              type: 'consultation',
              status: 'completed',
              performed_by: data.doctorId,
              created_at: now,
              updated_at: now,
            },
          },
          db
        );
      }

      await db.runAsync(
        `INSERT INTO prescriptions (id, encounter_id, patient_id, doctor_id, items, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?);`,
        id,
        encounterId,
        data.patientId,
        data.doctorId,
        itemsJson,
        data.notes || null,
        now
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'prescriptions',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            encounter_id: encounterId,
            patient_id: data.patientId,
            doctor_id: data.doctorId,
            items: data.items,
            notes: data.notes || null,
            created_at: now,
          },
        },
        db
      );
    });

    this.notifySubscribers();

    return {
      id,
      encounterId: encounterId!,
      patientId: data.patientId,
      doctorId: data.doctorId,
      items: data.items,
      notes: data.notes,
      createdAt: now,
    };
  },

  /**
   * Get all digital prescriptions in database.
   */
  async getAll(): Promise<Prescription[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PrescriptionRow>(
      `SELECT * FROM prescriptions ORDER BY created_at DESC;`
    );

    return rows.map(mapRowToPrescription);
  },

  /**
   * Get all digital prescriptions for a patient (alias).
   */
  async getByPatient(patientId: string): Promise<Prescription[]> {
    return this.getByPatientId(patientId);
  },

  /**
   * Get all digital prescriptions for a patient.
   */
  async getByPatientId(patientId: string): Promise<Prescription[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PrescriptionRow>(
      `SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY created_at DESC;`,
      patientId
    );

    return rows.map(mapRowToPrescription);
  },

  /**
   * Get prescription linked to an encounter.
   */
  async getByEncounterId(encounterId: string): Promise<Prescription | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<PrescriptionRow>(
      `SELECT * FROM prescriptions WHERE encounter_id = ?;`,
      encounterId
    );

    return row ? mapRowToPrescription(row) : null;
  },

  /**
   * Get prescription by ID.
   */
  async getById(id: string): Promise<Prescription | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<PrescriptionRow>(
      `SELECT * FROM prescriptions WHERE id = ?;`,
      id
    );

    return row ? mapRowToPrescription(row) : null;
  },

  /**
   * Apply remote inbound prescription row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any, options?: { suppressNotify?: boolean }): Promise<Prescription | null> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return null;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    let pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase.from('patients').select('*').eq('id', remoteRecord.patient_id).maybeSingle();
        if (remotePat) {
          const d = typeof remotePat.demographics === 'string' ? JSON.parse(remotePat.demographics) : (remotePat.demographics || {});
          await db.runAsync(
            `INSERT INTO patients (
              id, patient_identifier, first_name, last_name, age, gender, village, contact_number, abha_id,
              demographics, household_id, registered_by_asha_id, primary_facility_id, assigned_asha_id,
              pin_hash, pin_salt, failed_auth_attempts, lockout_until, version, is_deleted, created_at, updated_at, synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 0, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              patient_identifier = COALESCE(excluded.patient_identifier, patients.patient_identifier),
              first_name = excluded.first_name,
              last_name = excluded.last_name,
              age = excluded.age,
              gender = excluded.gender,
              village = excluded.village,
              contact_number = COALESCE(excluded.contact_number, patients.contact_number),
              abha_id = COALESCE(excluded.abha_id, patients.abha_id),
              demographics = excluded.demographics,
              household_id = COALESCE(excluded.household_id, patients.household_id),
              primary_facility_id = COALESCE(excluded.primary_facility_id, patients.primary_facility_id),
              assigned_asha_id = COALESCE(excluded.assigned_asha_id, patients.assigned_asha_id),
              version = excluded.version,
              updated_at = excluded.updated_at,
              synced_at = excluded.synced_at;`,
            remotePat.id,
            remotePat.patient_identifier || d.patientIdentifier || null,
            d.firstName || remotePat.first_name || '',
            d.lastName || remotePat.last_name || '',
            d.age || remotePat.age || 0,
            d.gender || remotePat.gender || 'other',
            d.village || remotePat.village || '',
            d.contactNumber || remotePat.contact_number || null,
            d.abhaId || remotePat.abha_id || null,
            JSON.stringify(d),
            remotePat.household_id || null,
            remotePat.registered_by_asha_id || 'remote',
            remotePat.primary_facility_id || null,
            remotePat.assigned_asha_id || null,
            d.pinHash || remotePat.pin_hash || null,
            d.pinSalt || remotePat.pin_salt || null,
            remotePat.version || 1,
            remotePat.created_at || now,
            remotePat.updated_at || now,
            now
          );
          pat = { id: remotePat.id };
        }
      } catch (err) {
        logger.warn('PrescriptionRepository', `Could not resolve parent patient ${remoteRecord.patient_id}`, { error: String(err) });
      }
    }

    if (!pat) {
      logger.warn('PrescriptionRepository', 'Missing parent patient for prescription, skipping insertion to preserve FK integrity', {
        table: 'prescriptions',
        operation: 'INSERT',
        childId: remoteRecord.id,
        patientId: remoteRecord.patient_id,
        reason: 'PARENT_NOT_HYDRATED',
      });
      return null;
    }

    // Verify parent encounter exists in SQLite
    let encounterId = remoteRecord.encounter_id || `enc_rx_${remoteRecord.id}`;
    let enc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
    if (!enc && process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remoteEnc } = await supabase.from('encounters').select('*').eq('id', encounterId).maybeSingle();
        if (remoteEnc) {
          await db.runAsync(
            `INSERT INTO encounters (
              id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              facility_id = excluded.facility_id,
              type = excluded.type,
              status = excluded.status,
              performed_by = excluded.performed_by,
              actor_type = excluded.actor_type,
              version = excluded.version,
              is_deleted = excluded.is_deleted,
              updated_at = excluded.updated_at,
              synced_at = excluded.synced_at;`,
            remoteEnc.id,
            remoteEnc.patient_id,
            remoteEnc.facility_id || null,
            remoteEnc.type || 'consultation',
            remoteEnc.status || 'completed',
            remoteEnc.performed_by || 'staff_remote',
            remoteEnc.actor_type || 'doctor',
            remoteEnc.version || 1,
            remoteEnc.created_at || now,
            remoteEnc.updated_at || now,
            now
          );
          enc = { id: remoteEnc.id };
        }
      } catch (err) {
        logger.warn('PrescriptionRepository', `Could not resolve parent encounter ${encounterId}`, { error: String(err) });
      }
    }

    // Fallback: create encounter locally for patient if not found
    if (!enc) {
      await db.runAsync(
        `INSERT INTO encounters (
          id, patient_id, facility_id, type, status, performed_by, actor_type, version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, NULL, 'consultation', 'completed', ?, 'doctor', 1, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        encounterId,
        remoteRecord.patient_id,
        remoteRecord.doctor_id || 'doctor_remote',
        remoteRecord.created_at || now,
        remoteRecord.created_at || now,
        now
      );
    }

    let itemsJson = '[]';
    if (typeof remoteRecord.items === 'string') {
      itemsJson = remoteRecord.items;
    } else if (Array.isArray(remoteRecord.items)) {
      itemsJson = JSON.stringify(remoteRecord.items);
    }

    await db.runAsync(
      `INSERT INTO prescriptions (
        id, encounter_id, patient_id, doctor_id, items, notes, created_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        encounter_id = excluded.encounter_id,
        patient_id = excluded.patient_id,
        doctor_id = excluded.doctor_id,
        items = excluded.items,
        notes = excluded.notes,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      encounterId,
      remoteRecord.patient_id,
      remoteRecord.doctor_id || 'doctor_remote',
      itemsJson,
      remoteRecord.notes || null,
      remoteRecord.created_at || now,
      now
    );

    if (!options?.suppressNotify) {
      this.notifySubscribers();
    }

    return this.getById(remoteRecord.id);
  },
};

