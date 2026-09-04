/**
 * Canonical Prescription Summary Domain Service.
 *
 * Implements Architecture & Clinical Safety Invariants:
 * - Pure Read-Only Derived Domain Service: READ -> RESOLVE -> DERIVE -> RETURN.
 * - Zero SQLite writes, zero state mutations, zero sync queue triggers, zero repository notifications.
 * - ONE source of truth for cross-role presentation (Patient, ASHA, Doctor, Chemist).
 * - Independent Lifecycles: Prescription fulfillment vs. Document availability.
 * - Batched local-first queries to eliminate N+1 database roundtrips.
 *
 * Aligned with Architecture.md §4, PRD.md §10, and UI/UX Master Plan.
 */

import { prescriptionRepository } from '../storage/repositories/prescriptionRepository';
import { dispensingRepository } from '../storage/repositories/dispensingRepository';
import { clinicalDocumentRepository } from '../storage/repositories/clinicalDocumentRepository';
import { encounterRepository } from '../storage/repositories/encounterRepository';
import { followupRepository } from '../storage/repositories/followupRepository';
import { referralRepository } from '../storage/repositories/referralRepository';
import * as FileSystem from 'expo-file-system/legacy';
import {
  PrescriptionItem,
  PrescriptionSummary,
  PrescriptionSummaryMedicine,
  DocumentLifecycleStatus,
  ClinicalDocument,
  PharmacyFulfillment,
  Followup,
  Referral,
} from '../types/domain';
import { logger } from '../core/logger';

/**
 * Pure function to map PharmacyFulfillment items to PrescriptionSummaryMedicine items.
 */
function mapFulfillmentItemsToMedicines(
  rawItems: PrescriptionItem[],
  fulfillment: PharmacyFulfillment | null
): PrescriptionSummaryMedicine[] {
  if (fulfillment && fulfillment.items.length > 0) {
    return fulfillment.items.map((fi) => {
      let status: 'TO_COLLECT' | 'PARTIALLY_GIVEN' | 'DISPENSED' = 'TO_COLLECT';
      if (fi.status === 'DISPENSED') {
        status = 'DISPENSED';
      } else if (fi.status === 'PARTIALLY_DISPENSED') {
        status = 'PARTIALLY_GIVEN';
      }

      return {
        medicineName: fi.medicineName,
        dosage: fi.dosage,
        frequency: fi.frequency,
        durationDays: fi.durationDays,
        instructions: fi.instructions,
        prescribedQuantity: fi.quantityPrescribed,
        dispensedQuantity: fi.quantityDispensed,
        fulfillmentStatus: status,
      };
    });
  }

  // Fallback if no fulfillment record exists yet
  return rawItems.map((item) => ({
    medicineName: item.medicineName,
    dosage: item.dosage,
    frequency: item.frequency,
    durationDays: item.durationDays,
    instructions: item.instructions,
    prescribedQuantity: 10,
    dispensedQuantity: 0,
    fulfillmentStatus: 'TO_COLLECT',
  }));
}

/**
 * Pure function to determine document status without side effects.
 */
async function resolveDocumentStatus(
  doc: ClinicalDocument | null
): Promise<{ status: DocumentLifecycleStatus; label: string }> {
  if (!doc) {
    return {
      status: 'NOT_UPLOADED',
      label: 'No original prescription document was uploaded for this visit.',
    };
  }

  // Check if binary is physically present in local cache
  if (doc.localPath) {
    try {
      const info = await FileSystem.getInfoAsync(doc.localPath);
      if (info.exists) {
        return {
          status: 'AVAILABLE_OFFLINE',
          label: 'Saved on this device',
        };
      }
    } catch {
      // Non-blocking file info check
    }
  }

  if (doc.remoteStorageKey) {
    return {
      status: 'AVAILABLE',
      label: 'Available',
    };
  }

  return {
    status: 'UNAVAILABLE_OFFLINE',
    label: "Prescription document isn't available offline. Connect to the internet to view it.",
  };
}

