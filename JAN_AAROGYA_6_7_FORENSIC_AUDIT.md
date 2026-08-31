# JAN-AAROGYA 6.7+ FORENSIC CLINICAL & SYSTEM INTEGRITY AUDIT

**Audit Date**: August 30, 2026  
**Auditor**: Lead System Architect & Clinical Systems Engineer (Google DeepMind Antigravity)  
**Target Repository**: `C:\SIH\JanAarogya`  
**Standard**: PRD.md, Architecture.md, SIH 2024 Rural Healthcare Problem Statement, FHIR R4, NDHM/ABDM Guidelines

---

## 1. Executive Forensic Summary

This forensic audit evaluates the actual code, SQLite schema, transaction boundaries, synchronization pipelines, Supabase schemas, and UI components of Jan-Aarogya to establish ground truth prior to code modifications.

| Domain | Status Classification | Key Findings |
| :--- | :--- | :--- |
| **1. Patient Identity & Auth** | **A. Fully Implemented & Verified** | Dual-identifier login (Patient ID / Mobile + 6-digit PBKDF2 PIN), shared-family phone disambiguation, SQLite + Supabase sync verified. |
| **2. Clinical Encounter 2.0** | **B. Implemented But Incomplete** | `RecordVitalsScreen` captures vitals and symptoms, but `encounterRepository.createEncounter` and `riskAssessmentRepository.create` run in separate non-atomic transactions. |
| **3. Clinical Decision Support** | **A. Fully Implemented & Verified** | Deterministic 18-rule triage engine, inspectable reasons, transparent rule IDs. Clearly labelled advisory CDS. |
| **4. Attributable Provenance** | **B. Implemented But Incomplete** | Provenance tags (`asha_entered`, `doctor_entered`) exist, but complete provenance columns (`facility_id`, `actor_id`, `version`, `unit`, `source`) need strict validation on every clinical write. |
| **5. Referral State Machine** | **A. Fully Implemented & Verified** | Strict 7-stage FSM (`Created` → `Routed` → `Accepted` → `Patient Reached` → `In Consultation` → `Completed`) with atomic history logging. |
| **6. Referral Metrics / Tabs** | **B. Implemented But Incomplete** | `getDoctorQueue({ filter })` and `getDoctorQueueMetrics()` execute separate SQL queries; `activeFilter: 'new'` can show 0 cards even when active referrals exist. |
| **7. Doctor Handoff & Workstation**| **A. Fully Implemented & Verified** | 10-second case snapshot, vital trajectory comparisons, progressive accordion, autosaved drafts, prescription authoring. |
| **8. Prescriptions & Medications** | **A. Fully Implemented & Verified** | Structured dosage, frequency, duration, instructions. Local persistence and sync outbox queueing. |
| **9. Medicine Availability** | **A. Fully Implemented & Verified** | Freshness-aware statuses (`AVAILABLE`, `LOW_STOCK`, `OUT_OF_STOCK`, `UNKNOWN`, `STALE`) with timestamp-based humanized badges. |
| **10. Diagnostics Closed-Loop** | **A. Fully Implemented & Verified** | 12 LOINC/SNOMED tests, capable facility discovery, 6-state lifecycle (`ORDERED` → `REVIEWED`), structured result entry. |
| **11. Care Gaps & Follow-ups** | **A. Fully Implemented & Verified** | Automated clinical detection; closed only via verified clinical encounter evidence (not cosmetic button clicks). |
| **12. Longitudinal Record** | **B. Implemented But Incomplete** | `getCareJourneyTimeline` aggregates 6 entity types; needs full expansion to aggregate all 10 relational entities. |
| **13. Consent & ABDM / FHIR** | **A. Fully Implemented & Verified** | Granular consent model, deterministic FHIR R4 mappers, ABDM Sandbox Ready adapter (correctly marked pending external production NHA infra). |
| **14. Local-First SQLite & Sync** | **A. Fully Implemented & Verified** | SQLite transactions first; FIFO topological sync outbox with automatic parent resolution and capped retries. |
| **15. Multi-User Queue Isolation** | **A. Fully Implemented & Verified** | Strict user-scoped queue isolation with zero cross-user leakage. |

