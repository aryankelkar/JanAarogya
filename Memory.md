# Jan-Aarogya — Memory & Current Architectural Truth

> **System Status:** Production-Hardened, Offline-First, Real-Time Healthcare Architecture Active.

---

## 1. Project Identity

- **Project:** Jan-Aarogya — offline-first mobile healthcare platform connecting patients, ASHA workers, and doctors in rural/underserved India.
- **Core Mission:** Maintain an unbroken, single longitudinal patient care journey across Sub-Centres, PHCs, Rural Hospitals, and District Hospitals without data fragmentation.
- **Core Invariant:** ONE PATIENT ➔ ONE IMMUTABLE UUID ➔ ONE PERSISTENT PATIENT ID (`JA-RG-XXXXXX`) ➔ ONE AUTHORITATIVE REMOTE RECORD ➔ AUTHORIZED LOCAL COPIES.

---

## 2. Authentication & Identity Architecture (Current Truth)

- **Dual-Identifier Patient Authentication**:
  - **No SMS OTP / Twilio / Firebase / Mock OTP dependencies**.
  - **Option A (Patient ID + PIN)**: Patient enters unique Patient ID (`JA-RG-XXXXXX`) and 6-digit PIN.
  - **Option B (Registered Mobile Number + PIN)**: Patient enters 10-digit Indian mobile number (`+91XXXXXXXXXX`) and 6-digit PIN.
  - **Canonical Phone Normalization (`normalizePhoneNumber`)**: Inputs like `9876543210`, `+91 98765 43210`, `919876543210` resolve to `+919876543210`.
  - **Shared Household Mobile Phone Disambiguation (`FamilyMemberSelectorModal`)**: If entered phone belongs to 1 patient, authenticates directly. If phone belongs to multiple family members, authenticates the household credentials and displays `FamilyMemberSelectorModal` with explicit demographic confirmation before opening the selected record.
  - **Server-Side Authorization**: Frontend profile selection is verified against `account_patients` and RLS.
  - **ASHA-Assisted 3-Step Enrollment Wizard**: ASHA collects verified demographics, duplicate detection executes across local records, unique human-readable Patient ID (`JA-RG-XXXXXX`) is assigned, and the patient enters a secret 6-digit PIN twice on the device.
  - **Salted SHA-256 PIN Hashing**: 1,000 iterative rounds of key-stretching with a random salt (`pin_salt`, `pin_hash`). Zero plaintext PIN storage or logging.
  - **Rate Limiting & Lockout**: 5 consecutive failed login attempts trigger an automatic 15-minute temporary lockout.
  - **ASHA-Assisted PIN Reset**: In-person PIN reset modal where patient sets a new PIN on the device without revealing it to the ASHA worker.
- **Healthcare Staff Authentication (ASHA / Doctor / Admin)**:
  - Email/Password authentication verified directly against Supabase Auth.
  - Role, assigned facility, and catchment are derived strictly from verified database records in `public.profiles`.

---

## 3. Storage & Real-Time Sync Architecture

- **Single Source of Truth**:
  - Authoritative Remote Record: Supabase / PostgreSQL.
  - Offline Local Representation: SQLite (`expo-sqlite`).
  - Strict Flow: `Supabase ➔ SQLite ➔ Repository ➔ State / View Model ➔ UI`.
- **Observable Repositories**:
  - `patientRepository.ts`, `referralRepository.ts`, `encounterRepository.ts` implement reactive event buses (`subscribe`, `subscribeToPatient`).
  - Local mutations and inbound sync updates immediately trigger subscriber callbacks, updating UI screens with 0ms delay without app restart.
- **Data Freshness**:
  - Local-First 0ms read on screen mount (`patientRepository.fetchFresh()`).
  - Background remote version query updates SQLite if newer remote records exist.
- **Sync Engine & Realtime Service**:
  - `syncEngine.ts`: FIFO outbound queue processing with version-aware conflict detection (`CONFLICT_FLAG`).
  - `realtimeService.ts`: RLS-scoped Supabase Realtime channel subscription listening to PostgreSQL table changes (`patients`, `referrals`).

---

## 4. Master Clinical Workflow & Finite State Machine

