# Jan-Aarogya — Production Architecture Specification

> **System Baseline:** Offline-First Rural Healthcare Platform with Reactive Observable Repositories, Patient ID + PIN Identity, and RLS-Scoped Supabase Realtime.

---

## 1. System Overview

```
┌─────────────────────────────────────────────────────────┐
│               React Native + Expo Client                │
│       (Patient / ASHA / Doctor / Admin Multi-Role)      │
│                                                         │
│     UI ➔ Observable Repositories ➔ Local SQLite Store   │
│                            │                            │
│                  Local SQLite Database                  │
│       (Primary offline working store with typed DDL)    │
│                            │                            │
│           FIFO Sync Queue + Version Conflict Engine     │
└────────────────────────────┬────────────────────────────┘
                             │ (HTTPS / WSS via TLS 1.3)
                             ▼
┌─────────────────────────────────────────────────────────┐
│              Supabase PostgreSQL Backend                │
│    (Authoritative Cloud Store & Multi-User Target)      │
│                                                         │
│  - Master Facilities Network (`facilities`)             │
│  - Staff Profiles & Verified Roles (`profiles`)         │
│  - Patients with Unique ID & Salted PIN (`patients`)    │
│  - Typed Clinical Tables (vitals, symptoms, encounters) │
│  - Normalized Referral FSM (`referral_status_history`)  │
│  - Contextual Row-Level Security (RLS) Matrix           │
│  - Supabase Realtime Channel (`postgres_changes`)       │
└─────────────────────────────────────────────────────────┘
```

---

## 2. Layered Architecture & Execution Invariants

The application strictly enforces a unidirectional data flow and observable local-first persistence:

```
[UI Screen / Component]
          │
          ▼
[Feature Hook / View Model]
          │
          ▼
[Domain Service / Rule Engine]
          │
          ▼
[Repository Layer] ──(subscribe / emit)──► [Active UI Screens]
          │
          ▼
[Local SQLite (expo-sqlite)] ──(withTransaction)
          │
          ▼
[Sync Queue (sync_queue)]
          │
          ▼
[Sync Engine (syncEngine.ts)] ──(FIFO Outbound Push)
          │
          ▼
[Supabase Backend (PostgreSQL + RLS)]
          │
          ▼
[Supabase Realtime Channel (realtimeService.ts)]
          │
          ▼
[Repository applyRemoteUpdate()] ──► [Local SQLite] ──► [UI Refresh]
```

### Invariants:
1. **Local-First Writes**: All user actions persist to SQLite immediately within an atomic transaction before any network call.
2. **Observable Repositories**: Repositories maintain active subscriber registries. Mutations and remote sync merges immediately notify listening components (0ms UI latency).
3. **Local-First Reads with Remote Freshness Check**: Screens load instantaneously from SQLite on mount and asynchronously verify freshness against Supabase.
4. **Single Source of Truth**: Remote Supabase/PostgreSQL is the authoritative master; local SQLite is the offline working store. The UI never holds independent state.

---

## 3. Identity & Role-Based Multi-User Architecture

### A. Three Primary End-User Roles & Navigation Stacks
Jan-Aarogya is **ONE unified application** with role-specific interfaces, permissions, and navigation:

1. **PATIENT (`PatientNavigator.tsx`)**:
   - **Authentication**: Patient ID (`JA-RG-XXXXXX`) OR Registered Mobile Number (`+91XXXXXXXXXX`) + 6-digit PIN.
   - **Shared Household Phone Disambiguation**: `FamilyMemberSelectorModal.tsx` prompts for explicit profile selection and server-side authorization confirmation when multiple family members share a mobile.
   - **Navigation Stacks**:
     - `My Care` (`CareJourneyScreen.tsx` + `FamilyMemberSelector.tsx`): Displays comprehensive chronological care journey, vitals, triage assessments, consultations, prescriptions, and follow-ups.
     - `Referrals` (`ReferralTrackingScreen.tsx`): Real-time closed-loop referral progression.
     - `Reminders` (`PatientRemindersScreen.tsx`): Prescribed medication schedules and upcoming follow-ups with accessible audio guidance.
     - `Profile` (`AppProfileScreen.tsx`): Name, Patient ID (`JA-RG-XXXXXX`), masked phone, age, gender, village, and linked family members (zero technical database IDs or PINs).

