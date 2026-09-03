# JAN-AAROGYA: FORENSIC ARCHITECTURE AUDIT & ZERO-CONTEXT PROJECT DISCOVERY
**Date:** September 3, 2026  
**Target Repository:** `c:\SIH\JanAarogya`  
**Execution Environment:** Node.js v24.19.0 | Expo SDK 54 / React Native 0.81.5 | SQLite (`expo-sqlite` v16.0.10) | Supabase JS v2.48.0  
**Verification Baseline:** Static Analysis (`tsc --noEmit`), Local SQLite Repository Audits, Live Supabase PostgreSQL Schema Probing (`https://nvmmggmyzivmdyiylfip.supabase.co`), Automated Test Suites (`scripts/run_tests.mjs`).

---

## 1. EXECUTIVE SUMMARY

The Jan-Aarogya platform has undergone multiple iterative development phases (Phases 1.0 through 11.5). The application is an offline-first rural healthcare platform designed to orchestrate longitudinal patient care across four primary roles: **ASHA Worker**, **Medical Officer (Doctor)**, **Pharmacist / Chemist**, and **Patient**, with **Administrator** oversight.

### Key Forensic Findings
1. **Compilation & Repository Health:**
   - The TypeScript codebase is in a **clean compiling state** (`npm run ts:check` exits with 0 errors).
   - Core automated test suites (`scripts/run_tests.mjs`) pass with a **100% success rate across 58 live and simulated integration scenarios** (20 cloud persistence scenarios, 21 offline sync pipeline scenarios, 17 ASHA adversarial workflow scenarios).
2. **Offline-First SQLite Layer:**
   - Local device persistence is strongly modeled with 34 tables in `src/storage/schema.ts`, supporting ACID transactions (`withTransaction`), WAL mode, and outbox staging (`sync_queue`).
3. **Database Schema & Cloud Parity:**
   - **`users` vs. `profiles`:** In git migration files (`supabase/schema.sql`, `20260828000001_production_schema.sql`), the staff table was defined as `public.profiles`. Live remote database probing confirmed that `public.users` **does exist** in the live cloud instance (likely provisioned via manual SQL editor script `RUN_IN_SUPABASE_SQL_EDITOR.sql`). However, the repository SQL migrations suffer from **schema drift** relative to live cloud state.
   - **Entity Tiering:** Local SQLite tables were analyzed; tables such as `care_obligations`, `audit_events`, and `consultation_drafts` are **intentionally device-local** derived states, whereas `appointments` and `referral_communications` represent missing remote tables.
4. **Authentication & Identity Security:**
   - **Staff Authentication:** Online authentication is strictly authoritative via Supabase Auth (`supabase.auth.signInWithPassword`). Offline authentication utilizes cached local SQLite profiles and deterministic staff directories.
   - **Crucial Security Distinction:** Offline staff fallback represents an **offline cached session for continuity**, NOT an online authentication bypass. When connectivity is detected (`isOnline === true`), invalid credentials cannot generate synthetic sessions.
   - **Patient Authentication:** Implements dual-identifier authentication (Patient ID or Phone) with 1000-round salted SHA-256 PIN hashing (`pinCrypto.ts`), lockout counters (15-minute lock after 5 failures), and zero plaintext PIN exposure.
5. **Bidirectional Sync Engine:**
   - Employs topological dependency weighting (`ENTITY_PRIORITY_WEIGHTS`) ensuring parent entities (`patients`, `encounters`) sync prior to child records (`vitals`, `prescriptions`).
   - Features persistent ISO timestamp watermarks (`sync_metadata`), jittered exponential backoff, and a canonical sync state query (`syncQueueRepository.getCanonicalSyncState()`) that eliminates UI discrepancies.
6. **Referral State Machine:**
   - Canonical 6-state lifecycle: `CREATED` → `ROUTED` → `ACCEPTED` → `PATIENT_REACHED` → `IN_CONSULTATION` → `COMPLETED`. Includes doctor direct intake (`CREATED` → `PATIENT_REACHED`) and preserves originating ASHA identity (`created_by`) while tracking the routing actor (`routing_actor_id`).
7. **Pharmacy & Inventory Module:**
   - Implements atomic offline dispensing (`dispensingRepository.ts`) debiting local stock, generating append-only ledger entries (`medicine_stock_transactions`), and enqueuing idempotent sync mutations.
8. **Bed & Capacity Feature Readiness:**
   - The platform currently stores static facility capabilities (`bedCapacity`, `emergencyAvailable`, `specialistServices`). It **does not yet support** dynamic real-time occupancy or capability matching.

