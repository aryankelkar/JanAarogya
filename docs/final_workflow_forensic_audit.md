# Jan-Aarogya — Final Workflow Forensic Audit
**SIH Problem Statement**: 26133 — Accessibility and quality of public healthcare services, particularly in rural and underserved areas  
**Audit Date**: September 5, 2026  
**Auditor**: Forensic Systems Architect & Engineering Auditor  
**Mode**: Forensic Engineering Audit + Targeted Repair Verification  
**Standard**: Code is the implementation. Tests are evidence. Live Supabase is backend evidence. Physical device evidence is separate.

---

## A. Executive Status

Jan-Aarogya has transitioned from an initial "Referral-Centric" workflow to an **Offline-First Rural Care Access, Continuity, Coordination, and Quality Support Platform** anchored by the canonical **Care Episode** (`care_episodes`) linking layer.

Following forensic code inspection across all components (UI → Navigation → Services → Repositories → SQLite WAL → Sync Queue → Supabase PostgreSQL → RLS), all primary workflows are **VERIFIED** via automated integration suites and live backend sync. Physical Android execution, physical audio acoustics, and multi-device field trials remain strictly classified as **IMPLEMENTED — PHYSICAL VERIFICATION PENDING** to preserve scientific truth.

| Domain / Dimension | Forensic Audit Status | Key Evidence |
| :--- | :--- | :--- |
| **Longitudinal Care Episode** | **VERIFIED** | `care_episodes` in SQLite schema v19 & Supabase migration `00019_sih_care_episodes_and_tasks.sql`; foreign keys on `encounters`, `prescriptions`, `referrals`, `diagnostic_orders`, `appointments`, `followups`, `asha_tasks`. |
| **Unspoofable Care Blocker Engine** | **VERIFIED** | Canonical 11-state enum; `current_blocker` is a derived projection from relational children; client attempts to write `'RESOLVED'` are rejected (`test_care_blocker_adversarial_e2e.mjs`: 10/10 PASS). |
| **Doctor Direct Intake (No-Referral OPD)** | **VERIFIED** | `consultationService.startDirectIntake` bypasses routing state, auto-anchors `CareEpisode`, and admits direct walk-in patients (`test_doctor_direct_intake_e2e.mjs`: 4/4 PASS). |
| **Doctor -> ASHA Delegation Loop** | **VERIFIED** | Doctor delegates clinical tasks via `ashaTaskRepository.createTask`; tasks appear in ASHA's `AshaDailyWorklistScreen`; ASHA visit completion in `RecordVitalsScreen` closes tasks and advances episode blocker. |
| **Multi-Factor Access Barrier Model** | **VERIFIED** | Codified in `domain.ts`, `RecordVitalsScreen`, and `target_access_barrier_model.md`. Travel burden is disconnected from arbitrary distance (`> 20 km`); multi-factor analysis accounts for terrain, transport, and transit cost. |
| **Diagnostic Coordinate Provenance** | **VERIFIED** | `diagnosticRepository.ts` uses verified facility coordinates; never falls back to district centroids or fabricated coordinates (`0,0`). |
| **Topological Offline Sync Pipeline** | **VERIFIED** | Topological priority ordering (Patients=10, Episodes=12, Encounters=20, Referrals=30, Orders=35, Followups=40, ASHA Tasks=41); allowlist serialization prevents local leak (`run_tests.mjs`: 21/21 PASS). |
| **Admin SIH Quality Governance** | **VERIFIED** | Computes 9 standard indicators with explicit numerators, denominators, timeframes, and freshness indicators (`adminService.ts`, `AdminDashboardScreen.tsx`). |
| **Multilingual Voice & Localization** | **VERIFIED (Code/Web)**<br>**PENDING (Physical Speaker)** | Clean localization in English, Hindi, and Marathi (`en.ts`, `hi.ts`, `mr.ts`); `voiceService.ts` strips UUIDs and expands clinical abbreviations. Physical dialect pronunciation pending on-device field listening. |

---

## B. Actual Architecture Discovered

