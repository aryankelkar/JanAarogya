# Jan-Aarogya — Comprehensive Gap Analysis & Feature Classification

**Audit Date**: September 5, 2026  
**Auditor**: Lead System Architect, Healthcare Workflow & Security Engineering Team  

---

## 1. Forensic Assessment Categories

### 1.1 What Actually Works (Solid Foundation)
1. **SQLite Database Foundation**: SQLite initialization in WAL mode with foreign keys enabled, versioned migrations (v1–v18), and transactional wrappers (`withTransaction`).
2. **Deterministic Risk Engine (`riskEngine.ts`)**: Pure TypeScript calculation of SpO2, BP, Pulse, Temperature, Glucose thresholds and red flag symptoms.
3. **PIN Security & Cryptography**: Salted 1,000-iteration SHA-256 stretching, 15-minute brute-force lockout, zero plaintext exposure.
4. **Authoritative Dispensing RPC**: Supabase PostgreSQL function `dispense_prescription_medicine` with row-level locking (`FOR UPDATE`) preventing concurrent race conditions and negative inventory.
5. **Maharashtra Facility Reference Network**: Comprehensive master catalog of facilities across 36 districts with verified coordinates.
6. **Multilingual & Clinical Audio Framework**: Localized into English, Hindi, and Marathi with medical abbreviation speech expansion (`150/95 mmHg` -> `"Blood pressure is 150 over 95 millimeters of mercury"`).

---

### 1.2 What Is Broken or Defective
1. **TypeScript Compiler Defect**: `src/core/sessionStore.ts` fails `tsc --noEmit` because `setFacilityId` is declared in the interface but omitted in the initial zustand state.
2. **Orphaned Diagnostic UI**: `OrderDiagnosticScreen.tsx` and `DiagnosticOrderDetailScreen.tsx` exist as complete screens, but are not wired into any navigation stack.
3. **Doctor Direct Intake Blocked**: `DoctorConsultationWorkspaceScreen.tsx` requires a `referral: Referral` object prop and fails to load if a patient walks in directly.

---

### 1.3 What Is Duplicated
1. **Ad-Hoc Cloud Hydration vs. Sync Engine**: `encounterRepository.syncPatientDataFromCloud` queries Supabase tables directly for `dispensing_records` and `diagnostic_orders`, duplicating and conflicting with `syncEngine` watermark pulling.
2. **Care Needs vs Care Obligations**: `care_needs` (from capacity-aware referral) and `care_obligations` (from 10.0 next-step engine) partially overlap in tracking what a patient needs.

---

### 1.4 What Is Unsafe
1. **Patient Auth Session JWT**: Patient login generates a client-side synthetic token (`ja_pat_token_...`) rather than an authenticated Supabase session, leaving patient cloud queries reliant on anon key policies.
2. **Monolithic ASHA Form**: `RecordVitalsScreen.tsx` encourages rushing through unmeasured vitals by presenting all parameters at once, risking incorrect entries.

---

### 1.5 What Is Missing
1. **`care_episodes`**: The foundational longitudinal anchor connecting an encounter, referral, tests, prescription, and follow-up does not exist in schema or code.
2. **`asha_tasks`**: No structured doctor-to-ASHA task dispatch mechanism exists (e.g. repeat BP, symptom monitoring, test coordination).
3. **ASHA "Today's Work" Dashboard**: ASHA home lacks a prioritized queue answering "What requires my attention today?" (Emergencies, Overdue Tasks, Overdue Follow-ups, Tests Pending).
4. **Diagnostic Ordering in Doctor Consultation**: Doctors cannot order tests from within the consultation workflow.
5. **Doctor-to-ASHA Closed-Loop Progress Update**: No flow exists for an ASHA's follow-up observations to route back to the prescribing doctor.

---

## 2. Feature Classification Table (Section 10 Standard)