2. **ASHA WORKER (`AshaNavigator.tsx`)**:
   - **Authentication**: Official staff email + password via Supabase Auth.
   - **Role & Catchment Authority**: Derived from `public.profiles` (`role = 'asha'`, `facility_id`, `assigned_catchment`).
   - **Navigation Stacks**:
     - `Patients` (`AshaPatientStackNavigator` ➔ `PatientListScreen.tsx`, `CareJourneyDetail`, `RecordVitalsDetail`, `CreateReferralDetail`).
     - `Register` (`RegisterPatientScreen.tsx`): 3-step field enrollment, duplicate check, unique Patient ID generation, and private in-person PIN creation.
     - `Care Gaps` (`CareGapsWorklistScreen.tsx`): Proactive detection of overdue follow-ups and broken care loops.
     - `Profile` (`AppProfileScreen.tsx`): Verified staff identity, facility, operational catchment, and sync status.

3. **DOCTOR (`DoctorNavigator.tsx`)**:
   - **Authentication**: Official staff email + password via Supabase Auth.
   - **Role & Facility Authority**: Derived from `public.profiles` (`role = 'doctor'`, `facility_id`).
   - **Navigation Stacks**:
     - `Queue` (`DoctorConsultStackNavigator` ➔ `DoctorReferralQueueScreen.tsx`, `WriteRxDetail`, `TeleconsultDetail`): Triage risk prioritization, referral acceptance, teleconsultation, digital prescription creation.
     - `Referrals` (`ReferralTrackingScreen.tsx`): Facility intake and outbound referral tracking.
     - `Profile` (`AppProfileScreen.tsx`): Clinical credentials, facility jurisdiction, and account controls.

4. **ADMINISTRATOR (`AdminNavigator.tsx`)**:
   - **Authentication**: Official staff email + password via Supabase Auth.
   - **Role Authority**: Derived from `public.profiles` (`role = 'admin'`).
   - **Scope**: Restricted system overview (`AdminPlaceholderScreen.tsx`), facility network metrics, staff provisioning. Strictly blocked from accessing individual clinical patient records by `has_patient_access()` and RLS.

### B. Cryptographic Patient PIN Security
- **Pure TypeScript SHA-256 Algorithm**: 1,000 iterative hashing rounds against a random 32-character hexadecimal salt (`src/core/pinCrypto.ts`).
- **Zero Plaintext Storage**: Only `pin_hash` and `pin_salt` are stored in SQLite and Supabase.
- **Lockout Protection**: 5 consecutive failed PIN attempts trigger an automatic 15-minute temporary lockout (`lockout_until`).
- **ASHA-Assisted In-Person PIN Reset**: Patient sets a new PIN privately on the device during an in-person visit.

### C. Server-Side Role Authority & Boundary Security
- **Backend Authority**: Role is derived strictly from `public.profiles.role`. No user-selected role buttons on login.
- **Row-Level Security (RLS)**: Final authority for all database mutations and queries. Frontend role checks are UX controls only.
- **Secure Keyring**: Access tokens and user profiles are persisted in hardware-backed `expo-secure-store`.

---

## 4. Relational Data Model & DDL

```sql
-- Master Facilities Network
CREATE TABLE facilities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL, -- sub_center, phc, chc, sdh, dh
    block TEXT NOT NULL,
    district TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Profiles (Staff & Patients)
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('patient', 'asha', 'doctor', 'admin')),
    name TEXT NOT NULL,
    phone TEXT,
    facility_id TEXT REFERENCES facilities(id),
    assigned_catchment TEXT,
    assigned_block TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Patients Table with Unique Identifier & Salted PIN
CREATE TABLE patients (
    id TEXT PRIMARY KEY,
    patient_identifier TEXT UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    age INTEGER NOT NULL,
    gender TEXT NOT NULL,
    village TEXT NOT NULL,
    contact_number TEXT,
    abha_id TEXT,
    demographics JSONB NOT NULL,
    household_id TEXT,
    registered_by_asha_id TEXT NOT NULL,
    primary_facility_id TEXT REFERENCES facilities(id),
    assigned_asha_id TEXT,
    pin_hash TEXT,
    pin_salt TEXT,
    failed_auth_attempts INTEGER DEFAULT 0 NOT NULL,
    lockout_until TIMESTAMP WITH TIME ZONE,
    version INTEGER DEFAULT 1 NOT NULL,
    is_deleted INTEGER DEFAULT 0 NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    synced_at TIMESTAMP WITH TIME ZONE
);

-- Encounters, Vitals, Symptoms, Triage, Referrals, Prescriptions, Follow-ups
-- (All tables include version, is_deleted, created_at, updated_at, and synced_at)
```

