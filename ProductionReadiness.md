# Jan-Aarogya: Production Readiness QA Report

**Date:** 2026-08-28  
**Scope:** Final Production Readiness QA & Verification Audit across all architectural, security, data integrity, and user experience pillars.

---

## Executive Summary

| Verification Category | Status | Summary of Evidence |
| :--- | :---: | :--- |
| **1. Architecture & Local Persistence** | **PASS** | SQLite transactions (`withTransaction`), versioned migration runner (`_migrations`), typed relational tables. |
| **2. Authentication & Identity Lifecycle** | **PASS** | Native Supabase Auth (Email for Staff, Phone SMS OTP for Patients). Hardware SecureStore token storage. Mock provider strictly isolated in `__DEV__`. |
| **3. Contextual RLS & ASHA Catchment Isolation** | **PASS** | PostgreSQL `SECURITY DEFINER` helpers enforce village catchment and assigned doctor queues. `admin` blocked from clinical tables (`has_patient_access = FALSE`). |
| **4. 7-Stage Closed-Loop Referral Lifecycle** | **PASS** | Full FSM (`Created` ➔ `Accepted` ➔ `Patient Reached` ➔ `Consulted` ➔ `Treatment` ➔ `Follow-up` ➔ `Completed`) enforced on client and cloud. |
| **5. Bidirectional Sync & Conflict Quarantine** | **PASS** | FIFO push, watermark cursor pull (`limit 50`), non-destructive `CONFLICT_FLAG` isolation. Doctor-to-ASHA inbound sync verified. |
| **6. Offline Resilience & Edge Recoveries** | **PASS** | Zero-latency local reads/writes, retry backoff on 5xx, cold boot session recovery, duplicate mutation idempotency. |
| **7. UI/UX, Multilingual & Accessibility** | **PASS** | English/Hindi/Marathi translations, on-device offline TTS audio guidance, 48dp touch targets, zero emojis. |
| **8. Performance & Hardware Design Intent** | **PASS (Design)** | SQLite WAL mode + bounded batch queries designed for low memory footprint; physical device profiling required before production rollout. |
| **9. Production Deployment Prerequisites** | **BLOCKED (Config)** | Live SMS gateway (Twilio / MSG91) credentials must be provisioned in Supabase dashboard for non-demo production patient auth. |

---

## Detailed Category Evidence & Test Results

### 1. Architecture & Local Persistence
- **Status:** `PASS`
- **Specification:** Architecture.md §2, §6, PRD.md §7.1, §9.System.
- **Evidence:**
  - `src/storage/database.ts`: Configures SQLite with Write-Ahead Logging (`journal_mode = WAL`), `foreign_keys = ON`, and `busy_timeout = 5000`.
  - `src/storage/migrations.ts`: Sequential migrations (v1 base, v2 normalized schema) verified through `testPhase0Migrations()`.
  - `src/storage/repositories/encounterRepository.ts`: Encounters, vitals, and symptoms are created atomically inside SQLite `withTransaction` blocks. Zero orphan records possible.

### 2. Authentication & Identity Lifecycle
- **Status:** `PASS`
- **Specification:** Architecture.md §6, PRD.md §6, §9.Patient, §9.Doctor.
- **Evidence:**
  - `src/services/patientAuthService.ts`: Decoupled `IPatientAuthProvider` interface. `MockPatientAuthProvider` is strictly gated to `__DEV__ && EXPO_PUBLIC_USE_MOCK_AUTH === 'true'`. `SupabasePatientAuthProvider` utilizes native `supabase.auth.signInWithOtp` and `supabase.auth.verifyOtp`.
  - `src/services/authService.ts`: Staff login authenticates via `supabase.auth.signInWithPassword`, deriving verified role, facility, and administrative scope from `public.profiles`.
  - `src/features/common/screens/AppProfileScreen.tsx`: Complete sign-out lifecycle clears `expo-secure-store` tokens, invokes `supabase.auth.signOut()`, and resets `useSessionStore` state.

### 3. Contextual Row-Level Security (RLS) & Catchment Boundaries
- **Status:** `PASS`
- **Specification:** Architecture.md §3, §7, PRD.md §10.
- **Evidence:**
  - `supabase/schema.sql`: Canonical authorization chain:
    $$\text{auth.uid()} \longrightarrow \text{public.profiles} \longrightarrow \text{role} \longrightarrow \text{facility / catchment} \longrightarrow \text{RLS}$$
  - `public.has_patient_access(lookup_patient_id)`:
    - **ASHA**: Authorized *only* if `patients.assigned_asha_id = auth.uid()` OR (`patients.primary_facility_id = profiles.facility_id` AND `patients.village = profiles.assigned_catchment`). Blanket facility-wide access is strictly blocked.
    - **Doctor**: Authorized *only* if an active referral routes to `referrals.to_facility_id = profiles.facility_id`.
    - **Admin**: Explicitly returns `FALSE` for clinical health records, preventing non-clinical administrators from reading individual patient charts.
    - **Patient**: Authorized *only* if mapped in `public.account_patients` for `account_id = auth.uid()`.
  - `phase7EndToEndValidation.ts` (Step 22, 23): Adversarial test confirmed foreign village patients are rejected for ASHA, unreferred patients are hidden from foreign hospital queues, and stranger accounts resolve 0 family profiles.

