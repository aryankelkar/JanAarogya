# JAN-AAROGYA: DOCTOR REFERRAL WORKFLOW IMPLEMENTATION SPECIFICATION

**Module**: Doctor Referral Lifecycle & Clinical Intake Engine  
**Implementation Version**: 13.0  
**Date**: 2026-09-01  

---

## 1. Implementation Overview

The Doctor Referral Workflow is implemented across four primary modules:
1. [`referralRepository.ts`](file:///c:/SIH/JanAarogya/src/storage/repositories/referralRepository.ts): Core data layer managing atomic SQLite transactions, outbox enqueueing, OCC versioning, and event emission.
2. [`referralStateMachine.ts`](file:///c:/SIH/JanAarogya/src/features/referral/services/referralStateMachine.ts): Canonical Finite State Machine engine determining allowable status progressions and primary/secondary button states.
3. [`DoctorReferralDetailScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/referral/screens/DoctorReferralDetailScreen.tsx): Clinical referral detail UI with vitals snapshot, care progression stepper, single-gate intake confirmation modal, and primary action footer.
4. [`DoctorReferralQueueScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/referral/screens/DoctorReferralQueueScreen.tsx): Prioritized workload queue displaying live metrics derived directly from the database and updating reactively on change events.

---

## 2. Direct Patient Intake Transaction Flow

```typescript
// Atomically executed inside withTransaction()
await withTransaction(async (db) => {
  // 1. Update referrals row with new version and timestamp
  await db.runAsync(
    `UPDATE referrals SET status = ?, status_history = ?, version = ?, updated_at = ? WHERE id = ?;`,
    'Patient Reached',
    updatedHistoryJson,
    newVersion,
    now,
    referralId
  );

  // 2. Insert into normalized referral_status_history
  await referralStatusHistoryRepository.createEntry({
    referralId,
    fromStatus: existing.status,
    toStatus: 'Patient Reached',
    changedById: doctorId,
    facilityId,
    notes: `Direct patient intake confirmed at ${facilityId}`,
  }, db);

  // 3. Log referral communication record
  await referralCommunicationRepository.logCommunication({
    referralId,
    patientId: existing.patientId,
    actorId: doctorId,
    actorRole: 'doctor',
    eventType: 'REFERRAL_INTAKE_CONFIRMED',
    notes: `Direct patient intake confirmed at ${facilityId}`,
  }, db);

  // 4. Record audit event
  await auditEventRepository.logEvent({
    actorId: doctorId,
    actorRole: 'doctor',
    eventType: 'REFERRAL_STATUS_UPDATED',
    entityType: 'referrals',
    entityId: referralId,
    facilityId,
    metadata: { previousStatus: existing.status, newStatus: 'Patient Reached', intakeDoctorId: doctorId },
  }, db);

  // 5. Enqueue for Cloud Sync with Topological priority 40
  await syncQueueRepository.enqueue({
    entityType: 'referrals',
    entityId: referralId,
    operation: 'update',
    payload: { id: referralId, patient_id: existing.patientId, status: 'Patient Reached', status_history: updatedHistory, version: newVersion, updated_at: now },
    userId: doctorId,
  }, db);
});
```

---

## 3. UI Primary Action Handling

When the doctor taps **[ Confirm Patient Intake ]**:
1. The transaction commits cleanly in local SQLite WAL.
2. The sync mutation is staged in `sync_queue`.
3. `emitReferralEvent({ type: 'updated', referral: updatedReferral })` fires.
4. `DoctorReferralDetailScreen` updates state and presents immediate options:
   - **Start Consultation**: Opens clinical workspace.
   - **Stay on Details**: Remains on care progression view.