| Existing Feature | Current File / Component | Classification | Architectural Rationale |
| :--- | :--- | :--- | :--- |
| **SQLite Storage** | `src/storage/database.ts`, `schema.ts` | **KEEP + HARDEN** | Foundation is sound. Add migrations for `care_episodes` and `asha_tasks`. |
| **Migrations Runner** | `src/storage/migrations.ts` | **KEEP + EXTEND** | Add version 19 migration for care episodes and ASHA tasks. |
| **Sync Engine** | `src/features/sync/syncEngine.ts` | **REFACTOR/HARDEN** | Remove duplicate fetch in `encounterRepository`; add allowlists for new entities. |
| **Risk Engine** | `src/features/triage/riskEngine.ts` | **KEEP** | Authoritative pure logic. Keep as single source of truth for CDSS. |
| **Next Step Engine** | `src/features/nextStep/services/nextStepEngine.ts` | **EXTEND** | Incorporate care episode state and pending ASHA tasks. |
| **PIN Cryptography** | `src/core/pinCrypto.ts` | **KEEP** | 1,000-round PBKDF2/SHA-256 is secure and tested. |
| **Staff Auth** | `src/services/authService.ts` | **KEEP** | Real Supabase Auth with offline profile fallback. |
| **Patient Auth** | `src/services/patientAuthService.ts` | **HARDEN** | Unify session persistence with valid authorized session contract. |
| **Referral State Machine**| `src/features/referral/services/referralStateMachine.ts` | **EXTEND** | Ensure direct intake (`Created -> Patient Reached -> In Consultation`) is seamless. |
| **Referral Repository** | `src/storage/repositories/referralRepository.ts` | **EXTEND** | Attach `care_episode_id`; preserve destination immutability. |
| **Consultation Service** | `src/services/consultationService.ts` | **REFACTOR** | Allow consultations without mandatory `referralId`; link to `care_episode_id`. |
| **Doctor Consultation UI**| `src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx`| **EXTEND** | Add Diagnostic Ordering tab, ASHA Task dispatch, and support direct walk-ins. |
| **ASHA Visit Screen** | `src/features/patient/screens/RecordVitalsScreen.tsx` | **REFACTOR** | Replace monolithic form with progressive disclosure: "What are you checking today?". |
| **ASHA Navigator / Home**| `src/core/navigation/AshaNavigator.tsx` | **EXTEND** | Add "Today's Work" dashboard tab answering priority tasks due today. |
| **Diagnostic Catalog & Repo**| `src/storage/repositories/diagnosticRepository.ts` | **EXTEND** | Attach `care_episode_id`; link with doctor orders and ASHA tracking. |
| **Diagnostic Screens** | `src/features/diagnostics/screens/` | **RESCUE / WIRE UP**| Register `OrderDiagnosticScreen` and `DiagnosticOrderDetailScreen` in navigation. |
| **Medicine Inventory & RPC**| `src/storage/repositories/dispensingRepository.ts` | **KEEP + EXTEND** | Authoritative `dispense_prescription_medicine` RPC stays intact. |
| **Care Obligations** | `src/storage/repositories/careObligationRepository.ts` | **REFACTOR** | Emit per-item obligations: `obl_rx_<prescriptionId>_item_<itemIndex>`. |
| **Care Episode System** | *None* | **ADD (NEW)** | Minimal canonical `care_episodes` entity connecting all care components. |
| **ASHA Tasks System** | *None* | **ADD (NEW)** | `asha_tasks` table and workflow closing Doctor -> ASHA -> Doctor loop. |
| **Patient Care Summary** | `src/features/patient/screens/PatientHealthHomeScreen.tsx` | **EXTEND** | Ground home screen on active care episode and obligations. |
| **Voice / TTS Service** | `src/services/voiceService.ts` | **KEEP** | Preserves regional en-IN, hi-IN, mr-IN clinical pronunciation. |
| **Facility Master Data** | `src/core/maharashtraFacilityData.ts` | **KEEP** | Preserves 42+ verified government hospitals across all districts. |