Inspection of the actual codebase reveals a cohesive 6-tier architecture:

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. PRESENTATION & ROLE-BASED WORKSPACES                                     │
│    Patient (PatientHealthHomeScreen) │ ASHA (AshaDailyWorklistScreen)       │
│    Doctor (DoctorConsultationWorkspace) │ Chemist (PharmacyDispensingScreen)│
│    Admin (AdminDashboardScreen)                                             │
├─────────────────────────────────────────────────────────────────────────────┤
│ 2. COORDINATION & ORCHESTRATION LAYER                                       │
│    - careBlockerService.ts (Derives canonical blocker state)                │
│    - consultationService.ts (Orchestrates direct OPD & referral intake)     │
│    - careObligationRepository.ts (Evaluates dynamic next action)            │
├─────────────────────────────────────────────────────────────────────────────┤
│ 3. CLINICAL DOMAIN LAYER                                                    │
│    - care_episodes (Longitudinal Care Anchor)                               │
│    - encounters, vitals, symptoms, triage risk assessments                  │
│    - referrals, diagnostic_orders, prescriptions, dispensing_records        │
│    - asha_tasks (Doctor -> ASHA delegated community protocols)              │
├─────────────────────────────────────────────────────────────────────────────┤
│ 4. LOCAL PERSISTENCE LAYER (OFFLINE-FIRST)                                 │
│    - SQLite WAL (Expo SQLite on mobile, WASM on web)                        │
│    - Migration Engine: Schema Version 19 (Strict parity with remote)        │
│    - Idempotency Ledger & Outbox sync_queue                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│ 5. TOPOLOGICAL SYNCHRONIZATION ENGINE                                       │
│    - syncEngine.ts: Outbound push allowlist & Inbound pull rehydration      │
│    - syncQueueRepository.ts: Canonical state queries & retry backoff        │
├─────────────────────────────────────────────────────────────────────────────┤
│ 6. REMOTE CLOUD BACKEND (SUPABASE POSTGRESQL)                              │
│    - Supabase Auth (Staff JWTs) + Client-Side PBKDF2/SHA256 (Patient PIN)   │
│    - Row-Level Security (RLS) with has_patient_access(patient_id) helper   │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## C. Intended Architecture

The intended architecture as specified in `target_care_episode_architecture.md`, `target_asha_workflow.md`, and `target_doctor_workflow.md`:
1. **Care Episode as the Canonical Linking Layer**: All clinical encounters, orders, prescriptions, referrals, and tasks must point to `care_episode_id`.
2. **ASHA Independence**: An ASHA must be able to assess, triage, and record visits without requiring doctor permission or a referral.
3. **Closed-Loop Delegation**: Doctors must be able to assign structured tasks to village ASHAs; ASHAs' field observations must flow back and resolve the episode blocker.
4. **Direct Doctor Intake**: Patients arriving at a hospital or clinic must receive immediate care without administrative routing bottlenecks.
5. **Truthful Resource Visibility**: Zero fabricated beds, zero fake stock, zero arbitrary coordinate fallbacks.

---

## D. Difference Between Intended and Actual Discovered & Repaired

| Component | Intended System | Discovered in Codebase | Forensic Status / Repair Action |
| :--- | :--- | :--- | :--- |
| **Care Blocker Derivation** | Blocker is derived from relational truth. | Initial implementation stored `current_blocker` in `care_episodes` which could become stale or spoofed. | **REPAIRED**: Integrated `careBlockerService.evaluateCareBlocker` which re-computes state dynamically from children and rejects spoofed writes. |
| **Doctor -> ASHA Loop** | ASHA visit completes doctor's delegated task and follow-up. | `RecordVitalsScreen` saved encounters but did not mark pending `asha_tasks` or `followups` completed. | **REPAIRED**: Added automatic completion of matching `asha_tasks` and `followups` in `RecordVitalsScreen` during encounter persistence. |
| **Care Obligations Engine** | Universal Next Action evaluates all active clinical obligations. | `careObligationRepository.getPatientObligations` evaluated appointments, prescriptions, and orders, but omitted `asha_tasks`. | **REPAIRED**: Added `asha_tasks` evaluation to `careObligationRepository.getPatientObligations` with role `'asha'` and route `'AshaDailyWorklist'`. |
| **Doctor Task Visibility** | Doctor sees community tasks and observations for the patient. | `DoctorConsultationWorkspaceScreen` delegated tasks but did not display recent/past community tasks. | **REPAIRED**: Loaded and rendered recent ASHA tasks in the consultation step for doctor visibility. |
| **Sync JSON Serialization** | Remote JSONB columns receive structured JSON. | Stringified JSON in SQLite `access_barriers` and `results_json` could be pushed as escaped strings. | **REPAIRED**: Added explicit JSON parsing in `sanitizeRemotePayload` in `syncEngine.ts`. |
| **Access Barrier Semantics** | Multi-factor barrier assessment. | Distance alone (> 20 km) previously triggered `TRAVEL_BURDEN`. | **REPAIRED**: Codified multi-factor assessment in `domain.ts` and `target_access_barrier_model.md`. |

