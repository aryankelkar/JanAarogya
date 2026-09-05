# Jan-Aarogya — Target Doctor Workflow Specification

**Document Version**: 2.0  
**Status**: Approved Specification  

---

## 1. Doctor Role & Responsibilities

The Medical Officer / Doctor remains the **authoritative clinical decision-maker**:
- Formulating clinical diagnoses
- Ordering laboratory and radiological investigations
- Authoring prescriptions and medication regimens
- Determining need for tertiary specialist referral
- Assigning structured follow-up tasks to ASHA health workers
- Reviewing diagnostic findings and modifying ongoing care plans

---

## 2. Direct Doctor Intake (No Referral Required)

### Critical Principle:
**Clinical care must never be blocked by administrative routing.**

A doctor can initiate consultation through two distinct paths:
1. **From Referral Queue**: Patient was referred by an ASHA worker or another facility. Full ASHA handoff context (vitals, reported symptoms, triage tier, notes) is pre-populated.
2. **Direct Patient Walk-In**: Patient physically arrives at the hospital / PHC. Doctor searches for the patient and taps **"Start Consultation"**. A new `CareEpisode` is opened immediately without requiring a prior referral.

---

## 3. The 10-Second ASHA Handoff Snapshot

When opening a referred case, the doctor is presented with a concise, scannable summary:
- **Patient Identity**: Name, Age, Gender, Village, Patient ID
- **Referring ASHA**: Name, Staff ID, Sub-centre
- **Primary Reason**: Why the patient was referred
- **Recent Measured Vitals**: Color-coded physiological parameters (Sys/Dia BP, HR, SpO2, Temp, Blood Sugar)
- **Reported Symptoms**: Description, duration, and severity
- **CDSS Risk Evaluation**: Protocol triggers and calculated risk tier
- **ASHA Notes**: Key contextual or social observations

---

## 4. Comprehensive Clinical Consultation Workspace

The workspace operates as a progressive disclosure accordion:

### Section 1: Clinical Assessment & History
- Chief complaints, clinical examination findings, cardiovascular/respiratory notes.

### Section 2: Clinical Diagnosis
- Primary diagnosis selection from categorized presets (e.g. Hypertension, Type 2 DM, Acute Bronchitis) or ICD-10 compliant custom input.

### Section 3: Diagnostic / Investigation Orders
- **Order Laboratory Tests**: CBC, Fasting Glucose, HbA1c, Urine Routine, Lipid Profile, Sputum AFB.
- Priority selection: Routine, Urgent, Emergency.
- Facility routing: In-house hospital lab or designated district facility.

### Section 4: Treatment & Prescriptions
- Select medicines from essential catalog with automated dosage, frequency, and duration presets.
- Clinical administration instructions (e.g. "After breakfast", "Take with plenty of water").
- Optional paper prescription capture (photo upload encrypted into private storage).

### Section 5: Doctor -> ASHA Closed-Loop Task Dispatch
Doctor can assign specific, structured community-health tasks to the village ASHA:
- **Task Type**:
  - `REPEAT_BP` (e.g. "Measure BP twice daily for 3 days and record stability")
  - `CHECK_SYMPTOMS` (e.g. "Inspect for cough subsidence or fever resolution")
  - `CONFIRM_MEDICINE_COLLECTION` (e.g. "Verify patient collected remaining 20 tablets from pharmacy")
  - `COORDINATE_PENDING_TEST` (e.g. "Remind patient to attend PHC lab fasting on Tuesday for HbA1c")
  - `FOLLOW_UP_VISIT` (e.g. "Conduct 7-day post-treatment home recovery check")
- Due date & urgency.

### Section 6: Follow-Up & Review
- Recommended follow-up interval (3 days, 7 days, 14 days, 1 month).
- Review summary and single-tap atomic completion.
