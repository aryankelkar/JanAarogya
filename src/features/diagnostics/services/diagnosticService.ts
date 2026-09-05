/**
 * Closed-Loop Diagnostic Coordination Service — Version 5.0.
 *
 * Implements test ordering, destination facility routing, status progression,
 * structured lab result attachment, and doctor review.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { diagnosticRepository } from '../../../storage/repositories/diagnosticRepository';
import { clinicalDocumentRepository } from '../../../storage/repositories/clinicalDocumentRepository';
import {
  DiagnosticTest,
  FacilityDiagnostic,
  DiagnosticOrder,
  DiagnosticResultItem,
} from '../../../types/domain';
import { logger } from '../../../core/logger';

export const diagnosticService = {
  /**
   * Get all tests in the catalog.
   */
  async getCatalog(): Promise<DiagnosticTest[]> {
    return await diagnosticRepository.getAllTests();
  },

  /**
   * Find capable facilities offering a specific diagnostic test.
   */
  async findCapableFacilities(testId: string): Promise<FacilityDiagnostic[]> {
    return await diagnosticRepository.findCapableFacilities(testId);
  },

  /**
   * Place a new Diagnostic Test Order.
   * Enforces idempotency against duplicate taps/retries while allowing explicit repeat orders.
   */
  async orderTest(params: {
    patientId: string;
    encounterId?: string;
    careEpisodeId?: string;
    referralId?: string;
    testId: string;
    testName: string;
    orderedBy: string;
    orderingFacilityId: string;
    destinationFacilityId: string;
    clinicalIndication: string;
    urgency?: 'routine' | 'urgent' | 'emergency';
    scheduledAt?: string;
    idempotencyKey?: string;
    isRepeatOrder?: boolean;
  }): Promise<DiagnosticOrder> {
    logger.info('DiagnosticService', 'Ordering diagnostic test', {
      patientId: params.patientId,
      test: params.testName,
      destinationFacility: params.destinationFacilityId,
      careEpisodeId: params.careEpisodeId,
      isRepeatOrder: params.isRepeatOrder,
    });

    return await diagnosticRepository.createOrder(params);
  },

  /**
   * Progress order status to SAMPLE_COLLECTED.
   */
  async recordSampleCollection(orderId: string, actorId: string): Promise<void> {
    await diagnosticRepository.updateStatus(orderId, 'SAMPLE_COLLECTED', actorId, {
      sampleCollectedAt: new Date().toISOString(),
      sampleCollectedBy: actorId,
    });
  },

  /**
   * Attach an external medical test report (photo, PDF, manual details) to an exact diagnostic order.
   * Invariant: Does not alter order status; marks document NOT_VERIFIED.
   */
  async attachReport(params: {
    diagnosticOrderId: string;
    patientId: string;
    careEpisodeId?: string;
    encounterId?: string;
    uploadedBy: string;
    uploadedRole: 'PATIENT' | 'ASHA' | 'DOCTOR' | 'LAB_STAFF';
    localPath: string;
    mimeType: string;
    fileSize: number;
    checksum: string;
    reportDate?: string;
    sourceFacilityId?: string;
    sourceFacilityName?: string;
    attachmentGroupId?: string;
    notes?: string;
  }) {
    logger.info('DiagnosticService', 'Attaching external report to order', {
      orderId: params.diagnosticOrderId,
      uploadedRole: params.uploadedRole,
    });
    return await diagnosticRepository.attachReport(params);
  },

  /**
   * Doctor explicitly confirms and verifies structured results for an order.
   * Authorization Guard: Role must be Doctor / Medical Officer.
   */
  async verifyResult(params: {
    orderId: string;
    doctorId: string;
    doctorRole: string;
    results: DiagnosticResultItem[];
    resultSummary: string;
    resultSource?: string;
    doctorNotes?: string;
    verifiedDocumentIds?: string[];
  }): Promise<void> {
    logger.info('DiagnosticService', 'Doctor verifying diagnostic result', {
      orderId: params.orderId,
      doctorId: params.doctorId,
    });
    await diagnosticRepository.verifyResult(params);
  },

  /**
   * Explicitly verify/review a specific supporting clinical document.
   * Strictly decoupled from order result verification.
   */
  async verifyDocument(params: {
    documentId: string;
    doctorId: string;
    doctorRole?: string;
  }): Promise<void> {
    logger.info('DiagnosticService', 'Doctor verifying individual clinical document', {
      documentId: params.documentId,
      doctorId: params.doctorId,
    });
    await clinicalDocumentRepository.verifyDocument(params);
  },

  /**
   * Attach structured laboratory or radiological results to the order.
   */
  async attachResults(params: {
    orderId: string;
    results: DiagnosticResultItem[];
    resultSummary: string;
    reportedBy: string;
  }): Promise<void> {
    logger.info('DiagnosticService', 'Attaching results to order', { orderId: params.orderId });
    await diagnosticRepository.attachResults(params);
  },

  /**
   * Clinician marks diagnostic results as reviewed with clinical notes.
   */
  async reviewResults(params: {
    orderId: string;
    doctorId: string;
    doctorNotes: string;
  }): Promise<void> {
    logger.info('DiagnosticService', 'Doctor reviewing diagnostic results', { orderId: params.orderId });
    await diagnosticRepository.reviewResults(params);
  },

  /**
   * Get single order enriched with its attachments.
   */
  async getOrderWithAttachments(orderId: string): Promise<(DiagnosticOrder & { attachments: any[] }) | null> {
    return await diagnosticRepository.getOrderWithAttachments(orderId);
  },

  /**
   * Get all orders for a patient.
   */
  async getPatientOrders(patientId: string): Promise<DiagnosticOrder[]> {
    return await diagnosticRepository.getOrdersByPatient(patientId);
  },

  /**
   * Get all orders for a care episode with attachments.
   */
  async getOrdersByCareEpisode(careEpisodeId: string): Promise<DiagnosticOrder[]> {
    return await diagnosticRepository.getOrdersByCareEpisode(careEpisodeId);
  },

  /**
   * Get worklist for a hospital or laboratory facility.
   */
  async getFacilityWorklist(facilityId: string): Promise<DiagnosticOrder[]> {
    return await diagnosticRepository.getOrdersByFacility(facilityId);
  },
};