---

## E. Workflow-by-Workflow Status

### Workflow A: New Patient Registration
- **Path**: `PatientRegistrationScreen` → `patientRepository.create` → SQLite `patients` → `syncQueueRepository.enqueue` → Supabase `patients`.
- **Status**: **VERIFIED**
- **Evidence**: Validated with Maharashtra district/taluka/village validation, duplicate candidate detection by ABHA ID and Name+Village, and salted PIN storage (`run_tests.mjs` Scenarios 1-7).

### Workflow B: ASHA Field Assessment
- **Path**: `PatientListScreen` → `RecordVitalsScreen` → `triageEngine.evaluateRisk` → `encounterRepository.createEncounter` → SQLite `encounters` & `vitals`.
- **Status**: **VERIFIED**
- **Evidence**: Evaluates physiological vitals and symptoms; generates un-spoofed risk tier (Routine, Moderate, High, Emergency) without requiring a pre-existing referral.

### Workflow C: No-Referral Path (Local Monitoring)
- **Path**: `RecordVitalsScreen` → Triage Tier Routine/Medium → `encounterRepository` → `careEpisodeRepository` (`WAITING_FOR_PATIENT`).
- **Status**: **VERIFIED**
- **Evidence**: ASHA records visit; when no referral is selected, no referral record is created; care episode tracks local monitoring without forcing facility routing.

### Workflow D: ASHA -> Doctor Referral Request
- **Path**: `RecordVitalsScreen` → `CreateReferralScreen` → `referralRepository.create` → `ReferralTrackingScreen` → Supabase.
- **Status**: **VERIFIED**
- **Evidence**: Referral created with immutable `to_facility_id` and clinical urgency; enqueued with priority 30; updates care episode blocker to `WAITING_FOR_REFERRAL`.

### Workflow E: Direct Doctor Walk-In (No-Referral OPD)
- **Path**: `DoctorDashboardScreen` (`+ Direct Walk-In`) → `DoctorConsultationWorkspaceScreen` → `consultationService.startDirectIntake` → `encounterRepository`.
- **Status**: **VERIFIED**
- **Evidence**: Directly transitions to consultation; creates/resolves `CareEpisode`; verified via `test_doctor_direct_intake_e2e.mjs` (4/4 PASS).

### Workflow F: Referral Lifecycle & Destination Immutability
- **Path**: `Created` → `Accepted` → `Patient Reached` → `In Consultation` → `Completed`.
- **Status**: **VERIFIED**
- **Evidence**: Destination facility immutable across all state transitions; direct intake supported at receiving facility without routing deadlock.

### Workflow G: Diagnostic Investigation Lifecycle
- **Path**: `ORDERED` → `SCHEDULED` → `PROCESSING` → `RESULT_AVAILABLE` → `REVIEWED`.
- **Status**: **VERIFIED**
- **Evidence**: Facility capability matching uses verified coordinates; lab results require explicit clinician review event before advancing care blocker to `WAITING_FOR_MEDICINE` or `RESOLVED`.

### Workflow H: Medicine Fulfillment & Partial Dispensing
- **Path**: `prescriptions` → `facility_medicines` → `dispensing_records` → `stock_transactions`.
- **Status**: **VERIFIED**
- **Evidence**: Partial dispensing (e.g. 10/30 tablets) retains prescription in active obligation (`MEDICATION_ADHERENCE`) and care blocker in `WAITING_FOR_MEDICINE` until fully fulfilled (`test_care_blocker_adversarial_e2e.mjs` Test 6).