export const prescriptionSummaryService = {
  /**
   * Derive a canonical PrescriptionSummary for a single prescription.
   * Strictly read-only: READ -> RESOLVE -> DERIVE -> RETURN.
   */
  async getSummaryForPrescription(prescriptionId: string): Promise<PrescriptionSummary | null> {
    try {
      const rx = await prescriptionRepository.getById(prescriptionId);
      if (!rx) return null;

      const [ful, docsByRx, docsByEnc, enc, followups, referrals] = await Promise.all([
        dispensingRepository.getPrescriptionFulfillment(prescriptionId).catch(() => null),
        clinicalDocumentRepository.getByPrescriptionId(prescriptionId).catch(() => []),
        rx.encounterId
          ? clinicalDocumentRepository.getByEncounterId(rx.encounterId).catch(() => [])
          : Promise.resolve([]),
        rx.encounterId ? encounterRepository.getById(rx.encounterId).catch(() => null) : Promise.resolve(null),
        followupRepository.getByPatientId(rx.patientId).catch(() => []),
        referralRepository.getByPatientId(rx.patientId).catch(() => []),
      ]);

      // Resolve attached document (prescription link takes priority, encounter link fallback)
      const allDocs = [...docsByRx, ...docsByEnc];
      const activeDoc =
        allDocs.find((d) => !d.isDeleted && d.documentType === 'PRESCRIPTION') || allDocs[0] || null;

      const { status: docStatus, label: docStatusLabel } = await resolveDocumentStatus(activeDoc);

      // Parse items safely
      let rawItems: PrescriptionItem[] = [];
      if (Array.isArray(rx.items)) {
        rawItems = rx.items;
      } else if (typeof rx.items === 'string') {
        try {
          rawItems = JSON.parse(rx.items);
        } catch {
          rawItems = [];
        }
      }

      // Derive structured medicines with individual fulfillment
      const medicines = mapFulfillmentItemsToMedicines(rawItems, ful);

      // Derive overall fulfillment status
      let overallFulfillment: 'TO_COLLECT' | 'PARTIALLY_GIVEN' | 'DISPENSED' = 'TO_COLLECT';
      if (ful?.overallStatus === 'DISPENSED') {
        overallFulfillment = 'DISPENSED';
      } else if (ful?.overallStatus === 'PARTIALLY_DISPENSED') {
        overallFulfillment = 'PARTIALLY_GIVEN';
      }

      // Associate nearest relevant follow-up
      const matchedFollowup: Followup | undefined =
        followups.find((f: Followup) => f.status === 'pending') || followups[0];

      // Associate nearest relevant referral
      const matchedReferral: Referral | undefined =
        referrals.find((r: Referral) => r.encounterId === rx.encounterId) ||
        referrals.find((r: Referral) => r.status === 'Created' || r.status === 'Accepted' || r.status === 'Routed') ||
        referrals[0];

      return {
        prescriptionId: rx.id,
        encounterId: rx.encounterId,
        patientId: rx.patientId,
        prescribedBy: enc?.performedBy || rx.doctorId || 'Medical Officer',
        facility: enc?.facilityId || rx.facilityId || 'Primary Health Centre',
        facilityId: enc?.facilityId || rx.facilityId,
        prescribedAt: rx.createdAt,
        medicines,
        clinicalInstructions: rx.notes,
        followUp: matchedFollowup
          ? {
              dueDate: matchedFollowup.dueDate,
              instructions: matchedFollowup.instructions,
              status: matchedFollowup.status,
            }
          : undefined,
        referral: matchedReferral
          ? {
              toFacility: matchedReferral.toFacility,
              reason: matchedReferral.reason,
              status: matchedReferral.status,
            }
          : undefined,
        fulfillmentStatus: overallFulfillment,
        isFullyDispensed: overallFulfillment === 'DISPENSED',
        isPartiallyDispensed: overallFulfillment === 'PARTIALLY_GIVEN',
        originalDocument: activeDoc,
        documentStatus: docStatus,
        documentStatusLabel: docStatusLabel,
      };
    } catch (err) {
      logger.error('prescriptionSummaryService', 'Failed to derive summary', {
        prescriptionId,
        error: String(err),
      });
      return null;
    }
  },

  /**
   * Derive canonical PrescriptionSummaries for all prescriptions of a patient.
   * Batches database queries in single roundtrips to eliminate N+1 overhead.
   */
  async getSummariesForPatient(patientId: string): Promise<PrescriptionSummary[]> {
    try {
      // 1. Batched load of all related entities in parallel
      const [prescriptions, allDocs, allEncounters, allFollowups, allReferrals] = await Promise.all([
        prescriptionRepository.getByPatientId(patientId).catch(() => []),
        clinicalDocumentRepository.getByPatientId(patientId).catch(() => []),
        encounterRepository.getEncountersByPatient(patientId).catch(() => []),
        followupRepository.getByPatientId(patientId).catch(() => []),
        referralRepository.getByPatientId(patientId).catch(() => []),
      ]);

      if (prescriptions.length === 0) return [];

      const rxIds = prescriptions.map((p) => p.id);
      const fulfillmentsMap = await dispensingRepository.getFulfillmentsForPrescriptions(rxIds);

      // 2. Index auxiliary records by foreign keys in-memory for instant lookups
      const docsByRx = new Map<string, ClinicalDocument[]>();
      const docsByEnc = new Map<string, ClinicalDocument[]>();
      for (const doc of allDocs) {
        if (doc.prescriptionId) {
          if (!docsByRx.has(doc.prescriptionId)) docsByRx.set(doc.prescriptionId, []);
          docsByRx.get(doc.prescriptionId)!.push(doc);
        }
        if (doc.encounterId) {
          if (!docsByEnc.has(doc.encounterId)) docsByEnc.set(doc.encounterId, []);
          docsByEnc.get(doc.encounterId)!.push(doc);
        }
      }

      const encountersById = new Map(allEncounters.map((e) => [e.id, e]));

      // 3. Derive summaries in memory
      const summaries: PrescriptionSummary[] = [];

      for (const rx of prescriptions) {
        const attachedDocs = [
          ...(docsByRx.get(rx.id) || []),
          ...(rx.encounterId ? docsByEnc.get(rx.encounterId) || [] : []),
        ];
        const activeDoc =
          attachedDocs.find((d) => !d.isDeleted && d.documentType === 'PRESCRIPTION') ||
          attachedDocs[0] ||
          null;

        const { status: docStatus, label: docStatusLabel } = await resolveDocumentStatus(activeDoc);

        let rawItems: PrescriptionItem[] = [];
        if (Array.isArray(rx.items)) {
          rawItems = rx.items;
        } else if (typeof rx.items === 'string') {
          try {
            rawItems = JSON.parse(rx.items);
          } catch {
            rawItems = [];
          }
        }

        const ful = fulfillmentsMap[rx.id] || null;
        const medicines = mapFulfillmentItemsToMedicines(rawItems, ful);

        let overallFulfillment: 'TO_COLLECT' | 'PARTIALLY_GIVEN' | 'DISPENSED' = 'TO_COLLECT';
        if (ful?.overallStatus === 'DISPENSED') {
          overallFulfillment = 'DISPENSED';
        } else if (ful?.overallStatus === 'PARTIALLY_DISPENSED') {
          overallFulfillment = 'PARTIALLY_GIVEN';
        }

        const enc = rx.encounterId ? encountersById.get(rx.encounterId) : null;
        const matchedFollowup: Followup | undefined =
          allFollowups.find((f: Followup) => f.status === 'pending') || allFollowups[0];
        const matchedReferral: Referral | undefined =
          allReferrals.find((r: Referral) => r.encounterId === rx.encounterId) || allReferrals[0];

        summaries.push({
          prescriptionId: rx.id,
          encounterId: rx.encounterId,
          patientId: rx.patientId,
          prescribedBy: enc?.performedBy || rx.doctorId || 'Medical Officer',
          facility: enc?.facilityId || rx.facilityId || 'Primary Health Centre',
          facilityId: enc?.facilityId || rx.facilityId,
          prescribedAt: rx.createdAt,
          medicines,
          clinicalInstructions: rx.notes,
          followUp: matchedFollowup
            ? {
                dueDate: matchedFollowup.dueDate,
                instructions: matchedFollowup.instructions,
                status: matchedFollowup.status,
              }
            : undefined,
          referral: matchedReferral
            ? {
                toFacility: matchedReferral.toFacility,
                reason: matchedReferral.reason,
                status: matchedReferral.status,
              }
            : undefined,
          fulfillmentStatus: overallFulfillment,
          isFullyDispensed: overallFulfillment === 'DISPENSED',
          isPartiallyDispensed: overallFulfillment === 'PARTIALLY_GIVEN',
          originalDocument: activeDoc,
          documentStatus: docStatus,
          documentStatusLabel: docStatusLabel,
        });
      }

      // Sort newest first
      summaries.sort((a, b) => new Date(b.prescribedAt).getTime() - new Date(a.prescribedAt).getTime());
      return summaries;
    } catch (err) {
      logger.error('prescriptionSummaryService', 'Failed to derive patient summaries', {
        patientId,
        error: String(err),
      });
      return [];
    }
  },
};
