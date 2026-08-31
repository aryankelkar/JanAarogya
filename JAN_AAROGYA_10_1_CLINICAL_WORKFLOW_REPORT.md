# JAN-AAROGYA 10.1: Clinical Workflow & Evidence Closure Report

## 1. Executive Summary

In Jan-Aarogya 10.1, the **Patient Visit Loop** is closed end-to-end with immutable clinical evidence.

---

## 2. The 11-Step Canonical Clinical Visit Loop

```mermaid
sequenceDiagram
    autonumber
    actor Patient
    actor Staff as Reception / Staff
    actor ASHA
    actor Doctor
    participant SQLite as SQLite WAL
    participant Outbox as Sync Outbox

    Patient->>Staff: Arrives for Appointment / Walk-in
    Staff->>SQLite: Check-in timestamp recorded (checkedInAt)
    Staff->>SQLite: Queue Position dynamically assigned
    Staff->>Doctor: Patient called into Consultation
    Doctor->>SQLite: Patient Identity Verified via Identity Banner
    Doctor->>SQLite: Intake Vitals + Symptoms + Triage recorded
    Doctor->>SQLite: Consultation Diagnosis + Prescription + Diagnostics committed
    Doctor->>SQLite: Supporting Prescription Document linked (Patient->Encounter->Doc)
    Doctor->>SQLite: Follow-up checkup scheduled
    SQLite->>Outbox: Enqueue mutations in topological order
    SQLite->>Patient: Automatic Recompute: Next Step updated on Patient App
    SQLite->>ASHA: Automatic Recompute: Daily Field Worklist updated
```

---

## 3. Evidence-Based Obligation Closure Rules

| Clinical Obligation Type | Required Authoritative Evidence | Prohibited False Closure Mechanisms |
| :--- | :--- | :--- |
| **BP Follow-up Visit** | Committed clinical encounter with systolic & diastolic vitals | Opening reminder, viewing prescription, tapping notification |
| **Diagnostic Lab Review** | Doctor review notes + status transition to `REVIEWED` | Opening diagnostic report tab, scrolling through result PDF |
| **Specialist Referral** | Explicit stage transition (`Accepted` / `Patient Reached` / `Completed`) | Reading referral slip, sharing referral via audio |
| **Medication Adherence** | Recorded ASHA/Patient adherence survey response | Dismissing daily medication reminder banner |
| **Maternal ANC Milestone** | Clinical gestational check encounter committed in SQLite WAL | Viewing ANC gestational chart |
| **Child Immunization** | Administered vaccine code committed in health record | Acknowledging immunization schedule push notification |

---

## 4. Verification Evidence

- `test_visit_loop_10_1_e2e.mjs`: `PASS (100%)`
- `test_orchestration_10_1_e2e.mjs`: `PASS (100%)`
- `test_identity_safety_10_1_e2e.mjs`: `PASS (100%)`
