# Target Diagnostic Workflow: End-to-End Investigation Lifecycle

## 1. Executive Summary & Architectural Shift
In previous iterations, diagnostic handling was largely treated as an ad-hoc document upload attachment or orphaned screens (`OrderDiagnosticScreen.tsx`, `DiagnosticOrderDetailScreen.tsx`).
Under the refined Jan-Aarogya architecture, diagnostics are managed as an end-to-end coordinated care lifecycle connected to `care_episodes` and `encounters`.

A diagnostic report is **never** considered clinically completed or resolved merely because an image or PDF was uploaded. It requires explicit clinician verification and review.

```
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│  DOCTOR / ASHA  │       │  PATIENT / ASHA │       │  TEST FACILITY  │
│  Investigation  │ ────► │  Coordination & │ ────► │  Sample Collect │
│  Order Created  │       │  Scheduled Date │       │  & Processing   │
└─────────────────┘       └─────────────────┘       └────────┬────────┘
                                                             │
                                                             ▼
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│     DOCTOR      │       │     DOCTOR      │       │  LAB TECHNICIAN │
│ Action Decision │ ◄──── │ Clinical Review │ ◄──── │ Result / Upload │
│  (Rx/Task/Plan) │       │ & Interpretation│       │ & Verification  │
└─────────────────┘       └─────────────────┘       └─────────────────┘
```

---

## 2. Priority Diagnostic Catalog
Rather than modelling dozens of tests with incomplete clinical metadata, the system standardizes on a high-reliability core panel relevant to Maharashtra primary healthcare (PHCs/U-PHCs/CHCs):

| Test Code | Display Name | Category | Specimen | Normal Turnaround | Critical Red Flag Values |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CBC` | Complete Blood Count | Hematology | Whole Blood (EDTA) | 24 hours | Hb < 7.0 g/dL, Platelets < 50,000 /µL, TLC > 25,000 /µL |
| `RBS` | Blood Glucose (Random) | Biochemistry | Capillary/Plasma | Immediate (POC) / 4 hrs | Glucose < 54 mg/dL or > 350 mg/dL |
| `HBA1C` | Glycated Hemoglobin | Biochemistry | Whole Blood (EDTA) | 24-48 hours | > 10.0% (Uncontrolled Diabetes) |
| `HB` | Hemoglobin Screening | POC / Hematology | Capillary Blood | Immediate (Sahli/Hemocue) | Hb < 7.0 g/dL (Severe Anemia in Pregnancy) |
| `URINE_RE`| Urine Routine & Micro | Clinical Pathology | Midstream Urine | 4-6 hours | Protein ≥ 3+, Ketones 3+, Nitrites + |
| `UPT` | Urine Pregnancy Test | POC Screening | Urine | Immediate | Positive / Negative (Maternal tracking trigger) |

---

## 3. Explicit Lifecycle State Machine

Each diagnostic order moves through strictly defined lifecycle states:

```
[ ORDERED ]
     │
     ▼
[ SCHEDULED ]  ──► ASHA/Patient aligns on appointment date / sample location
     │
     ▼
[ COLLECTED ]  ──► Phlebotomy / sample acquisition completed
     │
     ▼
[ PROCESSING ] ──► Laboratory running automated/manual analyzer
     │
     ▼
[ RESULT_AVAILABLE ] ──► Quantitative/qualitative values entered or report uploaded
     │
     ▼
[ VERIFIED ] ──► Lab supervisor / automated quality check passed
     │
     ▼
[ DOCTOR_REVIEWED ] ──► Doctor reviews values in context of Care Episode
     │
     ▼
[ ACTIONED ] ──► Treatment modified, Rx altered, or ASHA follow-up task emitted
```

### Invariant Rules:
1. **No Auto-Actioning**: Uploading a document sets status to `RESULT_AVAILABLE` (or `VERIFIED` if uploaded by an authorized lab tech). It **never** moves to `ACTIONED` without doctor review.
2. **Care Episode Association**: Every order must link to an active `care_episode_id` and `patient_id`.
3. **Deterministic Care Obligation**:
   - Status `ORDERED` / `SCHEDULED` / `COLLECTED` emits obligation `obl_diag_pending_<order_id>` ("Test pending: <test_name>").
   - Status `RESULT_AVAILABLE` emits obligation `obl_diag_review_<order_id>` ("Lab result ready for Doctor review").
   - Status `DOCTOR_REVIEWED` / `ACTIONED` retires the diagnostic obligation.

---

## 4. Multi-Role Diagnostic Experience

### A. Doctor Experience
1. **Ordering during Consultation**:
   - Direct button in `DoctorConsultationWorkspaceScreen`: "Order Diagnostic".
   - Selects test from curated catalog (CBC, Glucose, HbA1c, Urine, UPT, etc.), sets priority (`ROUTINE` vs `URGENT`), and notes clinical indication.
   - Saves immediately to SQLite `diagnostic_orders` and enqueues outbox mutation.
2. **Reviewing Results**:
   - Dedicated "Pending Lab Reviews" tab on Doctor Home.
   - Clinical snapshot showing: Previous result vs current result, reference ranges, flagged abnormal values in high-contrast badges (red for panic values, amber for abnormal).
   - Action Bar:
     - [ Acknowledge & No Change ]
     - [ Adjust Prescription ]
     - [ Assign ASHA Follow-up Task ]
     - [ Escalate / Order Repeat ]

### B. ASHA Field Coordination
1. **"Pending Tests" in Today's Work**:
   - ASHA sees patients in her catchment who have outstanding lab orders.
   - Shows: `Patient Name`, `Test Name`, `Due Date`, `Facility / Collection Center`.
2. **Point-of-Care (POC) Tests**:
   - For tests ASHA is trained to perform (e.g. Hemoglobin POC, Urine Dipstick, UPT), ASHA can directly enter values:
     - Value: `9.4 g/dL`
     - Device: `Sahli / Digital Hemoglobinometer`
     - Captured Date & Time
   - Submits directly into `diagnostic_orders` -> `diagnostic_results`, triggering automated risk check and notifying the doctor asynchronously.

### C. Patient Experience
1. **Calm, Human-Readable Status**:
   - No raw technical codes or lab abbreviations without explanation.
   - Example: *"Blood Sugar Test ordered by Dr. Sharma. Scheduled for Tomorrow at Sub-district Hospital."*
   - When ready: *"Test results received. Your doctor is reviewing the report."*
   - Once reviewed: *"Doctor reviewed your blood sugar test. Continue morning medication as advised."*

---

## 5. Document Storage & Security Architecture
- Diagnostic reports (PDFs, JPGs) are stored in private Supabase Storage bucket `diagnostic_documents`.
- **Zero Public URLs**: Access is mediated via signed URLs with 15-minute expiration generated through `supabase.storage.from('diagnostic_documents').createSignedUrl(path, 900)`.
- RLS policies restrict download access to:
  1. The authenticated patient whose `patient_id` matches the document.
  2. The assigned ASHA whose catchment includes the patient.
  3. The consulting Doctor with active intake or referral access.
  4. The uploading Laboratory / Facility staff.
