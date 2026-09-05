# Jan-Aarogya — Current Architecture Map

**Audit Date**: September 5, 2026  
**Document**: Architectural Decomposition and Component Boundary Analysis  

---

## 1. Architectural Diagram of the Current Implementation

```text
┌────────────────────────────────────────────────────────────────────────┐
│                          PRESENTATION LAYER                            │
│                                                                        │
│   Patient Tabs           ASHA Tabs            Doctor Tabs              │
│   ├── My Care            ├── Patients         ├── Queue                │
│   ├── Care Journey       ├── Register         ├── Referrals            │
│   ├── Reminders          ├── Care Gaps        ├── Patients             │
│   └── Profile            └── Profile          └── Profile              │
│                                                                        │
│   Chemist Tabs                                Admin Stacks             │
│   ├── Dashboard          ├── Inventory        ├── User Directory       │
│   ├── Dispense           └── Profile          ├── System Health        │
│                                               └── Audit Logs           │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                       APPLICATION & DOMAIN SERVICES                    │
│                                                                        │
│   • authService / patientAuthService / credentialService               │
│   • consultationService (Atomically completes consult with Referral)   │
│   • prescriptionSummaryService (Derived read-only aggregation)         │
│   • riskEngine (Deterministic triage & red flag rules)                 │
│   • nextStepEngine (Primary care obligation prioritization)            │
│   • voiceService (expo-speech + clinical regex pronunciation)          │
│   • facilityImportPipeline (Maharashtra health facility master)        │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                         DATA PERSISTENCE LAYER                         │
│                                                                        │
│   SQLite Database (expo-sqlite, WAL Mode, Foreign Keys ON)             │
│   ├── 42 Normalized Domain Tables                                      │
│   ├── Repositories (withTransaction, optimistic locking)               │
│   └── sync_queue (Outbox) + sync_metadata (Inbound Watermarks)         │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
                     Bidirectional 5s Sync Loop
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│                         SUPABASE CLOUD BACKEND                         │
│                                                                        │
│   • PostgreSQL Database (24 Live Core Tables)                          │
│   • Row-Level Security (RLS) via has_patient_access()                  │
│   • RPC Functions (dispense_prescription_medicine FOR UPDATE)          │
│   • Supabase Auth (Staff accounts: auth.users -> profiles)             │
│   • Edge Functions (reset-pin, create-staff-account)                   │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Subsystems and Responsibility Ownership

### 2.1 Storage Subsystem (`src/storage/`)
- **Engine**: SQLite initialized through `getDatabase()` (`database.native.ts` on Android/iOS, `database.web.ts` using in-memory mock for web).
- **Configuration**: PRAGMA foreign_keys = ON, PRAGMA journal_mode = WAL, PRAGMA synchronous = NORMAL.
- **Repositories**: 30 dedicated repository files in `src/storage/repositories/`.
  - All write operations execute within `withTransaction(async (db) => { ... })`.
  - Staging mutations into `sync_queue` occurs inside the same SQLite transaction as the local table write.

### 2.2 Synchronization Subsystem (`src/features/sync/`)
- **`syncSchedulerService`**: Starts a background timer running every 5 seconds when foregrounded. Pauses when app is backgrounded.
- **`syncEngine`**:
  - **Outbound Push**: Fetches `sync_queue` items ordered by `attempts ASC, created_at ASC`, filtered by topological priority (`ENTITY_PRIORITY_WEIGHTS`).
  - **Inbound Pull**: Queries Supabase for rows with `updated_at > watermark` for allowlisted sync tables, updating SQLite via `applyRemoteUpdate()`.

### 2.3 Clinical Decision Support Subsystem (`src/features/triage/`)
- **`riskEngine.ts`**: Pure deterministic calculation. Takes `{ vitals, symptoms, age }` and computes:
  - SpO2 thresholds (<90% emergency, 90-93% high, 94-95% moderate)
  - Blood Pressure thresholds (≥180/120 or ≤70 emergency, ≥160/100 high, ≥140/90 moderate)
  - Heart Rate thresholds (≥140 or ≤40 emergency, ≥110 high, ≥95 moderate)
  - Red flag symptom detection ('chest pain', 'breathless', 'unconscious', 'convulsion', 'cyanosis')

### 2.4 Prescription & Medicine Subsystem (`src/features/medicine/`, `src/features/chemist/`)
- **`prescriptionRepository`**: Stores doctor prescriptions locally and stages in outbox.
- **`dispensingRepository`**: Manages dispensing records and physical stock deductions.
- **`dispense_prescription_medicine`**: Authoritative Supabase RPC using row-level locking (`FOR UPDATE`) to ensure zero race conditions and prevent stock from dropping below zero.

---

## 3. Structural Deficiencies in Current Architecture

1. **Referral Coupling**: `consultationService` hardcodes `referralId` as a mandatory foreign key and transition step. Clinical care cannot be provided to walk-in or community patients without generating a synthetic referral.
2. **Missing Longitudinal Layer**: Because no `care_episodes` table exists, multiple visits, prescriptions, diagnostics, and follow-ups for the same health incident are loosely connected only by `patient_id`.
3. **No Doctor-to-ASHA Task Dispatch**: While `followupRepository` tracks due dates, there is no structured task model allowing a doctor to request specific field observations (e.g. "Repeat BP in 48h", "Verify adherence to Metformin").