- **Canonical Longitudinal Path**:
  `Patient Registration ➔ Identity & Profile ➔ Encounter (Vitals + Symptoms) ➔ Rule-Based Triage ➔ Referral Created ➔ Receiving Facility ➔ Referral Accepted ➔ Patient Reached ➔ Doctor Consultation ➔ Write Rx Prescription ➔ Follow-up Scheduled ➔ Care Gap Evaluation ➔ Follow-up Completed ➔ Referral Completed ➔ Care Journey Timeline Updated`.
- **Referral FSM (`referralStateMachine.ts`)**:
  - Strict 7-step forward progression: `Created ➔ Accepted ➔ Patient Reached ➔ Consulted ➔ Treatment ➔ Follow-up ➔ Completed`.
  - Illegal status jumps (e.g. `Created ➔ Completed`) are strictly blocked.
  - Every transition appends an immutable audit row to `referral_status_history`.

---

## 5. Non-Negotiable Core Rules

1. **Zero Mock Data in Production UI**: All screens query actual SQLite repositories. Blank truthful empty states are displayed when no data exists.
2. **Zero Plaintext PIN Storage / Logging**: PINs exist only in memory during entry and are immediately hashed.
3. **Phone Number is Contact Information, Not Identity**: Updating a phone number preserves immutable patient UUID, Patient ID (`JA-RG-XXXXXX`), and complete clinical history.
4. **Row-Level Security (RLS) is Final Authority**: Real-time subscriptions and remote queries are strictly scoped by user role, facility, and catchment.
5. **No Data Loss on Conflict**: Conflicting concurrent edits are quarantined with `CONFLICT_FLAG` and preserved for clinical review without blocking the queue.

---

## 6. Multi-User Role Architecture & Navigation Truth

- **PATIENT**:
  - *Auth*: Patient ID (`JA-RG-XXXXXX`) OR Registered Mobile Number (`+91XXXXXXXXXX`) + 6-digit PIN.
  - *Disambiguation*: `FamilyMemberSelectorModal` for shared household mobile phones with server-side confirmation.
  - *Navigator*: `PatientNavigator` (My Care, Referrals, Reminders, Profile).
  - *Scope*: Own clinical record and authorized linked family members.
- **ASHA WORKER**:
  - *Auth*: Official Staff Email + Password (Supabase Auth).
  - *Resolution*: Server-side `profiles.role = 'asha'`, `facility_id`, `assigned_catchment`.
  - *Navigator*: `AshaNavigator` (Patients, Register, Care Gaps, Profile).
  - *Scope*: Catchment village patients, vitals intake, rule-based triage, referral creation, care gap resolution.
- **DOCTOR**:
  - *Auth*: Official Staff Email + Password (Supabase Auth).
  - *Resolution*: Server-side `profiles.role = 'doctor'`, `facility_id`.
  - *Navigator*: `DoctorNavigator` (Queue, Referrals, Profile).
  - *Scope*: Facility referral queue intake, referral acceptance, teleconsultation, digital prescriptions, follow-up scheduling, referral completion.
- **ADMINISTRATOR**:
  - *Auth*: Official Staff Email + Password (Supabase Auth).
  - *Resolution*: Server-side `profiles.role = 'admin'`.
  - *Navigator*: `AdminNavigator` (AdminOverview).
  - *Scope*: Facility network overview, system performance metrics, staff provisioning. Strictly blocked from unauthorized individual clinical patient records.

---

## 7. Statewide Maharashtra Geographic & Facility Architecture

- **Coverage**: Complete coverage of all **36 districts** across all **6 administrative divisions** (Konkan, Pune, Nashik, Chhatrapati Sambhajinagar, Amravati, Nagpur).
- **Repositories**: `geographicRepository` (divisions, districts, talukas, localities) and `facilityRepository` (Sub-Centres, PHCs, CHCs, Sub-District Hospitals, Civil Hospitals).
- **Data-Driven Workflows**:
  - `RegisterPatientScreen.tsx`: Progressive District ➔ Taluka ➔ Village cascading selection with regional Patient ID prefixing (`JA-PUN-XXXXXX`, `JA-RGD-XXXXXX`, `JA-NGP-XXXXXX`).
  - `CreateReferralScreen.tsx`: Data-driven referral destination discovery based on patient district and facility hierarchy tier.

