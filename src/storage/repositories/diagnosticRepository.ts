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
} from '../../types/domain';
import { syncQueueRepository } from './syncQueueRepository';
import { careEpisodeRepository } from './careEpisodeRepository';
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

export const diagnosticRepository = {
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
  }): Promise<DiagnosticOrder> {
    const db = await getDatabase();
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

    // Stage in Sync Outbox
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

    // Reactively evaluate care blocker if anchored to an episode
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

    logger.info('DiagnosticRepository', 'Diagnostic results reviewed by doctor', {
      orderId: params.orderId,
      doctorId: params.doctorId,
    });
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

    return rows.map((r) => ({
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
      version: r.version,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncedAt: r.synced_at,
    }));
  },

  /**
   * Get all Diagnostic Orders for a specific Care Episode.
   */
  async getOrdersByCareEpisode(careEpisodeId: string): Promise<DiagnosticOrder[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM diagnostic_orders WHERE care_episode_id = ? ORDER BY created_at DESC;',
      careEpisodeId
    );

    return rows.map((r) => ({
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
      version: r.version,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncedAt: r.synced_at,
    }));
  },

  /**
   * Get all incoming Diagnostic Orders for a laboratory facility worklist.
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

    return rows.map((r) => ({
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
      version: r.version,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      syncedAt: r.synced_at,
    }));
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

    await db.runAsync(
      `INSERT INTO diagnostic_orders (
        id, patient_id, encounter_id, referral_id, test_id, test_name, ordered_by,
        ordering_facility_id, destination_facility_id, status, clinical_indication, urgency,
        scheduled_at, sample_collected_at, sample_collected_by, results_json, result_summary,
        reported_at, reported_by, reviewed_by, reviewed_at, doctor_notes, version,
        created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_id = excluded.patient_id,
        encounter_id = excluded.encounter_id,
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
        doctor_notes = excluded.doctor_notes,
        version = excluded.version,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      remoteRecord.id,
      remoteRecord.patient_id,
      encounterId,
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
      remoteRecord.doctor_notes || null,
      remoteRecord.version || 1,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now,
      now
    );
  },
};
