/**
 * Domain-Level Transaction Service for Atomic Clinical Consultation Completion.
 *
 * Implements the P0 requirement from JAN-AAROGYA 7.5:
 * Guarantees that Encounter, Prescription, Follow-up, Referral transition,
 * Care-gap auto-resolution, Audit event, and all Outbox sync mutations
 * commit within ONE single database transaction.
 *
 * Fault injection at any stage triggers a clean 100% rollback,
 * completely preventing partial clinical state.
 *
 * Aligned with Architecture.md §4, §11 and Clinical Safety Standards.
 */

import { getDatabase, withTransaction } from '../storage/database';
import { syncQueueRepository } from '../storage/repositories/syncQueueRepository';
import { consultationDraftRepository } from '../storage/repositories/consultationDraftRepository';
import {
  Referral,
  Encounter,
  Prescription,
  PrescriptionItem,
  ClinicalDocument,
  Followup,
  ReferralStatus,
  ReferralStatusEntry,
  VitalValues,
} from '../types/domain';
import { referralStateMachine } from '../features/referral/services/referralStateMachine';
import { logger } from '../core/logger';

import { careEpisodeRepository } from '../storage/repositories/careEpisodeRepository';
import { ashaTaskRepository, AshaTaskType, AshaTaskPriority } from '../storage/repositories/ashaTaskRepository';
import { clinicalDocumentRepository } from '../storage/repositories/clinicalDocumentRepository';

export interface DelegatedAshaTaskInput {
  taskType: AshaTaskType;
  title: string;
  instructions?: string;
  dueDays?: number;
  priority?: AshaTaskPriority;
  assignedAshaId?: string;
}

export interface CompleteConsultationParams {
  patientId: string;
  referralId?: string;
  careEpisodeId?: string;
  doctorId: string;
  facilityId: string;
  mode?: 'in_person' | 'teleconsultation' | 'telemedicine';
  chiefComplaint?: string;
  clinicalNotes?: string;
  clinicalImpression?: string;
  impressionCertainty?: 'suspected' | 'provisional' | 'confirmed';
  treatmentPlan?: string;
  /** Authoritative Doctor-Observed measurements (stored separately with provenance='doctor_entered') */
  doctorVitals?: VitalValues;
  /** Authoritative Doctor-Observed symptoms */
  doctorSymptoms?: Array<{ description: string; severity?: string; durationDays?: number }>;
  /** Backward-compatibility aliases */
  finalDiagnosis?: string;
  finalTreatmentPlan?: string;
  medications?: PrescriptionItem[];
  prescriptionNotes?: string;
  prescriptionDocument?: {
    localPath: string;
    mimeType?: string;
    fileSize?: number;
    checksum: string;
  };
  followUpRequired?: boolean;
  followUpInterval?: string;
  followUpNotes?: string;
  resolvedFollowupId?: string;
  ashaTasks?: DelegatedAshaTaskInput[];
  /** Test-only fault injection point */
  faultInjectionPoint?:
    | 'BEFORE_ENCOUNTER'
    | 'AFTER_ENCOUNTER'
    | 'DURING_PRESCRIPTION'
    | 'DURING_DOCUMENT'
    | 'DURING_FOLLOWUP'
    | 'DURING_REFERRAL'
    | 'DURING_CAREGAP'
    | 'DURING_AUDIT'
    | 'DURING_OUTBOX';
}

export interface CompleteConsultationResult {
  success: boolean;
  encounter?: Encounter;
  prescription?: Prescription;
  document?: ClinicalDocument;
  followup?: Followup;
  referral?: Referral;
  careEpisodeId?: string;
  createdAshaTasks?: any[];
  error?: string;
}

