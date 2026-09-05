# JAN-AAROGYA — FULL-STACK INTEGRATION AUDIT
## System Architecture, Forward Wiring, Reverse Hydration & Integrity Map
### SIH Problem Statement: 26133

---

## 1. Executive Summary & Forensic Boundary Definition

This document establishes the comprehensive full-stack architectural map and empirical integration audit for **Jan-Aarogya** (जन-आरोग्य). It forensically validates the connectivity chain across:
1. **Frontend Presentation**: React Native (0.81.5) + Expo (SDK 54) + TypeScript (5.9.2) + React Navigation (v7).
2. **Local Persistence**: Offline-first SQLite WAL + strict foreign key enforcement + transactionality.
3. **Synchronization Engine**: Topological priority queue + structured error classification + bidirectional change data capture + persistent watermarking.
4. **Backend Infrastructure**: Supabase REST + PostgreSQL 15 + Row Level Security (RLS) + PostgreSQL RPC stored procedures.
5. **Reverse Hydration Loop**: Cloud changes -> inbound watermark query -> local repository transaction -> Zustand / React hook subscriptions -> UI reactive render.

### Architectural Tenet: The Closed-Loop Verification Rule
- **Frontend Action -> Persistence**: Every user interaction (press, submit, save) MUST write immediately to SQLite WAL and enqueue a structured outbox mutation before notifying the user.
- **Persistence -> Cloud**: Mutations are ordered topologically to respect foreign key hierarchies (facilities -> patients -> episodes -> encounters -> vitals/diagnostics/referrals -> dispensing).
- **Security & Authorization**: Client role claims and IDs are untrusted. PostgreSQL derivation functions (`auth.uid()`, `auth_user_role()`, `has_patient_access()`) enforce boundary isolation.
- **Physical Device Boundary**: All desktop, node, web, and simulator automated test suites are distinguished rigorously from on-handset physical hardware QA. Physical Android hardware metrics remain **PENDING PHYSICAL QA**.

---

## 2. Complete End-to-End System Map

```
========================================================================================================
                                     FRONTEND PRESENTATION LAYER
========================================================================================================
[ Citizen / Patient ]        [ ASHA Worker ]          [ MO / Doctor ]       [ Chemist / Pharmacy ]     [ Administrator ]
  PatientHealthHomeScreen     PatientListScreen        DoctorReferralQueue   ChemistDashboardScreen     AdminDashboardScreen
  PatientRemindersScreen      AshaDailyWorklistScreen  ConsultationWorkspace ChemistDispensingScreen    AdminUsersScreen
  ReferralTrackingScreen      RecordVitalsScreen       WritePrescription     ChemistInventoryScreen     AdminInventoryScreen
  FamilyMemberSelector        CreateReferralScreen     Teleconsultation      AppProfileScreen           AuditLogScreen
          |                          |                        |                       |                        |
          +--------------------------+------------------------+-----------------------+------------------------+
                                                              |
                                                    React Navigation v7
                                     (RootNavigator -> Role Stacks & Bottom Tabs)
                                                              |
                                                  Zustand / Reactive Hooks
                                (useSessionStore, useAuth, useResponsive, useTranslation)
                                                              |
========================================================================================================
                                    DOMAIN SERVICE LAYER (Orchestration)
========================================================================================================
  authService            patientAuthService         consultationService       credentialService
  adminService           voiceService (TTS)         documentCaptureService    locationService
                                                              |
========================================================================================================
                                  LOCAL REPOSITORY LAYER (Data Access)
========================================================================================================
  patientRepository           careEpisodeRepository      encounterRepository       referralRepository
  diagnosticRepository        prescriptionRepository     dispensingRepository      medicineRepository
  followupRepository          ashaTaskRepository         appointmentRepository     facilityRepository
  careObligationRepository    clinicalDocRepository      accountPatientRepository  syncQueueRepository
                                     |                                 |
                                     v                                 v
                         +-----------------------+         +-----------------------+
                         |  Local SQLite DB WAL  |         |  sync_queue (Outbox)  |
                         | (32 Relational Tables)|         | (Topological Priority)|
                         +-----------------------+         +-----------------------+
                                                                       |
========================================================================================================
                                      SYNC & TRANSPORT ENGINE
========================================================================================================
                                                   syncEngine.ts
                       [Topological Sorter] -> [Data Serializer] -> [Exponential Backoff]
                                                              |
                                                      Supabase Client
                                                 (HTTPS / REST / RPC / JWT)
                                                              |
========================================================================================================
                                   SERVER & CLOUD BACKEND (PostgreSQL)
========================================================================================================
                                         Supabase PostgreSQL 15
                                  (Schema Version 19 / Migration 00019)
                                                              |
                               +------------------------------+------------------------------+
                               |                                                             |
                               v                                                             v
                     Row Level Security (RLS)                                    PostgreSQL Stored RPCs
            [auth.uid() = profiles.id]                                          dispense_prescription_medicine
            [has_patient_access(patient_id)]                                     reset_patient_pin_rpc
            [doctor facility_id = referrals.to_facility_id]                      adjust_facility_stock
            [asha assigned_catchment = patients.village]                         validate_referral_transition
                               |
                               v
                     Authoritative Cloud Tables
            patients · care_episodes · encounters · vitals · symptoms · risk_assessments
            referrals · prescriptions · dispensing_records · medicine_stock_transactions
            diagnostic_orders · diagnostic_results · asha_tasks · followups · facilities
```