---

## 5. Master Clinical Workflow & Referral FSM

- **Canonical 7-Step Referral State Machine (`src/features/referral/services/referralStateMachine.ts`)**:
  `Created ➔ Accepted ➔ Patient Reached ➔ Consulted ➔ Treatment ➔ Follow-up ➔ Completed`.
- **Immutable Status Audit History**: Every state transition appends a normalized record to `referral_status_history` storing `from_status`, `to_status`, `changed_by_id`, `facility_id`, `notes`, and timestamp.
- **Rule-Based Clinical Triage (`src/features/triage/riskEngine.ts`)**: Pure deterministic WHO/IMCI heuristics evaluating vitals and symptoms into `low`, `medium`, `high`, or `emergency` risk tiers.

---

## 6. Sync Engine & Realtime Synchronization

1. **Outbound Push (`syncEngine.ts`)**:
   - FIFO queue processing with retry counter and exponential backoff.
   - Compares `payload.version` against remote record.
   - Flags `CONFLICT_FLAG` in `syncQueueRepository` if a newer remote version exists, preserving both payloads for clinical review without data loss.
2. **Inbound Watermark Pull**:
   - Queries records updated since last sync cursor across clinical tables.
   - Calls `repository.applyRemoteUpdate()` to merge records into SQLite and emit UI events.
3. **Supabase Realtime Service (`src/features/sync/realtimeService.ts`)**:
   - Subscribes to PostgreSQL changes on `patients` and `referrals` scoped by active user session.
   - Automatically merges incoming remote changes into SQLite and triggers UI updates.

---

## 7. Statewide Maharashtra Geographic & Facility Architecture

1. **Normalized Geographic Data Model (`src/core/geographicData.ts`)**:
   - Covers all **36 districts** across all **6 administrative divisions**:
     - *Konkan (7)*: Mumbai City (`MMC`), Mumbai Suburban (`MSU`), Thane (`THA`), Palghar (`PAL`), Raigad (`RGD`), Ratnagiri (`RTG`), Sindhudurg (`SND`).
     - *Pune / Western Maharashtra (5)*: Pune (`PUN`), Satara (`SAT`), Sangli (`SAN`), Kolhapur (`KOL`), Solapur (`SOL`).
     - *Nashik / North Maharashtra (5)*: Nashik (`NSK`), Ahilyanagar (`AHM`), Dhule (`DHU`), Jalgaon (`JAL`), Nandurbar (`NDB`).
     - *Chhatrapati Sambhajinagar / Marathwada (8)*: Chhatrapati Sambhajinagar (`CSN`), Jalna (`JLN`), Parbhani (`PAR`), Hingoli (`HIN`), Beed (`BEE`), Nanded (`NAN`), Dharashiv (`DHA`), Latur (`LAT`).
     - *Amravati / Western Vidarbha (5)*: Amravati (`AMR`), Akola (`AKO`), Yavatmal (`YAV`), Buldhana (`BUL`), Washim (`WAS`).
     - *Nagpur / Eastern Vidarbha (6)*: Nagpur (`NGP`), Wardha (`WRD`), Bhandara (`BHA`), Gondia (`GON`), Chandrapur (`CHA`), Gadchiroli (`GAD`).
2. **Healthcare Facility Hierarchy**:
   - Tier 1: `sub_centre` (Village level, staffed by ASHA and ANM).
   - Tier 2: `phc` (Primary Health Centre, 20,000–30,000 rural population).
   - Tier 3: `chc` (Community Health Centre / Rural Hospital, 30-bed, specialists).
   - Tier 4: `sub_district_hospital` (SDH, 50–100 bed surgical/emergency).
   - Tier 5: `district_hospital` (Civil Hospital / GMCH, tertiary specialist care).
3. **Data-Driven Referral Routing**:
   - `facilityRepository.getReferralDestinations(district, currentFacilityId)` dynamically determines eligible destination facilities according to referral hierarchy and geographic jurisdiction.

