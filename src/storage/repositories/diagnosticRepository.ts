/**
 * Diagnostic Catalog, Test Orders & Closed-Loop Results Repository — Version 5.0.
 *
 * Implements test ordering, capable facility discovery, status lifecycle transitions,
 * structured lab results, clinician review, and sync outbox staging.
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import { getDatabase } from '../database';
import {
  DiagnosticTest,
  FacilityDiagnostic,
  DiagnosticOrder,
  DiagnosticOrderStatus,
  DiagnosticResultItem,
  ClinicalDocument,
  AttachDiagnosticReportInput,
  VerifyDiagnosticResultInput,
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { careEpisodeRepository } from './careEpisodeRepository';
import { clinicalDocumentRepository } from './clinicalDocumentRepository';
import { auditEventRepository } from './auditEventRepository';
import { logger } from '../../core/logger';

export interface FacilityDiagnosticWithTravel extends FacilityDiagnostic {
  distanceKm?: number;
  travelBurden?: 'LOW' | 'MEDIUM' | 'HIGH';
  latitude?: number;
  longitude?: number;
  block?: string;
}

function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export const DEFAULT_DIAGNOSTIC_TESTS: DiagnosticTest[] = [
  { id: 'diag_cbc', name: 'Complete Blood Count (CBC / Hemogram)', code: '58410-2', category: 'laboratory', sampleType: 'blood', standardTurnaroundHours: 4, isCommon: true, description: 'Hb, TLC, DLC, Platelet count for anemia & infection' },
  { id: 'diag_fbg', name: 'Fasting Blood Glucose (FBG)', code: '1558-6', category: 'point_of_care', sampleType: 'blood', standardTurnaroundHours: 1, isCommon: true, description: 'Screening for Diabetes Mellitus' },
  { id: 'diag_hba1c', name: 'Glycated Hemoglobin (HbA1c)', code: '4548-4', category: 'laboratory', sampleType: 'blood', standardTurnaroundHours: 12, isCommon: true, description: '3-month average blood glucose control' },
  { id: 'diag_urine_re', name: 'Urine Routine & Microscopy (Urine R/E)', code: '24357-6', category: 'laboratory', sampleType: 'urine', standardTurnaroundHours: 2, isCommon: true, description: 'Protein, Sugar, Pus cells, RBCs for UTI & renal evaluation' },
  { id: 'diag_lipid', name: 'Lipid Profile', code: '24331-1', category: 'laboratory', sampleType: 'blood', standardTurnaroundHours: 12, isCommon: true, description: 'Total Cholesterol, HDL, LDL, Triglycerides' },
  { id: 'diag_upt', name: 'Urine Pregnancy Test (UPT)', code: '2106-3', category: 'point_of_care', sampleType: 'urine', standardTurnaroundHours: 1, isCommon: true, description: 'Rapid hCG card test for pregnancy confirmation' },
  { id: 'diag_xray_chest', name: 'Chest X-Ray (PA View)', code: '36554-4', category: 'radiology', sampleType: 'none', standardTurnaroundHours: 6, isCommon: true, description: 'Radiological imaging for pulmonary & cardiac pathology' },
  { id: 'diag_usg_obs', name: 'Obstetric / Abdominal Ultrasound (USG)', code: '24604-1', category: 'radiology', sampleType: 'none', standardTurnaroundHours: 2, isCommon: true, description: 'Antenatal fetal well-being & abdominal anomaly scan' },
  { id: 'diag_ecg_12', name: '12-Lead Electrocardiogram (ECG)', code: '11524-6', category: 'cardiology', sampleType: 'none', standardTurnaroundHours: 1, isCommon: true, description: 'Cardiac rhythm, ischemia, and infarction evaluation' },
  { id: 'diag_kft_creat', name: 'Serum Creatinine & Urea (KFT)', code: '24362-6', category: 'laboratory', sampleType: 'blood', standardTurnaroundHours: 6, isCommon: true, description: 'Renal function assessment for hypertension & diabetes' },
  { id: 'diag_sputum_afb', name: 'Sputum AFB / GeneXpert (TB)', code: '89371-9', category: 'laboratory', sampleType: 'sputum', standardTurnaroundHours: 24, isCommon: true, description: 'Microbiological detection of Mycobacterium tuberculosis' },
  { id: 'diag_rdt_malaria', name: 'Malaria / Dengue Rapid Test (RDT)', code: '75323-6', category: 'point_of_care', sampleType: 'blood', standardTurnaroundHours: 1, isCommon: true, description: 'Point-of-care antigen detection for acute febrile illness' },
];

const diagnosticSubscribers = new Set<() => void>();

export const diagnosticRepository = {
  /**
   * Subscribe to diagnostic catalog, order, and result updates (local mutations and inbound sync).
   */
  subscribe(callback: () => void): () => void {
    diagnosticSubscribers.add(callback);
    return () => diagnosticSubscribers.delete(callback);
  },

  notifySubscribers(): void {
    diagnosticSubscribers.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        logger.error('DiagnosticRepository', 'Subscriber callback error', { error: String(err) });
      }
    });
  },

  /**
   * Seed baseline diagnostic catalog and facility offerings.
   */
  async seedBaseline(): Promise<void> {
    const db = await getDatabase();
    for (const test of DEFAULT_DIAGNOSTIC_TESTS) {
      await db.runAsync(
        `INSERT OR IGNORE INTO diagnostic_tests (id, name, code, category, sample_type, standard_turnaround_hours, is_common, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        test.id,
        test.name,
        test.code || null,
        test.category,
        test.sampleType || null,
        test.standardTurnaroundHours,
        test.isCommon ? 1 : 0,
        test.description || null
      );
    }
  },

  /**
   * Get all registered diagnostic tests in the catalog.
   */
  async getAllTests(): Promise<DiagnosticTest[]> {
    await this.seedBaseline();
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>('SELECT * FROM diagnostic_tests ORDER BY is_common DESC, name ASC;');
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      category: r.category,
      sampleType: r.sample_type,
      standardTurnaroundHours: r.standard_turnaround_hours,
      isCommon: r.is_common === 1,
      description: r.description,
    }));
  },

  /**
   * Find capable facilities that offer a specific diagnostic test.
   */
  async findCapableFacilities(testId: string): Promise<FacilityDiagnostic[]> {
    await this.seedBaseline();
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT fd.*, f.name AS fac_name, dt.name AS test_name, dt.category, dt.sample_type
       FROM facility_diagnostics fd
       JOIN facilities f ON f.id = fd.facility_id
       JOIN diagnostic_tests dt ON dt.id = fd.test_id
       WHERE fd.test_id = ? AND fd.is_available = 1 AND f.status = 'active'
       ORDER BY f.referral_level ASC;`,
      testId
    );

    return rows.map((r) => ({
      id: r.id,
      facilityId: r.facility_id,
      testId: r.test_id,
      isAvailable: r.is_available === 1,
      estimatedTurnaroundHours: r.estimated_turnaround_hours,
      bookingRequired: r.booking_required === 1,
      priceInr: r.price_inr,
      lastUpdatedAt: r.last_updated_at,
      facilityName: r.fac_name,
    }));
  },

  /**
   * Find capable diagnostic facilities minimizing rural patient travel burden.
   * Ranks facilities offering the test by physical distance from patient or source facility.
   */
  async findCapableFacilitiesWithTravelEstimate(params: {
    testId: string;
    userLat?: number;
    userLon?: number;
    fromFacilityId?: string;
  }): Promise<FacilityDiagnosticWithTravel[]> {
    await this.seedBaseline();
    const db = await getDatabase();

    let originLat = params.userLat;
    let originLon = params.userLon;

    if ((originLat === undefined || originLon === undefined) && params.fromFacilityId) {
      const originFac = await db.getFirstAsync<{ latitude: number | null; longitude: number | null }>(
        'SELECT latitude, longitude FROM facilities WHERE id = ?;',
        params.fromFacilityId
      );
      if (originFac?.latitude && originFac?.longitude) {
        originLat = originFac.latitude;
        originLon = originFac.longitude;
      }
    }

    const rows = await db.getAllAsync<any>(
      `SELECT fd.*, f.name AS fac_name, f.latitude, f.longitude, f.block, f.referral_level,
              dt.name AS test_name, dt.category, dt.sample_type
       FROM facility_diagnostics fd
       JOIN facilities f ON f.id = fd.facility_id
       JOIN diagnostic_tests dt ON dt.id = fd.test_id
       WHERE fd.test_id = ? AND fd.is_available = 1 AND f.status = 'active'
       ORDER BY f.referral_level ASC;`,
      params.testId
    );

    const results: FacilityDiagnosticWithTravel[] = rows.map((r) => {
      let distanceKm: number | undefined;
      let travelBurden: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';

      if (originLat !== undefined && originLon !== undefined && r.latitude && r.longitude) {
        distanceKm = calculateDistanceKm(originLat, originLon, r.latitude, r.longitude);
        if (distanceKm > 25) {
          travelBurden = 'HIGH';
        } else if (distanceKm > 10) {
          travelBurden = 'MEDIUM';
        } else {
          travelBurden = 'LOW';
        }
      }

      return {
        id: r.id,
        facilityId: r.facility_id,
        testId: r.test_id,
        isAvailable: r.is_available === 1,
        estimatedTurnaroundHours: r.estimated_turnaround_hours,
        bookingRequired: r.booking_required === 1,
        priceInr: r.price_inr,
        lastUpdatedAt: r.last_updated_at,
        facilityName: r.fac_name,
        latitude: r.latitude ?? undefined,
        longitude: r.longitude ?? undefined,
        block: r.block ?? undefined,
        distanceKm,
        travelBurden,
      };
    });

    if (originLat !== undefined && originLon !== undefined) {
      results.sort((a, b) => {
        const distA = a.distanceKm ?? 9999;
        const distB = b.distanceKm ?? 9999;
        return distA - distB;
      });
    }

    return results;
  },

  /**
   * Create a new Diagnostic Test Order.
   * Enforces strict relational validation (patient, test, encounter, care episode),
   * sync idempotency protection (duplicate taps / retries return existing order),
   * while allowing legitimate clinical repeat investigations.
   */
  async createOrder(params: {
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
    const db = await getDatabase();

    // 1. Relational Validation: Patient must exist and not be soft-deleted
    const patientRow = await db.getFirstAsync<{ id: string; is_deleted: number }>(
      'SELECT id, is_deleted FROM patients WHERE id = ?;',
      params.patientId
    );
    if (!patientRow) {
      throw new Error(`Relational Safety Violation: Patient "${params.patientId}" does not exist.`);
    }
    if (patientRow.is_deleted === 1) {
      throw new Error(`Relational Safety Violation: Patient "${params.patientId}" is soft-deleted.`);
    }

    // 2. Relational Validation: Test catalog integrity
    await this.seedBaseline();
    const testRow = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM diagnostic_tests WHERE id = ?;',
      params.testId
    );
    if (!testRow) {
      const def = DEFAULT_DIAGNOSTIC_TESTS.find((t) => t.id === params.testId);
      if (def) {
        await db.runAsync(
          `INSERT OR IGNORE INTO diagnostic_tests (id, name, code, category, sample_type, standard_turnaround_hours, is_common, description)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
          def.id,
          def.name,
          def.code || null,
          def.category,
          def.sampleType || null,
          def.standardTurnaroundHours,
          def.isCommon ? 1 : 0,
          def.description || null
        );
      } else {
        throw new Error(`Relational Safety Violation: Diagnostic test "${params.testId}" does not exist in catalog.`);
      }
    }

    // 3. Relational Validation: Encounter must exist and belong to patient if supplied
    if (params.encounterId) {
      const encRow = await db.getFirstAsync<{ id: string; patient_id: string }>(
        'SELECT id, patient_id FROM encounters WHERE id = ?;',
        params.encounterId
      );
      if (!encRow) {
        throw new Error(`Relational Safety Violation: Encounter "${params.encounterId}" does not exist.`);
      }
      if (encRow.patient_id !== params.patientId) {
        throw new Error(
          `Relational Safety Violation: Encounter "${params.encounterId}" belongs to patient "${encRow.patient_id}", not "${params.patientId}".`
        );
      }
    }

    // 4. Relational Validation: Care Episode must exist and belong to patient if supplied
    if (params.careEpisodeId) {
      const cepRow = await db.getFirstAsync<{ id: string; patient_id: string }>(
        'SELECT id, patient_id FROM care_episodes WHERE id = ?;',
        params.careEpisodeId
      );
      if (!cepRow) {
        throw new Error(`Relational Safety Violation: Care Episode "${params.careEpisodeId}" does not exist.`);
      }
      if (cepRow.patient_id !== params.patientId) {
        throw new Error(
          `Relational Safety Violation: Care Episode "${params.careEpisodeId}" belongs to patient "${cepRow.patient_id}", not "${params.patientId}".`
        );
      }
    }

    // 5. Idempotency Guard (Section 31 & 64):
    // Duplicate submissions (double tap, network retry, same consultation action without isRepeatOrder)
    // return existing canonical active order.
    if (!params.isRepeatOrder) {
      let existingOrderRow: any = null;
      if (params.encounterId) {
        existingOrderRow = await db.getFirstAsync<any>(
          `SELECT id FROM diagnostic_orders
           WHERE patient_id = ? AND test_id = ? AND encounter_id = ?
             AND status IN ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING')
           ORDER BY created_at DESC LIMIT 1;`,
          params.patientId,
          params.testId,
          params.encounterId
        );
      } else if (params.careEpisodeId) {
        existingOrderRow = await db.getFirstAsync<any>(
          `SELECT id FROM diagnostic_orders
           WHERE patient_id = ? AND test_id = ? AND care_episode_id = ?
             AND status IN ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING')
           ORDER BY created_at DESC LIMIT 1;`,
          params.patientId,
          params.testId,
          params.careEpisodeId
        );
      }

      if (existingOrderRow) {
        logger.info('DiagnosticRepository', 'Idempotency match: returning existing canonical order for duplicate submission', {
          orderId: existingOrderRow.id,
          testId: params.testId,
          patientId: params.patientId,
        });
        const existingOrder = await this.getOrderWithAttachments(existingOrderRow.id);
        if (existingOrder) return existingOrder;
      }
    }

    // 6. Canonical Order Persistence
    const now = new Date().toISOString();
    const id = `diag_ord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const urgency = params.urgency || 'routine';
    const status: DiagnosticOrderStatus = 'ORDERED';

    await db.runAsync(
      `INSERT INTO diagnostic_orders (
        id, patient_id, encounter_id, care_episode_id, referral_id, test_id, test_name, ordered_by,
        ordering_facility_id, destination_facility_id, status, clinical_indication,
        urgency, scheduled_at, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?);`,
      id,
      params.patientId,
      params.encounterId || null,
      params.careEpisodeId || null,
      params.referralId || null,
      params.testId,
      params.testName,
      params.orderedBy,
      params.orderingFacilityId,
      params.destinationFacilityId,
      status,
      params.clinicalIndication,
      urgency,
      params.scheduledAt || null,
      now,
      now
    );

    const orderRecord: DiagnosticOrder = {
      id,
      patientId: params.patientId,
      encounterId: params.encounterId,
      careEpisodeId: params.careEpisodeId,
      referralId: params.referralId,
      testId: params.testId,
      testName: params.testName,
      orderedBy: params.orderedBy,
      orderingFacilityId: params.orderingFacilityId,
      destinationFacilityId: params.destinationFacilityId,
      status,
      clinicalIndication: params.clinicalIndication,
      urgency,
      scheduledAt: params.scheduledAt,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    // 7. Stage in Sync Outbox
    await syncQueueRepository.enqueue({
      entityType: 'diagnostic_orders',
      entityId: id,
      operation: 'insert',
      payload: {
        id,
        patient_id: params.patientId,
        encounter_id: params.encounterId || null,
        care_episode_id: params.careEpisodeId || null,
        referral_id: params.referralId || null,
        test_id: params.testId,
        test_name: params.testName,
        ordered_by: params.orderedBy,
        ordering_facility_id: params.orderingFacilityId,
        destination_facility_id: params.destinationFacilityId,
        status,
        clinical_indication: params.clinicalIndication,
        urgency,
        scheduled_at: params.scheduledAt || null,
        version: 1,
        created_at: now,
        updated_at: now,
      },
      userId: params.orderedBy,
    });

    // 8. Audit Event Logging (Section 49)
    try {
      await auditEventRepository.logEvent({
        actorId: params.orderedBy,
        actorRole: 'doctor',
        eventType: 'DIAGNOSTIC_ORDER_CREATED',
        entityType: 'diagnostic_orders',
        entityId: id,
        facilityId: params.orderingFacilityId,
        metadata: {
          orderId: id,
          patientId: params.patientId,
          testId: params.testId,
          testName: params.testName,
          encounterId: params.encounterId,
          careEpisodeId: params.careEpisodeId,
          urgency,
          isRepeatOrder: Boolean(params.isRepeatOrder),
        },
      });
    } catch {
      // ignore audit failure
    }

    // 9. Reactively evaluate care blocker if anchored to an episode
    if (params.careEpisodeId) {
      try {
        await careEpisodeRepository.evaluateCareBlocker(params.careEpisodeId);
      } catch {
        // ignore eval failure
      }
    }

    logger.info('DiagnosticRepository', 'Diagnostic order created', {
      orderId: id,
      patientId: params.patientId,
      test: params.testName,
    });

    this.notifySubscribers();

    return orderRecord;
  },

  /**
   * Update the status of a Diagnostic Order (e.g. SCHEDULED, SAMPLE_COLLECTED, PROCESSING).
   */
  async updateStatus(
    orderId: string,
    status: DiagnosticOrderStatus,
    actorId: string,
    metadata?: {
      sampleCollectedAt?: string;
      sampleCollectedBy?: string;
      scheduledAt?: string;
      cancellationReason?: string;
    }
  ): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    let sql = 'UPDATE diagnostic_orders SET status = ?, updated_at = ?, version = version + 1';
    const params: any[] = [status, now];

    if (metadata?.sampleCollectedAt) {
      sql += ', sample_collected_at = ?, sample_collected_by = ?';
      params.push(metadata.sampleCollectedAt, metadata.sampleCollectedBy || actorId);
    }
    if (metadata?.scheduledAt) {
      sql += ', scheduled_at = ?';
      params.push(metadata.scheduledAt);
    }
    if (metadata?.cancellationReason) {
      sql += ', cancellation_reason = ?';
      params.push(metadata.cancellationReason);
    }

    sql += ' WHERE id = ?;';
    params.push(orderId);

    await db.runAsync(sql, ...params);

    await syncQueueRepository.enqueue({
      entityType: 'diagnostic_orders',
      entityId: orderId,
      operation: 'update',
      payload: {
        id: orderId,
        status,
        sample_collected_at: metadata?.sampleCollectedAt,
        sample_collected_by: metadata?.sampleCollectedBy || actorId,
        scheduled_at: metadata?.scheduledAt,
        cancellation_reason: metadata?.cancellationReason,
        updated_at: now,
      },
      userId: actorId,
    });

    // Reactively evaluate care blocker if this order belongs to an active episode
    try {
      const row = await db.getFirstAsync<{ care_episode_id: string | null }>(
        'SELECT care_episode_id FROM diagnostic_orders WHERE id = ?;',
        orderId
      );
      if (row?.care_episode_id) {
        await careEpisodeRepository.evaluateCareBlocker(row.care_episode_id);
      }
    } catch {
      // ignore care blocker eval failure
    }

    logger.info('DiagnosticRepository', 'Diagnostic order status updated', { orderId, status });
    this.notifySubscribers();
  },

  /**
   * Cancel or record unable to complete for a diagnostic order with clinical/operational justification.
   */
  async cancelOrder(
    orderId: string,
    actorId: string,
    reason: string,
    status: 'CANCELLED' | 'UNABLE_TO_COMPLETE' = 'CANCELLED'
  ): Promise<void> {
    await this.updateStatus(orderId, status, actorId, {
      cancellationReason: reason,
    });

    try {
      await auditEventRepository.logEvent({
        actorId,
        actorRole: 'doctor',
        eventType: 'DIAGNOSTIC_ORDER_CANCELLED',
        entityType: 'diagnostic_orders',
        entityId: orderId,
        metadata: {
          orderId,
          reason,
          status,
        },
      });
    } catch {
      // ignore audit failure
    }
  },

  /**
   * Attach structured lab results to a Diagnostic Order.
   */
  async attachResults(params: {
    orderId: string;
    results: DiagnosticResultItem[];
    resultSummary: string;
    reportedBy: string;
  }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const status: DiagnosticOrderStatus = 'RESULT_AVAILABLE';
    const resultsJson = JSON.stringify(params.results);

    await db.runAsync(
      `UPDATE diagnostic_orders SET 
        status = ?, results_json = ?, result_summary = ?, reported_at = ?, reported_by = ?,
        updated_at = ?, version = version + 1
       WHERE id = ?;`,
      status,
      resultsJson,
      params.resultSummary,
      now,
      params.reportedBy,
      now,
      params.orderId
    );

    await syncQueueRepository.enqueue({
      entityType: 'diagnostic_orders',
      entityId: params.orderId,
      operation: 'update',
      payload: {
        id: params.orderId,
        status,
        results_json: resultsJson,
        result_summary: params.resultSummary,
        reported_at: now,
        reported_by: params.reportedBy,
        updated_at: now,
      },
      userId: params.reportedBy,
    });

    logger.info('DiagnosticRepository', 'Diagnostic results attached', {
      orderId: params.orderId,
      itemsCount: params.results.length,
    });
  },

  /**
   * Doctor reviews diagnostic results and records clinical review notes.
   */
  async reviewResults(params: {
    orderId: string;
    doctorId: string;
    doctorNotes: string;
  }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();
    const status: DiagnosticOrderStatus = 'REVIEWED';

    await db.runAsync(
      `UPDATE diagnostic_orders SET 
        status = ?, reviewed_by = ?, reviewed_at = ?, doctor_notes = ?,
        updated_at = ?, version = version + 1
       WHERE id = ?;`,
      status,
      params.doctorId,
      now,
      params.doctorNotes,
      now,
      params.orderId
    );

    await syncQueueRepository.enqueue({
      entityType: 'diagnostic_orders',
      entityId: params.orderId,
      operation: 'update',
      payload: {
        id: params.orderId,
        status,
        reviewed_by: params.doctorId,
        reviewed_at: now,
        doctor_notes: params.doctorNotes,
        updated_at: now,
      },
      userId: params.doctorId,
    });

    try {
      await auditEventRepository.logEvent({
        actorId: params.doctorId,
        actorRole: 'doctor',
        eventType: 'DOCTOR_REVIEWED_RESULT',
        entityType: 'diagnostic_orders',
        entityId: params.orderId,
        metadata: {
          orderId: params.orderId,
          doctorNotes: params.doctorNotes,
        },
      });
    } catch {
      // ignore audit failure
    }

    logger.info('DiagnosticRepository', 'Diagnostic results reviewed by doctor', {
      orderId: params.orderId,
      doctorId: params.doctorId,
    });
    this.notifySubscribers();
  },

  /**
   * Attach an external diagnostic test report to an exact Diagnostic Order.
   * Enforces exact relational linkage (diagnostic_order_id, patient_id, care_episode_id).
   * Completes the lab test stage: in-flight orders advance to RESULT_AVAILABLE.
   * Invariant: Stores document with uploadedRole (PATIENT | ASHA | DOCTOR) and verification_status = 'NOT_VERIFIED' (doctor verification decoupled).
   */
  async attachReport(params: AttachDiagnosticReportInput): Promise<ClinicalDocument> {
    const db = await getDatabase();

    if (!params.diagnosticOrderId || !params.patientId) {
      throw new Error('Linkage Safety Violation: diagnosticOrderId and patientId are required to attach a report.');
    }
    let attachedDoc: ClinicalDocument;

    await db.withTransactionAsync(async () => {
      // 1. Relational Linkage Guard: Diagnostic Order must exist and match patient
      const order = await db.getFirstAsync<{
        id: string;
        patient_id: string;
        care_episode_id: string | null;
        encounter_id: string | null;
        test_name: string;
        status: string;
      }>(
        'SELECT id, patient_id, care_episode_id, encounter_id, test_name, status FROM diagnostic_orders WHERE id = ?;',
        params.diagnosticOrderId
      );

      if (!order) {
        throw new Error(`Linkage Safety Violation: Diagnostic order ${params.diagnosticOrderId} does not exist.`);
      }

      if (order.patient_id !== params.patientId) {
        throw new Error(
          `Wrong Patient Violation: Diagnostic order ${params.diagnosticOrderId} belongs to patient ${order.patient_id}, not ${params.patientId}.`
        );
      }

      if (
        params.careEpisodeId &&
        params.careEpisodeId !== 'legacy_records' &&
        order.care_episode_id &&
        order.care_episode_id !== params.careEpisodeId
      ) {
        throw new Error(
          `Care Episode Linkage Violation: Diagnostic order belongs to care episode ${order.care_episode_id}, not ${params.careEpisodeId}.`
        );
      }

      const effectiveCareEpisodeId = params.careEpisodeId || order.care_episode_id;

      // 2. Delegate persistence to clinicalDocumentRepository with strict provenance separation
      const document = await clinicalDocumentRepository.createDocument(
        {
          patientId: params.patientId,
          encounterId: params.encounterId || order.encounter_id || undefined,
          diagnosticOrderId: params.diagnosticOrderId,
          careEpisodeId: effectiveCareEpisodeId,
          documentType: 'DIAGNOSTIC_REPORT',
          localPath: params.localPath,
          mimeType: params.mimeType,
          fileSize: params.fileSize,
          checksum: params.checksum,
          capturedBy: params.uploadedBy,
          uploadedRole: params.uploadedRole,
          reportDate: params.reportDate,
          sourceFacilityId: params.sourceFacilityId,
          sourceFacilityName: params.sourceFacilityName,
          verificationStatus: 'NOT_VERIFIED', // Non-negotiable invariant
          attachmentGroupId: params.attachmentGroupId || `grp_${params.diagnosticOrderId}`,
          notes: params.notes,
          facilityId: params.sourceFacilityId,
        },
        db
      );

      // 3. Complete the Lab Test Stage for in-flight orders:
      // When a report is uploaded/attached, the lab test is completed and results are now available.
      // Transition in-flight statuses ('ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING')
      // to 'RESULT_AVAILABLE'. Note: verificationStatus on the clinical document remains strictly 'NOT_VERIFIED' until a doctor reviews it.
      const inFlightStatuses = ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'];
      let newOrderStatus = order.status;
      if (inFlightStatuses.includes(order.status)) {
        newOrderStatus = 'RESULT_AVAILABLE';
        const nowIso = new Date().toISOString();
        await db.runAsync(
          `UPDATE diagnostic_orders 
           SET status = 'RESULT_AVAILABLE', 
               reported_at = COALESCE(reported_at, ?), 
               updated_at = ?, 
               version = version + 1 
           WHERE id = ?;`,
          nowIso,
          nowIso,
          params.diagnosticOrderId
        );

        await syncQueueRepository.enqueue({
          entityType: 'diagnostic_orders',
          entityId: params.diagnosticOrderId,
          operation: 'update',
          payload: {
            id: params.diagnosticOrderId,
            status: 'RESULT_AVAILABLE',
            reported_at: nowIso,
            updated_at: nowIso,
          },
          userId: params.uploadedBy,
        });

        // Evaluate care blocker for linked episode
        if (effectiveCareEpisodeId && effectiveCareEpisodeId !== 'legacy_records') {
          try {
            await careEpisodeRepository.evaluateCareBlocker(effectiveCareEpisodeId, db);
          } catch (blockerErr) {
            logger.warn('DiagnosticRepository', 'Non-blocking care blocker evaluation failed', { error: String(blockerErr) });
          }
        }
      }

      logger.info('DiagnosticRepository', 'External report attached to diagnostic order', {
        orderId: params.diagnosticOrderId,
        patientId: params.patientId,
        uploadedRole: params.uploadedRole,
        documentId: document.id,
        previousStatus: order.status,
        newOrderStatus,
      });

      try {
        await auditEventRepository.logEvent(
          {
            actorId: params.uploadedBy,
            actorRole: (params.uploadedRole === 'PATIENT' ? 'patient' : params.uploadedRole === 'ASHA' ? 'asha' : 'doctor') as any,
            eventType: 'DIAGNOSTIC_REPORT_ATTACHED',
            entityType: 'diagnostic_orders',
            entityId: params.diagnosticOrderId,
            facilityId: params.sourceFacilityId,
            metadata: {
              orderId: params.diagnosticOrderId,
              documentId: document.id,
              uploadedRole: params.uploadedRole,
              verificationStatus: 'NOT_VERIFIED',
              previousStatus: order.status,
              newStatus: newOrderStatus,
            },
          },
          db
        );
      } catch (auditErr) {
        logger.warn('DiagnosticRepository', 'Audit log non-blocking warning', { error: String(auditErr) });
      }

      attachedDoc = document;
    });

    this.notifySubscribers();

    return attachedDoc!;
  },

  /**
   * Explicitly enter and verify structured results for a Diagnostic Order.
   * Authorization Guard: Only an authorized Doctor / Medical Officer may verify.
   * Invariant: Transitions order status to canonical VERIFIED state with doctor confirmation.
   */
  async verifyResult(params: VerifyDiagnosticResultInput): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    // 1. Authorization Guard: Server-level validation of authenticated clinician role
    const authorizedRoles = ['doctor', 'medical_officer', 'clinician'];
    const normalizedRole = (params.doctorRole || '').trim().toLowerCase();
    if (!authorizedRoles.includes(normalizedRole)) {
      throw new Error(
        `Authorization Safety Violation: Role "${params.doctorRole}" is not authorized to verify diagnostic results. Only Doctor / Medical Officer can verify.`
      );
    }

    // 2. Verify Diagnostic Order exists
    const order = await db.getFirstAsync<{
      id: string;
      patient_id: string;
      care_episode_id: string | null;
      test_name: string;
      status: string;
    }>('SELECT id, patient_id, care_episode_id, test_name, status FROM diagnostic_orders WHERE id = ?;', params.orderId);

    if (!order) {
      throw new Error(`Linkage Safety Violation: Diagnostic order ${params.orderId} does not exist.`);
    }

    const resultsJson = JSON.stringify(params.results);
    const status: DiagnosticOrderStatus = 'VERIFIED';
    const resultSource = params.resultSource || 'EXTERNAL_REPORT';

    // 3. Persist verified state
    await db.runAsync(
      `UPDATE diagnostic_orders SET 
        status = ?, results_json = ?, result_summary = ?, verified_by = ?, verified_at = ?,
        result_source = ?, doctor_notes = COALESCE(?, doctor_notes),
        reported_at = COALESCE(reported_at, ?), reported_by = COALESCE(reported_by, ?),
        updated_at = ?, version = version + 1
       WHERE id = ?;`,
      status,
      resultsJson,
      params.resultSummary,
      params.doctorId,
      now,
      resultSource,
      params.doctorNotes || null,
      now,
      params.doctorId,
      now,
      params.orderId
    );

    // 4. Decoupled Provenance Invariant:
    // DO NOT automatically mark every ClinicalDocument linked to a DiagnosticOrder as VERIFIED.
    // Patient-provided and ASHA-uploaded documents remain supporting evidence with their original verification_status
    // (e.g. "Patient-provided · Not verified") unless the clinician explicitly targets specific document IDs for verification.
    if (params.verifiedDocumentIds && params.verifiedDocumentIds.length > 0) {
      for (const docId of params.verifiedDocumentIds) {
        await db.runAsync(
          `UPDATE clinical_documents SET verification_status = 'VERIFIED', updated_at = ? WHERE id = ? AND diagnostic_order_id = ?;`,
          now,
          docId,
          params.orderId
        );
        await syncQueueRepository.enqueue({
          entityType: 'clinical_documents',
          entityId: docId,
          operation: 'update',
          payload: {
            id: docId,
            verification_status: 'VERIFIED',
            updated_at: now,
          },
          userId: params.doctorId,
        });
      }
    }

    // 5. Stage in Sync Outbox
    await syncQueueRepository.enqueue({
      entityType: 'diagnostic_orders',
      entityId: params.orderId,
      operation: 'update',
      payload: {
        id: params.orderId,
        status,
        results_json: resultsJson,
        result_summary: params.resultSummary,
        verified_by: params.doctorId,
        verified_at: now,
        result_source: resultSource,
        doctor_notes: params.doctorNotes,
        updated_at: now,
      },
      userId: params.doctorId,
    });

    // 6. Audit Trail
    await auditEventRepository.logEvent({
      actorId: params.doctorId,
      actorRole: 'doctor',
      eventType: 'DIAGNOSTIC_RESULT_VERIFIED',
      entityType: 'diagnostic_orders',
      entityId: params.orderId,
      metadata: {
        orderId: params.orderId,
        patientId: order.patient_id,
        testName: order.test_name,
        resultSummary: params.resultSummary,
        resultSource,
        itemCount: params.results.length,
      },
    });

    // 7. Reactively evaluate care blocker if anchored to an episode
    if (order.care_episode_id) {
      try {
        await careEpisodeRepository.evaluateCareBlocker(order.care_episode_id);
      } catch {
        // ignore care blocker eval failure
      }
    }

    logger.info('DiagnosticRepository', 'Diagnostic result explicitly verified by doctor', {
      orderId: params.orderId,
      doctorId: params.doctorId,
      status,
    });
  },

  /**
   * Get single Diagnostic Order enriched with all supporting document attachments.
   */
  async getOrderWithAttachments(orderId: string): Promise<(DiagnosticOrder & { attachments: ClinicalDocument[] }) | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<any>(
      'SELECT * FROM diagnostic_orders WHERE id = ?;',
      orderId
    );
    if (!row) return null;

    const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(orderId);
    const inFlightStatuses = ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'];
    let status = row.status;
    let reportedAt = row.reported_at;
    if (inFlightStatuses.includes(status) && attachments.length > 0) {
      status = 'RESULT_AVAILABLE';
      const nowIso = new Date().toISOString();
      reportedAt = reportedAt || nowIso;
      db.runAsync(
        `UPDATE diagnostic_orders SET status = 'RESULT_AVAILABLE', reported_at = COALESCE(reported_at, ?), updated_at = ?, version = version + 1 WHERE id = ?;`,
        nowIso,
        nowIso,
        row.id
      ).catch(() => {});
      syncQueueRepository.enqueue({
        entityType: 'diagnostic_orders',
        entityId: row.id,
        operation: 'update',
        payload: { id: row.id, status: 'RESULT_AVAILABLE', reported_at: reportedAt, updated_at: nowIso },
        userId: row.patient_id,
      }).catch(() => {});
    }

    return {
      id: row.id,
      patientId: row.patient_id,
      encounterId: row.encounter_id,
      careEpisodeId: row.care_episode_id ?? undefined,
      referralId: row.referral_id,
      testId: row.test_id,
      testName: row.test_name,
      orderedBy: row.ordered_by,
      orderingFacilityId: row.ordering_facility_id,
      destinationFacilityId: row.destination_facility_id,
      status,
      clinicalIndication: row.clinical_indication,
      urgency: row.urgency,
      scheduledAt: row.scheduled_at,
      sampleCollectedAt: row.sample_collected_at,
      sampleCollectedBy: row.sample_collected_by,
      resultsJson: row.results_json,
      results: row.results_json ? JSON.parse(row.results_json) : undefined,
      resultSummary: row.result_summary,
      reportedAt,
      reportedBy: row.reported_by,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      verifiedBy: row.verified_by ?? undefined,
      verifiedAt: row.verified_at ?? undefined,
      resultSource: row.result_source ?? undefined,
      doctorNotes: row.doctor_notes,
      cancellationReason: row.cancellation_reason ?? undefined,
      attachments,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      syncedAt: row.synced_at,
    };
  },

  /**
   * Get all Diagnostic Orders for a specific patient.
   */
  async getOrdersByPatient(patientId: string): Promise<DiagnosticOrder[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM diagnostic_orders WHERE patient_id = ? ORDER BY created_at DESC;',
      patientId
    );

    const inFlightStatuses = ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'];
    const orders: DiagnosticOrder[] = [];
    for (const r of rows) {
      const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(r.id);
      let status = r.status;
      let reportedAt = r.reported_at;
      if (inFlightStatuses.includes(status) && attachments.length > 0) {
        status = 'RESULT_AVAILABLE';
        const nowIso = new Date().toISOString();
        reportedAt = reportedAt || nowIso;
        db.runAsync(
          `UPDATE diagnostic_orders SET status = 'RESULT_AVAILABLE', reported_at = COALESCE(reported_at, ?), updated_at = ?, version = version + 1 WHERE id = ?;`,
          nowIso,
          nowIso,
          r.id
        ).catch(() => {});
        syncQueueRepository.enqueue({
          entityType: 'diagnostic_orders',
          entityId: r.id,
          operation: 'update',
          payload: { id: r.id, status: 'RESULT_AVAILABLE', reported_at: reportedAt, updated_at: nowIso },
          userId: r.patient_id,
        }).catch(() => {});
      }

      orders.push({
        id: r.id,
        patientId: r.patient_id,
        encounterId: r.encounter_id,
        careEpisodeId: r.care_episode_id ?? undefined,
        referralId: r.referral_id,
        testId: r.test_id,
        testName: r.test_name,
        orderedBy: r.ordered_by,
        orderingFacilityId: r.ordering_facility_id,
        destinationFacilityId: r.destination_facility_id,
        status,
        clinicalIndication: r.clinical_indication,
        urgency: r.urgency,
        scheduledAt: r.scheduled_at,
        sampleCollectedAt: r.sample_collected_at,
        sampleCollectedBy: r.sample_collected_by,
        resultsJson: r.results_json,
        results: r.results_json ? JSON.parse(r.results_json) : undefined,
        resultSummary: r.result_summary,
        reportedAt,
        reportedBy: r.reported_by,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        verifiedBy: r.verified_by ?? undefined,
        verifiedAt: r.verified_at ?? undefined,
        resultSource: r.result_source ?? undefined,
        doctorNotes: r.doctor_notes,
        cancellationReason: r.cancellation_reason ?? undefined,
        attachments,
        version: r.version,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        syncedAt: r.synced_at,
      });
    }

    return orders;
  },

  /**
   * Get all Diagnostic Orders for a specific Care Episode, with attachments.
   */
  async getOrdersByCareEpisode(careEpisodeId?: string | null, patientId?: string | null): Promise<DiagnosticOrder[]> {
    const db = await getDatabase();
    let rows: any[] = [];
    if (!careEpisodeId || careEpisodeId === 'legacy_records') {
      if (patientId) {
        rows = await db.getAllAsync<any>(
          `SELECT * FROM diagnostic_orders 
           WHERE patient_id = ? AND (care_episode_id IS NULL OR care_episode_id = '' OR care_episode_id = 'legacy_records') 
           ORDER BY created_at DESC;`,
          patientId
        );
      }
    } else {
      rows = await db.getAllAsync<any>(
        'SELECT * FROM diagnostic_orders WHERE care_episode_id = ? ORDER BY created_at DESC;',
        careEpisodeId
      );
    }

    const inFlightStatuses = ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'];
    const orders: DiagnosticOrder[] = [];
    for (const r of rows) {
      const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(r.id);
      let status = r.status;
      let reportedAt = r.reported_at;
      if (inFlightStatuses.includes(status) && attachments.length > 0) {
        status = 'RESULT_AVAILABLE';
        const nowIso = new Date().toISOString();
        reportedAt = reportedAt || nowIso;
        db.runAsync(
          `UPDATE diagnostic_orders SET status = 'RESULT_AVAILABLE', reported_at = COALESCE(reported_at, ?), updated_at = ?, version = version + 1 WHERE id = ?;`,
          nowIso,
          nowIso,
          r.id
        ).catch(() => {});
        syncQueueRepository.enqueue({
          entityType: 'diagnostic_orders',
          entityId: r.id,
          operation: 'update',
          payload: { id: r.id, status: 'RESULT_AVAILABLE', reported_at: reportedAt, updated_at: nowIso },
          userId: r.patient_id,
        }).catch(() => {});
      }

      orders.push({
        id: r.id,
        patientId: r.patient_id,
        encounterId: r.encounter_id,
        careEpisodeId: r.care_episode_id ?? undefined,
        referralId: r.referral_id,
        testId: r.test_id,
        testName: r.test_name,
        orderedBy: r.ordered_by,
        orderingFacilityId: r.ordering_facility_id,
        destinationFacilityId: r.destination_facility_id,
        status,
        clinicalIndication: r.clinical_indication,
        urgency: r.urgency,
        scheduledAt: r.scheduled_at,
        sampleCollectedAt: r.sample_collected_at,
        sampleCollectedBy: r.sample_collected_by,
        resultsJson: r.results_json,
        results: r.results_json ? JSON.parse(r.results_json) : undefined,
        resultSummary: r.result_summary,
        reportedAt,
        reportedBy: r.reported_by,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        verifiedBy: r.verified_by ?? undefined,
        verifiedAt: r.verified_at ?? undefined,
        resultSource: r.result_source ?? undefined,
        doctorNotes: r.doctor_notes,
        cancellationReason: r.cancellation_reason ?? undefined,
        attachments,
        version: r.version,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        syncedAt: r.synced_at,
      });
    }
    return orders;
  },

  /**
   * Get all incoming Diagnostic Orders for a laboratory facility worklist, enriched with attachments.
   */
  async getOrdersByFacility(facilityId: string): Promise<DiagnosticOrder[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      `SELECT * FROM diagnostic_orders 
       WHERE destination_facility_id = ? OR ordering_facility_id = ?
       ORDER BY created_at DESC;`,
      facilityId,
      facilityId
    );

    const orders: DiagnosticOrder[] = [];
    for (const r of rows) {
      const attachments = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(r.id);
      orders.push({
        id: r.id,
        patientId: r.patient_id,
        encounterId: r.encounter_id,
        careEpisodeId: r.care_episode_id ?? undefined,
        referralId: r.referral_id,
        testId: r.test_id,
        testName: r.test_name,
        orderedBy: r.ordered_by,
        orderingFacilityId: r.ordering_facility_id,
        destinationFacilityId: r.destination_facility_id,
        status: r.status,
        clinicalIndication: r.clinical_indication,
        urgency: r.urgency,
        scheduledAt: r.scheduled_at,
        sampleCollectedAt: r.sample_collected_at,
        sampleCollectedBy: r.sample_collected_by,
        resultsJson: r.results_json,
        results: r.results_json ? JSON.parse(r.results_json) : undefined,
        resultSummary: r.result_summary,
        reportedAt: r.reported_at,
        reportedBy: r.reported_by,
        reviewedBy: r.reviewed_by,
        reviewedAt: r.reviewed_at,
        doctorNotes: r.doctor_notes,
        cancellationReason: r.cancellation_reason ?? undefined,
        attachments,
        version: r.version,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        syncedAt: r.synced_at,
      });
    }

    return orders;
  },

  /**
   * Apply remote inbound diagnostic order row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    // Verify parent patient exists in SQLite
    const pat = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
    if (!pat) return;

    // Ensure test_id exists in diagnostic_tests
    const testId = remoteRecord.test_id || 'test_generic';
    const testRow = await db.getFirstAsync<{ id: string }>(`SELECT id FROM diagnostic_tests WHERE id = ?;`, testId);
    if (!testRow) {
      await db.runAsync(
        `INSERT OR IGNORE INTO diagnostic_tests (id, name, category, standard_turnaround_hours, is_common, description)
         VALUES (?, ?, 'laboratory', 24, 1, 'Standard Diagnostic Investigation');`,
        testId,
        remoteRecord.test_name || 'Laboratory Test'
      );
    }

    // Verify parent encounter if present
    let encounterId = remoteRecord.encounter_id || null;
    if (encounterId) {
      const enc = await db.getFirstAsync<{ id: string }>(`SELECT id FROM encounters WHERE id = ?;`, encounterId);
      if (!enc) encounterId = null;
    }

    // Verify parent referral if present
    let referralId = remoteRecord.referral_id || null;
    if (referralId) {
      const ref = await db.getFirstAsync<{ id: string }>(`SELECT id FROM referrals WHERE id = ?;`, referralId);
      if (!ref) referralId = null;
    }

    const resultsJson = typeof remoteRecord.results_json === 'string'
      ? remoteRecord.results_json
      : remoteRecord.results_json
        ? JSON.stringify(remoteRecord.results_json)
        : null;

    const careEpisodeId = remoteRecord.care_episode_id || null;
    const verifiedBy = remoteRecord.verified_by || null;
    const verifiedAt = remoteRecord.verified_at || null;
    const resultSource = remoteRecord.result_source || null;

    await db.runAsync(
      `INSERT INTO diagnostic_orders (
        id, patient_id, encounter_id, care_episode_id, referral_id, test_id, test_name, ordered_by,
        ordering_facility_id, destination_facility_id, status, clinical_indication, urgency,
        scheduled_at, sample_collected_at, sample_collected_by, results_json, result_summary,
        reported_at, reported_by, reviewed_by, reviewed_at, verified_by, verified_at, result_source,
        doctor_notes, version, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        encounter_id = excluded.encounter_id,
        care_episode_id = excluded.care_episode_id,
        referral_id = excluded.referral_id,
        test_id = excluded.test_id,
        test_name = excluded.test_name,
        ordered_by = excluded.ordered_by,
        ordering_facility_id = excluded.ordering_facility_id,
        destination_facility_id = excluded.destination_facility_id,
        status = excluded.status,
        clinical_indication = excluded.clinical_indication,
        urgency = excluded.urgency,
        scheduled_at = excluded.scheduled_at,
        sample_collected_at = excluded.sample_collected_at,
        sample_collected_by = excluded.sample_collected_by,
        results_json = excluded.results_json,
        result_summary = excluded.result_summary,
        reported_at = excluded.reported_at,
        reported_by = excluded.reported_by,
        reviewed_by = excluded.reviewed_by,
        reviewed_at = excluded.reviewed_at,
        verified_by = excluded.verified_by,
        verified_at = excluded.verified_at,
        result_source = excluded.result_source,
        doctor_notes = excluded.doctor_notes,
        version = excluded.version,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      encounterId,
      careEpisodeId,
      referralId,
      remoteRecord.test_id || 'test_generic',
      remoteRecord.test_name || 'Laboratory Test',
      remoteRecord.ordered_by || 'staff_remote',
      // Verify ordering and destination facilities exist in SQLite
      (await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRecord.ordering_facility_id || 'fac_karjat_sdh')) ? (remoteRecord.ordering_facility_id || 'fac_karjat_sdh') : null,
      (await db.getFirstAsync<{ id: string }>(`SELECT id FROM facilities WHERE id = ?;`, remoteRecord.destination_facility_id || 'fac_karjat_sdh')) ? (remoteRecord.destination_facility_id || 'fac_karjat_sdh') : null,
      remoteRecord.status || 'ORDERED',
      remoteRecord.clinical_indication || 'Clinical investigation',
      remoteRecord.urgency || 'routine',
      remoteRecord.scheduled_at || null,
      remoteRecord.sample_collected_at || null,
      remoteRecord.sample_collected_by || null,
      resultsJson,
      remoteRecord.result_summary || null,
      remoteRecord.reported_at || null,
      remoteRecord.reported_by || null,
      remoteRecord.reviewed_by || null,
      remoteRecord.reviewed_at || null,
      verifiedBy,
      verifiedAt,
      resultSource,
      remoteRecord.doctor_notes || null,
      remoteRecord.version || 1,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now,
      now
    );

    this.notifySubscribers();
  },
};
