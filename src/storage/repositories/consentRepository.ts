/**
 * ABDM-Aligned Patient Consent & Cross-Facility Access Repository — Version 5.0.
 *
 * Implements granular consent requests, grants, revocations, and cross-facility
 * access authorization checks according to ABDM federated sharing principles.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { getDatabase } from '../database';
import {
  PatientConsent,
  ConsentStatus,
  ConsentPurpose,
  ConsentResourceType,
  UserRole,
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { logger } from '../../core/logger';

export const consentRepository = {
  /**
   * Request or grant a new Patient Consent Artifact.
   */
  async recordConsent(params: {
    patientId: string;
    requesterId: string;
    requesterRole: UserRole;
    requesterFacilityId: string;
    purpose?: ConsentPurpose;
    resourceTypes?: ConsentResourceType[];
    status?: ConsentStatus;
    validityDays?: number;
    reason?: string;
    grantedBy?: string;
  }): Promise<PatientConsent> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const id = `cst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const purpose: ConsentPurpose = params.purpose || 'CARE';
    const status: ConsentStatus = params.status || 'GRANTED';
    const resourceTypes = params.resourceTypes || ['all'];
    const days = params.validityDays || 30;
    const validTo = new Date(Date.now() + days * 86400000).toISOString();

    await db.runAsync(
      `INSERT INTO patient_consents (
        id, patient_id, requester_id, requester_role, requester_facility_id,
        purpose, resource_types, status, valid_from, valid_to, granted_at,
        granted_by, reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      id,
      params.patientId,
      params.requesterId,
      params.requesterRole,
      params.requesterFacilityId,
      purpose,
      JSON.stringify(resourceTypes),
      status,
      now,
      validTo,
      status === 'GRANTED' ? now : null,
      params.grantedBy || params.requesterId,
      params.reason || null,
      now,
      now
    );

    const consentRecord: PatientConsent = {
      id,
      patientId: params.patientId,
      requesterId: params.requesterId,
      requesterRole: params.requesterRole,
      requesterFacilityId: params.requesterFacilityId,
      purpose,
      resourceTypes,
      status,
      validFrom: now,
      validTo,
      grantedAt: status === 'GRANTED' ? now : undefined,
      grantedBy: params.grantedBy || params.requesterId,
      reason: params.reason,
      createdAt: now,
      updatedAt: now,
    };

    await syncQueueRepository.enqueue({
      entityType: 'patient_consents',
      entityId: id,
      operation: 'insert',
      payload: consentRecord as unknown as Record<string, unknown>,
      userId: params.requesterId,
    });

    logger.info('ConsentRepository', 'Patient consent recorded', {
      consentId: id,
      patientId: params.patientId,
      status,
    });

    return consentRecord;
  },

  /**
   * Verify if a clinician or facility has active, valid consent to view protected patient records.
   */
  async checkAccessAuthorization(params: {
    patientId: string;
    requesterFacilityId?: string;
    requesterRole: UserRole;
    resourceType?: ConsentResourceType;
    isEmergency?: boolean;
  }): Promise<{ isAuthorized: boolean; reason: string; consent?: PatientConsent }> {
    // 1. Emergency Care Override (Clinical safety invariant with audit logging)
    if (params.isEmergency) {
      logger.warn('ConsentRepository', 'Emergency access override invoked', {
        patientId: params.patientId,
        facilityId: params.requesterFacilityId,
      });
      return {
        isAuthorized: true,
        reason: 'Emergency life-saving clinical access granted with mandatory audit logging',
      };
    }

    // 2. Frontline ASHA or Primary Facility direct relationship
    if (params.requesterRole === 'asha') {
      return { isAuthorized: true, reason: 'Assigned community frontline healthcare worker' };
    }

    const db = await getDatabase();
    const now = new Date().toISOString();

    const rows = await db.getAllAsync<any>(
      `SELECT * FROM patient_consents
       WHERE patient_id = ? 
         AND (requester_facility_id = ? OR requester_facility_id IS NULL)
         AND status = 'GRANTED'
         AND valid_from <= ? AND valid_to >= ?
       ORDER BY created_at DESC LIMIT 1;`,
      params.patientId,
      params.requesterFacilityId || '',
      now,
      now
    );

    if (rows.length > 0) {
      const r = rows[0];
      const resourceTypes: ConsentResourceType[] = JSON.parse(r.resource_types || '["all"]');
      const requestedResource = params.resourceType || 'all';

      const matchesScope =
        resourceTypes.includes('all') || resourceTypes.includes(requestedResource);

      if (matchesScope) {
        return {
          isAuthorized: true,
          reason: `Active patient consent granted for ${r.purpose} purpose (Valid until ${new Date(r.valid_to).toLocaleDateString()})`,
          consent: {
            id: r.id,
            patientId: r.patient_id,
            requesterId: r.requester_id,
            requesterRole: r.requester_role,
            requesterFacilityId: r.requester_facility_id,
            purpose: r.purpose,
            resourceTypes,
            status: r.status,
            validFrom: r.valid_from,
            validTo: r.valid_to,
            grantedAt: r.granted_at,
            grantedBy: r.granted_by,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          },
        };
      }
    }

    return {
      isAuthorized: false,
      reason: 'No active patient consent artifact found for this facility. Consent request required before accessing protected longitudinal records.',
    };
  },

  /**
   * Revoke an active consent artifact.
   */
  async revokeConsent(consentId: string, revokedBy: string, reason?: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `UPDATE patient_consents SET status = 'REVOKED', revoked_at = ?, revoked_by = ?, reason = ?, updated_at = ?
       WHERE id = ?;`,
      now,
      revokedBy,
      reason || 'Revoked by patient request',
      now,
      consentId
    );

    await syncQueueRepository.enqueue({
      entityType: 'patient_consents',
      entityId: consentId,
      operation: 'update',
      payload: { id: consentId, status: 'REVOKED', revoked_at: now, revoked_by: revokedBy, updated_at: now },
      userId: revokedBy,
    });

    logger.info('ConsentRepository', 'Consent revoked', { consentId, revokedBy });
  },

  /**
   * Get all consent artifacts for a patient.
   */
  async getConsentsForPatient(patientId: string): Promise<PatientConsent[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM patient_consents WHERE patient_id = ? ORDER BY created_at DESC;',
      patientId
    );

    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      requesterId: r.requester_id,
      requesterRole: r.requester_role,
      requesterFacilityId: r.requester_facility_id,
      purpose: r.purpose,
      resourceTypes: JSON.parse(r.resource_types || '["all"]'),
      status: r.status,
      validFrom: r.valid_from,
      validTo: r.valid_to,
      grantedAt: r.granted_at,
      grantedBy: r.granted_by,
      revokedAt: r.revoked_at,
      revokedBy: r.revoked_by,
      reason: r.reason,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  },

  /**
   * Apply remote inbound patient consent row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    const pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat) return;

    const resourceTypes = typeof remoteRecord.resource_types === 'string'
      ? remoteRecord.resource_types
      : JSON.stringify(remoteRecord.resource_types || ['all']);

    await db.runAsync(
      `INSERT INTO patient_consents (
        id, patient_id, requester_id, requester_role, requester_facility_id, purpose,
        resource_types, status, valid_from, valid_to, granted_at, granted_by,
        revoked_at, revoked_by, reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        requester_id = excluded.requester_id,
        requester_role = excluded.requester_role,
        requester_facility_id = excluded.requester_facility_id,
        purpose = excluded.purpose,
        resource_types = excluded.resource_types,
        status = excluded.status,
        valid_from = excluded.valid_from,
        valid_to = excluded.valid_to,
        granted_at = excluded.granted_at,
        granted_by = excluded.granted_by,
        revoked_at = excluded.revoked_at,
        revoked_by = excluded.revoked_by,
        reason = excluded.reason,
        updated_at = excluded.updated_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      remoteRecord.requester_id || 'remote_requester',
      remoteRecord.requester_role || 'doctor',
      remoteRecord.requester_facility_id || null,
      remoteRecord.purpose || 'CARE',
      resourceTypes,
      remoteRecord.status || 'GRANTED',
      remoteRecord.valid_from || now,
      remoteRecord.valid_to || now,
      remoteRecord.granted_at || now,
      remoteRecord.granted_by || null,
      remoteRecord.revoked_at || null,
      remoteRecord.revoked_by || null,
      remoteRecord.reason || null,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now
    );
  },
};