---

## 2. CURRENT ARCHITECTURE MAP

```
+----------------------------------------------------------------------------------------------------+
|                                           USER INTERFACE LAYER                                     |
|  [ASHA Screens]        [Doctor Screens]        [Patient Screens]       [Pharmacist / Chemist]      |
|  - ASHAHomeScreen      - DoctorConsultation    - PatientHomeScreen     - ChemistDashboardScreen    |
|  - RegistrationScreen  - DoctorReferralQueue   - PatientTimelineScreen - ChemistDispensingScreen   |
|  - TriageScreen        - DoctorReferralDetail  - PatientRemindersScreen- ChemistInventoryScreen    |
+----------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+----------------------------------------------------------------------------------------------------+
|                                      HOOKS & UI STATE MANAGERS                                     |
|  useAuth | useSync | usePatient | useConsultation | useMedicine | useSessionStore (Zustand)       |
+----------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+----------------------------------------------------------------------------------------------------+
|                                    DOMAIN SERVICES & STATE MACHINES                                |
|  - authService.ts              - referralStateMachine.ts      - nextStepEngine.ts                  |
|  - patientAuthService.ts       - consultationService.ts       - riskEngine.ts                      |
|  - documentCaptureService.ts   - voiceService.ts              - languageService.ts                 |
+----------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+----------------------------------------------------------------------------------------------------+
|                                       REPOSITORIES (DATA ACCESS)                                   |
|  patientRepository | encounterRepository | prescriptionRepository | dispensingRepository           |
|  referralRepository| medicineRepository  | careObligationRepository| careGapRepository             |
+----------------------------------------------------------------------------------------------------+
                                                  |
               +----------------------------------+----------------------------------+
               | (ACID SQLite Writes)                                                | (Outbox Enqueue)
               v                                                                     v
+---------------------------------------------+               +--------------------------------------+
|            LOCAL SQLITE DATABASE            |               |          sync_queue (OUTBOX)         |
|  - SQLite WAL Mode (expo-sqlite native)     |               |  - Topological Weights               |
|  - 34 Structured Tables                     |               |  - Idempotency Keys                  |
|  - Authoritative Offline Clinical Replica   |               |  - Status: pending/synced/failed     |
+---------------------------------------------+               +--------------------------------------+
                                                                                 |
                                                                                 v
                                                              +--------------------------------------+
                                                              |          SYNC ENGINE PIPELINE        |
                                                              |  - pushMutations (Topological Sort)  |
                                                              |  - pullInboundChanges (Watermarks)   |
                                                              |  - repairQuarantinedReferrals        |
                                                              +--------------------------------------+
                                                                                 |
                                                  +------------------------------+
                                                  | (HTTPS / PostgREST)
                                                  v
+----------------------------------------------------------------------------------------------------+
|                                     CLOUD BACKEND (SUPABASE)                                       |
|  - Supabase Auth (GoTrue): Staff Credentials                                                       |
|  - Supabase PostgreSQL: Authoritative Shared Clinical Data                                         |
|  - Row Level Security (RLS): Multi-role Authorization Boundaries                                   |
|  - Supabase Storage: Document Blobs & Prescription Scans                                           |
+----------------------------------------------------------------------------------------------------+
```

### Inbound Sync Reverse Path:
`Supabase PostgreSQL` → `syncEngine.pullInboundChanges()` (filtered by `watermark` timestamp) → Entity Repositories (`applyRemoteUpdate()`) → Local SQLite DB transaction → Session Store Notification → Reactive UI Update.

---

## 3. DATABASE FORENSIC AUDIT

### 3.1 Local vs. Remote Schema Parity & Table Classification

The project defines **34 SQLite tables** locally. Not every local table is expected or intended to be replicated remotely. The table below forensic-audits every entity:

| Table Name | SQLite (Local) | Remote Defined (Git SQL) | Live Supabase Status | Classification | Forensic Evidence / Purpose |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `patients` | Yes | Yes | **SUCCESS** | Remote required | Master patient demographics, ABHA, phone, PIN hashes. |
| `encounters` | Yes | Yes | **SUCCESS** | Remote required | Clinical encounter container linking visits. |
| `vitals` | Yes | Yes | **SUCCESS** | Remote required | Clinical measurements (BP, SpO2, pulse, temp, glucose). |
| `symptoms` | Yes | Yes | **SUCCESS** | Remote required | Reported clinical symptoms and durations. |
| `risk_assessments` | Yes | Yes | **SUCCESS** | Remote required | Triage engine tiers (`low`, `moderate`, `high`, `emergency`). |
| `prescriptions` | Yes | Yes | **SUCCESS** | Remote required | Doctor prescription headers and JSON item payloads. |
| `referrals` | Yes | Yes | **SUCCESS** | Remote required | Facility referral records and canonical status. |
| `referral_status_history` | Yes | Yes | **SUCCESS** | Remote required | Immutable referral audit transitions. |
| `medicines` | Yes | Yes | **SUCCESS** | Remote required | Master formulary catalog and therapeutic classes. |
| `facility_medicines` | Yes | Yes | **SUCCESS** | Remote required | Per-facility stock levels, reorder thresholds, availability. |
| `medicine_stock_transactions`| Yes | Yes | **SUCCESS** | Remote required | Immutable ledger of stock debits, credits, and adjustments. |
| `dispensing_records` | Yes | Yes | **SUCCESS** | Remote required | Pharmacy fulfillment tracking per prescription item. |
| `followups` | Yes | Yes | **SUCCESS** | Remote required | Scheduled future follow-up dates and instructions. |
| `care_gaps` | Yes | Yes | **SUCCESS** | Remote required | Clinical care deficiencies requiring action. |
| `clinical_documents` | Yes | No | **SUCCESS** | Remote required | Present in live DB; missing in git migrations! |
| `users` | No | No | **SUCCESS** | Remote required | Present in live DB; queried by auth/sync; absent in git SQL! |
| `profiles` | Yes | Yes | **SUCCESS** | Remote required | Staff profile data linked to Supabase Auth UUIDs. |
| `facilities` | Yes | Yes | **SUCCESS** | Remote required | Facility directory, GPS, referral levels, capability flags. |
| `households` | Yes | Yes | **SUCCESS** | Remote optional | Village household groupings for family context. |
| `account_patients` | Yes | Yes | **SUCCESS** | Remote optional | Shared phone family member linkages. |
| `consultation_messages` | No | Yes | **SUCCESS** | Remote optional | Teleconsultation text exchange channel. |
| `reports` | No | Yes | **SUCCESS** | Remote optional | Generated reporting aggregations. |
| `sync_log` | Yes | Yes | **SUCCESS** | Remote optional | Operational audit logs of push/pull transactions. |
| `patient_consents` | Yes | No | **SUCCESS** | Remote optional | Consent records; live DB table exists via manual setup. |
| `diagnostic_tests` | Yes | No | PGRST205 | Remote optional | Diagnostic master catalog; currently local-only. |
| `facility_diagnostics` | Yes | No | PGRST205 | Remote optional | Facility-specific test availability; local-only. |
| `diagnostic_orders` | Yes | No | PGRST205 | Remote required | Lab orders; missing on cloud; blocked in cloud sync. |
| `appointments` | Yes | No | PGRST205 | Remote required | OPD appointments; missing in live Supabase schema. |
| `care_obligations` | Yes | No | PGRST205 | **Intentionally local** | Derived dynamically from clinical evidence on device. |
| `consultation_drafts` | Yes | No | N/A | **Intentionally local** | Ephemeral doctor consultation notes before final sign-off. |
| `audit_events` | Yes | Yes | **SUCCESS** | **Intentionally local** | Device-level audit events; synced only on compliance audits. |
| `notifications_reminders` | Yes | Yes | **SUCCESS** | **Intentionally local** | Local OS notification alarms and patient reminder state. |
| `sync_queue` | Yes | No | N/A | **Intentionally local** | Device outbox queue; strictly private to local device. |
| `sync_metadata` | Yes | No | N/A | **Intentionally local** | Local watermarks and cursor timestamps. |
| `sync_reconciliation_audit` | Yes | No | N/A | **Intentionally local** | Quarantine repair audit ledger. |
| `_migrations` | Yes | No | N/A | **Intentionally local** | Local SQLite migration tracker. |

### 3.2 The `users` vs. `profiles` Schema-Contract Risk
- **Confirmed Codebase Reality:** `src/services/authService.ts` lines 319 & 515, `syncEngine.ts` line 1386, and `profileRepository.ts` line 273 execute queries against `supabase.from('users')`.
- **Git Migration Reality:** `supabase/schema.sql` and `supabase/migrations/20260828000001_production_schema.sql` define `CREATE TABLE public.profiles (...)` and **do not contain** `CREATE TABLE public.users`.
- **Live Supabase Probe Finding:** Live query against `https://nvmmggmyzivmdyiylfip.supabase.co` via PostgREST returned **HTTP 200 SUCCESS** for both `users` and `profiles`.
- **Forensic Diagnosis:** The live Supabase database was manually configured (via `RUN_IN_SUPABASE_SQL_EDITOR.sql` or PostgreSQL view creation) to support `users`. However, the repository migration scripts in git are out of sync. If a developer deploys a fresh Supabase instance using `supabase/schema.sql`, the application will crash on login with `PGRST205 (table users not found)`.