---

## 2. Forensic Domain-by-Domain Audit Findings

---

### Domain 1: Patient Identity & Wrong-Patient Protection
- **UI Entry Point**: `src/features/patient/screens/PatientListScreen.tsx`, `RegisterPatientScreen.tsx`, `PatientLoginScreen.tsx`
- **Component**: `PatientIdentityCard.tsx`, `FamilyMemberSelector.tsx`
- **Service / Hook**: `src/features/auth/hooks/useAuth.ts`, `patientRepository.ts`, `accountPatientRepository.ts`
- **SQLite Table**: `patients`, `account_patients`, `households`
- **Outbox / Sync Path**: `syncQueueRepository.enqueue({ entityType: 'patients' })` → `patients` table in Supabase
- **Supabase Table / API**: `public.patients`
- **Relevant Test**: `scripts/test_patient_identity_safety_e2e.mjs`, `scripts/test_patient_identity_6_6_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: Verified SHA-256/PBKDF2 PIN hashing, account mapping, lockout protection, and prominent active patient context headers across all clinical screens.
- **Identified Gap**: Before saving a clinical encounter, explicit programmatic validation must assert that `patient.id` is valid, non-deleted, and matches active context.
- **Recommended Fix**: Add a pre-save validation guard in `encounterRepository.createEncounter` and `RecordVitalsScreen.tsx`.

---

### Domain 2: Clinical Encounter 2.0 & Provenance
- **UI Entry Point**: `src/features/patient/screens/RecordVitalsScreen.tsx`
- **Component**: `RecordVitalsScreen.tsx`, `AppTextInput.tsx`, `StatusBadge.tsx`
- **Service / Hook**: `encounterRepository.ts`, `vitalsRepository.ts`, `riskAssessmentRepository.ts`
- **SQLite Table**: `encounters`, `vitals`, `symptoms`, `risk_assessments`
- **Outbox / Sync Path**: Outbox enqueues `encounters`, `vitals`, `symptoms`, `risk_assessments`
- **Supabase Table / API**: `public.encounters`, `public.vitals`, `public.symptoms`, `public.risk_assessments`
- **Relevant Test**: `scripts/test_clinical_state_truth_e2e.mjs`
- **Classification**: **B. IMPLEMENTED BUT INCOMPLETE**
- **Evidence**: `RecordVitalsScreen.tsx` collects vitals and symptoms and renders live advisory CDS.
- **Identified Gap**:
  1. `encounterRepository.createEncounter` and `riskAssessmentRepository.create` are called sequentially in separate transactions. If an interruption occurs between them, the risk assessment record is orphaned or omitted.
  2. Data provenance (`facility_id`, `recorded_by`, `actor_type`, `recorded_at`, `version`) is passed to vitals and encounters, but risk assessment creation lacks atomic coupling.
- **Recommended Fix**:
  Refactor `encounterRepository.createEncounter` to accept `triageAssessment` inside the same atomic `withTransaction` block so that `encounters`, `vitals`, `symptoms`, and `risk_assessments` (plus all 4 outbox mutations) are committed atomically in a single SQLite transaction.

---

### Domain 3: Deterministic Clinical Decision Support (CDS)
- **UI Entry Point**: Live CDS Card in `RecordVitalsScreen.tsx` & Case Snapshot in `DoctorConsultationWorkspaceScreen.tsx`
- **Component**: `evaluateRisk` in `src/features/triage/services/riskCalculator.ts`
- **Service / Hook**: `src/features/triage/`
- **SQLite Table**: `risk_assessments`
- **Outbox / Sync Path**: `sync_queue` entity `risk_assessments`
- **Supabase Table / API**: `public.risk_assessments`
- **Relevant Test**: `scripts/test_clinical_safety_6_6_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: 18 deterministic rules evaluated in real time without external LLM dependencies. Every result includes `tier` (`low`, `medium`, `high`, `emergency`), `triggeredRules` (e.g. `RULE_HTN_STAGE2`, `RULE_RESP_CRITICAL`), and humanized clinical explanation. Clearly marked as **Clinical Decision Support (Advisory / Not a Medical Diagnosis)**.
- **Identified Gap**: None.
- **Recommended Fix**: Maintain strict deterministic auditability.

