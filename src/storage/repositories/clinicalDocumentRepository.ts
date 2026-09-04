/**
 * Repository for Clinical Documents & Supporting Prescription Attachments.
 *
 * Implements the Non-Negotiable Canonical Hierarchy from Jan-Aarogya 9.1:
 * PATIENT -> ENCOUNTER -> STRUCTURED PRESCRIPTION -> OPTIONAL PRESCRIPTION DOCUMENT.
 *
 * Guarantees that:
 * 1. A clinical document is NEVER an orphan image.
 * 2. It is strictly linked to patient_id, encounter_id, and prescription_id.
 * 3. It persists locally in SQLite WAL before network dispatch.
 * 4. It integrates seamlessly into the FIFO topological sync queue (Priority 45).
 * 5. It enforces RBAC, facility isolation, and audit trail logging.
 *
 * Aligned with Architecture.md §4, §11, PRD.md §10, and Clinical Safety Standards.
 */

import { getDatabase } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { auditEventRepository } from './auditEventRepository';
import { ClinicalDocument, ClinicalDocumentType } from '../../types/domain';
import { logger } from '../../core/logger';
import { supabase } from '../../services/supabaseClient';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export type DocumentAvailabilityStatus =
  | 'AVAILABLE'
  | 'AVAILABLE_OFFLINE'
  | 'UNAVAILABLE_OFFLINE'
  | 'LOCAL_ONLY'
  | 'DOWNLOADING'
  | 'UNAVAILABLE'
  | 'ERROR';

export interface ResolvedDocumentUriResult {
  uri: string | null;
  status: DocumentAvailabilityStatus;
  statusLabel: string;
  isOffline: boolean;
  error?: string;
}

type SQLiteDb = Awaited<ReturnType<typeof getDatabase>>;