### 3.3 Column-Level Parity & Quarantining
- **Referrals Contract:** In earlier phases, local SQLite referrals included `encounter_id` and `urgency`, which did not exist on Supabase `public.referrals`. This caused PostgREST schema cache rejection (`PGRST204`).
- **Status in Code:** **ALREADY FIXED.** `src/features/sync/syncEngine.ts` defines `REFERRAL_REMOTE_COLUMNS` (exactly 13 canonical columns) and includes `repairQuarantinedReferrals()`, which scrubs non-schema columns prior to serialization.

---

## 4. AUTHENTICATION & IDENTITY FORENSIC AUDIT

### 4.1 Staff Authentication Architecture
- **Roles:** `asha`, `doctor`, `chemist`, `admin`.
- **Flow:**
  1. Staff submits identifier (e.g. `DOC-MH-PUN-001`, `ASHA-9820011223`, email, or phone) + password.
  2. The system checks `staffDirectory.ts` or local SQLite `profiles` to resolve the canonical email.
  3. **Online Mode (`isOnline === true`):** The system calls `supabase.auth.signInWithPassword({ email, password })`. Supabase Auth is the **sole authoritative gateway**. If authentication fails online, the user is rejected immediately with an error. No synthetic session is manufactured.
  4. **Offline Mode (`isOnline === false`):** The system falls back to cached local SQLite profiles matching the credential, or the verified canonical directory entry if previously enrolled on that device. It generates an offline continuity token (`offline_token_<profile_id>`).
  5. **Forensic Distinction:**
     - *Offline cached session:* Legitimate architectural mechanism ensuring an ASHA or Doctor in a zero-connectivity tribal village can open the app and record patient care.
     - *Online authentication bypass:* **Does NOT exist.** When online, invalid passwords cannot bypass Supabase Auth.

### 4.2 Patient ID & PIN Architecture
- **Dual Identifier:** Patient can authenticate using either:
  - Unique Patient ID: `JA-RG-XXXXXX` (normalized via `normalizePatientIdentifier`).
  - Registered Indian Mobile Number: `+91XXXXXXXXXX`.
- **Security Implementation (`src/core/pinCrypto.ts`):**
  - Salt generation: 16-byte random salt (`generateSalt()`).
  - Hash stretching: 1,000 rounds of salted SHA-256 (`hashPin(pin, salt)`).
  - Storage: Plaintext PIN is **never** stored in SQLite or Supabase. Only `pin_hash` and `pin_salt` are stored.
  - Rate Limiting / Lockout: After 5 consecutive failed PIN attempts, `isAccountLocked()` enforces a **15-minute temporary lockout**.
  - Cross-Device Rehydration: When a patient logs in on a new device, `patientRepository.fetchRemoteByIdentifier()` retrieves the authoritative `pin_hash` and `pin_salt` from Supabase over HTTPS to verify credentials locally.

### 4.3 Identity Invariants & Generator Audit
- **Staff Identifiers:** Generated via `src/core/staffIdGenerator.ts` using strict deterministic patterns (`DOC-<STATE>-<DIST>-<NUM>`, `ASHA-<PHONE>`, `CHM-<DIST>-<NUM>`). Immutable once assigned.
- **Patient Identifiers:** Generated via `src/core/patientIdGenerator.ts` using format `JA-<DISTRICT>-<6DIGITS>`. Persisted in `patients.id` as canonical UUID and `patients.demographics.patient_identifier`.
- **Discrepancies / Risks:** No hardcoded runtime random ID regeneration was detected during login or hydration. All repositories preserve existing primary keys.

---

## 5. SYNC ENGINE FORENSIC AUDIT

### 5.1 Outbound Push Architecture
- **Queue Table:** Local SQLite `sync_queue`.
- **Topological Sorting:** `ENTITY_PRIORITY_WEIGHTS` orders push operations:
  `medicines` (10) → `patients` (10) → `facility_medicines` (15) → `encounters` (20) → `appointments` (22) → `patient_consents` (25) → `vitals` / `symptoms` / `risk_assessments` (30) → `referrals` / `prescriptions` (40) → `dispensing_records` (42) → `medicine_stock_transactions` (44) → `clinical_documents` (45).