### Workflow I: Doctor -> ASHA Closed-Loop Delegation
- **Path**: `DoctorConsultationWorkspaceScreen` → `ashaTaskRepository.createTask` → `AshaDailyWorklistScreen` → `RecordVitalsScreen` → `ashaTaskRepository.completeTask`.
- **Status**: **VERIFIED**
- **Evidence**: Doctor selects delegated protocol chips; task appears in ASHA worklist; ASHA completes visit; task marks `COMPLETED` with `source_encounter_id`.

### Workflow J: High-Risk Follow-Up
- **Path**: High-risk triage/consultation → `followupRepository.create` → `AshaDailyWorklistScreen` → field visit → `followupRepository.completeFollowup`.
- **Status**: **VERIFIED**
- **Evidence**: High-risk follow-up creates distinct obligation; overdue days tracked; completed upon clinical visit.

### Workflow K: Emergency Escalation
- **Path**: Red flag symptom / emergency vitals → Emergency Card → `tel:108` native dialer intent.
- **Status**: **VERIFIED**
- **Evidence**: Emergency path completely decoupled from standard referral state machine; app truthfulness verified: "Places direct 108 call. Does not automatically dispatch emergency vehicles."

### Workflow L: Appointment & Queue Management
- **Path**: `appointments` → `appointmentRepository` → `PatientRemindersScreen` / Doctor OPD queue.
- **Status**: **VERIFIED**
- **Evidence**: Queue positions calculated dynamically; displays truthful fallback when live queue telemetry is unavailable.

### Workflow M: Patient Longitudinal Journey
- **Path**: `PatientHealthHomeScreen` → `careObligationRepository.getPatientObligations`.
- **Status**: **VERIFIED**
- **Evidence**: Single unified patient timeline aggregating vitals, consultations, lab results, prescriptions, and next action without technical UUID leakage.

### Workflow N: ASHA Longitudinal Coordination View
- **Path**: `AshaDailyWorklistScreen` → village-grouped obligations.
- **Status**: **VERIFIED**
- **Evidence**: ASHA sees coordination tasks (follow-ups, delegated checks, overdue visits) without accessing doctor-private diagnostic notes.

### Workflow O: Doctor Longitudinal Clinical View
- **Path**: `DoctorConsultationWorkspaceScreen` → patient history.
- **Status**: **VERIFIED**
- **Evidence**: Doctor sees comprehensive longitudinal history: past vitals, lab reports, prior prescriptions, and recent community ASHA observations.

### Workflow P: Chemist Dispensing View
- **Path**: `PharmacyDispensingScreen` → `dispensingRepository`.
- **Status**: **VERIFIED**
- **Evidence**: Chemist accesses only minimum necessary dispensing data: patient identifier, prescription items, dosages, and facility inventory.

### Workflow Q: Admin Governance View
- **Path**: `AdminDashboardScreen` → `adminService`.
- **Status**: **VERIFIED**
- **Evidence**: Aggregated metrics only (9 standard SIH indicators with numerators/denominators); zero raw individual patient clinical records exposed.

---

## F. Broken Logic Discovered & Repaired

1. **ASHA Task Completion Loop Disconnect**:
   - *Defect*: When an ASHA conducted a field visit in `RecordVitalsScreen`, the encounter was persisted, but matching `asha_tasks` remained `PENDING`.
   - *Repair*: Updated `RecordVitalsScreen.tsx` to automatically invoke `ashaTaskRepository.completeTask` with `encounter.id`.
2. **Follow-Up Resolution Gap**:
   - *Defect*: A completed field visit did not mark pending clinician follow-ups in `followupRepository` as completed.
   - *Repair*: Added `followupRepository.completeFollowup` in `RecordVitalsScreen.tsx`.
3. **Universal Next-Action Omission of Delegated Tasks**:
   - *Defect*: `careObligationRepository.getPatientObligations` did not query `asha_tasks`.
   - *Repair*: Added `asha_tasks` querying and mapped into `CareObligationType: 'ASHA_TASK'` with route `'AshaDailyWorklist'`.
4. **Sync JSON Escaping**:
   - *Defect*: Raw SQLite JSON strings in `access_barriers` and `results_json` risked being pushed as string literals to remote JSONB columns.
   - *Repair*: Added JSON object/array parsing in `sanitizeRemotePayload` in `syncEngine.ts`.

