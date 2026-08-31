# JAN-AAROGYA 10.0: Appointment & Queue Management Audit

## 1. Executive Summary

In rural primary health centers (PHCs) and sub-district hospitals (SDHs), appointment booking and queue management are prone to:
- Static, hardcoded queue numbers that do not reflect real-time facility dynamics.
- Emergency triage cases being forced to wait behind routine checkups.
- Missing check-in timestamps preventing accurate consultation wait-time calculations.

**Jan-Aarogya 10.0** introduces a dynamic, local-first appointment lifecycle and live queue computation engine.

---

## 2. Appointment Lifecycle

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: Appointment Booked (Outbox Priority 22)
    SCHEDULED --> CHECKED_IN: Patient Arrives at Facility Desk
    CHECKED_IN --> WAITING: Added to Facility Queue
    WAITING --> CALLED: Doctor Calls Patient into Consultation Room
    CALLED --> IN_CONSULTATION: Clinical Encounter Begins
    IN_CONSULTATION --> COMPLETED: Consultation Finished / Prescription Issued
    SCHEDULED --> MISSED: Patient Does Not Arrive
    MISSED --> [*]: Generates Care Gap / ASHA Outreach Obligation
    COMPLETED --> [*]
```

---

## 3. Dynamic Queue Calculation & Emergency Triage Override

### Invariant: Queue Position is Computed, Never Hardcoded
Queue positions are calculated dynamically from the active SQLite database query:

$$\text{Active Queue} = \text{Filter}(\text{facilityId}, \text{status} \in \{\text{'CHECKED\_IN'}, \text{'WAITING'}, \text{'CALLED'}\})$$

### Sorting Algorithm:
1. **Emergency Triage Priority**: Patients with `appointmentType === 'EMERGENCY'` or triage tier `'emergency'` leapfrog to the top of the waiting queue.
2. **Earliest Check-in Timestamp**: For patients with the same triage tier, queue position is ordered strictly by `checkedInAt ASC`.

---

## 4. Timestamps & Metrics Integrity

Every appointment record tracks canonical timestamps:
- `scheduled_at`: ISO timestamp of appointment booking.
- `checked_in_at`: Exact timestamp when patient presented at clinic.
- `called_at`: Timestamp when doctor called patient.
- `consultation_started_at`: Timestamp when clinical documentation began.
- `completed_at`: Timestamp when encounter and prescription were saved.

These timestamps power the **Median Consultation Wait Time** metric on the Admin Quality Dashboard (e.g. `18 min · Check-in to Consultation`).

---

## 5. Verification Results

Verified in `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 9, 10, 11, 12):
- Dynamic queue ordering: `PASS`
- Emergency queue override: `PASS`
- Check-in timestamp logging: `PASS`
- Doctor queue observability: `PASS`