- **Foreign Key Guarding:** `pushSingleItem()` enforces parent entity presence before syncing child items (e.g. `ensureParentPatientSynced` and `ensureParentEncounterSynced`).
- **Idempotency:** Mutations include `idempotency_key`. Dispensing mutations check `existingTx` in Supabase prior to pushing to prevent double-deduction.

### 5.2 Inbound Pull & Watermarks
- **Mechanism:** `pullInboundChanges()` iterates across remote tables using a persistent high-watermark timestamp stored in SQLite `sync_metadata`.
- **Cursor Fields:**
  - `updated_at`: used for `patients`, `medicines`, `facility_medicines`, `encounters`, `referrals`, `dispensing_records`.
  - `recorded_at`: used for `vitals`, `symptoms`.
  - `created_at`: used for `prescriptions`, `risk_assessments`, `medicine_stock_transactions`.
  - `detected_at`: used for `care_gaps`.
- **Version Deduplication:** Before applying remote updates, the engine compares `localRow.version` with `remoteRow.version`. If equal, the write is skipped.
- **Empty Database Bootstrap:** On first boot on a clean device, the watermark is `undefined`, triggering a full pull of the latest 500 records per table without invalid cursor syntax.

### 5.3 Canonical Sync State
- **Single Source of Truth:** `syncQueueRepository.getCanonicalSyncState(userId)` computes counts in a single atomic SQLite query:
  - `pendingUploadCount`: items with `status = 'pending' AND attempts = 0`.
  - `retryWaitingCount`: items with `status = 'pending' AND attempts > 0`.
  - `failedCount`: items with `status IN ('failed', 'permanent_error', 'retry_exhausted')`.
  - `conflictCount`: items with `status = 'conflict'`.
- **UI Parity:** Both `SyncStatusBar.tsx` and the modal dialogue read directly from `useSessionStore` populated by this canonical query, resolving previous Phase 10.2 count contradictions.

---

## 6. CLINICAL WORKFLOW AUDIT

### 6.1 Patient Visit Loop & Handoffs

```
[Walk-in / Appt] ──> [Identity Verification] ──> [Vitals & Symptoms Intake]
                                                           │
                                                           v
[Doctor Consultation] <── [Triage Tier Assigned] <── [Risk Assessment Engine]
        │
        ├──> [Clinical Diagnosis]
        ├──> [Prescription Generation] ──> [Pharmacy Dispensing / Stock Ledger]
        ├──> [Diagnostic Lab Orders]
        └──> [Referral Escalation] ─────> [Destination Facility Handoff]
```

1. **Intake & Triage:**
   - ASHA enters vitals (BP, HR, SpO2, Temp, Glucose) and clinical symptoms.
   - `src/features/triage/riskEngine.ts` assigns risk tiers: `emergency` (red), `high` (orange), `moderate` (yellow), `low` (green) based on physiological thresholds and emergency flags (e.g. chest pain, severe dyspnea).
2. **Doctor Consultation Workspace (`DoctorConsultationWorkspaceScreen.tsx`):**
   - Doctor views patient history, previous vitals, active medications, and triage findings.
   - Generates diagnoses, clinical notes, prescriptions, and lab orders.
   - Clinical documents (e.g. signed paper prescriptions) can be captured via camera (`documentCaptureService.ts`) and linked to the encounter.
3. **Pharmacy & Dispensing (`ChemistDispensingScreen.tsx`):**
   - Pharmacist searches by Patient ID, views prescribed medicines, checks local facility stock, and performs dispensing.
   - Dispensing atomically debits `facility_medicines.quantity_on_hand` and inserts an immutable row into `medicine_stock_transactions`.
4. **Referral Lifecycle:**
   - ASHA creates referral → Status: `CREATED`.
   - Routing: Originating ASHA remains `created_by`. If routed to another facility by a doctor, `routing_actor_id` records the action without overwriting ASHA attribution.
   - Doctor Intake: Doctor can directly transition `CREATED` → `PATIENT_REACHED` upon patient arrival, bypassing acceptance delays.

---

## 7. CARE OBLIGATION & NEXT STEP ENGINE

