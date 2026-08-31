/**
 * Closed-Loop Diagnostic Coordination Service — Version 5.0.
 *
 * Implements test ordering, destination facility routing, status progression,
 * structured lab result attachment, and doctor review.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { diagnosticRepository } from '../../../storage/repositories/diagnosticRepository';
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
   */
  async orderTest(params: {
    patientId: string;
    encounterId?: string;
    referralId?: string;
    testId: string;
    testName: string;
    orderedBy: string;
    orderingFacilityId: string;
    destinationFacilityId: string;
    clinicalIndication: string;
    urgency?: 'routine' | 'urgent' | 'emergency';
    scheduledAt?: string;
  }): Promise<DiagnosticOrder> {
    logger.info('DiagnosticService', 'Ordering diagnostic test', {
      patientId: params.patientId,
      test: params.testName,
      destinationFacility: params.destinationFacilityId,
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
   * Get all orders for a patient.
   */
  async getPatientOrders(patientId: string): Promise<DiagnosticOrder[]> {
    return await diagnosticRepository.getOrdersByPatient(patientId);
  },

  /**
   * Get worklist for a hospital or laboratory facility.
   */
  async getFacilityWorklist(facilityId: string): Promise<DiagnosticOrder[]> {
    return await diagnosticRepository.getOrdersByFacility(facilityId);
  },
};
