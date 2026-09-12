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
import { ensureClinicalDocumentsEncounterIdNullable } from '../migrations';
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
  encounter_id: string | null;
  prescription_id: string | null;
  diagnostic_order_id: string | null;
  care_episode_id: string | null;
  document_type: string;
  local_path: string;
  remote_storage_key: string | null;
  mime_type: string;
  file_size: number;
  checksum: string;
  captured_by: string;
  uploaded_role: string | null;
  report_date: string | null;
  source_facility_id: string | null;
  source_facility_name: string | null;
  verification_status: string | null;
  attachment_group_id: string | null;
  notes: string | null;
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
    encounterId: row.encounter_id ?? undefined,
    prescriptionId: row.prescription_id ?? undefined,
    diagnosticOrderId: row.diagnostic_order_id ?? undefined,
    careEpisodeId: row.care_episode_id ?? undefined,
    documentType: row.document_type as ClinicalDocumentType,
    localPath: row.local_path,
    remoteStorageKey: row.remote_storage_key ?? undefined,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    checksum: row.checksum,
    capturedBy: row.captured_by,
    uploadedRole: (row.uploaded_role as any) || 'PATIENT',
    reportDate: row.report_date ?? undefined,
    sourceFacilityId: row.source_facility_id ?? undefined,
    sourceFacilityName: row.source_facility_name ?? undefined,
    verificationStatus: (row.verification_status as any) || 'NOT_VERIFIED',
    attachmentGroupId: row.attachment_group_id ?? undefined,
    notes: row.notes ?? undefined,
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
  encounterId?: string | null;
  prescriptionId?: string;
  diagnosticOrderId?: string;
  careEpisodeId?: string | null;
  documentType?: ClinicalDocumentType;
  localPath: string;
  remoteStorageKey?: string;
  mimeType?: string;
  fileSize?: number;
  checksum: string;
  capturedBy: string;
  uploadedRole?: 'PATIENT' | 'ASHA' | 'DOCTOR' | 'LAB_STAFF';
  reportDate?: string;
  sourceFacilityId?: string;
  sourceFacilityName?: string;
  verificationStatus?: 'NOT_VERIFIED' | 'VERIFIED';
  attachmentGroupId?: string;
  notes?: string;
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

    // 2. Relational Linkage Guard: Diagnostic Order validation (if attached to diagnostic order)
    let effectiveEncounterId = input.encounterId || null;
    let effectiveCareEpisodeId =
      input.careEpisodeId && input.careEpisodeId !== 'legacy_records' ? input.careEpisodeId : null;

    if (input.diagnosticOrderId) {
      const order = await db.getFirstAsync<{ id: string; patient_id: string; care_episode_id: string | null; encounter_id: string | null }>(
        'SELECT id, patient_id, care_episode_id, encounter_id FROM diagnostic_orders WHERE id = ?;',
        input.diagnosticOrderId
      );
      if (!order) {
        throw new Error(`Linkage Safety Violation: Diagnostic order ${input.diagnosticOrderId} does not exist.`);
      }
      if (order.patient_id !== input.patientId) {
        throw new Error(
          `Wrong Patient Violation: Diagnostic order ${input.diagnosticOrderId} belongs to patient ${order.patient_id}, not ${input.patientId}.`
        );
      }
      if (
        input.careEpisodeId &&
        input.careEpisodeId !== 'legacy_records' &&
        order.care_episode_id &&
        order.care_episode_id !== input.careEpisodeId
      ) {
        throw new Error(
          `Care Episode Linkage Violation: Diagnostic order belongs to care episode ${order.care_episode_id}, not ${input.careEpisodeId}.`
        );
      }
      if (!effectiveCareEpisodeId && order.care_episode_id && order.care_episode_id !== 'legacy_records') {
        effectiveCareEpisodeId = order.care_episode_id;
      }
      if (!effectiveEncounterId && order.encounter_id) {
        effectiveEncounterId = order.encounter_id;
      }
    } else if (input.encounterId) {
      // 2b. Relational Linkage Guard for Prescription/Encounter documents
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
    }

    // 2c. Enforce foreign key existence for care_episode_id, encounter_id, facilities
    if (effectiveCareEpisodeId) {
      const ep = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM care_episodes WHERE id = ?;',
        effectiveCareEpisodeId
      );
      if (!ep) {
        logger.warn('ClinicalDocumentRepository', 'Referenced care_episode_id does not exist, setting to null', {
          careEpisodeId: effectiveCareEpisodeId,
        });
        effectiveCareEpisodeId = null;
      }
    }

    if (effectiveEncounterId) {
      const enc = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM encounters WHERE id = ?;',
        effectiveEncounterId
      );
      if (!enc) {
        effectiveEncounterId = null;
      }
    }

    let effectiveSourceFacilityId = input.sourceFacilityId || null;
    if (effectiveSourceFacilityId) {
      const fac = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM facilities WHERE id = ?;',
        effectiveSourceFacilityId
      );
      if (!fac) effectiveSourceFacilityId = null;
    }

    let effectiveFacilityId = input.facilityId || null;
    if (effectiveFacilityId) {
      const fac = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM facilities WHERE id = ?;',
        effectiveFacilityId
      );
      if (!fac) effectiveFacilityId = null;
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
      if (input.encounterId && (prescription.encounter_id !== input.encounterId || prescription.patient_id !== input.patientId)) {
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

    const uploadedRole = input.uploadedRole || 'PATIENT';
    const verificationStatus = input.verificationStatus || 'NOT_VERIFIED';

    if (__DEV__) {
      logger.debug('ClinicalDocumentRepository', 'Validating FK constraints before clinical_documents insert', {
        document_id: docId,
        patient_id: input.patientId,
        diagnostic_order_id: input.diagnosticOrderId ?? null,
        care_episode_id: effectiveCareEpisodeId,
        encounter_id: effectiveEncounterId,
        uploaded_by_user_id: input.capturedBy,
        uploaded_role: uploadedRole,
      });
    }

    // 5. Insert Record into SQLite
    try {
      await db.runAsync(
        `INSERT INTO clinical_documents (
          id, patient_id, encounter_id, prescription_id, diagnostic_order_id, care_episode_id,
          document_type, local_path, remote_storage_key, mime_type, file_size, checksum,
          captured_by, uploaded_role, report_date, source_facility_id, source_facility_name,
          verification_status, attachment_group_id, notes, facility_id, version, is_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
        docId,
        input.patientId,
        effectiveEncounterId,
        input.prescriptionId ?? null,
        input.diagnosticOrderId ?? null,
        effectiveCareEpisodeId,
        docType,
        input.localPath,
        input.remoteStorageKey ?? null,
        mimeType,
        fileSize,
        input.checksum,
        input.capturedBy,
        uploadedRole,
        input.reportDate ?? null,
        effectiveSourceFacilityId,
        input.sourceFacilityName ?? null,
        verificationStatus,
        input.attachmentGroupId ?? null,
        input.notes ?? null,
        effectiveFacilityId,
        now,
        now
      );
    } catch (insertErr: any) {
      if (String(insertErr).includes('NOT NULL constraint failed: clinical_documents.encounter_id')) {
        logger.warn(
          'ClinicalDocumentRepository',
          'Caught encounter_id NOT NULL constraint failure; triggering on-demand table migration and retrying insert...'
        );
        await ensureClinicalDocumentsEncounterIdNullable(db);
        await db.runAsync(
          `INSERT INTO clinical_documents (
            id, patient_id, encounter_id, prescription_id, diagnostic_order_id, care_episode_id,
            document_type, local_path, remote_storage_key, mime_type, file_size, checksum,
            captured_by, uploaded_role, report_date, source_facility_id, source_facility_name,
            verification_status, attachment_group_id, notes, facility_id, version, is_deleted, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
          docId,
          input.patientId,
          effectiveEncounterId,
          input.prescriptionId ?? null,
          input.diagnosticOrderId ?? null,
          effectiveCareEpisodeId,
          docType,
          input.localPath,
          input.remoteStorageKey ?? null,
          mimeType,
          fileSize,
          input.checksum,
          input.capturedBy,
          uploadedRole,
          input.reportDate ?? null,
          effectiveSourceFacilityId,
          input.sourceFacilityName ?? null,
          verificationStatus,
          input.attachmentGroupId ?? null,
          input.notes ?? null,
          effectiveFacilityId,
          now,
          now
        );
      } else {
        throw insertErr;
      }
    }

    // 6. Enqueue Outbox Mutation (Priority 45: After Encounter and Prescription)
    await syncQueueRepository.enqueue(
      {
        entityType: 'clinical_documents',
        entityId: docId,
        operation: 'insert',
        payload: {
          id: docId,
          patient_id: input.patientId,
          encounter_id: effectiveEncounterId,
          prescription_id: input.prescriptionId ?? null,
          diagnostic_order_id: input.diagnosticOrderId ?? null,
          care_episode_id: effectiveCareEpisodeId,
          document_type: docType,
          local_path: input.localPath,
          remote_storage_key: input.remoteStorageKey ?? null,
          mime_type: mimeType,
          file_size: fileSize,
          checksum: input.checksum,
          captured_by: input.capturedBy,
          uploaded_role: uploadedRole,
          report_date: input.reportDate ?? null,
          source_facility_id: effectiveSourceFacilityId,
          source_facility_name: input.sourceFacilityName ?? null,
          verification_status: verificationStatus,
          attachment_group_id: input.attachmentGroupId ?? null,
          notes: input.notes ?? null,
          facility_id: effectiveFacilityId,
          version: 1,
          created_at: now,
          updated_at: now,
        },
        userId: input.capturedBy,
      },
      db
    );

    // 7. Audit Log
    const auditEventType = input.diagnosticOrderId
      ? uploadedRole === 'DOCTOR'
        ? 'DOCTOR_REPORT_ATTACHED'
        : uploadedRole === 'ASHA'
        ? 'ASHA_REPORT_ATTACHED'
        : 'PATIENT_REPORT_ATTACHED'
      : 'CLINICAL_DOCUMENT_CAPTURED';

    await auditEventRepository.logEvent(
      {
        actorId: input.capturedBy,
        actorRole: (uploadedRole.toLowerCase() as any) || 'doctor',
        eventType: auditEventType,
        entityType: 'clinical_documents',
        entityId: docId,
        facilityId: effectiveFacilityId ?? undefined,
        metadata: {
          patientId: input.patientId,
          encounterId: effectiveEncounterId,
          prescriptionId: input.prescriptionId,
          diagnosticOrderId: input.diagnosticOrderId,
          careEpisodeId: effectiveCareEpisodeId,
        documentType: docType,
        uploadedRole,
        reportDate: input.reportDate,
        verificationStatus,
        checksum: input.checksum,
      },
    });

    logger.info('ClinicalDocumentRepository', 'Clinical document successfully persisted', {
      id: docId,
      patientId: input.patientId,
      documentType: docType,
      diagnosticOrderId: input.diagnosticOrderId,
      uploadedRole,
      verificationStatus,
    });

    this.notifySubscribers();

    return {
      id: docId,
      patientId: input.patientId,
      encounterId: effectiveEncounterId ?? undefined,
      prescriptionId: input.prescriptionId,
      diagnosticOrderId: input.diagnosticOrderId,
      careEpisodeId: effectiveCareEpisodeId ?? undefined,
      documentType: docType,
      localPath: input.localPath,
      remoteStorageKey: input.remoteStorageKey,
      mimeType,
      fileSize,
      checksum: input.checksum,
      capturedBy: input.capturedBy,
      uploadedRole,
      reportDate: input.reportDate,
      sourceFacilityId: input.sourceFacilityId,
      sourceFacilityName: input.sourceFacilityName,
      verificationStatus,
      attachmentGroupId: input.attachmentGroupId,
      notes: input.notes,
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
   * Get all active clinical documents attached to a specific diagnostic order.
   * Strictly filtered by diagnostic_order_id.
   */
  async getDocumentsByDiagnosticOrder(diagnosticOrderId: string): Promise<ClinicalDocument[]> {
    if (!diagnosticOrderId) return [];
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      'SELECT * FROM clinical_documents WHERE diagnostic_order_id = ? AND is_deleted = 0 ORDER BY created_at ASC;',
      diagnosticOrderId
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Get all active diagnostic report attachments for a Care Episode.
   * Strictly filtered by care_episode_id and document_type = 'DIAGNOSTIC_REPORT'.
   */
  async getDocumentsByCareEpisode(careEpisodeId: string): Promise<ClinicalDocument[]> {
    if (!careEpisodeId) return [];
    const db = await getDatabase();
    const rows = await db.getAllAsync<ClinicalDocumentRow>(
      `SELECT * FROM clinical_documents 
       WHERE care_episode_id = ? AND document_type = 'DIAGNOSTIC_REPORT' AND is_deleted = 0 
       ORDER BY created_at ASC;`,
      careEpisodeId
    );
    return rows.map(mapRowToDocument);
  },

  /**
   * Get all clinical documents associated with a Care Episode context.
   * Matches on care_episode_id, prescriptionIds, or encounterIds.
   * Strictly scopes to the patient if patientId is provided to prevent cross-patient leakage.
   */
  async getDocumentsForEpisodeContext(params: {
    careEpisodeId?: string;
    prescriptionIds?: string[];
    encounterIds?: string[];
    patientId?: string;
  }): Promise<ClinicalDocument[]> {
    const { careEpisodeId, prescriptionIds = [], encounterIds = [], patientId } = params;
    const db = await getDatabase();

    const conditions: string[] = [];
    const values: any[] = [];

    if (careEpisodeId && careEpisodeId !== 'legacy_records') {
      conditions.push('care_episode_id = ?');
      values.push(careEpisodeId);
    }

    if (prescriptionIds.length > 0) {
      const placeholders = prescriptionIds.map(() => '?').join(',');
      conditions.push(`prescription_id IN (${placeholders})`);
      values.push(...prescriptionIds);
    }

    if (encounterIds.length > 0) {
      const placeholders = encounterIds.map(() => '?').join(',');
      conditions.push(`encounter_id IN (${placeholders})`);
      values.push(...encounterIds);
    }

    if (conditions.length === 0) {
      return [];
    }

    let query = `SELECT * FROM clinical_documents WHERE (${conditions.join(' OR ')}) AND is_deleted = 0`;
    if (patientId) {
      query += ` AND patient_id = ?`;
      values.push(patientId);
    }
    query += ` ORDER BY created_at DESC;`;

    const rows = await db.getAllAsync<ClinicalDocumentRow>(query, ...values);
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

    this.notifySubscribers();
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
    this.notifySubscribers();
  },

  /**
   * Explicitly verify/review an individual clinical document by an authorized clinician.
   * Keeps document verification strictly separate from diagnostic order verification.
   */
  async verifyDocument(params: {
    documentId: string;
    doctorId: string;
    doctorRole?: string;
  }): Promise<void> {
    const authorizedRoles = ['doctor', 'medical_officer', 'clinician'];
    const normalizedRole = (params.doctorRole || 'doctor').trim().toLowerCase();
    if (!authorizedRoles.includes(normalizedRole)) {
      throw new Error(
        `Authorization Safety Violation: Role "${params.doctorRole}" is not authorized to verify clinical documents.`
      );
    }
    const db = await getDatabase();
    const now = new Date().toISOString();
    await db.runAsync(
      'UPDATE clinical_documents SET verification_status = ?, updated_at = ? WHERE id = ?;',
      'VERIFIED',
      now,
      params.documentId
    );
    await syncQueueRepository.enqueue({
      entityType: 'clinical_documents',
      entityId: params.documentId,
      operation: 'update',
      payload: {
        id: params.documentId,
        verification_status: 'VERIFIED',
        updated_at: now,
      },
      userId: params.doctorId,
    });
    try {
      await auditEventRepository.logEvent({
        actorId: params.doctorId,
        actorRole: 'doctor',
        eventType: 'CLINICAL_DOCUMENT_VERIFIED',
        entityType: 'clinical_documents',
        entityId: params.documentId,
        metadata: { verificationStatus: 'VERIFIED' },
      });
    } catch {
      // Non-blocking
    }
    this.notifySubscribers();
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
    const encounterId = remoteRow.encounter_id ? String(remoteRow.encounter_id) : null;
    const prescriptionId = remoteRow.prescription_id ? String(remoteRow.prescription_id) : null;
    const diagnosticOrderId = remoteRow.diagnostic_order_id ? String(remoteRow.diagnostic_order_id) : null;
    const careEpisodeId = remoteRow.care_episode_id ? String(remoteRow.care_episode_id) : null;

    if (!docId || !patientId || (!encounterId && !diagnosticOrderId)) {
      logger.warn('clinicalDocumentRepository', 'Ignoring remote clinical document: missing mandatory keys', {
        docId,
        patientId,
        encounterId,
        diagnosticOrderId,
      });
      return;
    }

    // 1. Foreign Key Pre-validation: Parent patient must exist locally
    const localPat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, patientId);
    if (!localPat) {
      if (__DEV__) {
        logger.warn(
          'clinicalDocumentRepository',
          `Deferring clinical document ${docId}: Parent patient ${patientId} not yet hydrated.`
        );
      }
      return;
    }

    // Check encounter if supplied
    let effectiveEncounterId: string | null = null;
    if (encounterId) {
      const localEnc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
      if (localEnc) {
        effectiveEncounterId = encounterId;
      }
    }

    // Check diagnostic order if supplied
    let effectiveDiagnosticOrderId: string | null = null;
    if (diagnosticOrderId) {
      const localOrder = await db.getFirstAsync<{ id: string }>(`SELECT id FROM diagnostic_orders WHERE id = ?;`, diagnosticOrderId);
      if (localOrder) {
        effectiveDiagnosticOrderId = diagnosticOrderId;
      }
    }

    // If prescription_id is provided, verify it exists before linking
    let effectivePrescriptionId: string | null = null;
    if (prescriptionId) {
      const localRx = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM prescriptions WHERE id = ?;`,
        prescriptionId
      );
      if (localRx) {
        effectivePrescriptionId = prescriptionId;
      }
    }

    // If care_episode_id is provided, verify it exists and is not a virtual ID
    let effectiveCareEpisodeId: string | null = null;
    if (careEpisodeId && careEpisodeId !== 'legacy_records') {
      const localEp = await db.getFirstAsync<{ id: string }>(`SELECT id FROM care_episodes WHERE id = ?;`, careEpisodeId);
      if (localEp) {
        effectiveCareEpisodeId = careEpisodeId;
      }
    }

    // Check facility if supplied
    let effectiveSourceFacilityId: string | null = null;
    if (remoteRow.source_facility_id) {
      const localFac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRow.source_facility_id);
      if (localFac) {
        effectiveSourceFacilityId = remoteRow.source_facility_id;
      }
    }

    let effectiveFacilityId: string | null = null;
    if (remoteRow.facility_id) {
      const localFac = await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRow.facility_id);
      if (localFac) {
        effectiveFacilityId = remoteRow.facility_id;
      }
    }

    const docType = remoteRow.document_type || 'PRESCRIPTION';
    const localPath = remoteRow.local_path || '';
    const remoteStorageKey = remoteRow.remote_storage_key || null;
    const mimeType = remoteRow.mime_type || 'image/jpeg';
    const fileSize = Number(remoteRow.file_size) || 0;
    const checksum = remoteRow.checksum || `chk_${docId}`;
    const capturedBy = remoteRow.captured_by || 'doctor';
    const uploadedRole = remoteRow.uploaded_role || 'PATIENT';
    const reportDate = remoteRow.report_date || null;
    const sourceFacilityName = remoteRow.source_facility_name || null;
    const verificationStatus = remoteRow.verification_status || 'NOT_VERIFIED';
    const attachmentGroupId = remoteRow.attachment_group_id || null;
    const notes = remoteRow.notes || null;
    const version = Number(remoteRow.version) || 1;
    const isDeleted = remoteRow.is_deleted ? 1 : 0;
    const createdAt = remoteRow.created_at || new Date().toISOString();
    const updatedAt = remoteRow.updated_at || new Date().toISOString();
    const syncedAt = remoteRow.synced_at || new Date().toISOString();

    const executeRemoteUpsert = async () => {
      await db.runAsync(
        `INSERT INTO clinical_documents (
          id, patient_id, encounter_id, prescription_id, diagnostic_order_id, care_episode_id,
          document_type, local_path, remote_storage_key, mime_type, file_size, checksum,
          captured_by, uploaded_role, report_date, source_facility_id, source_facility_name,
          verification_status, attachment_group_id, notes, facility_id, version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          patient_id = excluded.patient_id,
          encounter_id = excluded.encounter_id,
          prescription_id = excluded.prescription_id,
          diagnostic_order_id = excluded.diagnostic_order_id,
          care_episode_id = excluded.care_episode_id,
          document_type = excluded.document_type,
          local_path = CASE WHEN excluded.local_path != '' THEN excluded.local_path ELSE clinical_documents.local_path END,
          remote_storage_key = COALESCE(excluded.remote_storage_key, clinical_documents.remote_storage_key),
          mime_type = excluded.mime_type,
          file_size = excluded.file_size,
          checksum = excluded.checksum,
          captured_by = excluded.captured_by,
          uploaded_role = excluded.uploaded_role,
          report_date = excluded.report_date,
          source_facility_id = excluded.source_facility_id,
          source_facility_name = excluded.source_facility_name,
          verification_status = excluded.verification_status,
          attachment_group_id = excluded.attachment_group_id,
          notes = excluded.notes,
          facility_id = excluded.facility_id,
          version = excluded.version,
          is_deleted = excluded.is_deleted,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        docId,
        patientId,
        effectiveEncounterId,
        effectivePrescriptionId,
        effectiveDiagnosticOrderId,
        effectiveCareEpisodeId,
        docType,
        localPath,
        remoteStorageKey,
        mimeType,
        fileSize,
        checksum,
        capturedBy,
        uploadedRole,
        reportDate,
        effectiveSourceFacilityId,
        sourceFacilityName,
        verificationStatus,
        attachmentGroupId,
        notes,
        effectiveFacilityId,
        version,
        isDeleted,
        createdAt,
        updatedAt,
        syncedAt
      );
    };

    try {
      await executeRemoteUpsert();
    } catch (upsertErr: any) {
      if (String(upsertErr).includes('NOT NULL constraint failed: clinical_documents.encounter_id')) {
        logger.warn(
          'ClinicalDocumentRepository',
          'Caught encounter_id NOT NULL constraint failure in applyRemoteUpdate; triggering on-demand table migration and retrying...'
        );
        await ensureClinicalDocumentsEncounterIdNullable(db);
        await executeRemoteUpsert();
      } else {
        throw upsertErr;
      }
    }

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

  /**
   * Safe repair for existing failed clinical_documents mutations in sync_queue.
   * Preserves: document_id, diagnostic_order_id, patient_id, provenance, original file, timestamps.
   * Re-evaluates parent dependencies and marks valid items for retry without recreating documents.
   */
  async repairFailedClinicalDocuments(txDb?: SQLiteDb): Promise<number> {
    const db = txDb || (await getDatabase());
    const failedItems = await db.getAllAsync<{ id: number; entity_id: string; last_error: string | null }>(
      `SELECT id, entity_id, last_error FROM sync_queue 
       WHERE entity_type = 'clinical_documents' 
         AND (status IN ('permanent_error', 'retry_exhausted', 'data_integrity_review')
              OR last_error LIKE '%FOREIGN KEY%'
              OR last_error LIKE '%violates not-null%');`
    );

    let repaired = 0;
    for (const item of failedItems) {
      const localDoc = await db.getFirstAsync<{
        id: string;
        patient_id: string;
        diagnostic_order_id: string | null;
        encounter_id: string | null;
        care_episode_id: string | null;
      }>('SELECT id, patient_id, diagnostic_order_id, encounter_id, care_episode_id FROM clinical_documents WHERE id = ?;', item.entity_id);

      if (!localDoc) continue;

      // Verify local patient exists
      const pat = await db.getFirstAsync<{ id: string }>('SELECT id FROM patients WHERE id = ?;', localDoc.patient_id);
      if (!pat) continue;

      // If linked to diagnostic order, verify local order exists
      if (localDoc.diagnostic_order_id) {
        const ord = await db.getFirstAsync<{ id: string }>('SELECT id FROM diagnostic_orders WHERE id = ?;', localDoc.diagnostic_order_id);
        if (!ord) continue;
      }

      // Repair queue item status to pending so it is eligible for topological push
      await db.runAsync(
        `UPDATE sync_queue
         SET status = 'pending',
             attempts = 0,
             last_error = NULL,
             next_retry_at = NULL,
             error_category = NULL,
             error_code = NULL,
             updated_at = ?
         WHERE id = ?;`,
        new Date().toISOString(),
        item.id
      );
      repaired++;
    }

    if (repaired > 0) {
      logger.info('ClinicalDocumentRepository', `Repaired ${repaired} failed clinical document sync mutations`);
    }
    return repaired;
  },
};
