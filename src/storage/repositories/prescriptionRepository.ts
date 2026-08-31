/**
 * Local-First Repository for Structured Digital Prescriptions.
 * Aligned with Architecture.md §4, §11 and Rules.md §3.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { Prescription, PrescriptionItem } from '../../types/domain';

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

export const prescriptionRepository = {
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
  async applyRemoteUpdate(remoteRecord: any): Promise<Prescription | null> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return null;
    const db = await getDatabase();
    const now = new Date().toISOString();

    let itemsJson = '[]';
    if (typeof remoteRecord.items === 'string') {
      itemsJson = remoteRecord.items;
    } else if (Array.isArray(remoteRecord.items)) {
      itemsJson = JSON.stringify(remoteRecord.items);
    }

    await db.runAsync(
      `INSERT OR REPLACE INTO prescriptions (
        id, encounter_id, patient_id, doctor_id, items, notes, created_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      remoteRecord.id,
      remoteRecord.encounter_id || '',
      remoteRecord.patient_id,
      remoteRecord.doctor_id || 'doctor_remote',
      itemsJson,
      remoteRecord.notes || null,
      remoteRecord.created_at || now,
      now
    );

    return this.getById(remoteRecord.id);
  },
};