---

## 14. Admin Management Layer & Privileged Edge Functions

```
+-----------------------------------------------------------------------------------+
|                           JAN-AAROGYA UNIFIED CLIENT                              |
|                                                                                   |
|  +---------------------+  +---------------------+  +---------------------------+  |
|  |   Patient Portal    |  |    ASHA Portal      |  |       Doctor Portal       |  |
|  +---------------------+  +---------------------+  +---------------------------+  |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  |                 Administrator Management Console (Staff Auth)               |  |
|  |    [Dashboard] [Users] [Create Doctor] [Create ASHA] [Facilities] [Audits]  |  |
|  +-----------------------------------------------------------------------------+  |
+------------------------------------------+----------------------------------------+
                                           | HTTPS + Admin Bearer JWT
                                           v
+-----------------------------------------------------------------------------------+
|                        SUPABASE SERVERLESS INFRASTRUCTURE                         |
|                                                                                   |
|  +-------------------------------------+   +------------------------------------+ |
|  |  Edge Function: create-staff-account|   | Edge Function: manage-staff-account| |
|  |  - Verifies caller profiles.role    |   | - Handles status change            | |
|  |  - Calls auth.admin.createUser      |   | - Handles facility/catchment assign| |
|  |  - Inserts public.profiles record   |   | - Appends to audit_events          | |
|  +------------------+------------------+   +------------------+-----------------+ |
|                     |                                         |                   |
|                     +--------------------+--------------------+                   |
|                                          | Service Role                           |
|                                          v                                        |
|  +-----------------------------------------------------------------------------+  |
|  |                            PostgreSQL Database                              |  |
|  |  - profiles (role, staff_identifier, status, administrative_scope)          |  |
|  |  - audit_events (append-only immutable log)                                 |  |
|  |  - facilities (statewide 36-district Maharashtra network)                    |  |
|  |  - patients / referrals / encounters (Strict RLS: has_patient_access)       |  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
```

### Key Architectural Tenets:
- **Client Zero-Trust**: Mobile client never holds service-role secrets. Privileged actions require signed admin JWT validated server-side.
- **Admin Zero Clinical Access**: `has_patient_access()` in database evaluates to `FALSE` for `admin` role, mathematically guaranteeing clinical record privacy.
- **Append-Only Tamper-Evident Auditing**: Every admin action (`ADMIN_CREATED_DOCTOR`, `ADMIN_CREATED_ASHA`, `ADMIN_DEACTIVATED_ACCOUNT`, `ADMIN_ASSIGNED_FACILITY`, `ADMIN_ASSIGNED_CATCHMENT`) is logged immutably.

---

## 15. Maharashtra-Wide Healthcare Facility Reference Network & Discovery Architecture

```
+-----------------------------------------------------------------------------------+
|                        MAHARASHTRA HEALTHCARE REFERENCE NETWORK                   |
|                                                                                   |
|  Division (6) ➔ District (36) ➔ Taluka (355+) ➔ Facility ➔ Referral Level (1-4)    |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | LEVEL 3: TERTIARY / ACADEMIC (GMCs & Super Specialty Hospitals)             |  |
|  | - Sassoon General Hospital Pune · Sir J.J. Group of Hospitals Mumbai        |  |
|  | - GMCH Nagpur · GMCH Ghati Chhatrapati Sambhajinagar · GMC Miraj Sangli     |  |
|  | - Dr. Shankarrao Chavan GMC Nanded · RCSM GMC Kolhapur · GMC Akola/Amravati |  |
|  +-----------------------------------------------------------------------------+  |
|                                       ^                                           |
|                                       | (Tertiary Referral / Emergency Trauma)    |
|  +-----------------------------------------------------------------------------+  |
|  | LEVEL 2: SECONDARY DISTRICT CARE (District Civil Hospitals & SDHs)          |  |
|  | - Thane Civil Hospital · Alibag Civil Hospital · Aundh Civil Hospital Pune  |  |
|  | - Karjat Sub-District Hospital · Achalpur Sub-District Hospital Amravati    |  |
|  +-----------------------------------------------------------------------------+  |
|                                       ^                                           |
|                                       | (Specialist Referral / Inpatient Care)    |
|  +-----------------------------------------------------------------------------+  |
|  | LEVEL 1: PRIMARY COMMUNITY CARE (PHCs, Sub-Centres & HWCs)                 |  |
|  | - Khandas PHC · Kashele CHC · Village Sub-Centres (ASHA / ANM)              |  |
|  +-----------------------------------------------------------------------------+  |
|                                                                                   |
|  +-----------------------------------------------------------------------------+  |
|  | LEVEL 4: SPECIALIZED INSTITUTIONS                                           |  |
|  | - Regional Mental Hospitals (Thane, Pune, Nagpur, Chhatrapati Sambhajinagar)|  |
|  | - Women Hospitals (Cama & Albless Mumbai) · Super Specialty Nagpur/Amravati|  |
|  +-----------------------------------------------------------------------------+  |
+-----------------------------------------------------------------------------------+
```