---

### Domain 4: Closed-Loop Referral Lifecycle & Doctor Workstation
- **UI Entry Point**: `src/features/referral/screens/DoctorReferralQueueScreen.tsx`, `DoctorConsultationWorkspaceScreen.tsx`
- **Component**: `DoctorReferralQueueScreen.tsx`, `DoctorReferralDetailScreen.tsx`, `DoctorConsultationWorkspaceScreen.tsx`
- **Service / Hook**: `referralRepository.ts`, `referralStateMachine.ts`
- **SQLite Table**: `referrals`, `referral_status_history`
- **Outbox / Sync Path**: `sync_queue` entity `referrals`
- **Supabase Table / API**: `public.referrals`
- **Relevant Test**: `scripts/test_referral_triage_consistency_e2e.mjs`, `scripts/test_doctor_workflow_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: Full 7-stage state machine (`Created` → `Routed` → `Accepted` → `Patient Reached` → `In Consultation` → `Completed`) with status history logging. Doctors can claim, reject with mandatory reason, and complete consultations.
- **Identified Gap**: None in state progression.

---

### Domain 5: Referral Tab & Metric Consistency
- **UI Entry Point**: Top metric pills and tabs in `DoctorReferralQueueScreen.tsx`
- **Component**: `DoctorReferralQueueScreen.tsx`
- **Service / Hook**: `referralRepository.getDoctorQueue`, `referralRepository.getDoctorQueueMetrics`
- **SQLite Table**: `referrals`
- **Outbox / Sync Path**: N/A (read path)
- **Supabase Table / API**: N/A
- **Relevant Test**: `scripts/test_priority_truth_6_6_e2e.mjs`
- **Classification**: **B. IMPLEMENTED BUT INCOMPLETE**
- **Evidence**: When `DoctorReferralQueueScreen` loads, it executes two separate queries: `getDoctorQueue({ filter: activeFilter })` and `getDoctorQueueMetrics()`.
- **Identified Gap**:
  1. If `activeFilter` is initialized to `'new'` while all cases are `'in_progress'`, the screen displays `In Progress (1)` in the tab header but renders an empty list below because the active filter query returned 0.
  2. Tab counts and cards must be derived from one canonical dataset in memory to guarantee `visibleUrgentCount === urgentTabCount`, `visibleNewCount === newTabCount`, etc.
  3. Clinical urgency (`EMERGENCY` / `URGENT` / `ROUTINE`) must remain strictly separated from operational delay (`Waiting 17h` / `Needs Attention`).
- **Recommended Fix**:
  Refactor `DoctorReferralQueueScreen.tsx` to load all facility referrals in a single query (`getDoctorQueue({ filter: 'all', toFacilityId })`), compute tab metrics and filtered cards synchronously from that exact same array, and auto-select the first non-empty actionable tab if `newCount === 0`.

---

### Domain 6: Doctor Clinical Consultation Workspace & 10-Second Handoff
- **UI Entry Point**: `src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx`
- **Component**: `DoctorConsultationWorkspaceScreen.tsx`, Accordion sections, 10-Second Snapshot Card
- **Service / Hook**: `consultationDraftRepository.ts`, `prescriptionRepository.ts`, `followupRepository.ts`
- **SQLite Table**: `encounters`, `prescriptions`, `followups`, `referrals`, `consultation_drafts`
- **Outbox / Sync Path**: Outbox mutations for `encounters`, `prescriptions`, `followups`, `referrals`
- **Supabase Table / API**: `public.encounters`, `public.prescriptions`, `public.followups`, `public.referrals`
- **Relevant Test**: `scripts/test_doctor_10_second_review_e2e.mjs`, `scripts/test_doctor_workflow_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: 10-second case snapshot presents triage urgency, latest vitals, delta comparison against prior vitals, reported symptoms, and referral notes. Progressive accordion prevents cognitive overload. Interruption-safe local draft autosave in SQLite.
- **Identified Gap**: Consultation completion executes consecutive separate repository writes.
- **Recommended Fix**: Wrap encounter creation, prescription generation, follow-up scheduling, and referral status advancement in a unified atomic transaction helper.