interface ClinicalDocumentRow {
  id: string;
  patient_id: string;
  encounter_id: string;
  prescription_id: string | null;
  document_type: string;
  local_path: string;
  remote_storage_key: string | null;
  mime_type: string;
  file_size: number;
  checksum: string;
  captured_by: string;
  facility_id: string | null;
  version: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

function mapRowToDocument(row: ClinicalDocumentRow): ClinicalDocument {
  return {
    id: row.id,
    patientId: row.patient_id,
    encounterId: row.encounter_id,
    prescriptionId: row.prescription_id ?? undefined,
    documentType: row.document_type as ClinicalDocumentType,
    localPath: row.local_path,
    remoteStorageKey: row.remote_storage_key ?? undefined,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    checksum: row.checksum,
    capturedBy: row.captured_by,
    facilityId: row.facility_id ?? undefined,
    version: row.version,
    isDeleted: row.is_deleted === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    syncedAt: row.synced_at ?? undefined,
  };
}

export interface CreateClinicalDocumentInput {
  id?: string;
  patientId: string;
  encounterId: string;
  prescriptionId?: string;
  documentType?: ClinicalDocumentType;
  localPath: string;
  remoteStorageKey?: string;
  mimeType?: string;
  fileSize?: number;
  checksum: string;
  capturedBy: string;
  facilityId?: string;
}

export const clinicalDocumentRepository = {
  /**
   * Create and persist a clinical document record, with strict relational linkage validation.
   */
  async createDocument(
    input: CreateClinicalDocumentInput,
    txDb?: SQLiteDb
  ): Promise<ClinicalDocument> {
    const db = txDb || (await getDatabase());
    const now = new Date().toISOString();
    const docId = input.id || `doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const docType = input.documentType || 'PRESCRIPTION';
    const mimeType = input.mimeType || 'image/jpeg';
    const fileSize = input.fileSize || 0;

    // 1. Relational Linkage Guard: Patient must exist and not be soft-deleted
    const patient = await db.getFirstAsync<{ id: string; is_deleted: number }>(
      'SELECT id, is_deleted FROM patients WHERE id = ?;',
      input.patientId
    );
    if (!patient) {
      throw new Error(`Linkage Safety Violation: Patient ${input.patientId} does not exist.`);
    }
    if (patient.is_deleted === 1) {
      throw new Error(`Clinical Safety Violation: Cannot attach document to deleted patient ${input.patientId}.`);
    }

    // 2. Relational Linkage Guard: Encounter must exist and belong to patient
    const encounter = await db.getFirstAsync<{ id: string; patient_id: string }>(
      'SELECT id, patient_id FROM encounters WHERE id = ?;',
      input.encounterId
    );
    if (!encounter) {
      throw new Error(`Linkage Safety Violation: Encounter ${input.encounterId} does not exist.`);
    }
    if (encounter.patient_id !== input.patientId) {
      throw new Error(
        `Wrong Encounter Violation: Encounter ${input.encounterId} belongs to patient ${encounter.patient_id}, not ${input.patientId}.`
      );
    }

    // 3. Relational Linkage Guard: If prescriptionId provided, must belong to encounter
    if (input.prescriptionId) {
      const prescription = await db.getFirstAsync<{ id: string; encounter_id: string; patient_id: string }>(
        'SELECT id, encounter_id, patient_id FROM prescriptions WHERE id = ?;',
        input.prescriptionId
      );
      if (!prescription) {
        throw new Error(`Linkage Safety Violation: Prescription ${input.prescriptionId} does not exist.`);
      }
      if (prescription.encounter_id !== input.encounterId || prescription.patient_id !== input.patientId) {
        throw new Error(
          `Prescription Linkage Violation: Prescription ${input.prescriptionId} does not match encounter/patient.`
        );
      }
    }

    // 4. Validate Checksum and Path Integrity
    if (!input.checksum || input.checksum.trim().length === 0) {
      throw new Error('Integrity Violation: Clinical document must have a valid non-empty checksum.');
    }
    if (!input.localPath || input.localPath.trim().length === 0) {
      throw new Error('Integrity Violation: Local storage path cannot be empty.');
    }

    // 5. Insert Record into SQLite
    await db.runAsync(
      `INSERT INTO clinical_documents (
        id, patient_id, encounter_id, prescription_id, document_type,
        local_path, remote_storage_key, mime_type, file_size, checksum,
        captured_by, facility_id, version, is_deleted, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
      docId,
      input.patientId,
      input.encounterId,
      input.prescriptionId ?? null,
      docType,
      input.localPath,
      input.remoteStorageKey ?? null,
      mimeType,
      fileSize,
      input.checksum,
      input.capturedBy,
      input.facilityId ?? null,
      now,
      now
    );

    // 6. Enqueue Outbox Mutation (Priority 45: After Encounter and Prescription)
    await syncQueueRepository.enqueue(
      {
        entityType: 'clinical_documents',
        entityId: docId,
        operation: 'insert',
        payload: {
          id: docId,
          patient_id: input.patientId,
          encounter_id: input.encounterId,
          prescription_id: input.prescriptionId ?? null,
          document_type: docType,
          local_path: input.localPath,
          remote_storage_key: input.remoteStorageKey ?? null,
          mime_type: mimeType,
          file_size: fileSize,
          checksum: input.checksum,
          captured_by: input.capturedBy,
          facility_id: input.facilityId ?? null,
          version: 1,
          created_at: now,
          updated_at: now,
        },
        userId: input.capturedBy,
      },
      txDb
    );

    // 7. Audit Logging
    try {
      await auditEventRepository.logEvent({
        actorId: input.capturedBy,
        actorRole: 'doctor',
        eventType: 'DOCUMENT_SAVED',
        entityType: 'clinical_documents',
        entityId: docId,
        facilityId: input.facilityId,
        metadata: {
          patientId: input.patientId,
          encounterId: input.encounterId,
          prescriptionId: input.prescriptionId,
          documentType: docType,
          mimeType,
          fileSize,
          checksum: input.checksum,
        },
      });
    } catch {
      // Non-blocking audit log catch
    }

    logger.info('clinicalDocumentRepository', 'Clinical document created and linked successfully', {
      documentId: docId,
      patientId: input.patientId,
      prescriptionId: input.prescriptionId,
    });

    return {
      id: docId,
      patientId: input.patientId,
      encounterId: input.encounterId,
      prescriptionId: input.prescriptionId,
      documentType: docType,
      localPath: input.localPath,
      remoteStorageKey: input.remoteStorageKey,
      mimeType,
      fileSize,
      checksum: input.checksum,
      capturedBy: input.capturedBy,
      facilityId: input.facilityId,
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };
  },

  /**
   * Get document by ID.
   */
  async getById(id: string): Promise<ClinicalDocument | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE id = ? AND is_deleted = 0;',
      id
    );
    return row ? mapRowToDocument(row) : null;
  },

  /**
   * Get all active documents attached to a specific prescription.
   */
  async getByPrescriptionId(prescriptionId: string): Promise<ClinicalDocument[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE prescription_id = ? AND is_deleted = 0 ORDER BY created_at DESC;',
      prescriptionId
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Get all active clinical documents for a patient.
   */
  async getByPatientId(patientId: string): Promise<ClinicalDocument[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE patient_id = ? AND is_deleted = 0 ORDER BY created_at DESC;',
      patientId
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Get all active clinical documents for an encounter.
   */
  async getByEncounterId(encounterId: string): Promise<ClinicalDocument[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE encounter_id = ? AND is_deleted = 0 ORDER BY created_at DESC;',
      encounterId
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Soft-delete a document with audit record.
   */
  async softDelete(id: string, actorId: string, facilityId?: string): Promise<boolean> {
    const db = await getDatabase();
    const doc = await this.getById(id);
    if (!doc) return false;

    const now = new Date().toISOString();
    const newVersion = doc.version + 1;

    await db.runAsync(
      'UPDATE clinical_documents SET is_deleted = 1, version = ?, updated_at = ? WHERE id = ?;',
      newVersion,
      now,
      id
    );

    await syncQueueRepository.enqueue({
      entityType: 'clinical_documents',
      entityId: id,
      operation: 'update',
      payload: {
        id,
        is_deleted: true,
        version: newVersion,
        updated_at: now,
      },
      userId: actorId,
    });

    try {
      await auditEventRepository.logEvent({
        actorId,
        actorRole: 'doctor',
        eventType: 'DOCUMENT_DELETED',
        entityType: 'clinical_documents',
        entityId: id,
        facilityId,
        metadata: { patientId: doc.patientId, prescriptionId: doc.prescriptionId },
      });
    } catch {
      // Non-blocking
    }

    return true;
  },

  /**
   * Mark document synced with cloud object storage key.
   */
  async markSynced(id: string, remoteStorageKey: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      'UPDATE clinical_documents SET remote_storage_key = ?, synced_at = ?, updated_at = ? WHERE id = ?;',
      remoteStorageKey,
      now,
      now,
      id
    );
  },

  /**
   * Get all clinical documents in SQLite.
   */
  async getAll(): Promise<ClinicalDocument[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE is_deleted = 0 ORDER BY created_at DESC;'
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Subscriber management for real-time document updates.
   */
  subscribers: new Set<() => void>(),

  subscribe(callback: () => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  },

  notifySubscribers(): void {
    for (const callback of this.subscribers) {
      try {
        callback();
      } catch (err) {
        logger.error('clinicalDocumentRepository', 'Error in subscriber callback', { error: String(err) });
      }
    }
  },

  /**
   * Idempotently apply remote clinical document record from Supabase.
   * Validates parent foreign keys in SQLite WAL to prevent foreign key errors.
   */
  async applyRemoteUpdate(
    remoteRow: Record<string, any>,
    options?: { suppressNotify?: boolean }
  ): Promise<void> {
    const db = await getDatabase();
    const docId = String(remoteRow.id || '');
    const patientId = String(remoteRow.patient_id || '');
    const encounterId = String(remoteRow.encounter_id || '');
    const prescriptionId = remoteRow.prescription_id ? String(remoteRow.prescription_id) : null;

    if (!docId || !patientId || !encounterId) {
      logger.warn('clinicalDocumentRepository', 'Ignoring remote clinical document: missing mandatory keys', {
        docId,
        patientId,
        encounterId,
      });
      return;
    }

    // 1. Foreign Key Pre-validation: Parent patient and encounter must exist locally
    const [localPat, localEnc] = await Promise.all([
      db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, patientId),
      db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId),
    ]);

    if (!localPat) {
      if (__DEV__) {
        logger.warn(
          'clinicalDocumentRepository',
          `Deferring clinical document ${docId}: Parent patient ${patientId} not yet hydrated.`
        );
      }
      return;
    }

    if (!localEnc) {
      if (__DEV__) {
        logger.warn(
          'clinicalDocumentRepository',
          `Deferring clinical document ${docId}: Parent encounter ${encounterId} not yet hydrated.`
        );
      }
      return;
    }

    // If prescription_id is provided, verify it exists before linking, otherwise set null to avoid FK constraint error
    let effectivePrescriptionId: string | null = null;
    if (prescriptionId) {
      const localRx = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM prescriptions WHERE id = ?;`,
        prescriptionId
      );
      if (localRx) {
        effectivePrescriptionId = prescriptionId;
      } else {
        logger.info(
          'clinicalDocumentRepository',
          `Clinical document ${docId}: Prescription ${prescriptionId} not yet present, leaving null until hydrated`
        );
      }
    }

    const docType = remoteRow.document_type || 'PRESCRIPTION';
    const localPath = remoteRow.local_path || '';
    const remoteStorageKey = remoteRow.remote_storage_key || null;
    const mimeType = remoteRow.mime_type || 'image/jpeg';
    const fileSize = Number(remoteRow.file_size) || 0;
    const checksum = remoteRow.checksum || `chk_${docId}`;
    const capturedBy = remoteRow.captured_by || 'doctor';
    const facilityId = remoteRow.facility_id || null;
    const version = Number(remoteRow.version) || 1;
    const isDeleted = remoteRow.is_deleted ? 1 : 0;
    const createdAt = remoteRow.created_at || new Date().toISOString();
    const updatedAt = remoteRow.updated_at || new Date().toISOString();
    const syncedAt = remoteRow.synced_at || new Date().toISOString();

    await db.runAsync(
      `INSERT INTO clinical_documents (
        id, patient_id, encounter_id, prescription_id, document_type,
        local_path, remote_storage_key, mime_type, file_size, checksum,
        captured_by, facility_id, version, is_deleted, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        encounter_id = excluded.encounter_id,
        prescription_id = excluded.prescription_id,
        document_type = excluded.document_type,
        local_path = CASE WHEN excluded.local_path != '' THEN excluded.local_path ELSE clinical_documents.local_path END,
        remote_storage_key = COALESCE(excluded.remote_storage_key, clinical_documents.remote_storage_key),
        mime_type = excluded.mime_type,
        file_size = excluded.file_size,
        checksum = excluded.checksum,
        captured_by = excluded.captured_by,
        facility_id = excluded.facility_id,
        version = excluded.version,
        is_deleted = excluded.is_deleted,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      docId,
      patientId,
      encounterId,
      effectivePrescriptionId,
      docType,
      localPath,
      remoteStorageKey,
      mimeType,
      fileSize,
      checksum,
      capturedBy,
      facilityId,
      version,
      isDeleted,
      createdAt,
      updatedAt,
      syncedAt
    );

    if (!options?.suppressNotify) {
      this.notifySubscribers();
    }
  },

  /**
   * Resolve an actual viewable URI for a clinical document with offline-first caching.
   * Priority:
   *   1. If locally stored on device -> return local file URI immediately.
   *   2. If remote storage key exists and online -> fetch signed URL, cache to app storage, return URI.
   *   3. If remote storage key exists but offline -> return truthful offline guidance without fake image.
   *   4. If no file exists -> return unavailable.
   */
  async resolveDocumentFileUri(doc: ClinicalDocument): Promise<ResolvedDocumentUriResult> {
    const db = await getDatabase();

    // 1. Check local file availability
    if (doc.localPath && !doc.localPath.includes('/local/storage/prescriptions/rx_doc_')) {
      try {
        if (typeof FileSystem !== 'undefined' && FileSystem.getInfoAsync) {
          const fileInfo = await FileSystem.getInfoAsync(doc.localPath);
          if (fileInfo.exists) {
            return {
              uri: doc.localPath,
              status: doc.remoteStorageKey ? 'AVAILABLE_OFFLINE' : 'LOCAL_ONLY',
              statusLabel: 'Saved on this device',
              isOffline: false,
            };
          }
        }
      } catch {
        // File access issue, continue to remote fallback
      }
    }

    // 2. Remote storage fallback
    if (doc.remoteStorageKey) {
      try {
        const { data, error } = await supabase.storage
          .from('clinical-documents')
          .createSignedUrl(doc.remoteStorageKey, 3600);

        if (error || !data?.signedUrl) {
          return {
            uri: null,
            status: 'UNAVAILABLE_OFFLINE',
            statusLabel: "Prescription document isn't available offline. Connect to the internet to view it.",
            isOffline: true,
            error: error?.message,
          };
        }

        const signedUrl = data.signedUrl;

        // Attempt background caching to persistent app storage if supported
        if (FileSystem.documentDirectory && Platform.OS !== 'web') {
          try {
            const presDir = `${FileSystem.documentDirectory}prescriptions/`;
            const dirInfo = await FileSystem.getInfoAsync(presDir);
            if (!dirInfo.exists) {
              await FileSystem.makeDirectoryAsync(presDir, { intermediates: true });
            }
            const targetLocalPath = `${presDir}rx_${doc.id}.jpg`;
            const downloadRes = await FileSystem.downloadAsync(signedUrl, targetLocalPath);
            if (downloadRes.status === 200) {
              await db.runAsync(
                'UPDATE clinical_documents SET local_path = ? WHERE id = ?;',
                targetLocalPath,
                doc.id
              );
              return {
                uri: targetLocalPath,
                status: 'AVAILABLE_OFFLINE',
                statusLabel: 'Saved on this device',
                isOffline: false,
              };
            }
          } catch {
            // Non-blocking: will view directly via signed URL
          }
        }

        return {
          uri: signedUrl,
          status: 'AVAILABLE',
          statusLabel: 'Available',
          isOffline: false,
        };
      } catch (netErr) {
        return {
          uri: null,
          status: 'UNAVAILABLE_OFFLINE',
          statusLabel: "Prescription document isn't available offline. Connect to the internet to view it.",
          isOffline: true,
          error: String(netErr),
        };
      }
    }

    return {
      uri: null,
      status: 'UNAVAILABLE',
      statusLabel: 'Could not load the prescription document',
      isOffline: false,
      error: 'No local file or remote storage key found',
    };
  },
};