### 7.1 Deterministic Clinical Orchestration
- **Core Principle:** In Phase 10.0, the platform replaced fragmented UI-specific rules with a central **Care Obligation Engine** (`src/storage/repositories/careObligationRepository.ts` and `src/features/nextStep/services/nextStepEngine.ts`).
- **Clinical Hierarchy:**
  1. *Emergency Clinical Obligation:* Active triage emergency or emergency referral.
  2. *Urgent Clinical Obligation:* Unreviewed abnormal diagnostic finding.
  3. *High-Risk Unresolved Obligation:* Stalled high-risk referral or discontinued critical medicine.
  4. *Time-Critical Appointment / Diagnostic:* Scheduled for today.
  5. *Overdue Clinical Follow-Up:* Overdue ANC milestone or missed hypertensive BP check.
  6. *Scheduled Upcoming Care:* Routine child immunization.
  7. *Up to Date:* No pending actions.
- **Clinical Safety Invariant:** **Clinical Urgency != Operational Delay.** A routine check that is 5 days overdue increases operational priority, but is never artificially escalated to a clinical "Emergency".

---

## 8. BED & CAPACITY FEATURE READINESS AUDIT

### 8.1 Current Capability Assessment
- **Static Schema:** SQLite `facilities` table contains static capacity fields:
  - `bedCapacity INTEGER`
  - `emergencyAvailable BOOLEAN`
  - `specialistServices TEXT` (JSON array of strings)
  - `maternalServices BOOLEAN`, `childServices BOOLEAN`
- **Dynamic Capacity State:** **NOT IMPLEMENTED.** There is no real-time bed occupancy table, census feed, or telemetry from secondary/tertiary hospitals.

### 8.2 Architectural Evaluation of the Recommended Closed-Loop Model
Rather than a naive `beds_available` counter (which is notoriously stale in rural health systems), the system requires a capability-matching closed loop:

```
[Care Need] ──> [Facility Capability Match] ──> [Capacity & Freshness Confidence]
                                                           │
                                                           v
[Care Completion] <── [Facility In-Person Acceptance] <── [Targeted Referral Dispatch]
```

1. **Step 1: Clinical Care Need:** Triage / doctor consultation specifies care requirement (e.g. `NICU`, `Emergency Laparotomy`, `ICU with Ventilator`, `Blood Transfusion`).
2. **Step 2: Facility Capability Matching:** Query facility database for facilities possessing verified capability tags, equipment, and specialists.
3. **Step 3: Capacity Freshness & Confidence Metric:** Evaluate when facility bed/service status was last attested (`last_verified_at`). If verification age > 12 hours, confidence degrades to `UNVERIFIED`.
4. **Step 4: Reservation / Referral Handshake:** Referral sent with required capability specification.
5. **Step 5: Facility Acceptance:** Destination medical officer accepts with committed bed/service slot.
6. **Step 6: Completion:** Confirmed admission closes the loop.

*Readiness Verdict:* The database has the facility attributes to support Step 1 and Step 2. Steps 3 through 6 require new tables and referral state expansions (see Priority 4 roadmap).

---

## 9. LOCALIZATION & ACCESSIBILITY AUDIT

- **Supported Languages:** English (`en`), Hindi (`hi`), Marathi (`mr`).
- **Translation Completeness:**
  - `src/localization/translations/en.ts`, `hi.ts`, `mr.ts` provide complete clinical dictionary strings.
  - Clinical terminology translations cover medical roles, triage tiers, referral states, and error categories.
- **Voice & TTS (`src/services/voiceService.ts`):**
  - Uses `expo-speech` with speech overlapping prevention.
  - Implements language fallback: if Marathi or Hindi TTS voice is unavailable on low-end Android firmware, falls back gracefully without application crashes.

---

## 10. TEST COVERAGE & REAL-DEVICE VERIFICATION GAPS

### 10.1 Automated Test Execution Findings
- `npm test` runs 58 end-to-end integration scenarios against local SQLite mocks and the live Supabase instance:
  - **Cloud Persistence Suite (20 scenarios):** Verified live upsert, version progression, and watermark pull.
  - **Offline Sync Pipeline Suite (21 scenarios):** Verified outbox staging, zero remote leaks when offline, reconnect flush, idempotency, topological ordering, and error handling.
  - **ASHA Adversarial Workflow Suite (17 scenarios):** Verified geographic hierarchy constraints, PIN crypto, duplicate detection, triage escalation safeguards, care gap computation, and reverse-chronological timeline reconstruction.

### 10.2 Physical-Device & Field Verification Gaps
Despite passing unit/integration suites in Node.js, the following physical-device realities remain unverified:
1. **Low-Memory Android OS Kills:** Background sync during low RAM pressure on entry-level Android devices (e.g., 2GB RAM devices).
2. **Camera Hardware Differences:** Document capture resolution and aspect ratio handling across varying Android camera drivers.
3. **Intermittent 2G Connectivity:** Socket timeouts and half-open TCP connections during long file uploads over patchy EDGE/2G networks.
4. **Multi-Physical-Device Concurrency:** Two physical handsets editing the same patient record concurrently while offline and synchronizing simultaneously.

