/**
 * Central Care Obligation Repository & Aggregator.
 *
 * Implements the Non-Negotiable Core Primitive of Jan-Aarogya 10.0:
 * Derives and aggregates care obligations on-the-fly from authoritative SQLite clinical records:
 * Appointments, Follow-ups, Care Gaps, Diagnostic Orders, Active Referrals,
 * Maternal ANC, Child Immunization, and Chronic NCD Review schedules.
 *
 * Crucial Rule: ZERO parallel clinical truth.
 * Obligations are derived dynamically from verified clinical records in SQLite WAL.
 */

import { getDatabase } from '../database';
import { CareObligation } from '../../types/domain';
import { appointmentRepository } from './appointmentRepository';
import { followupRepository } from './followupRepository';
import { referralRepository } from './referralRepository';
import { diagnosticRepository } from './diagnosticRepository';
import { childPathwayService } from '../../features/carePlan/services/childPathwayService';
import { chronicCareService } from '../../features/carePlan/services/chronicCareService';
import { prescriptionRepository } from './prescriptionRepository';
import { medicineRepository } from './medicineRepository';
import { patientRepository } from './patientRepository';
import { ashaTaskRepository } from './ashaTaskRepository';
import { logger } from '../../core/logger';

/**
 * Helper to compute fulfillment status directly from SQLite to avoid repository cycles.
 */
export async function getRxFulfillmentStatus(rx: any): Promise<'PENDING' | 'PARTIALLY_DISPENSED' | 'DISPENSED'> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ item_index: number; total_dispensed: number }>(
    `SELECT item_index, SUM(quantity_dispensed) as total_dispensed 
     FROM dispensing_records 
     WHERE prescription_id = ? 
     GROUP BY item_index`,
    rx.id
  );
  const items = rx.items || [];
  if (items.length === 0) return 'DISPENSED';

  const dispMap = new Map<number, number>();
  for (const r of rows) dispMap.set(r.item_index, r.total_dispensed || 0);

  let allDispensed = true;
  let someDispensed = false;

  items.forEach((item: any, idx: number) => {
    const dispensed = dispMap.get(idx) || 0;
    const prescribed = item.quantity || (item.durationDays ? item.durationDays * 2 : 10);
    if (dispensed >= prescribed && dispensed > 0) {
      someDispensed = true;
    } else if (dispensed > 0) {
      someDispensed = true;
      allDispensed = false;
    } else {
      allDispensed = false;
    }
  });

  if (allDispensed) return 'DISPENSED';
  if (someDispensed) return 'PARTIALLY_DISPENSED';
  return 'PENDING';
}