---

## 3. Reverse Hydration Map (Supabase -> Frontend)

```
Supabase PostgreSQL Changes
  │
  ▼
Inbound Sync Worker (Watermark Query: `updated_at > watermark`)
  │
  ▼
syncEngine.pullRemoteChanges()
  │
  ▼
Batch Transaction in SQLite (Foreign key ordered)
  │
  ├── 1. upsertFromRemote(facilities)
  ├── 2. upsertFromRemote(patients)
  ├── 3. upsertFromRemote(care_episodes)
  ├── 4. upsertFromRemote(encounters)
  ├── 5. upsertFromRemote(vitals, symptoms, risk_assessments)
  ├── 6. upsertFromRemote(diagnostic_orders, diagnostic_results)
  ├── 7. upsertFromRemote(referrals)
  ├── 8. upsertFromRemote(prescriptions, dispensing_records)
  ├── 9. upsertFromRemote(followups, asha_tasks, appointments)
  └── 10. Update persistent watermark in `sync_metadata`
  │
  ▼
Local Repository Layer Query Trigger
  │
  ├── `careEpisodeRepository.evaluateCareBlocker(patientId)`
  └── `careObligationRepository.getPatientObligations(patientId)`
  │
  ▼
Zustand / Screen Hook Subscriptions
  │
  ├── Patient: `PatientHealthHomeScreen` re-renders NextStep banner & timeline
  ├── ASHA: `AshaDailyWorklistScreen` updates pending task counts & overdue badges
  ├── Doctor: `DoctorReferralQueueScreen` reflects reached patients & new referrals
  └── Chemist: `ChemistDashboardScreen` updates low stock & pending dispenses
  │
  ▼
UI Reactive Render (100% truthful data state)
```

---

## 4. Entity Forward & Reverse Traceability Matrix