---

## 11. FEATURE CLASSIFICATION INVENTORY

Every major platform capability is classified into exactly one category:

| Module / Feature | Status Classification | Forensic Evidence / Justification |
| :--- | :--- | :--- |
| **Staff Auth (Supabase GoTrue)** | **VERIFIED WORKING** | Passes live Supabase Auth tests; strict credential checks. |
| **Staff Offline Continuity** | **VERIFIED WORKING** | Falls back to cached local profile; assigns offline token. |
| **Patient PIN Security** | **VERIFIED WORKING** | 1000-round salted SHA-256; lockout after 5 fails; zero plaintext. |
| **Local SQLite WAL Storage** | **VERIFIED WORKING** | 34 tables initialized; foreign keys active; ACID transactions. |
| **Outbound Sync Queue** | **VERIFIED WORKING** | Topological sorting; retry backoff; idempotency guards. |
| **Inbound Watermark Pull** | **VERIFIED WORKING** | Timestamp cursors; version deduplication; clean initial boot. |
| **Canonical Sync State** | **VERIFIED WORKING** | `getCanonicalSyncState()` synchronizes Header, Modal, and DB. |
| **Triage & Risk Engine** | **VERIFIED WORKING** | Vitals and red flags evaluate deterministic 4-tier risk. |
| **Referral State Machine** | **VERIFIED WORKING** | 6 canonical states; routing actor preserved; direct intake works. |
| **Care Obligation Engine** | **VERIFIED WORKING** | Resolves single primary NextStep; separates urgency from aging. |
| **Pharmacy Dispensing** | **VERIFIED WORKING** | Atomic offline stock deduction; stock ledger; idempotency key. |
| **Multilingual Translations** | **VERIFIED WORKING** | Complete en/hi/mr dictionary dictionaries; error mapping. |
| **TTS Voice Service** | **IMPLEMENTED BUT PARTIAL**| Wraps `expo-speech`; needs physical testing on Hindi/Marathi engines.|
| **Clinical Document Upload** | **IMPLEMENTED BUT PARTIAL**| Local SQLite & live Supabase table exist; Supabase Storage bucket policy requires audit.|
| **Diagnostic Closed Loop** | **IMPLEMENTED BUT PARTIAL**| SQLite tables exist; cloud table `diagnostic_orders` missing on Supabase.|
| **OPD Appointments** | **IMPLEMENTED BUT PARTIAL**| Local SQLite table active; missing on Supabase backend.|
| **Capacity-Aware Referral** | **NOT YET IMPLEMENTED** | Static capacity exists; dynamic capability handshake not built.|
| **ABDM / ABHA Integration** | **MOCK / SIMULATED** | Local ABHA number validation; sandbox API integration not connected.|
| **FHIR R4 Serializer** | **MOCK / SIMULATED** | Local JSON serializers exist; no external FHIR repository sync.|

---

## 12. CRITICAL BUGS & RISKS SUMMARY

1. **[P0 Risk - Schema Drift] Git SQL vs. Live Supabase Drift:**
   - `public.users` and `public.clinical_documents` exist in live Supabase, but are absent in `supabase/schema.sql` and `supabase/migrations/`.
   - *Risk:* Deploying to any new Supabase environment will fail unless migrations are updated to match live state.
2. **[P1 Risk - Missing Cloud Tables] `diagnostic_orders` & `appointments`:**
   - Both tables exist in SQLite and in `syncEngine.ts` push configuration, but live Supabase probing returned `PGRST205 (table not found)`.
   - *Risk:* Any diagnostic order or appointment mutation staged on a device will encounter permanent sync rejection.
3. **[P1 Risk - Storage Bucket Permissions] Document Blob Sync:**
   - Document metadata syncs via database, but binary image transfer relies on Supabase Storage bucket `clinical-documents`. The storage bucket RLS policies must be explicitly verified.

---

## 13. PRIORITIZED IMPLEMENTATION ROADMAP

### Priority 0: Security, Identity & Data Integrity (Immediate Prerequisite)
*Rationale: Without perfect schema parity and identity safety, cross-device data corruption will occur.*
1. **Synchronize Git SQL Migrations with Live Supabase:**
   - Create a formal migration `20260903000004_sync_live_schema_parity.sql` containing `public.users` view/table definition and `clinical_documents`.
   - Update `supabase/schema.sql` so a clean deployment matches the live environment exactly.