### Admin Management & User Provisioning Architecture
- **Canonical 4-Role System**: Patient, ASHA Worker, Doctor, Administrator.
- **Staff Identifiers**: `JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`, `JA-ADM-XXXXXX` generated via `src/core/staffIdGenerator.ts`.
- **Privileged Backend**: Supabase Deno Edge Functions `create-staff-account` and `manage-staff-account`. Zero service-role keys on client bundle.
- **Admin Zero Clinical Access**: Administrators manage users, facilities, and catchments, but cannot view individual patient clinical records (`has_patient_access() = FALSE`).
- **50-Scenario Acceptance Suite**: Fully passing in `src/features/validation/adminManagement50Test.ts`.

### Maharashtra Healthcare Facility Reference Network Architecture
- **Statewide Master Dataset**: 100% 36-District representation across all 6 administrative divisions (`MAHARASHTRA_VERIFIED_FACILITY_DATA`).
- **21 Facility Tiers**: Primary (`sub_centre`, `phc`, `hwc`), Secondary (`chc`, `rural_hospital`, `sdh`, `district_hospital`, `civil_hospital`), Tertiary (`government_medical_college`, `super_specialty_hospital`), Specialized (`mental_hospital`, `women_hospital`, `ayush_hospital`).
- **Ownership & Status Modeling**: `government`, `local_body`, `government_aided`, `trust`, `private`; `active`, `temporarily_closed`, `inactive`, `under_construction`.
- **Truthful Availability Invariant**: Zero fake bed numbers or medicine stocks. Live status displays truthful `"Bed availability not currently available"` and `"Medicine availability not currently available"`.
- **25-Point Acceptance Test Suite**: Fully passing in `src/features/validation/facilityNetworkTest.ts` and `scripts/run_facility_tests.mjs`.

---

## 8. Multilingual Localization & Centralized Voice Architecture

- **Single Canonical Dictionary Schema (`src/localization/translations/en.ts`)**:
  - 373 typed keys covering Common, Roles, Auth, Navigation, Patient, Profile, Care Summary, Reminders, Next Step, Care Journey, Vitals, Triage, Referrals, Prescriptions, Diagnostics, Care Gaps, Sync, Admin, Safety & Consent, Accessibility, and Documents.
  - 100% strict key parity in Hindi (`hi.ts`) and Marathi (`mr.ts`).
- **Dynamic Localization Runtime (`languageService.ts` & `useLocalization.ts`)**:
  - Instantaneous in-memory language switching without restarting the application.
  - Persistent storage in SQLite (`app_settings`) and `AsyncStorage`.
  - Subscriber bus notifying active components to trigger real-time re-renders.
- **Centralized Text-to-Speech Voice Service (`voiceService.ts`)**:
  - Native Expo Speech abstraction with strict BCP-47 locale routing (`en` ➔ `en-IN`, `hi` ➔ `hi-IN`, `mr` ➔ `mr-IN`).
  - Active speech cancellation listener attached to `languageService`: when the user changes language, ongoing audio playback halts immediately.
  - Reentrancy locking preventing audio collisions when multiple buttons are tapped in rapid succession.
  - Audio guidance component (`AudioGuidanceButton.tsx`) dynamically translating action labels (`Listen` / `सुनें` / `ऐका`).

---

## 9. Real-Device Privacy & Zero-UUID Invariants

- **Zero-UUID Exposure**:
  - Raw database UUIDs (e.g. `[0-9a-f]{36}`) are strictly forbidden in user-facing UI text, clinical timeline event summaries, and referral audit cards.
  - `encounterRepository.ts` line 666 sanitizes actor attribution into clean human-friendly titles (`Medical Officer`, `ASHA Worker`) or official staff identifiers (`JA-DOC-XXXXXX`).
- **Patient Contact Masking**:
  - Patient contact numbers displayed in self-view are masked (`+91 66*** ***11`) in `CareJourneyScreen.tsx` and `ProfileScreen.tsx` to prevent shoulder-surfing privacy leaks.
- **Strict Domain Enum Separation**:
  - Database schema, SQL migrations, API queries, PostgREST filters, FHIR resources, and audit logs remain strictly canonical ASCII (`Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Treatment`, `Follow-up`, `Completed`).
  - Translation occurs exclusively at the presentation boundary via `t()` and `getClinicalTerm()`.