---

### Domain 7: Longitudinal Patient Record & Care Journey Timeline
- **UI Entry Point**: `src/features/patient/screens/CareJourneyScreen.tsx`
- **Component**: `CareJourneyScreen.tsx`, `TimelineEventCard.tsx`
- **Service / Hook**: `encounterRepository.getCareJourneyTimeline`
- **SQLite Table**: `encounters`, `vitals`, `symptoms`, `risk_assessments`, `prescriptions`, `referrals`, `diagnostic_orders`, `patient_consents`, `followups`, `care_gaps`
- **Outbox / Sync Path**: N/A (read aggregation)
- **Supabase Table / API**: Read fallback for fresh logins
- **Relevant Test**: `scripts/test_clinical_timeline_integrity_e2e.mjs`
- **Classification**: **B. IMPLEMENTED BUT INCOMPLETE**
- **Evidence**: Aggregates Vitals, Triage Risk, Referrals, Prescriptions, Diagnostic Orders, and Consents chronologically.
- **Identified Gap**: Encounters, Symptoms, Follow-ups, and Care Gaps should also be explicitly included so all 10 clinical entity layers appear in the longitudinal timeline.
- **Recommended Fix**: Expand `getCareJourneyTimeline` in `encounterRepository.ts` to include all 10 relational entities with descriptive badges and timestamps.

---

### Domain 8: Medicine Availability & Freshness
- **UI Entry Point**: `src/features/medicine/screens/MedicineAvailabilityScreen.tsx`
- **Component**: `MedicineAvailabilityScreen.tsx`, `MedicineCard.tsx`
- **Service / Hook**: `medicineRepository.ts`
- **SQLite Table**: `medicines`, `facility_medicines`
- **Outbox / Sync Path**: `sync_queue` entity `facility_medicines`
- **Supabase Table / API**: `public.facility_medicines`
- **Relevant Test**: `scripts/test_medicine_availability_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: 5-state freshness awareness (`AVAILABLE`, `LOW_STOCK`, `OUT_OF_STOCK`, `UNKNOWN`, `STALE`) with timestamp-based humanized labels (`Updated 15 min ago`, `Stale · Updated 2 days ago`). No fabricated warehouse stock.

---

### Domain 9: Diagnostic Coordination Closed-Loop
- **UI Entry Point**: `src/features/diagnostic/screens/DiagnosticOrderingScreen.tsx`, `DiagnosticWorklistScreen.tsx`
- **Component**: `DiagnosticOrderCard.tsx`, `DiagnosticResultEntryModal.tsx`
- **Service / Hook**: `diagnosticRepository.ts`
- **SQLite Table**: `diagnostic_tests`, `facility_diagnostics`, `diagnostic_orders`
- **Outbox / Sync Path**: `sync_queue` entity `diagnostic_orders`
- **Supabase Table / API**: `public.diagnostic_orders`
- **Relevant Test**: `scripts/test_diagnostic_coordination_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: 12 standard tests, capable facility discovery, structured 6-state progression (`ORDERED` → `SCHEDULED` → `SAMPLE_COLLECTED` → `PROCESSING` → `RESULT_AVAILABLE` → `REVIEWED`), structured result entry, and doctor review logging.

---

