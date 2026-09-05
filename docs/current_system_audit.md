# Jan-Aarogya — Current System Forensic Audit

**Audit Date**: September 5, 2026  
**Auditor**: Lead Architect, QA, Clinical Workflow & Security Engineering Team  
**Scope**: Full codebase forensic analysis (`src/`, `supabase/`, `scripts/`, dependencies, configuration)  
**Status**: **AUDIT COMPLETE — GROUND TRUTH ESTABLISHED**

---

## 1. Executive Summary

Jan-Aarogya is a React Native (Expo SDK 54) application built on an offline-first architecture utilizing on-device SQLite with Write-Ahead Logging (WAL) and background bidirectional synchronization with a PostgreSQL backend managed by Supabase.

Our forensic investigation establishes that **the foundation is solid and production-oriented**, with advanced capabilities including:
- 1,000-round salted PBKDF2/SHA-256 PIN cryptography for patients
- Atomic database transactions with rollback protection (`withTransaction`)
- Authoritative PostgreSQL row-locked dispensing RPCs (`FOR UPDATE`)
- 42 normalized SQLite domain tables with versioned migrations (v1–v18)
- Deterministic clinical risk evaluation engine (`riskEngine.ts`) with protocol-based red flag detection
- Trilingual localization (English, Hindi, Marathi) with regional TTS abbreviation expansion

However, the forensic audit identified **critical architectural discontinuities** that break closed-loop care:
1. **Care Continuity Discontinuity**: The system makes `referral` the primary clinical connector. A patient who does not have a referral cannot participate in structured doctor consultation.
2. **Missing Canonical Primitives**: `care_episodes` and `asha_tasks` do not exist in either SQLite or Supabase schemas.
3. **Orphaned Diagnostic UI**: Diagnostic coordination models and catalog exist in `diagnosticRepository.ts`, but the screens (`OrderDiagnosticScreen`, `DiagnosticOrderDetailScreen`) are entirely unrouted in navigation.
4. **ASHA Visit Monolith**: Field visits force an all-in-one vitals form rather than a progressive disclosure interview starting with "What are you checking today?".
5. **TypeScript Compiler Defect**: `src/core/sessionStore.ts` fails type checking due to missing `setFacilityId` implementation in the zustand initial state.

---

## 2. Technology Stack Verification

| Layer | Component | Version | Verification Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Mobile Runtime** | React Native | 0.81.5 | Verified | Android / iOS / Web compatibility |
| **App Framework** | Expo | ~54.0.0 | Verified | New Architecture enabled |
| **Language** | TypeScript | ~5.9.2 | Verified with 1 error | `sessionStore.ts` missing `setFacilityId` |
| **Local Storage** | `expo-sqlite` | ~16.0.10 | Verified | WAL mode, synchronous=NORMAL, foreign keys enabled |
| **Keyring Storage** | `expo-secure-store` | ~15.0.8 | Verified | AES hardware keystore |
| **State Management**| Zustand | ^5.0.3 | Verified | Role, session, online status, sync metrics |
| **Cloud Backend** | Supabase | ^2.48.0 | Verified live | PostgreSQL 15, Auth, Storage, Edge Functions |
| **Schema Validation**| Zod | ^3.24.2 | Verified | Input boundaries, vitals plausibility checks |
| **Localization** | `i18next` / `react-i18next` | 24.2.2 / 15.4.0 | Verified | English, Hindi, Marathi |
| **Voice / TTS** | `expo-speech` | ~14.0.8 | Verified | en-IN, hi-IN, mr-IN clinical pronunciation |

---

## 3. Forensic Codebase Findings by Layer

### 3.1 Frontend Architecture & Navigation
- **Navigation Hierarchy**: RootNavigator dynamically routes between `AuthNavigator` and 5 role-specific tab navigators (`PatientNavigator`, `AshaNavigator`, `DoctorNavigator`, `ChemistNavigator`, `AdminNavigator`).
- **Orphaned Screens**:
  - `OrderDiagnosticScreen.tsx` (in `src/features/diagnostics/screens/`) is not referenced in any navigation stack.
  - `DiagnosticOrderDetailScreen.tsx` is not referenced in any navigation stack.
  - Doctor Consultation cannot be launched without a `referralId`. Direct doctor intake without an ASHA referral is impossible.
- **ASHA Visit Form**:
  - `RecordVitalsScreen.tsx` is a monolithic 1,825-line component.
  - Forces simultaneous capture of Blood Pressure, Heart Rate, SpO2, Temperature, and Glucose on a single screen without progressive disclosure.
  - Automatically creates a `care_need` record if risk is high/emergency, immediately steering towards referral.

### 3.2 Storage & Repositories
- **Migrations**: 18 sequential versions in `src/storage/migrations.ts`. Clean column addition helpers prevent crashes on upgrading older SQLite databases.
- **Transactions**: Repositories use `withTransaction` ensuring atomic operations.
- **Data Mutation Patterns**:
  - Most repositories correctly use `INSERT ... ON CONFLICT(id) DO UPDATE SET ...`.
  - No harmful `INSERT OR REPLACE` calls were found on relational clinical parent records.
- **Care Obligations**:
  - Aggregated dynamically in `careObligationRepository.ts`.
  - Partial dispensing produces a single coarse obligation `obl_rx_disp_${rx.id}` instead of per-item deterministic obligations.

### 3.3 Sync Engine (`syncEngine.ts`)
- **Outbound**: Topological dependency ordering (`ENTITY_PRIORITY_WEIGHTS`) pushes patients before encounters, encounters before vitals, vitals before referrals.
- **Inbound**: Persistent high-watermark pull (`sync_metadata`) querying remote `updated_at > watermark`.
- **Conflict Handling**: Conflict quarantine table (`sync_reconciliation_audit`) and state classification (`pending`, `in_flight`, `retryable_error`, `permanent_error`, `conflict`, `dependency_blocked`).
- **Duplication Bug**: `encounterRepository.syncPatientDataFromCloud` was performing ad-hoc parallel remote queries for dispensing and diagnostic records outside the sync engine.

### 3.4 Backend & Supabase
- **Migrations**: 7 SQL migration scripts present in `supabase/migrations/`.
- **Live Verification**: Probed and confirmed live:
  - Tables: `patients`, `encounters`, `vitals`, `symptoms`, `risk_assessments`, `referrals`, `prescriptions`, `followups`, `care_gaps`, `facilities`, `medicines`, `facility_medicines`, `medicine_stock_transactions`, `dispensing_records`, `diagnostic_tests`, `facility_diagnostics`, `diagnostic_orders`, `appointments`, `facility_capabilities`, `facility_capacity`, `facility_capacity_updates`, `care_needs`, `clinical_documents`, `patient_consents`.
  - RPC: `dispense_prescription_medicine` verified with row-level locking (`FOR UPDATE`) preventing negative stock.
  - Missing in Cloud: `care_episodes`, `asha_tasks`.

### 3.5 Authentication & Security
- **Staff Authentication**: Real Supabase Auth (`supabase.auth.signInWithPassword`). Role strictly verified against `public.profiles`.
- **Patient Authentication**: Patient ID / Phone + 6-digit PIN verified via salted SHA-256 (1,000 iterations). Session token generated client-side.
- **Server-Side Authorization**: RLS helper `public.has_patient_access()` enforces patient isolation, ASHA catchment restrictions, doctor referral/prescription scoping, and chemist facility inventory scoping.
