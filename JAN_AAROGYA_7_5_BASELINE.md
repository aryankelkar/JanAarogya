# JAN-AAROGYA 7.5: FORENSIC SYSTEM BASELINE & CODE AUDIT
## Architectural Starting State, Baseline Health, Transaction Boundaries & Execution Invariants

**Audit Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Engineer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, SIH 2024 Problem Statement  

---

## 1. System Baseline Verification

| Diagnostic Check | Target Component | Observed Status | Verification Method |
| :--- | :--- | :---: | :--- |
| **TypeScript Static Analysis** | Whole Codebase (`src/`) | **0 Errors (100% Pass)** | `npm run ts:check` (`tsc --noEmit`) |
| **Automated E2E Master Suites** | 18 Test Suites (`scripts/run_6_7_tests.mjs`) | **18 / 18 Passing (100%)** | `node scripts/run_6_7_tests.mjs` |
| **SQLite Schema & DDL** | 14 Core Tables & 9 Indexes | **Operational** | `src/storage/schema.ts` |
| **Sync Queue Priority Sorting** | FIFO Topological Priority (Weights 10-40) | **Operational** | `src/features/sync/syncEngine.ts` |
| **Supabase Remote Connectivity** | Live PostgreSQL Project `nvmmggmyzivmdyiylfip` | **Connected (8 Tables)** | Probed live REST API endpoints |
| **Role-Based Navigators** | Root, Doctor, ASHA, Patient, Admin | **Audited** | `src/core/navigation/*.tsx` |

---

## 2. Forensic Code Inspection Findings

### Finding 1: Doctor Consultation Non-Atomic Transaction Boundary (P0)
- **Current State**: In `DoctorConsultationWorkspaceScreen.tsx` (lines 385–442), `handleCompleteConsultation` makes 4 sequential calls across independent repositories:
  1. `encounterRepository.createEncounter()` (Creates Encounter)
  2. `prescriptionRepository.create()` (Creates Prescription)
  3. `followupRepository.create()` (Creates Follow-up)
  4. `referralRepository.updateStatus()` (Updates Referral state machine)
- **Vulnerability**: If process termination, unhandled network exception, or crash occurs at step 2 or 3, the encounter is created in SQLite, but the prescription or referral transition is dropped, resulting in a fractured clinical state.
- **Remediation Plan**: Refactor consultation completion into a single domain transaction service `consultationService.completeConsultation()` that executes inside ONE single `withTransaction(async (db) => { ... })` block.

### Finding 2: Navigation Route Target Consistency (P0)
- **Current State**:
  - `DoctorNavigator`: Tab `ConsultQueue` contains Stack (`DoctorQueue`, `ConsultationWorkspace`, `WriteRxDetail`, `TeleconsultDetail`); Tab `ReferralTracking`; Tab `Profile`.
  - `AshaNavigator`: Tab `PatientsList` contains Stack (`PatientRegistry`, `CareJourneyDetail`, `RecordVitalsDetail`, `CreateReferralDetail`); Tab `RegisterPatient`; Tab `CareGaps`; Tab `Profile`.
  - `PatientNavigator`: Tab `CareJourney`; Tab `Referrals`; Tab `Reminders`; Tab `Profile`.
  - `AdminNavigator`: Stack with 11 administrative screens.
- **Audit Objective**: Ensure every `navigation.navigate()`, `goBack()`, and nested stack call matches the target route name without triggering unhandled navigation actions.

### Finding 3: Entity Sync Completeness & Cloud Schema Scope (P0)
- **Live Supabase Tables (8 Tables Syncing)**: `patients`, `encounters`, `vitals`, `symptoms`, `risk_assessments`, `referrals`, `prescriptions`, `followups`, `care_gaps`.
- **Local-First SQLite Tables (3 Tables Local Only)**: `facility_medicines`, `diagnostic_orders`, `patient_consents`.
- **Consequence**: Full cross-device cloud persistence is verified for all 8 core clinical entities. Diagnostic and medicine worklists operate local-first in SQLite.

---

## 3. Plan of Execution for 7.5 Hardening

1. **P0: Fix Doctor Consultation Atomicity**: Implement `consultationService.completeConsultation()` in a shared `withTransaction` block and author `scripts/test_doctor_consultation_atomicity_e2e.mjs` (Scenarios A through H).
2. **P0: Navigation Static & Runtime Audit**: Author `scripts/test_navigation_integrity_7_5_e2e.mjs` validating all route paths.
3. **P0: Complete Entity Sync Matrix & Field-Level Parity**: Author `JAN_AAROGYA_7_5_SYNC_CERTIFICATION_MATRIX.md`.
4. **P1: Real Device vs Simulation Distinction & Conflict Safety**: Ensure strict classification.
5. **P2: FHIR R4 & Consent Validation**: Validate mappers and consent evaluation.
6. **P3: Record Visit & Sync UX Hardening**: Detailed breakdown in Sync UI and clear offline/online state feedback.
7. **Deliver 6 Final Certification Documents**.
