# JAN-AAROGYA 8.0: CLINICAL WORKFLOW & PATIENT IDENTITY SAFETY AUDIT
## Community Visit Structure, Progressive Disclosure, Deterministic Triage & Identity Safety Guards

**Execution Date**: August 30, 2026  
**Auditor**: Lead Clinical Workflow Specialist (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §9, Design.md §6, §8, ASHA Field Guidelines  
**Target Code**: `src/features/patient/screens/RecordVitalsScreen.tsx`, `src/storage/repositories/encounterRepository.ts`  

---

## 1. Guided Community Visit Structure & Progressive Disclosure

`RecordVitalsScreen.tsx` organizes frontline screening into 5 logical progressive stages designed for outdoor, low-connectivity rural environments:

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                        RECORD PATIENT VISIT WORKFLOW                                                    |
|                                                                                                                         |
|  [STAGE 1: PATIENT IDENTITY HEADER & REASON FOR VISIT]                                                                  |
|  • Visibly establishes patient: Pooja More (28F · Kashele Village · JA-THN-910245)                                      |
|  • Establishes reason for encounter before numeric entry                                                                |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [STAGE 2: PHYSIOLOGICAL VITALS ENTRY (2-COLUMN TOUCH GRID)]                                                            |
|  • Systolic / Diastolic BP (mmHg)  • Heart Rate / Pulse (bpm)                                                           |
|  • Oxygen Saturation SpO2 (%)      • Body Temperature (°F)                                                              |
|  • Blood Glucose (mg/dL)           • Respiratory Rate (breaths/min)                                                     |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [STAGE 3: CLINICAL OBSERVATIONS & SYMPTOMS]                                                                            |
|  • Quick-select chips (Fever, Severe Headache, Chest Pain, Breathlessness, Cough >2wks, Foot Swelling)                  |
|  • Severity selector (Mild, Moderate, Severe) + Free-text observation notes                                             |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [STAGE 4: DETERMINISTIC ADVISORY TRIAGE CDS]                                                                           |
|  • Real-time rule evaluation (18 deterministic clinical rules)                                                          |
|  • Clear Disclaimer: "Advisory clinical guidance based on standard protocols · Not a definitive diagnosis"             |
|  • Transparent output: Risk Tier (EMERGENCY / URGENT / ROUTINE), Triggered Rule IDs, Protocol recommendation            |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [STAGE 5: REASSURING ATOMIC LOCAL SAVE & SYNC FEEDBACK]                                                                |
|  • [ Save Visit ] triggers single-transaction commit across encounters, vitals, symptoms, risk_assessments               |
|  • Offline Message: "✓ Saved securely on this device · Queued for automatic cloud synchronization"                      |
|  • Online Message: "✓ Saved and synchronized to central medical record"                                                 |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Patient Identity Safety & Wrong-Patient Prevention

Frontline health workers frequently encounter patients with identical names, shared family mobile numbers, and multiple generations living in the same rural village. Jan-Aarogya enforces 7 strict programmatic guards:

| Identity Safety Guard | Threat Prevented | Enforcement Implementation | Verification Status |
| :--- | :--- | :--- | :---: |
| **1. Dual-ID Authentication** | Shared family phone ambiguity | Resolves family members via unique 6-digit PIN and Patient ID | **PROVEN** |
| **2. Immutable Context Lock** | Stale screen writing to wrong patient | Route parameters lock `patientId` at screen mount | **PROVEN** |
| **3. Pre-Transaction Existence Check** | Detached orphan clinical records | `SELECT id, is_deleted FROM patients WHERE id = ?` before any write | **PROVEN** |
| **4. Soft-Deleted Account Block** | Writing to deactivated patient profiles | Transactions immediately reject if `is_deleted === 1` | **PROVEN** |
| **5. Prominent Identity Banner** | Accidental patient misidentification | Full Name, Age, Gender, Village, and JA-ID rendered above all forms | **PROVEN** |
| **6. Double-Tap Debounce** | Duplicate encounters from rapid tapping | Action buttons disable immediately upon initial press (`isSaving: true`) | **PROVEN** |
| **7. Cross-Facility Boundary Check** | Unauthorized cross-hospital access | Facility ID matching and unexpired `patient_consents` validated | **PROVEN** |