2. **Audit Supabase Storage RLS:**
   - Verify that the `clinical-documents` bucket has authenticated upload and patient/doctor read policies.

### Priority 1: Critical Architecture, Schema & Sync
*Rationale: Clinical diagnostic loops and OPD queues cannot sync across devices without remote tables.*
1. **Provision Remote Tables for Diagnostics & Appointments:**
   - Deploy `diagnostic_orders`, `diagnostic_tests`, and `appointments` to Supabase with appropriate RLS policies.
   - Verify bidirectional sync with real-device multi-tenant isolation.
2. **Validate Watermark Timestamps Across All Inbound Entities:**
   - Ensure every synced table has `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` and an automatic PostgreSQL trigger updating it on row mutation.

### Priority 2: Clinical Workflow Correctness
*Rationale: Ensure smooth handoffs between ASHA, Doctor, and Chemist without data bottlenecks.*
1. **Diagnostic Closed Loop Completion:**
   - Wire Doctor test ordering → Destination Facility lab review → Result notification → Doctor clinical action.
2. **Pharmacy Low-Stock Alerts in Doctor Workspace:**
   - When doctor selects medication, show real-time facility stock badge (In Stock / Low Stock / Out of Stock).

### Priority 3: Production UX & Reliability
*Rationale: Optimize for rural field workers on low-spec devices.*
1. **Offline Image Compression:**
   - Ensure `documentCaptureService.ts` compresses captured prescription photos to < 300KB before storing locally to save device storage.
2. **Background Sync Worker:**
   - Configure Expo background fetch to attempt sync flushes when device regains Wi-Fi/cellular data while app is backgrounded.

### Priority 4: Capacity-Aware Referral Architecture
*Rationale: Replace static bed counts with true capability matching.*
1. **Implement Closed-Loop Handshake:**
   - Add `care_need_tags` to referrals.
   - Implement `FacilityCapabilityMatcher` to rank facilities by capability, travel distance, and attestation freshness.
   - Add referral states: `CAPACITY_RESERVED`, `ADMISSION_CONFIRMED`.

### Priority 5: Enhancements & Interoperability
*Rationale: Non-blocking value-add features for national integration.*
1. **ABDM Sandbox Integration:** Connect M1/M2/M3 milestones using real National Health Authority (NHA) gateway test credentials.
2. **FHIR R4 Bundle Export:** Enable one-click export of longitudinal health records formatted as FHIR DocumentBundles.

---

## 14. EXPLICIT "DO NOT BUILD YET" LIST

To prevent wasted effort, the following features **MUST NOT BE BUILT** until Priorities 0 through 2 are signed off:
1. **DO NOT build naive `beds_available` real-time counters:** Without hospital integration, counters become stale within hours and mislead rural health workers.
2. **DO NOT build custom AI diagnostics / LLM medical advice:** Clinical safety and regulatory compliance require strict doctor sign-off.
3. **DO NOT build WebRTC live video streaming teleconsultation:** Rural 2G/3G networks cannot maintain stable video; asynchronous clinical snapshots + audio notes are far more resilient.
4. **DO NOT build peer-to-peer device mesh networking:** Synchronizing over Wi-Fi Direct or Bluetooth without cloud authority creates unresolvable multi-master merge conflicts.
5. **DO NOT rewrite the Next Step Engine or Care Obligation repository:** The current deterministic hierarchy is working and mathematically sound.

---

## 15. FINAL ACCEPTANCE CRITERIA FOR SIH-READY DECLARATION

Jan-Aarogya can be certified **SIH-Ready** when the following physical acceptance test passes:
- [ ] **Test Step 1:** Device A (ASHA) registers a new patient offline, records vitals, triggers High-Risk Triage, and creates an emergency referral.
- [ ] **Test Step 2:** Device A connects to internet; outbox flushes to 0 pending items.
- [ ] **Test Step 3:** Device B (Doctor at referral hospital) logs in on a fresh handset; inbound sync hydrates patient record and referral within 5 seconds.
- [ ] **Test Step 4:** Doctor intakes patient, reviews clinical history, and issues an e-prescription.
- [ ] **Test Step 5:** Device C (Chemist) opens dispensary workspace, sees pending prescription, dispenses medicine; facility stock debits atomically.
- [ ] **Test Step 6:** Device D (Patient) logs in with Patient ID + PIN; sees their primary NextStep ("Medication Dispensed - Follow Up on [Date]").
- [ ] **Test Step 7:** All devices display matching sync status ("✓ All data synced") with zero UI count discrepancies.