### Domain 10: Care Gaps & Evidence-Based Closure
- **UI Entry Point**: `src/features/careGaps/screens/CareGapsWorklistScreen.tsx`
- **Component**: `CareGapsWorklistScreen.tsx`, `CareGapCard.tsx`
- **Service / Hook**: `careGapRepository.ts`
- **SQLite Table**: `care_gaps`, `followups`
- **Outbox / Sync Path**: `sync_queue` entity `care_gaps`
- **Supabase Table / API**: `public.care_gaps`
- **Relevant Test**: `scripts/test_care_gaps_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: Care gaps are automatically detected from clinical records (e.g. overdue antenatal checkups, unmonitored hypertension). Gaps are only closed when verified qualifying clinical encounter evidence is recorded in SQLite.

---

### Domain 11: Granular Consent & ABDM / FHIR Interoperability
- **UI Entry Point**: `src/features/consent/screens/ConsentManagementScreen.tsx`
- **Component**: `ConsentCard.tsx`, `RequestConsentModal.tsx`
- **Service / Hook**: `consentRepository.ts`, `fhirMappers.ts`, `abdmSandboxConnector.ts`
- **SQLite Table**: `patient_consents`
- **Outbox / Sync Path**: `sync_queue` entity `patient_consents`
- **Supabase Table / API**: `public.patient_consents`
- **Relevant Test**: `scripts/test_consent_e2e.mjs`, `scripts/test_abdm_fhir_mapping_e2e.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: 5-state consent lifecycle (`REQUESTED`, `GRANTED`, `DENIED`, `EXPIRED`, `REVOKED`), facility and resource scope enforcement, deterministic FHIR R4 mappers (`Patient`, `Observation`, `MedicationRequest`, `ServiceRequest`, `DiagnosticReport`). Correctly labeled as **ABDM Sandbox Ready / FHIR R4 Compatible** (not claiming production NHA credentials).

---

### Domain 12: Offline-First SQLite, Outbox & Full-Field Sync
- **UI Entry Point**: `SyncStatusBar.tsx`, `SyncStatusModal.tsx`
- **Component**: `SyncStatusBar.tsx`
- **Service / Hook**: `syncEngine.ts`, `syncQueueRepository.ts`
- **SQLite Table**: `sync_queue`, `sync_log`
- **Outbox / Sync Path**: Topological dependency-ordered push with automatic parent resolution + watermark pull
- **Supabase Table / API**: All 12 Supabase REST tables
- **Relevant Test**: `scripts/test_sync_truth_6_6_e2e.mjs`, `scripts/test_multi_user_sync_isolation.mjs`
- **Classification**: **A. FULLY IMPLEMENTED AND VERIFIED**
- **Evidence**: SQLite is the first authoritative write. Mutations are queued in `sync_queue`. Outbox push handles foreign keys in topological priority order (`patients` (10) → `encounters` (20) → `vitals` (30) → `referrals` (40) → `prescriptions` (40)). Field-by-field parity maintained across devices. Strict user-queue isolation prevents multi-user leakage.

---

## 3. Forensic Summary of Concrete Gaps & Fixes

1. **Encounter Atomic Transaction**: Combine `encounters`, `vitals`, `symptoms`, and `risk_assessments` creation into a single atomic transaction helper in `encounterRepository.ts` with all 4 outbox mutations.
2. **Referral Single Canonical Dataset & Invariant**: Refactor `DoctorReferralQueueScreen.tsx` to load all facility referrals once, compute tab metrics and filtered cards synchronously, guarantee `visibleUrgentCount === urgentTabCount` and `visibleNewCount === newTabCount`, and cleanly separate clinical urgency from operational delay.
3. **Longitudinal Timeline 10-Entity Expansion**: Expand `getCareJourneyTimeline` in `encounterRepository.ts` to aggregate Encounters, Vitals, Symptoms, Triage, Prescriptions, Referrals, Diagnostics, Follow-ups, Care Gaps, and Consents.
4. **Pre-Save Wrong-Patient Guard**: Add validation assertion in `RecordVitalsScreen.tsx` and `encounterRepository.ts` to prevent submission against invalid or deleted patient IDs.
5. **14 New Automated E2E Test Suites**: Author the 14 new test suites mandated in Section 26 to systematically verify every clinical invariant, crash resilience, cross-device consistency, and referral metric alignment.