| Entity | UI Action / Screen | Repository Call | SQLite Table | Sync Outbox Weight | Supabase Table | RLS Policy Enforced | Reverse Hydration Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Patient** | `RegisterPatientScreen.tsx` | `patientRepository.create()` | `patients` | 10 | `public.patients` | `asha_insert_patient`, `patient_self_read` | `PatientListScreen`, `PatientHealthHomeScreen` |
| **Care Episode** | Auto on registration / new need | `careEpisodeRepository.create()` | `care_episodes` | 12 | `public.care_episodes` | `has_patient_access` | `CareJourneyScreen`, `ConsultationWorkspaceScreen` |
| **Encounter** | `RecordVitalsScreen.tsx` | `encounterRepository.create()` | `encounters` | 20 | `public.encounters` | `has_patient_access` | `CareJourneyScreen` timeline |
| **Vitals & Symptoms** | `RecordVitalsScreen.tsx` | `encounterRepository.saveVitals()` | `vitals`, `symptoms` | 30 | `public.vitals`, `public.symptoms` | `has_patient_access` | `DoctorReferralDetailScreen`, `PatientHealthHomeScreen` |
| **Triage / Risk** | `RecordVitalsScreen.tsx` | `riskAssessmentRepository.create()` | `risk_assessments` | 30 | `public.risk_assessments` | `has_patient_access` | `DoctorReferralQueueScreen` triage pill |
| **Referral** | `CreateReferralScreen.tsx` | `referralRepository.create()` | `referrals` | 40 | `public.referrals` | `referral_read_policy`, `referral_status_guard` | `DoctorReferralQueueScreen`, `ReferralTrackingScreen` |
| **Prescription** | `WritePrescriptionScreen.tsx` | `prescriptionRepository.create()` | `prescriptions` | 40 | `public.prescriptions` | `has_patient_access` | `ChemistDispensingScreen`, `PatientHealthHomeScreen` |
| **Dispensation** | `ChemistDispensingScreen.tsx` | `dispensingRepository.dispenseItem()` | `dispensing_records` | 42 | `public.dispensing_records` / RPC | Chemist facility-match & `has_patient_access` | `PatientHealthHomeScreen` (dispensed badge) |
| **Stock Ledger** | Dispense or stock intake | `dispensingRepository.recordStockTx()` | `medicine_stock_transactions` | 44 | `public.medicine_stock_transactions` | Chemist facility-match | `ChemistInventoryScreen`, `AdminInventoryScreen` |
| **Diagnostic Order**| `DoctorConsultationWorkspace` | `diagnosticRepository.createOrder()` | `diagnostic_orders` | 35 | `public.diagnostic_orders` | `has_patient_access` | `CareJourneyScreen`, `PatientHealthHomeScreen` |
| **ASHA Task** | Doctor delegation / `ConsultationWorkspace` | `ashaTaskRepository.create()` | `asha_tasks` | 41 | `public.asha_tasks` | `asha_worker_task_access` | `AshaDailyWorklistScreen`, `PatientListScreen` |
| **Follow-up** | Doctor consultation close | `followupRepository.create()` | `followups` | 40 | `public.followups` | `has_patient_access` | `AshaDailyWorklistScreen`, `PatientRemindersScreen` |
| **Appointment** | `AppointmentBookingScreen` | `appointmentRepository.create()` | `appointments` | 22 | `public.appointments` | `has_patient_access` | `DoctorReferralQueueScreen`, `PatientRemindersScreen` |

---

## 5. Security & Isolation Architecture

### 5.1 Staff Authentication & Canonical Identity Chain
- **Identity Invariant**: `auth.users.id = public.users.id = public.profiles.id`.
- **JWT Issuance**: Authoritative Supabase Auth server issues RS256/HS256 tokens containing authenticated `uid`.
- **Role Derivation**: PostgreSQL function `public.auth_user_role()` fetches role directly from `public.profiles WHERE id = auth.uid()`. Client cannot forge roles in headers or bodies.
- **Fail-Closed Online Rule**: When online, failure in `supabase.auth.signInWithPassword()` returns an error immediately. Client never manufactures synthetic sessions.

### 5.2 Citizen Patient Authentication & PIN Security
- **Dual Identifier**: Patient ID (`JA-XX-XXXXXX`) or registered phone number.
- **PIN Stretching**: 1,000-round iterated salted SHA-256 with 16-character random alphanumeric salt (`src/core/pinCrypto.ts`).
- **Lockout Policy**: 5 consecutive failed attempts trigger a 15-minute temporary lockout enforced cryptographically via `lockoutUntil` timestamp.
- **Shared Mobile Disambiguation**: In multi-generational households, querying a shared phone presents family members via `account_patients` mapping, requiring specific PIN entry for each patient.

---

## 6. Offline Durability & Synchronization Invariants

1. **Local-First Atomicity**: No screen relies on network availability to save a record. All mutations write to SQLite WAL synchronously.
2. **Topological Sync Outbox**: Mutations in `sync_queue` are pushed strictly by relational dependency weight:
   $$\text{facilities (5)} \rightarrow \text{patients (10)} \rightarrow \text{care\_episodes (12)} \rightarrow \text{encounters (20)} \rightarrow \text{prescriptions/referrals (40)} \rightarrow \text{dispensing (42)}$$
3. **Idempotent Upserts**: Remote writes use unique idempotency keys or natural primary keys (`ON CONFLICT (id) DO UPDATE`), preventing duplicate records or duplicate stock deductions upon retries.
4. **Watermark Pull Integrity**: Inbound synchronizer tracks high-water mark timestamp per entity in `sync_metadata`. Reconnecting pulls only rows where `updated_at > last_watermark`.
5. **Conflict Resolution**: Client timestamp and version vectors prevent stale overwrites (`updated_at` + `version` progression check).