export const careObligationRepository = {
  /**
   * Aggregate all active care obligations for a specific patient.
   */
  async getPatientObligations(
    patientId: string,
    now: Date = new Date()
  ): Promise<CareObligation[]> {
    const db = await getDatabase();
    const patient = await patientRepository.getById(patientId);
    if (!patient || patient.isDeleted) {
      return [];
    }

    const obligations: CareObligation[] = [];
    const nowIso = now.toISOString();
    const currentMs = now.getTime();

    try {
      // 1. Evaluate Active Appointments
      const appointments = await appointmentRepository.getPatientAppointments(patientId);
      const activeAppt = appointments.find(
        (a) => a.status === 'SCHEDULED' || a.status === 'CHECKED_IN' || a.status === 'WAITING' || a.status === 'CALLED'
      );
      if (activeAppt) {
        const apptMs = new Date(activeAppt.scheduledAt).getTime();
        const isEmergency = activeAppt.appointmentType === 'EMERGENCY';
        const isOverdue = currentMs > apptMs && activeAppt.status === 'SCHEDULED';
        const overdueDays = isOverdue ? Math.floor((currentMs - apptMs) / (24 * 60 * 60 * 1000)) : 0;

        obligations.push({
          id: `obl_appt_${activeAppt.id}`,
          patientId,
          type: 'APPOINTMENT',
          status: activeAppt.status === 'WAITING' || activeAppt.status === 'CALLED' ? 'IN_PROGRESS' : isOverdue ? 'OVERDUE' : 'SCHEDULED',
          clinicalUrgency: isEmergency ? 'emergency' : 'routine',
          priority: isEmergency ? 100 : 50,
          title: `Clinic Appointment: ${activeAppt.department}`,
          description: `Scheduled at ${new Date(activeAppt.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Status: ${activeAppt.status}`,
          dueAt: activeAppt.scheduledAt,
          overdueDays,
          facilityId: activeAppt.facilityId,
          assignedRole: 'patient',
          sourceEntity: 'appointments',
          sourceEntityId: activeAppt.id,
          actionType: activeAppt.status === 'SCHEDULED' ? 'check_in' : 'view_queue',
          actionRoute: 'PatientReminders',
          metadata: { appointmentId: activeAppt.id, status: activeAppt.status, queueNumber: activeAppt.queueNumber },
          createdAt: activeAppt.createdAt,
          updatedAt: activeAppt.updatedAt,
        });
      }

      // 2. Evaluate Clinician Follow-Ups
      const followups = await followupRepository.getByPatientId(patientId);
      for (const fu of followups.filter((f) => f.status === 'pending')) {
        const dueMs = new Date(fu.dueDate).getTime();
        const isOverdue = currentMs > dueMs;
        const overdueDays = isOverdue ? Math.floor((currentMs - dueMs) / (24 * 60 * 60 * 1000)) : 0;

        obligations.push({
          id: `obl_fu_${fu.id}`,
          patientId,
          type: 'FOLLOW_UP',
          status: isOverdue ? 'OVERDUE' : 'PENDING',
          clinicalUrgency: 'routine', // Followup urgency defaults to routine unless escalated
          priority: isOverdue ? 45 : 35,
          title: 'Clinical Follow-Up Visit',
          description: fu.instructions || 'Review post-treatment recovery and vital stability.',
          dueAt: fu.dueDate,
          overdueDays,
          assignedRole: 'asha',
          sourceEntity: 'followups',
          sourceEntityId: fu.id,
          actionType: 'record_visit',
          actionRoute: 'RecordVitals',
          createdAt: fu.createdAt,
          updatedAt: fu.updatedAt,
        });
      }

      // 3. Evaluate Diagnostic Orders (Pending Sample or Results Requiring Review)
      const diagnosticOrders = await diagnosticRepository.getOrdersByPatient(patientId);
      for (const order of diagnosticOrders) {
        if (order.status === 'RESULT_AVAILABLE') {
          // Doctor must review lab result
          obligations.push({
            id: `obl_dx_rev_${order.id}`,
            patientId,
            type: 'DIAGNOSTIC_REVIEW',
            status: 'PENDING',
            clinicalUrgency: order.urgency === 'emergency' ? 'emergency' : order.urgency === 'urgent' ? 'urgent' : 'high',
            priority: order.urgency === 'emergency' ? 95 : 70,
            title: `Review Lab Result: ${order.testName}`,
            description: `Diagnostic findings available. ${order.resultSummary || 'Laboratory report completed.'} Clinical review required.`,
            dueAt: order.reportedAt || nowIso,
            facilityId: order.destinationFacilityId,
            assignedRole: 'doctor',
            sourceEntity: 'diagnostic_orders',
            sourceEntityId: order.id,
            actionType: 'review_diagnostic',
            actionRoute: 'DoctorConsultationWorkspace',
            metadata: { orderId: order.id, testName: order.testName, resultsJson: order.resultsJson },
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
          });
        } else if (order.status === 'ORDERED' || order.status === 'SCHEDULED' || order.status === 'SAMPLE_PENDING') {
          // Patient / Lab collection obligation
          obligations.push({
            id: `obl_dx_ord_${order.id}`,
            patientId,
            type: 'DIAGNOSTIC',
            status: 'PENDING',
            clinicalUrgency: order.urgency === 'emergency' ? 'emergency' : order.urgency === 'urgent' ? 'urgent' : 'routine',
            priority: order.urgency === 'emergency' ? 90 : 40,
            title: `Diagnostic Test: ${order.testName}`,
            description: `Ordered by clinical team for ${order.clinicalIndication}. Status: ${order.status}`,
            dueAt: order.scheduledAt || nowIso,
            facilityId: order.destinationFacilityId,
            assignedRole: 'patient',
            sourceEntity: 'diagnostic_orders',
            sourceEntityId: order.id,
            actionType: 'view_diagnostic',
            actionRoute: 'PatientReminders',
            metadata: { orderId: order.id, testName: order.testName },
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
          });
        }
      }

      // 4. Evaluate Active Referrals
      const referrals = await referralRepository.getByPatient(patientId);
      const activeReferral = referrals.find(
        (r) => r.status === 'Created' || r.status === 'Accepted' || r.status === 'Patient Reached' || r.status === 'In Consultation'
      );
      if (activeReferral) {
        const isEmergency = activeReferral.urgency === 'emergency';
        const isUrgent = activeReferral.urgency === 'urgent';

        obligations.push({
          id: `obl_ref_${activeReferral.id}`,
          patientId,
          type: 'REFERRAL',
          status: 'IN_PROGRESS',
          clinicalUrgency: isEmergency ? 'emergency' : isUrgent ? 'urgent' : 'routine',
          priority: isEmergency ? 100 : isUrgent ? 80 : 55,
          title: `Specialist Referral: ${activeReferral.toFacility}`,
          description: `${activeReferral.reason}. Status: ${activeReferral.status}.`,
          dueAt: activeReferral.createdAt,
          facilityId: activeReferral.toFacilityId,
          assignedRole: activeReferral.status === 'In Consultation' ? 'doctor' : 'patient',
          sourceEntity: 'referrals',
          sourceEntityId: activeReferral.id,
          actionType: 'open_referral',
          actionRoute: 'Referrals',
          metadata: { referralId: activeReferral.id, status: activeReferral.status },
          createdAt: activeReferral.createdAt,
          updatedAt: activeReferral.updatedAt,
        });
      }

      // 5. Evaluate Active Prescriptions & Granular Medication Dispensing Fulfillment
      const activeRx = await prescriptionRepository.getByPatient(patientId);
      for (const rx of activeRx) {
        const items = rx.items || [];
        if (items.length === 0) continue;

        // Query per-item dispensing progress from dispensing_records
        const dispRows = await db.getAllAsync<{ item_index: number; total_dispensed: number; status: string }>(
          `SELECT item_index, SUM(quantity_dispensed) as total_dispensed, MAX(status) as status
           FROM dispensing_records 
           WHERE prescription_id = ? 
           GROUP BY item_index;`,
          rx.id
        );
        const dispMap = new Map<number, { totalDispensed: number; status: string }>();
        for (const r of dispRows) {
          dispMap.set(r.item_index, { totalDispensed: r.total_dispensed || 0, status: r.status });
        }

        for (let idx = 0; idx < items.length; idx++) {
          const item = items[idx];
          const dispensedInfo = dispMap.get(idx);
          const dispensed = dispensedInfo?.totalDispensed || 0;
          const prescribed = (item as any).quantity || (item.durationDays ? item.durationDays * 2 : 10);
          const remaining = Math.max(0, prescribed - dispensed);

          if (remaining <= 0) {
            // Completely fulfilled - no active obligation needed
            continue;
          }

          const isPartial = dispensed > 0;
          const medName = item.medicineName || `Medication #${idx + 1}`;
          const dosage = item.dosage || '';
          const instructions = item.instructions || '';

          // Look up current facility stock & nearby alternatives if stocked out
          let stockNotice = '';
          let isStockedOut = false;
          let altFacilityHint: string | undefined;

          try {
            if (rx.facilityId) {
              const availabilityList = await medicineRepository.searchAvailability(medName, rx.facilityId);
              const localMatch = availabilityList.find((a) => a.facilityId === rx.facilityId);
              if (localMatch && (localMatch.availableQuantity ?? 0) <= 0) {
                isStockedOut = true;
                // Find nearby alternative facility with active stock
                const allAvail = await medicineRepository.searchAvailability(medName);
                const altMatch = allAvail.find((a) => a.facilityId !== rx.facilityId && (a.availableQuantity ?? 0) > 0);
                if (altMatch) {
                  altFacilityHint = altMatch.facilityName;
                  stockNotice = ` [Stockout at facility; in stock at ${altMatch.facilityName}]`;
                } else {
                  stockNotice = ' [Stockout across local network]';
                }
              }
            }
          } catch {
            // Stock lookup is advisory
          }

          const obligationId = `obl_rx_${rx.id}_item_${idx}`;
          const title = isPartial
            ? `Collect Balance: ${medName} (${remaining} remaining)`
            : `Collect Medication: ${medName}`;
          const description = isPartial
            ? `${dispensed} of ${prescribed} units dispensed. ${remaining} units remaining to fulfill (${dosage}).${stockNotice}`
            : `Prescribed: ${prescribed} units (${dosage}). ${instructions ? `${instructions}.` : ''}${stockNotice}`;

          obligations.push({
            id: obligationId,
            patientId,
            type: 'MEDICATION_ADHERENCE',
            status: isPartial ? 'IN_PROGRESS' : isStockedOut ? 'OVERDUE' : 'PENDING',
            clinicalUrgency: isStockedOut ? 'urgent' : 'routine',
            priority: isStockedOut ? 65 : isPartial ? 46 : 48,
            title,
            description,
            dueAt: rx.createdAt,
            facilityId: rx.facilityId,
            assignedRole: 'patient',
            sourceEntity: 'prescriptions',
            sourceEntityId: rx.id,
            actionType: 'collect_medicine',
            actionRoute: 'PatientReminders',
            metadata: {
              prescriptionId: rx.id,
              itemIndex: idx,
              medicineName: medName,
              quantityPrescribed: prescribed,
              quantityDispensed: dispensed,
              quantityRemaining: remaining,
              status: isPartial ? 'PARTIALLY_DISPENSED' : 'PENDING',
              isStockedOut,
              alternativeFacility: altFacilityHint,
            },
            createdAt: rx.createdAt,
            updatedAt: rx.createdAt,
          });
        }
      }

      const latestVitalsRows = await db.getAllAsync<any>(
        'SELECT * FROM vitals WHERE patient_id = ? ORDER BY recorded_at DESC LIMIT 1;',
        patientId
      );
      const latestVitals = latestVitalsRows.length > 0 ? latestVitalsRows[0] : undefined;

      const chronicObligations = chronicCareService.evaluateChronicObligations(
        patient,
        activeRx,
        latestVitals,
        [],
        now
      );
      obligations.push(...chronicObligations);

      // 6. Child Health Pathway (if pediatric)
      if (patient.demographics.age <= 6) {
        const childObligations = childPathwayService.evaluateChildObligations(patient, [], now);
        obligations.push(...childObligations);
      }

      // 7. Explicit Persisted Care Obligations Table
      const persistedRows = await db.getAllAsync<any>(
        `SELECT * FROM care_obligations 
         WHERE patient_id = ? AND status IN ('PENDING', 'SCHEDULED', 'IN_PROGRESS', 'OVERDUE')
         ORDER BY priority DESC;`,
        patientId
      );
      for (const row of persistedRows) {
        obligations.push({
          id: row.id,
          patientId: row.patient_id,
          type: row.type,
          status: row.status,
          clinicalUrgency: row.clinical_urgency,
          priority: row.priority,
          title: row.title,
          description: row.description,
          dueAt: row.due_at,
          overdueDays: row.overdue_days,
          facilityId: row.facility_id ?? undefined,
          assignedRole: row.assigned_role,
          sourceEntity: row.source_entity,
          sourceEntityId: row.source_entity_id,
          actionType: row.action_type,
          actionRoute: row.action_route ?? undefined,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        });
      }

      // 8. Evaluate Active Delegated ASHA Tasks
      try {
        const ashaTasks = await ashaTaskRepository.getTasksForPatient(patientId);
        for (const task of ashaTasks.filter(
          (t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS' || t.status === 'OVERDUE'
        )) {
          const dueMs = new Date(task.dueAt).getTime();
          const isOverdue = currentMs > dueMs;
          const overdueDays = isOverdue ? Math.floor((currentMs - dueMs) / (24 * 60 * 60 * 1000)) : 0;
          obligations.push({
            id: `obl_task_${task.id}`,
            patientId,
            type: 'ASHA_TASK',
            status: isOverdue ? 'OVERDUE' : task.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'PENDING',
            clinicalUrgency: task.priority === 'URGENT' ? 'urgent' : task.priority === 'HIGH' ? 'high' : 'routine',
            priority: task.priority === 'URGENT' ? 75 : task.priority === 'HIGH' ? 60 : 42,
            title: `ASHA Field Action: ${task.title}`,
            description: task.instructions || `Task type: ${task.taskType}. Action required by community health worker.`,
            dueAt: task.dueAt,
            overdueDays,
            assignedRole: 'asha',
            sourceEntity: 'asha_tasks',
            sourceEntityId: task.id,
            actionType: 'execute_task',
            actionRoute: 'AshaDailyWorklist',
            metadata: { taskId: task.id, careEpisodeId: task.careEpisodeId, taskType: task.taskType },
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
          });
        }
      } catch (taskErr) {
        logger.warn('careObligationRepository', 'Error evaluating ASHA tasks for obligations', {
          patientId,
          error: String(taskErr),
        });
      }
    } catch (err) {
      logger.error('careObligationRepository', 'Error evaluating patient obligations', {
        patientId,
        error: String(err),
      });
    }

    return obligations;
  },

  /**
   * Insert or update an explicit persisted care obligation.
   */
  async upsertObligation(obligation: Partial<CareObligation> & { id: string; patientId: string; type: any; status: any; priority: number; title: string; description: string; dueAt: string; assignedRole: any; sourceEntity: string; sourceEntityId: string; actionType: any }): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO care_obligations (
        id, patient_id, type, status, clinical_urgency, priority, title, description,
        due_at, overdue_days, facility_id, assigned_role, source_entity, source_entity_id,
        action_type, action_route, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status = excluded.status,
        clinical_urgency = excluded.clinical_urgency,
        priority = excluded.priority,
        title = excluded.title,
        description = excluded.description,
        due_at = excluded.due_at,
        overdue_days = excluded.overdue_days,
        facility_id = excluded.facility_id,
        assigned_role = excluded.assigned_role,
        action_type = excluded.action_type,
        action_route = excluded.action_route,
        updated_at = excluded.updated_at;`,
      obligation.id,
      obligation.patientId,
      obligation.type,
      obligation.status,
      obligation.clinicalUrgency || 'routine',
      obligation.priority,
      obligation.title,
      obligation.description,
      obligation.dueAt,
      obligation.overdueDays || 0,
      obligation.facilityId || null,
      obligation.assignedRole,
      obligation.sourceEntity,
      obligation.sourceEntityId,
      obligation.actionType,
      obligation.actionRoute || null,
      obligation.createdAt || now,
      obligation.updatedAt || now
    );
  },
};