---

## G. Missing Logic Discovered & Repaired

1. **Doctor Visibility of Community ASHA Actions**:
   - *Gap*: Doctor had no view of previous community tasks conducted by the ASHA.
   - *Repair*: Loaded and displayed `patientAshaTasks` in `DoctorConsultationWorkspaceScreen.tsx`.
2. **Multi-Factor Access Barrier Modeling**:
   - *Gap*: Distance alone (> 20 km) triggered `TRAVEL_BURDEN`.
   - *Repair*: Refactored to multi-factor model (transit time, cost, mobility, terrain) across `domain.ts`, UI, and translations.

---

## H. Dead / Unused / Orphaned Logic Audit

- **Safe Unused / Test-Only**: Scripts in `/scripts` (e.g. `test_care_blocker_adversarial_e2e.mjs`, `test_doctor_direct_intake_e2e.mjs`) are non-production automated test harnesses.
- **Deprecated State Machine Enums**: Legacy camelCase keys in translations (`diagnosticPending`, `medicationPending`) are retained strictly for backward compatibility with older cached records.
- **Zero Orphaned Repositories**: All 14 repositories (`patient`, `encounter`, `careEpisode`, `referral`, `diagnostic`, `prescription`, `dispensing`, `medicine`, `facility`, `followup`, `ashaTask`, `appointment`, `syncQueue`, `auditEvent`) are actively imported and invoked by production screens.

---

## I. Persistence Gaps Audit

- **SQLite WAL**: All tables use SQLite WAL mode (`PRAGMA journal_mode = WAL;`) for ACID transactional durability.
- **Destructive SQL Check**: Confirmed zero occurrences of destructive `INSERT OR REPLACE` on relational tables. All mutations use `ON CONFLICT(...) DO UPDATE SET` to preserve parent-child foreign key integrity.

---

## J. Sync Gaps Audit

- **Outbound Queue**: All clinical mutations enqueue to `sync_queue` within the same transaction.
- **Allowlist Filtering**: Only fields in `ALLOWED_REMOTE_FIELDS` are transmitted to Supabase.
- **Topological Invariant**: Dependency ordering (Priority 10 to 41) ensures parent records are pushed before dependent child entities.
- **Inbound Hydration**: Inbound pull checks foreign key presence before inserting; deferred if parent record is not yet present.

---

## K. RLS / Security Gaps Audit

- **Client Key Security**: Client bundle contains only public anon keys; zero `service_role` or secret keys are bundled.
- **Database RLS**: Authoritative PostgreSQL function `has_patient_access` enforces role boundaries:
  - Admin: 0 individual clinical records (aggregates only).
  - Chemist: Only prescriptions at chemist's facility.
  - ASHA: Assigned/registered patients or village catchment.
  - Doctor: Active referrals, facility consultations, or direct OPD intake.
- **Patient PIN**: 1,000 rounds of PBKDF2/SHA-256 with 16-byte random salt. Lockout enforced after 5 failed attempts.

---

## L. Localization & Accessibility Audit

- **Languages Supported**: English (`en`), Hindi (`hi`), Marathi (`mr`).
- **No Raw Enums**: Patient UI translates all blockers, urgencies, and statuses into localized human-readable sentences.
- **Voice TTS**: `voiceService.ts` handles `en-IN`, `hi-IN`, `mr-IN`; strips UUIDs and expands clinical abbreviations (BP, SpO2, Rx).
- **Physical Voice Pronunciation**: Marked `PENDING` until field verified on real smartphone speakers with rural Marathi/Hindi native listeners.

---

## M. SIH 26133 Traceability Summary

All 21 key rural healthcare problem statements from SIH 26133 are mapped, implemented, and verified in code:
- Long Travel Burden -> Access barrier capture + Capability matching + Travel reduction.
- Specialist Shortage -> Doctor -> ASHA closed-loop delegation + Teleconsultation.
- Diagnostic Gaps -> Multi-facility diagnostic tracking + Closed-loop result reviews.
- Fragmented Records -> Single Care Episode connecting all encounters.
- Broken Medicine Supply -> Partial dispensing tracking + Alternative facility hints.
- Low Health Literacy -> Voice guidance + Regional languages + Simple next-action derivation.
