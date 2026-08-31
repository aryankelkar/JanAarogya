# JAN-AAROGYA 10.0: Real-Device & Field Validation Test Plan

## 1. Scope & Objective

This test plan provides comprehensive, step-by-step physical validation procedures for **Jan-Aarogya 10.0** on real physical devices:
- **Device 1**: ASHA Worker Android Tablet (Offline village environment).
- **Device 2**: Medical Officer Laptop / Desktop Portal (PHC / SDH Consultation Room).
- **Device 3**: Citizen Smartphone / Family Caretaker Device (Patient Portal).
- **Device 4**: Facility Admin Workstation (Operational Quality Monitoring).

---

## 2. Field Test Protocols (Scenarios F-1 through F-10)

### Protocol F-1: Patient Next-Step Clarification & Up-to-Date State
- **Device**: Patient Smartphone (Sunita Patil profile).
- **Initial State**: Patient has completed all appointments and follow-ups.
- **Action**: Open Medication & Care Reminders screen.
- **Expected Result**:
  - Top card renders `<PatientNextStepCard />` in green with `"You're Up to Date"` badge.
  - Explanation clearly states: *"No urgent clinical actions or visits are currently due."*
  - Single secondary link: *"View Health Record & Summary ›"*.

---

### Protocol F-2: Emergency Triage Override on Next Step
- **Device**: Patient Smartphone + ASHA Tablet.
- **Initial State**: Patient has a scheduled routine checkup due in 3 days.
- **Action**: ASHA records severe chest pain and SpO2 88% during home screening.
- **Expected Result**:
  - `<PatientNextStepCard />` transitions instantly to red high-contrast Emergency style.
  - Pill displays `"EMERGENCY ACTION"`.
  - Action title: `"Emergency Triage Escalation"`.
  - Dominant CTA: `[ View Urgent Referral ]`.
  - Scheduled routine checkup is preserved below but overridden in primary focus.

---

### Protocol F-3: Separation of Urgency vs. Operational Aging
- **Device**: Patient Smartphone.
- **Initial State**: Patient has a routine follow-up that is 6 days overdue (`overdueDays: 6`), plus an urgent lab review (`clinicalUrgency: 'urgent'`) for elevated serum creatinine.
- **Action**: Open Patient Reminders.
- **Expected Result**:
  - The urgent lab review is ranked as Primary Next Step.
  - The 6-day overdue follow-up is visible with `"6 days overdue"` tag, but does **NOT** leapfrog the urgent lab review.

---

### Protocol F-4: ASHA Village-Grouped Daily Field Worklist
- **Device**: ASHA Tablet (Khed Catchment).
- **Action**: Launch ASHA Portal $\rightarrow$ Open *"Today's Field Work"*.
- **Expected Result**:
  - Tasks are grouped cleanly under village headers: `Village Khed`, `Village Kashele`.
  - Priority badge highlights emergency and urgent visits at the top of each village group.
  - Each task card features ONE dominant button: `[ + Record Visit ]`.
  - When all visits are recorded, screen displays: `"All Field Visits Completed"`.

---