### Core Architecture Invariants:
1. **Verified Government Provenance**: All facilities are derived from official registries (DMER Maharashtra, Public Health Dept, NHM, ABDM Health Facility Registry).
2. **Deterministic Multi-Clause Search**: Multi-index querying across District (`36`), Taluka, Facility Tier (`21 types`), Ownership (`government`, `local_body`, `government_aided`, `trust`, `private`), and Status (`active`, `temporarily_closed`, `inactive`).
3. **Haversine Distance Offline Proximity**: Computes geodesic distance in kilometers and sorts ascending without requiring continuous cloud GPS network connectivity.
4. **Referral Destination Invariant**: Inactive or temporarily closed facilities are strictly filtered out from dynamic referral options.

---

## 16. Multilingual Localization, Centralized Voice & Privacy Architecture

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                     MULTILINGUAL LOCALIZATION & VOICE SUBSYSTEM                   │
└───────────────────────────────────────────────────────────────────────────────────┘
                                          │
      ┌───────────────────────────────────┴───────────────────────────────────┐
      ▼                                                                       ▼
┌───────────────────────────────┐                       ┌───────────────────────────────┐
│      Language Service         │                       │      Central Voice Service    │
│   (languageService.ts)        │                       │       (voiceService.ts)       │
│                               │                       │                               │
│ - SQLite / AsyncStorage state │                       │ - Expo Speech Integration     │
│ - 373 Typed Canonical Keys    │                       │ - BCP-47 Locale Router        │
│   (en.ts, hi.ts, mr.ts)       │                       │   (en-IN, hi-IN, mr-IN)       │
│ - 100% Schema Parity          │──(onLanguageChange)──►│ - Active Speech Auto-Stop     │
│ - Instant In-Memory Switching │                       │ - Atomic Speaking Mutex       │
│ - Domain Terminology Bridge   │                       │ - AudioGuidanceButton (Listen/│
│   (clinicalTerminology.ts)    │                       │   सुनें / ऐका)                 │
└───────────────┬───────────────┘                       └───────────────┬───────────────┘
                │                                                       │
                ▼                                                       ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                           PRESENTATION LAYER BOUNDARY                             │
│                                                                                   │
│  - UI Screens use t('key') for zero-leak localized text rendering                 │
│  - Domain models & SQLite columns stay strictly canonical ASCII                   │
│  - Privacy Filter: encounterRepository sanitizes raw UUIDs -> "Medical Officer"    │
│  - Privacy Filter: CareJourneyScreen masks patient phone -> "+91 66*** ***11"     │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### Key Architectural Invariants:
1. **Zero Domain Model Corruption**: Domain enums (`Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Treatment`, `Follow-up`, `Completed`), SQLite tables, and Supabase RPC parameters remain ASCII. Localization occurs strictly at the presentation boundary via `t()` and `getClinicalTerm()`.
2. **100% TypeScript Key Parity**: The canonical English schema (`en.ts`) acts as the single type specification. Missing keys in Hindi (`hi.ts`) or Marathi (`mr.ts`) cause immediate compilation errors during `npm run ts:check`.
3. **Speech Interruption Guarantee**: Changing the active language immediately halts any running TTS audio stream to eliminate confusing bilingual voice overlaps.
4. **Zero-UUID Exposure Guarantee**: Internal technical UUIDs are mathematically prohibited from patient timeline cards and referral views; human-friendly role titles (`Medical Officer`, `ASHA Worker`) or public staff IDs (`JA-DOC-XXXXXX`) are used exclusively.
