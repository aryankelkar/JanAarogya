# JAN-AAROGYA: SYSTEM ARCHITECTURE SPECIFICATION
**Version:** 1.0.0-Production  
**Codebase:** `c:\SIH\JanAarogya`  
**Target Environments:** Low-end Android (2GB RAM, Android 10+), Offline Rural Field Stations, PHC/SDH Doctor Desktops/Tablets, Chemist Dispensaries.

---

## 1. OUTBOUND MUTATION ARCHITECTURE (OFFLINE-FIRST)

The primary invariant of Jan-Aarogya is that **all clinical writes execute synchronously and authoritatively against the local SQLite database first**. The network is never in the critical path of a healthcare worker recording patient care.

```
+----------------------------------------------------------------------------------------------------+
|                                           USER INTERFACE                                           |
|  [ASHA Worker]          [Medical Officer]          [Pharmacist / Chemist]        [Rural Patient]   |
|  - RegistrationScreen   - ConsultationWorkspace    - ChemistDispensingScreen     - PatientHome     |
|  - TriageScreen         - ReferralQueueScreen      - ChemistInventoryScreen      - CareTimeline    |
|  - ReferralCreateScreen - DiagnosticOrderModal     - StockAdjustmentScreen       - MedicineStatus  |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                      HOOKS & UI STATE MANAGERS                                     |
|  useAuth · useSync · usePatient · useConsultation · useMedicine · useSessionStore (Zustand)       |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                      DOMAIN SERVICES & ENGINES                                     |
|  - authService.ts              - referralStateMachine.ts        - nextStepEngine.ts                |
|  - patientAuthService.ts       - consultationService.ts         - riskEngine.ts                    |
|  - documentCaptureService.ts   - voiceService.ts                - languageService.ts               |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                    CLINICAL REPOSITORIES (DATA ACCESS)                             |
|  patientRepository · encounterRepository · prescriptionRepository · dispensingRepository         |
|  referralRepository · medicineRepository · diagnosticRepository · appointmentRepository           |
+----------------------------------------------------------------------------------------------------+
                                                  │
                  ┌───────────────────────────────┴───────────────────────────────┐
                  │ (ACID Transactional Commit)                                   │ (Outbox Enqueue)
                  ▼                                                               ▼
+---------------------------------------------------+       +----------------------------------------+
|               LOCAL SQLITE DATABASE               |       |           sync_queue (OUTBOX)          |
|  - Authoritative Offline Clinical Replica         |       |  - Topological Weights                 |
|  - SQLite WAL Mode (expo-sqlite v16.0)            |       |  - Attempts Counter & Backoff Epoch    |
|  - Foreign Key Constraints Enabled                |       |  - Structured Error Tracking           |
|  - 34 Structured Tables                           |       |  - Idempotency Keys                    |
+---------------------------------------------------+       +----------------------------------------+
                                                                                 │
                                                                                 ▼
                                                            +----------------------------------------+
                                                            |           SYNC ENGINE (PUSH)           |
                                                            |  - Topological Dependency Ordering     |
                                                            |  - Parent Resolution (Patient/Encounter)|
                                                            |  - Explicit Column Allowlist Filtering |
                                                            |  - Jittered Exponential Backoff        |
                                                            |  - Schema Mismatch Quarantine          |
                                                            +----------------------------------------+
                                                                                 │
                                                                                 ▼ (HTTPS / PostgREST)
+----------------------------------------------------------------------------------------------------+
|                                   CLOUD BACKEND (SUPABASE POSTGRESQL)                              |
|  - Supabase Auth (GoTrue): Staff Credentials & JWT Issuance                                        |
|  - PostgreSQL Database: Authoritative Shared Inter-Facility State                                  |
|  - Row Level Security (RLS): Strict Multi-Role Authorization Enforcement                           |
|  - Private Supabase Storage: Encrypted Clinical Document Blobs & Camera Scans                      |
+----------------------------------------------------------------------------------------------------+
```