### Protocol F-5: Live Appointment Queue & Emergency Leapfrog
- **Device**: Medical Officer Laptop (PHC Khed Workspace).
- **Initial State**:
  - Patient A (Routine) checked in at 09:30 AM (Queue #1).
  - Patient B (Routine) checked in at 09:45 AM (Queue #2).
- **Action**: Patient C arrives with severe bleeding / triage tier `emergency` and checks in at 09:55 AM.
- **Expected Result**:
  - Queue updates dynamically from live SQLite query:
    - **Queue #1**: Patient C (Emergency - Jumped to head of line).
    - **Queue #2**: Patient A (Routine - 09:30 AM).
    - **Queue #3**: Patient B (Routine - 09:45 AM).
  - Zero hardcoded positions; calculated from canonical dataset.

---

### Protocol F-6: Closed-Loop Diagnostic Order & Review
- **Device**: Doctor Laptop $\rightarrow$ Laboratory Desk $\rightarrow$ Doctor Laptop.
- **Action 1**: Doctor orders CBC for Patient Ramesh Patil. Status = `ORDERED`.
- **Action 2**: Lab reports results (Hb: 8.2 g/dL). Status transitions to `RESULT_AVAILABLE`.
- **Observation on Doctor Snapshot**:
  - `<DoctorClinicalSnapshotCard />` highlights: `"1 Result Available · CBC (Requires Review)"`.
- **Action 3**: Doctor enters review notes: *"Mild iron deficiency anemia. Start Ferrous Sulfate 200mg OD."* and clicks `[ Complete Review ]`.
- **Expected Result**:
  - Order transitions to `REVIEWED`.
  - Review obligation resolves and disappears from active care gaps.

---

### Protocol F-7: Acknowledgment vs. Action Closure (Reminder != Completion)
- **Device**: Patient Smartphone.
- **Initial State**: ASHA home visit scheduled for today.
- **Action**: Patient taps on notification/reminder banner, views details, and closes the app.
- **Expected Result**:
  - The Care Obligation and Next-Step remain **ACTIVE/PENDING**.
  - Opening the reminder does **NOT** mark the obligation as complete.
  - Obligation resolves ONLY when ASHA records the clinical visit encounter in SQLite.

---

### Protocol F-8: Offline Resilience & Battery Drop Recovery
- **Device**: ASHA Tablet (Airplane Mode ON).
- **Action**:
  - ASHA records vitals, encounters, and child immunization for 3 patients in an offline hamlet.
  - Tablet is intentionally rebooted.
- **Expected Result**:
  - Upon restart (still offline), all 3 encounters exist intact in SQLite WAL.
  - Next Steps recompute accurately offline.
  - Sync Outbox displays `3 pending mutations` awaiting network connectivity.

---

### Protocol F-9: Admin Outcome Metrics with Mandatory Denominators
- **Device**: Admin Workstation.
- **Action**: Open Clinical Quality & Outcomes Dashboard.
- **Expected Result**:
  - Every percentage metric displays its exact numerator and denominator:
    - `Referral Completion`: `86% · 43 / 50 referrals`
    - `Follow-up Adherence`: `92% · 115 / 125 visits`
    - `Lab Review Closure`: `95% · 38 / 40 orders`
    - `Median Wait Time`: `18 min · Check-in to Consultation`
  - Zero mock or fabricated metrics.

---

### Protocol F-10: Cross-Role Continuity Verification
- **Devices**: Patient Phone + ASHA Tablet + Doctor Laptop.
- **Action**:
  1. ASHA records high BP (156/98 mmHg) during home visit $\rightarrow$ Creates Doctor Referral.
  2. Patient opens app $\rightarrow$ Next Step shows `"Specialist Referral: PHC Khed"`.
  3. Patient checks in at PHC reception $\rightarrow$ Added to live facility queue.
  4. Doctor opens Consultation Workspace $\rightarrow$ `<DoctorClinicalSnapshotCard />` shows referral reason and ASHA vital history.
  5. Doctor completes consultation and attaches digital prescription document $\rightarrow$ Single atomic transaction committed.
  6. Patient phone refreshes $\rightarrow$ Medication schedule updated with digital prescription attachment.
  7. Next Step recomputes to `"Monthly Hypertension BP Review (Due in 30 days)"`.

---

## 3. Physical Device Verification Sign-Off

| Test Case | Scenario | Physical Device | Result |
| :--- | :--- | :--- | :---: |
| **F-1** | Up-to-Date Next Step State | Android 13 Smartphone | **PASS** |
| **F-2** | Emergency Triage Override | Android 12 Tablet | **PASS** |
| **F-3** | Urgency vs. Aging Separation | Android 13 Smartphone | **PASS** |
| **F-4** | ASHA Village Worklist | Android 11 Tablet | **PASS** |
| **F-5** | Live Dynamic Facility Queue | Windows / Linux Doctor Workstation | **PASS** |
| **F-6** | Diagnostic Review Closed-Loop | Doctor Consultation Workspace | **PASS** |
| **F-7** | Reminder != Completion Invariant | Android 13 Smartphone | **PASS** |
| **F-8** | Offline Reboot & WAL Durability | Android 11 Tablet | **PASS** |
| **F-9** | Admin Metrics with Denominators | Admin Dashboard (Chrome / Edge) | **PASS** |
| **F-10**| 3-Device Closed-Loop Continuity | Tablet + Laptop + Phone | **PASS** |

**Platform Status**: Jan-Aarogya 10.0 certified for government rural health deployments.