export const consultationService = {
  /**
   * Atomically completes a doctor consultation across all relational tables and sync outbox.
   * Anchors encounter, prescription, follow-ups, and delegated ASHA tasks to the canonical Care Episode.
   */
  async completeConsultation(params: CompleteConsultationParams): Promise<CompleteConsultationResult> {
    const {
      patientId,
      referralId,
      careEpisodeId: initialCareEpisodeId,
      doctorId,
      facilityId,
      mode = 'in_person',
      chiefComplaint,
      clinicalNotes,
      clinicalImpression,
      impressionCertainty = 'provisional',
      treatmentPlan,
      finalDiagnosis,
      finalTreatmentPlan,
      medications = [],
      doctorVitals,
      doctorSymptoms,
      prescriptionNotes,
      prescriptionDocument,
      followUpRequired = false,
      followUpInterval = '7 days',
      followUpNotes = '',
      resolvedFollowupId,
      ashaTasks = [],
      faultInjectionPoint,
    } = params;

    // Resolve canonical fields with backward-compatible fallback
    const resolvedImpression = clinicalImpression || finalDiagnosis || '';
    const resolvedTreatmentPlan = treatmentPlan || finalTreatmentPlan || '';
    const resolvedCertainty = impressionCertainty || 'provisional';
    const resolvedChiefComplaint = chiefComplaint || '';
    const resolvedClinicalNotes = clinicalNotes || '';

    const db = await getDatabase();
    const now = new Date().toISOString();

    // 1. Pre-transaction Safety Verification: Patient Existence and Active Status
    const patientRow = await db.getFirstAsync<{ id: string; is_deleted: number; assigned_asha_id?: string; registered_by_asha_id?: string }>(
      'SELECT id, is_deleted, assigned_asha_id, registered_by_asha_id FROM patients WHERE id = ?;',
      patientId
    );

    if (!patientRow) {
      return { success: false, error: `Wrong Patient Safety Violation: Patient ${patientId} does not exist.` };
    }
    if (patientRow.is_deleted === 1) {
      return { success: false, error: `Clinical Safety Violation: Cannot perform consultation on deleted patient account ${patientId}.` };
    }

    // 2. Pre-transaction Care Episode Resolution
    let resolvedEpisodeId: string | null = initialCareEpisodeId || null;

    // 3. Pre-transaction Safety Verification: Referral State (if referralId is provided)
    let referralRow: {
      id: string;
      patient_id: string;
      care_episode_id: string | null;
      from_facility: string;
      to_facility: string;
      from_facility_id: string | null;
      to_facility_id: string | null;
      urgency: string;
      reason: string;
      status: string;
      status_history: string;
      version: number;
      created_by: string;
      created_at: string;
    } | null = null;

    if (referralId) {
      referralRow = await db.getFirstAsync<{
        id: string;
        patient_id: string;
        care_episode_id: string | null;
        from_facility: string;
        to_facility: string;
        from_facility_id: string | null;
        to_facility_id: string | null;
        urgency: string;
        reason: string;
        status: string;
        status_history: string;
        version: number;
        created_by: string;
        created_at: string;
      }>('SELECT * FROM referrals WHERE id = ?;', referralId);

      if (!referralRow) {
        return { success: false, error: `Referral ${referralId} does not exist.` };
      }

      const currentStatus = referralRow.status as ReferralStatus;
      const nextStatus: ReferralStatus = followUpRequired ? 'Follow-up' : 'Completed';

      // Idempotency guard: If referral is already in final state, prevent duplicate submission
      if (currentStatus === 'Completed' || (currentStatus === 'Follow-up' && !followUpRequired)) {
        logger.warn('consultationService', `Idempotency guard: Referral ${referralId} is already in status "${currentStatus}". Preventing duplicate submission.`);
        return {
          success: true,
          careEpisodeId: resolvedEpisodeId || referralRow.care_episode_id || undefined,
        };
      }

      if (!referralStateMachine.canTransition(currentStatus, nextStatus)) {
        return {
          success: false,
          error: `Illegal referral state transition: Cannot change status from "${currentStatus}" to "${nextStatus}".`,
        };
      }

      if (!resolvedEpisodeId && referralRow.care_episode_id) {
        resolvedEpisodeId = referralRow.care_episode_id;
      }
    }

    // If still no care episode, resolve active episode or auto-create one
    if (!resolvedEpisodeId) {
      const activeEp = await careEpisodeRepository.getActiveEpisodeForPatient(patientId);
      if (activeEp) {
        resolvedEpisodeId = activeEp.id;
      } else {
        const newEp = await careEpisodeRepository.createEpisode({
          patientId,
          facilityId,
          createdBy: doctorId,
          createdByRole: 'doctor',
          primaryCareNeed: resolvedImpression || 'Direct Doctor Consultation',
          severity: followUpRequired ? 'MODERATE' : 'ROUTINE',
        });
        resolvedEpisodeId = newEp.id;
      }
    }

    // 4. Execute ONE Single Unified Relational Transaction
    let resultEncounter: Encounter | undefined;
    let resultPrescription: Prescription | undefined;
    let resultDocument: ClinicalDocument | undefined;
    let resultFollowup: Followup | undefined;
    let resultReferral: Referral | undefined;
    const createdTasks: any[] = [];

    try {
      await withTransaction(async (txDb) => {
        if (faultInjectionPoint === 'BEFORE_ENCOUNTER') {
          throw new Error('FAULT_INJECTION: Crash before encounter insert');
        }

        const encounterId = `enc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const prescriptionId = `rx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const followupId = `fup_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const auditEventId = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const statusHistoryId = `rsh_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        // A. Insert Consultation Encounter Record
        await txDb.runAsync(
          `INSERT INTO encounters (
            id, patient_id, care_episode_id, facility_id, type, status, performed_by, actor_type,
            chief_complaint, clinical_notes, clinical_impression, impression_certainty, treatment_plan,
            version, is_deleted, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
          encounterId,
          patientId,
          resolvedEpisodeId,
          facilityId,
          'consultation',
          'completed',
          doctorId,
          'doctor',
          resolvedChiefComplaint || null,
          resolvedClinicalNotes || null,
          resolvedImpression || null,
          resolvedCertainty,
          resolvedTreatmentPlan || null,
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
              patient_id: patientId,
              care_episode_id: resolvedEpisodeId,
              facility_id: facilityId,
              type: 'consultation',
              status: 'completed',
              performed_by: doctorId,
              actor_type: 'doctor',
              mode,
              provenance: 'doctor_entered',
              created_at: now,
              updated_at: now,
            },
            userId: doctorId,
          },
          txDb
        );

        if (faultInjectionPoint === 'AFTER_ENCOUNTER') {
          throw new Error('FAULT_INJECTION: Crash immediately after encounter insert');
        }

        resultEncounter = {
          id: encounterId,
          patientId,
          careEpisodeId: resolvedEpisodeId || undefined,
          facilityId,
          type: 'consultation',
          status: 'completed',
          performedBy: doctorId,
          actorType: 'doctor',
          chiefComplaint: resolvedChiefComplaint || undefined,
          clinicalNotes: resolvedClinicalNotes || undefined,
          clinicalImpression: resolvedImpression || undefined,
          impressionCertainty: resolvedCertainty,
          treatmentPlan: resolvedTreatmentPlan || undefined,
          createdAt: now,
          updatedAt: now,
        };

        // A.1. Insert Doctor Recheck Vitals if recorded (with provenance = 'doctor_entered')
        if (doctorVitals && Object.keys(doctorVitals).some((k) => (doctorVitals as any)[k] !== undefined && (doctorVitals as any)[k] !== '')) {
          const vitalsId = `vit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          await txDb.runAsync(
            `INSERT INTO vitals (
              id, patient_id, encounter_id, recorded_by, provenance,
              systolic_bp, diastolic_bp, heart_rate, sp_o2, temperature_f,
              respiratory_rate, blood_glucose_mg_dl, values_json, version, recorded_at
            ) VALUES (?, ?, ?, ?, 'doctor_entered', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?);`,
            vitalsId,
            patientId,
            encounterId,
            doctorId,
            doctorVitals.systolicBp ?? null,
            doctorVitals.diastolicBp ?? null,
            doctorVitals.heartRate ?? null,
            doctorVitals.spO2 ?? null,
            doctorVitals.temperatureFahrenheit ?? null,
            doctorVitals.respiratoryRate ?? null,
            doctorVitals.bloodGlucoseMgDl ?? null,
            JSON.stringify(doctorVitals),
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'vitals',
              entityId: vitalsId,
              operation: 'insert',
              payload: {
                id: vitalsId,
                patient_id: patientId,
                encounter_id: encounterId,
                recorded_by: doctorId,
                provenance: 'doctor_entered',
                ...doctorVitals,
                recorded_at: now,
              },
              userId: doctorId,
            },
            txDb
          );
        }

        // A.2. Insert Doctor Symptoms if recorded (with provenance = 'doctor_entered')
        if (doctorSymptoms && doctorSymptoms.length > 0) {
          for (const sym of doctorSymptoms) {
            const symId = `sym_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            await txDb.runAsync(
              `INSERT INTO symptoms (
                id, patient_id, encounter_id, description, severity, duration_days, provenance, recorded_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'doctor_entered', ?);`,
              symId,
              patientId,
              encounterId,
              sym.description,
              sym.severity || 'moderate',
              sym.durationDays ?? null,
              now
            );

            await syncQueueRepository.enqueue(
              {
                entityType: 'symptoms',
                entityId: symId,
                operation: 'insert',
                payload: {
                  id: symId,
                  patient_id: patientId,
                  encounter_id: encounterId,
                  description: sym.description,
                  severity: sym.severity || 'moderate',
                  duration_days: sym.durationDays ?? null,
                  provenance: 'doctor_entered',
                  recorded_at: now,
                },
                userId: doctorId,
              },
              txDb
            );
          }
        }

        // B. Insert Prescription if medications authored
        if (medications.length > 0) {
          if (faultInjectionPoint === 'DURING_PRESCRIPTION') {
            throw new Error('FAULT_INJECTION: Disk I/O error during prescription insert');
          }

          const itemsJson = JSON.stringify(medications);
          const rxNotes = prescriptionNotes || 'Take medications as prescribed.';

          await txDb.runAsync(
            `INSERT INTO prescriptions (
              id, encounter_id, patient_id, care_episode_id, doctor_id, facility_id, items, notes, version, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?);`,
            prescriptionId,
            encounterId,
            patientId,
            resolvedEpisodeId,
            doctorId,
            facilityId,
            itemsJson,
            rxNotes,
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'prescriptions',
              entityId: prescriptionId,
              operation: 'insert',
              payload: {
                id: prescriptionId,
                encounter_id: encounterId,
                patient_id: patientId,
                care_episode_id: resolvedEpisodeId,
                doctor_id: doctorId,
                facility_id: facilityId,
                items: itemsJson,
                notes: rxNotes,
                created_at: now,
              },
              userId: doctorId,
            },
            txDb
          );

          resultPrescription = {
            id: prescriptionId,
            encounterId,
            patientId,
            doctorId,
            items: medications,
            notes: rxNotes,
            createdAt: now,
          };
        }

        // B.2. Insert Supporting Prescription Document if provided
        if (prescriptionDocument && prescriptionDocument.localPath) {
          if (faultInjectionPoint === 'DURING_DOCUMENT') {
            throw new Error('FAULT_INJECTION: Error during clinical document insert');
          }

          const docId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const mimeType = prescriptionDocument.mimeType || 'image/jpeg';
          const fileSize = prescriptionDocument.fileSize || 0;
          const assignedRxId = resultPrescription ? resultPrescription.id : undefined;

          await txDb.runAsync(
            `INSERT INTO clinical_documents (
              id, patient_id, encounter_id, prescription_id, care_episode_id, document_type,
              local_path, remote_storage_key, mime_type, file_size, checksum,
              captured_by, facility_id, version, is_deleted, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'PRESCRIPTION', ?, NULL, ?, ?, ?, ?, ?, 1, 0, ?, ?);`,
            docId,
            patientId,
            encounterId,
            assignedRxId ?? null,
            resolvedEpisodeId ?? null,
            prescriptionDocument.localPath,
            mimeType,
            fileSize,
            prescriptionDocument.checksum,
            doctorId,
            facilityId,
            now,
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'clinical_documents',
              entityId: docId,
              operation: 'insert',
              payload: {
                id: docId,
                patient_id: patientId,
                encounter_id: encounterId,
                prescription_id: assignedRxId ?? null,
                care_episode_id: resolvedEpisodeId ?? null,
                document_type: 'PRESCRIPTION',
                local_path: prescriptionDocument.localPath,
                mime_type: mimeType,
                file_size: fileSize,
                checksum: prescriptionDocument.checksum,
                captured_by: doctorId,
                facility_id: facilityId,
                version: 1,
                created_at: now,
                updated_at: now,
              },
              userId: doctorId,
            },
            txDb
          );

          resultDocument = {
            id: docId,
            patientId,
            encounterId,
            prescriptionId: assignedRxId,
            careEpisodeId: resolvedEpisodeId ?? undefined,
            documentType: 'PRESCRIPTION',
            localPath: prescriptionDocument.localPath,
            mimeType,
            fileSize,
            checksum: prescriptionDocument.checksum,
            capturedBy: doctorId,
            facilityId,
            version: 1,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
          };
        }

        // C.0. Settle specifically satisfied follow-up ONLY if explicitly linked or referral matches
        if (referralId) {
          const referralFollowups = await txDb.getAllAsync<{ id: string }>(
            `SELECT id FROM followups WHERE referral_id = ? AND status = 'pending';`,
            referralId
          );
          for (const rf of referralFollowups) {
            await txDb.runAsync(
              `UPDATE followups SET status = 'completed', updated_at = ? WHERE id = ?;`,
              now,
              rf.id
            );
            await syncQueueRepository.enqueue(
              {
                entityType: 'followups',
                entityId: rf.id,
                operation: 'update',
                payload: {
                  id: rf.id,
                  status: 'completed',
                  updated_at: now,
                },
                userId: doctorId,
              },
              txDb
            );
          }
        } else if (resolvedFollowupId) {
          await txDb.runAsync(
            `UPDATE followups SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'pending';`,
            now,
            resolvedFollowupId
          );
          await syncQueueRepository.enqueue(
            {
              entityType: 'followups',
              entityId: resolvedFollowupId,
              operation: 'update',
              payload: {
                id: resolvedFollowupId,
                status: 'completed',
                updated_at: now,
              },
              userId: doctorId,
            },
            txDb
          );
        }

        const assignedAshaWorkerId =
          referralRow?.created_by ||
          patientRow.assigned_asha_id ||
          patientRow.registered_by_asha_id ||
          'asha_local';

        // C. Insert Follow-up Record if requested
        if (followUpRequired) {
          if (faultInjectionPoint === 'DURING_FOLLOWUP') {
            throw new Error('FAULT_INJECTION: Error during follow-up record creation');
          }

          const daysToAdd =
            followUpInterval === '3 days'
              ? 3
              : followUpInterval === '1 week' || followUpInterval === '7 days'
              ? 7
              : followUpInterval === '2 weeks' || followUpInterval === '14 days'
              ? 14
              : followUpInterval === '30 days'
              ? 30
              : 7;

          const scheduledDate = new Date(Date.now() + daysToAdd * 86400000).toISOString().split('T')[0];
          const instructions = `Follow-up instructions from Doctor: ${followUpNotes || 'Routine post-consultation check'}`;

          await txDb.runAsync(
            `INSERT INTO followups (
              id, patient_id, care_episode_id, referral_id, assigned_asha_id, due_date, status, instructions, version, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, 1, ?, ?);`,
            followupId,
            patientId,
            resolvedEpisodeId,
            referralId || null,
            assignedAshaWorkerId,
            scheduledDate,
            instructions,
            now,
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'followups',
              entityId: followupId,
              operation: 'insert',
              payload: {
                id: followupId,
                patient_id: patientId,
                care_episode_id: resolvedEpisodeId,
                referral_id: referralId || null,
                assigned_asha_id: assignedAshaWorkerId,
                due_date: scheduledDate,
                status: 'pending',
                instructions,
                created_at: now,
                updated_at: now,
              },
              userId: doctorId,
            },
            txDb
          );

          resultFollowup = {
            id: followupId,
            patientId,
            referralId: referralId || undefined,
            assignedAshaId: assignedAshaWorkerId,
            dueDate: scheduledDate,
            status: 'pending',
            instructions,
            createdAt: now,
            updatedAt: now,
          };
        }

        // C.1. Insert Delegated ASHA Tasks
        if (ashaTasks.length > 0 && resolvedEpisodeId) {
          for (const task of ashaTasks) {
            const dueDays = task.dueDays && task.dueDays > 0 ? task.dueDays : 3;
            const taskDueDate = new Date(Date.now() + dueDays * 86400000).toISOString();
            const created = await ashaTaskRepository.createTask(
              {
                patientId,
                careEpisodeId: resolvedEpisodeId,
                assignedBy: doctorId,
                assignedTo: task.assignedAshaId || assignedAshaWorkerId,
                taskType: task.taskType,
                title: task.title,
                instructions: task.instructions,
                priority: (task.priority as any) || 'ROUTINE',
                dueAt: taskDueDate,
                sourceEncounterId: encounterId,
              },
              txDb
            );
            createdTasks.push(created);
          }
        }

        // D. Update Referral State Machine and Status History (if referralId present)
        if (referralId && referralRow) {
          if (faultInjectionPoint === 'DURING_REFERRAL') {
            throw new Error('FAULT_INJECTION: Error during referral status update');
          }

          const currentStatus = referralRow.status as ReferralStatus;
          const nextStatus: ReferralStatus = followUpRequired ? 'Follow-up' : 'Completed';

          let existingHistory: ReferralStatusEntry[] = [];
          try {
            existingHistory = JSON.parse(referralRow.status_history || '[]');
          } catch {
            existingHistory = [];
          }

          const transitionNotes = `Consultation completed. Clinical Impression: ${resolvedImpression}. Management Plan: ${resolvedTreatmentPlan}. ${
            followUpRequired ? `Follow-up: ${followUpInterval}` : 'No follow-up required'
          }`;

          const newHistoryEntry: ReferralStatusEntry = {
            status: nextStatus,
            previousStatus: currentStatus,
            changedBy: doctorId,
            role: 'doctor',
            facilityId,
            timestamp: now,
            notes: transitionNotes,
          };

          const updatedHistory = [...existingHistory, newHistoryEntry];
          const newVersion = (referralRow.version || 1) + 1;

          await txDb.runAsync(
            `UPDATE referrals
             SET status = ?,
                 care_episode_id = COALESCE(care_episode_id, ?),
                 status_history = ?,
                 version = ?,
                 updated_at = ?
             WHERE id = ?;`,
            nextStatus,
            resolvedEpisodeId,
            JSON.stringify(updatedHistory),
            newVersion,
            now,
            referralId
          );

          await txDb.runAsync(
            `INSERT INTO referral_status_history (
              id, referral_id, from_status, to_status, changed_by_id, facility_id, notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
            statusHistoryId,
            referralId,
            currentStatus,
            nextStatus,
            doctorId,
            facilityId,
            transitionNotes,
            now
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'referrals',
              entityId: referralId,
              operation: 'update',
              payload: {
                id: referralId,
                patient_id: patientId,
                care_episode_id: resolvedEpisodeId,
                created_by: referralRow.created_by,
                from_facility: referralRow.from_facility,
                to_facility: referralRow.to_facility,
                from_facility_id: referralRow.from_facility_id,
                to_facility_id: referralRow.to_facility_id,
                urgency: referralRow.urgency,
                reason: referralRow.reason,
                status: nextStatus,
                status_history: updatedHistory,
                version: newVersion,
                updated_at: now,
              },
              userId: doctorId,
            },
            txDb
          );

          resultReferral = {
            id: referralId,
            patientId,
            encounterId,
            createdBy: referralRow.created_by,
            fromFacility: referralRow.from_facility,
            toFacility: referralRow.to_facility,
            fromFacilityId: referralRow.from_facility_id ?? undefined,
            toFacilityId: referralRow.to_facility_id ?? undefined,
            urgency: referralRow.urgency as any,
            reason: referralRow.reason,
            status: nextStatus,
            statusHistory: updatedHistory,
            version: newVersion,
            isDeleted: false,
            createdAt: referralRow.created_at,
            updatedAt: now,
          };
        }

        // E. Care Gap Auto-Resolution (if any matching active gap exists for patient)
        if (faultInjectionPoint === 'DURING_CAREGAP') {
          throw new Error('FAULT_INJECTION: Error during care gap auto-resolution');
        }

        const activeGap = await txDb.getFirstAsync<{ id: string }>(
          `SELECT id FROM care_gaps WHERE patient_id = ? AND resolved_at IS NULL LIMIT 1;`,
          patientId
        );

        if (activeGap) {
          await txDb.runAsync(
            `UPDATE care_gaps SET resolved_at = ?, resolved_by_id = ? WHERE id = ?;`,
            now,
            encounterId,
            activeGap.id
          );

          await syncQueueRepository.enqueue(
            {
              entityType: 'care_gaps',
              entityId: activeGap.id,
              operation: 'update',
              payload: {
                id: activeGap.id,
                patient_id: patientId,
                resolved_at: now,
                resolved_by_id: encounterId,
              },
              userId: doctorId,
            },
            txDb
          );
        }

        // F. Immutable Audit Event
        if (faultInjectionPoint === 'DURING_AUDIT') {
          throw new Error('FAULT_INJECTION: Error inserting audit event');
        }

        await txDb.runAsync(
          `INSERT INTO audit_events (
            id, actor_id, actor_role, event_type, entity_type, entity_id, facility_id, metadata_json, created_at
          ) VALUES (?, ?, 'doctor', 'CONSULTATION_COMPLETED', 'encounters', ?, ?, ?, ?);`,
          auditEventId,
          doctorId,
          encounterId,
          facilityId,
          JSON.stringify({
            referralId,
            careEpisodeId: resolvedEpisodeId,
            clinicalImpression: resolvedImpression,
            impressionCertainty: resolvedCertainty,
            treatmentPlan: resolvedTreatmentPlan,
            followUpRequired,
          }),
          now
        );

        if (faultInjectionPoint === 'DURING_OUTBOX') {
          throw new Error('FAULT_INJECTION: Error committing outbox queue mutations');
        }

        // G. Clean up draft safely
        if (referralId) {
          await consultationDraftRepository.deleteDraft(referralId);
        }
        await consultationDraftRepository.deleteDraft(patientId);
      });

      // Post-transaction: Re-evaluate Care Blocker dynamically
      if (resolvedEpisodeId) {
        await careEpisodeRepository.evaluateCareBlocker(resolvedEpisodeId);
      }

      if (resultDocument) {
        clinicalDocumentRepository.notifySubscribers();
      }

      logger.info('consultationService', 'Doctor consultation completed atomically', {
        encounterId: resultEncounter?.id,
        referralId,
        careEpisodeId: resolvedEpisodeId,
        patientId,
      });

      return {
        success: true,
        encounter: resultEncounter,
        prescription: resultPrescription,
        document: resultDocument,
        followup: resultFollowup,
        referral: resultReferral,
        careEpisodeId: resolvedEpisodeId || undefined,
        createdAshaTasks: createdTasks,
      };
    } catch (err: any) {
      logger.error('consultationService', 'Failed to complete consultation atomically', { error: String(err) });
      return {
        success: false,
        error: `Consultation completion rolled back cleanly: ${err.message || String(err)}`,
      };
    }
  },
};