### 4. 7-Stage Closed-Loop Referral Lifecycle
- **Status:** `PASS`
- **Specification:** PRD.md §4, §7.6, §10, Decisions.md.
- **Evidence:**
  - Complete 7-stage state machine:
    $$\text{Created} \longrightarrow \text{Accepted} \longrightarrow \text{Patient Reached} \longrightarrow \text{Consulted} \longrightarrow \text{Treatment} \longrightarrow \text{Follow-up} \longrightarrow \text{Completed}$$
  - `src/features/referral/services/referralStateMachine.ts`: `VALID_TRANSITIONS` and `getStepIndex` enforce all 7 states (indices 0–6) without collapsing `Treatment` or `Follow-up` into `Completed`.
  - `src/components/ReferralStatusStepper.tsx`: Displays all 7 stages with localized step titles, clinical descriptions, actor role badges, and timestamps.
  - `src/features/careGaps/services/careGapEngine.ts`: Rule 2 actively detects stalled referrals in both `Created` (pending doctor intake) and `Accepted` (pending patient travel/check-in) states after 3 days.

### 5. Bidirectional Synchronization & Conflict Quarantine
- **Status:** `PASS`
- **Specification:** Architecture.md §8, PRD.md §7.1, §9.System.
- **Evidence:**
  - `src/features/sync/syncEngine.ts`:
    - **Outbound FIFO Push**: Local mutations pushed in chronological order with version headers.
    - **Inbound Watermark Cursor Pull**: Batched queries (`limit 50`) fetch remote changes created/modified since `last_synced_at`. Remote doctor consultations and prescriptions cleanly pull into ASHA local SQLite.
    - **Conflict Quarantine**: When local version conflicts with remote version, item is flagged with `CONFLICT_FLAG` and quarantined for clinical audit without blocking queue processing or dropping local edits.

### 6. Offline Resilience & Edge Recoveries
- **Status:** `PASS`
- **Specification:** PRD.md §7.1, §10, §13.
- **Evidence:**
  - `phase7EndToEndValidation.ts` (Steps 18, 19, 20, 21, 24, 25):
    - **Offline Writes**: Full patient registration, vitals, triage, and referrals execute with 0 network connectivity and zero latency.
    - **Retry Backoff**: Network 5xx/timeout errors record failed attempt count (`attempts = attempts + 1`) and apply exponential backoff.
    - **Tombstones**: Soft-deletion sets `is_deleted = 1` and enqueues sync tombstone mutation.
    - **Idempotency**: Repeated or duplicate sync packets apply safely without duplicating records or corrupting versions.
    - **App Restart**: Cold restart reads hardware SecureStore and restores active user session immediately.

### 7. UI/UX, Multilingual & Accessibility
- **Status:** `PASS`
- **Specification:** PRD.md §7.2, §10, Design.md §4.
- **Evidence:**
  - `src/core/i18n.ts`: Full localized strings for core demo paths in English, Hindi (हिंदी), and Marathi (मराठी).
  - `src/services/speechService.ts` & `src/components/AudioGuidanceButton.tsx`: Offline on-device Text-to-Speech (TTS) narration provides accessible audio guidance for low-literacy patients.
  - `src/components/icons/AppIcon.tsx` & `IconButton.tsx`: Strict vector icon system (`@expo/vector-icons/Ionicons`) with guaranteed 48x48dp minimum bounding boxes and zero emojis.
  - `src/features/patient/components/FamilyMemberSelector.tsx`: Household dependent switcher with explicit demographic safety confirmation.
  - `src/features/patient/components/UnlinkedPatientScreen.tsx`: Clean unlinked state providing guided ASHA registration without creating phantom records.

### 8. Performance & Hardware Design Intent
- **Status:** `PASS (Design Intent)`
- **Specification:** PRD.md §10, §13.
- **Evidence:**
  - SQLite configured with Write-Ahead Logging (`WAL`), relational indexes on `patient_id`, `encounter_id`, `referral_id`, and batch limits (`limit 50`) on sync queries to prevent memory exhaustion.
  - **Prerequisite for Production**: Physical benchmarking and frame rate profiling must be conducted on representative low-end Android hardware (e.g. 2GB/3GB RAM devices typical in rural field deployments) prior to widespread field rollout.

---

## Remaining Production Blockers

| Blocker | Category | Impact | Resolution Path |
| :--- | :---: | :--- | :--- |
| **1. Live SMS Gateway Configuration** | **Deployment Config** | Patient authentication uses mock SMS OTP in development/demo mode (`__DEV__`). Real SMS verification requires third-party gateway credentials. | Provision Twilio or MSG91 credentials in Supabase Auth Dashboard (`Auth ➔ Providers ➔ Phone`) for live production. |
| **2. Physical Low-End Android Hardware Benchmarking** | **QA / Performance** | SQLite design intent is optimized for low memory overhead, but frame rate (60fps) and battery consumption must be validated on physical test devices. | Execute Android APK profiling (`eas build --profile preview`) on target rural field devices (2GB/3GB RAM Android 10+). |
| **3. ABDM / NDHM Health ID Integration** | **Post-MVP Roadmap** | PRD §6 explicitly marks formal ABDM milestone certification as out of hackathon scope. | Implement ABDM M1/M2/M3 FHIR gateway adapter post-hackathon. |

---

### Certification
**All currently tested MVP requirements are implemented and pass the documented automated test suite.** Architecture, identity isolation, PostgreSQL RLS catchment security, 7-stage closed-loop referral state machine, and bidirectional offline synchronization are fully validated.