---

## 2. INBOUND HYDRATION ARCHITECTURE (REVERSE FLOW)

Cross-device convergence is driven by the inbound hydration pipeline. When a doctor, chemist, or patient opens the application or when connectivity returns, changes made on other authorized devices are pulled and committed locally.

```
+----------------------------------------------------------------------------------------------------+
|                                   CLOUD BACKEND (SUPABASE POSTGRESQL)                              |
|  - Updated clinical entities (Patients, Encounters, Referrals, Prescriptions, Dispensing, etc.)    |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼ (Filtered by Persistent Timestamp Watermark)
+----------------------------------------------------------------------------------------------------+
|                                          SYNC ENGINE (PULL)                                        |
|  - Retrieves modified rows: table.gt(cursor_column, last_watermark)                                |
|  - Version Deduplication: Skips write if localRow.version == remoteRow.version                     |
|  - Schema Validation: Sanitizes inbound fields against domain models                               |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                    CLINICAL REPOSITORIES (INBOUND)                                 |
|  - patientRepository.applyRemoteUpdate()                                                           |
|  - referralRepository.applyRemoteUpdate()                                                          |
|  - prescriptionRepository.applyRemoteUpdate()                                                      |
|  - dispensingRepository.applyRemoteUpdate()                                                        |
|  - diagnosticRepository.applyRemoteUpdate()                                                        |
|  - appointmentRepository.applyRemoteUpdate()                                                       |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼ (Atomic SQLite Commit)
+----------------------------------------------------------------------------------------------------+
|                                        LOCAL SQLITE DATABASE                                       |
|  - Local tables updated in WAL mode                                                                |
|  - sync_metadata updated with new watermark timestamp: setWatermark(table, cycleStartTime)         |
+----------------------------------------------------------------------------------------------------+
                                                  │
                                                  ▼
+----------------------------------------------------------------------------------------------------+
|                                     ZUSTAND SESSION STORE & REACTIVE UI                            |
|  - useSessionStore updates pending counts via syncQueueRepository.getCanonicalSyncState()          |
|  - Care Obligation Engine recomputes primary NextStep                                              |
|  - Screens reactively re-render updated clinical state without manual page refresh                |
+----------------------------------------------------------------------------------------------------+
```

---

## 3. SEPARATION OF CONCERNS & DATA GOVERNANCE

1. **Intentionally Device-Local Entities:**
   - `sync_queue`: Device outbox; private to each physical hardware unit.
   - `sync_metadata`: Device watermark cursors and configuration.
   - `care_obligations`: Deterministic derived obligations generated from primary evidence; never synced over the wire.
   - `consultation_drafts`: Ephemeral, unsigned doctor notes before final encounter sign-off.
   - `notifications_reminders`: Local Android OS alarm triggers and patient notification timers.
   - `audit_events`: Local security and workflow audit ledger; synchronized only on administrative compliance triggers.

2. **Cross-Device Synchronized Entities:**
   - `patients`, `encounters`, `vitals`, `symptoms`, `risk_assessments`, `prescriptions`, `referrals`, `referral_status_history`, `medicines`, `facility_medicines`, `medicine_stock_transactions`, `dispensing_records`, `clinical_documents`, `diagnostic_tests`, `facility_diagnostics`, `diagnostic_orders`, `appointments`, `followups`, `care_gaps`, `profiles`.

3. **Clinical Governance Invariants:**
   - **Originating Attribution:** A referral's `created_by` field is immutable and strictly records the originating ASHA worker. A doctor routing the referral records their action in `routing_actor_id` without overwriting the ASHA.
   - **Stock Immutability:** Medicine inventory debits append an immutable row to `medicine_stock_transactions`. Direct unlogged updates to `facility_medicines.quantity_on_hand` are strictly prohibited.
   - **Patient PIN Privacy:** Plaintext PIN is never stored or transmitted. Verification uses 1,000-round salted SHA-256 stretching.
