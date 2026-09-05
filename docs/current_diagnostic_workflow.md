# Jan-Aarogya — Current Diagnostic Workflow Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/storage/repositories/diagnosticRepository.ts`, `OrderDiagnosticScreen.tsx`, `DiagnosticOrderDetailScreen.tsx`, navigation stacks  

---

## 1. As-Built Diagnostic Architecture

The current codebase contains a well-structured diagnostic repository (`diagnosticRepository.ts`) and database tables (`diagnostic_tests`, `facility_diagnostics`, `diagnostic_orders`), verified on both SQLite and Supabase:

### 1.1 Baseline Test Catalog (`DEFAULT_DIAGNOSTIC_TESTS`)
The system seeds 12 standard public-health diagnostic tests:
1. **CBC / Hemogram** (`diag_cbc`, LOINC `58410-2`) — Turnaround 4h
2. **Fasting Blood Glucose** (`diag_fbg`, LOINC `1558-6`) — Point of care, 1h
3. **HbA1c** (`diag_hba1c`, LOINC `4548-4`) — Lab, 12h
4. **Urine Routine & Microscopy** (`diag_urine_re`, LOINC `24357-6`) — Lab, 2h
5. **Lipid Profile** (`diag_lipid`, LOINC `24331-1`) — Lab, 12h
6. **Urine Pregnancy Test** (`diag_upt`, LOINC `2106-3`) — Point of care, 1h
7. **Chest X-Ray** (`diag_xray_chest`, LOINC `36554-4`) — Radiology, 6h
8. **Obstetric Ultrasound** (`diag_usg_obs`, LOINC `24604-1`) — Radiology, 2h
9. **12-Lead ECG** (`diag_ecg_12`, LOINC `11524-6`) — Cardiology, 1h
10. **Serum Creatinine & Urea** (`diag_kft_creat`, LOINC `24362-6`) — Lab, 6h
11. **Sputum AFB / GeneXpert** (`diag_sputum_afb`, LOINC `89371-9`) — Lab, 24h
12. **Malaria / Dengue RDT** (`diag_rdt_malaria`, LOINC `75323-6`) — Point of care, 1h

### 1.2 Diagnostic Order Lifecycle States in Code
```text
ORDERED
   ↓
SCHEDULED
   ↓
SAMPLE_PENDING
   ↓
SAMPLE_COLLECTED
   ↓
PROCESSING
   ↓
RESULT_AVAILABLE
   ↓
REVIEWED
```

---

## 2. Forensic Findings & Critical Defects

### 2.1 Orphaned Screens Defect
- Screen components exist in the repository:
  - `src/features/diagnostics/screens/OrderDiagnosticScreen.tsx` (16,005 bytes)
  - `src/features/diagnostics/screens/DiagnosticOrderDetailScreen.tsx` (27,186 bytes)
- **Neither screen is registered in `AshaNavigator.tsx`, `DoctorNavigator.tsx`, or `PatientNavigator.tsx`**.
- As a result, no user in any role can currently navigate to or trigger diagnostic test ordering or report viewing from the UI.

### 2.2 Consultation Disconnect
- During clinical consultation in `DoctorConsultationWorkspaceScreen.tsx`, the doctor can author prescriptions and follow-up intervals, but **has no option to order diagnostic investigations**.
- Investigation orders are completely decoupled from encounters and care episodes.

### 2.3 ASHA Coordination Gap
- ASHA workers have no visible worklist for tests due, sample collection dates, or pending lab results in their community catchment.
