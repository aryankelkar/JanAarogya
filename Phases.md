# Jan-Aarogya — Phases

Status: Planned. No implementation has started yet (see Memory.md).

Note on ordering: the source specification's suggested order placed
"Offline-First Data + Sync" in Phase 3, after "Patient Records" in Phase 2.
This document reorders that: **the offline-first local storage and sync
foundation comes before the Patient Records feature is built**, because
Patient Records is the first feature that actually needs to persist data.
Building it against a bolted-on-later offline layer would mean rewriting it.
This matches the source spec's own principle in §22: "do not build the
application as Internet → Application and then bolt offline support on
later." See Decisions.md for the full reasoning.

Statuses used: `Planned`, `In Progress`, `Completed`, `Deferred`, `Blocked`.

---

## Phase 0 — Project Foundation
**Status:** Completed

**Objective:** A running Expo + TypeScript app skeleton with the agreed
folder structure, navigation shell, theming, and backend project provisioned.

**Features:** none user-facing yet.

**Dependencies:** none.

**Files/modules affected:** repo scaffold, `src/core/`, `app.json`/`eas.json`,
Supabase project creation, environment configuration.

**Acceptance criteria:**
- App builds and runs on an Android device/emulator via a dev client
- Navigation shell renders an empty placeholder screen per role
- Supabase project exists with the initial schema from Architecture.md §4
- Lint/format/type-check run clean in CI or locally

**Definition of done:** a fresh clone can install, build, and launch the app.

**Risks:** none significant at this stage.

**Deferred:** everything feature-related.

---

## Phase 1 — Authentication + User Roles

**Status:** Completed

**Objective:** Users can authenticate and are routed to the correct
role-based navigator.

**Features:** login/registration, role assignment (patient/asha/doctor),
session persistence. Simplified for hackathon scope to Email/Password and
mocked Phone/OTP flow (no live SMS OTP gateway integration).

**Dependencies:** Phase 0.

**Files/modules affected:** `features/auth/`, `services/authService.ts`,
Supabase Auth configuration, RLS policies for `users` table.

**Acceptance criteria:**
- A user can authenticate and land on the correct role's navigator
- Session persists across app restarts (token in `expo-secure-store`)
- RLS policies exist for the `users` table before any other table is opened
  up

**Definition of done:** all four target roles (patient/asha/doctor/admin —
admin stubbed only) can log in and see a role-appropriate empty shell.

**Risks:** live SMS gateway integration is deliberately omitted for hackathon
demo reliability; auth utilizes mock OTP / demo presets / Supabase auth.

**Deferred:** live SMS provider (e.g. Twilio/MSG91), admin role's actual dashboard (Phase 9).

---

## Phase 2 — Offline-First Data Layer

**Status:** Completed

**Objective:** The local SQLite schema, repository layer, and sync
queue/engine exist and are proven with a trivial entity before any real
feature is built on top of them.

**Features:** local persistence, sync queue, connectivity detection, sync
engine (drain queue, retry, mark synced), visible sync status.

**Dependencies:** Phase 0, Phase 1 (needs an authenticated user/device
identity for sync attribution).

**Files/modules affected:** `storage/` (schema, migrations, repositories),
`features/sync/`, Zustand store for connectivity/sync status.

**Acceptance criteria:**
- Data written locally while offline is queued and later synced without
  duplication when connectivity returns
- Sync failures are visible in the UI, not silent
- A basic "sync status" indicator exists and reflects real state

**Definition of done:** a test entity can be created offline, persisted
locally, and reliably reconciled with Supabase once online, repeatably.

**Risks:** conflict handling strategy (last-write-wins) is acceptable for
MVP but must be revisited if referral status conflicts prove more frequent
than expected in real use.

**Deferred:** WatermelonDB-style structured sync framework (only if this
hand-rolled approach proves insufficient).

---

## Phase 3 — Patient Records + My Care Journey

**Status:** Completed

**Objective:** ASHA workers can register patients and record vitals/symptoms;
patients have a persistent, offline-capable care record.

**Features:** patient registration, vitals/symptoms capture, "My Care
Journey" timeline view.

**Dependencies:** Phase 2.

**Files/modules affected:** `features/patient/`, `features/asha/`,
`storage/patientRepository.ts`, `storage/encounterRepository.ts`.

**Acceptance criteria:**
- An ASHA worker can register a patient fully offline
- A patient/ASHA can view a chronological care journey for that patient
- All writes go through the offline-first path from Phase 2 — no direct
  online-only writes introduced here

**Definition of done:** the full registration → local record → sync loop
works end to end for a single patient.

**Risks:** none beyond Phase 2's.

**Deferred:** household-level view (Phase 2/3 future feature, not MVP).

---

## Phase 4 — Triage + Risk Prioritization

**Status:** Completed

**Objective:** A transparent, rule-based risk engine flags high-risk patients
from recorded vitals/symptoms, fully offline.

**Features:** rule-based scoring, risk tier assignment, visible "why this was
flagged" explanation.

**Dependencies:** Phase 3 (needs vitals/symptoms to operate on).

**Files/modules affected:** `features/triage/riskEngine.ts` (pure functions,
no I/O), `storage/riskAssessmentRepository.ts`.

**Acceptance criteria:**
- Given a set of vitals/symptoms, the engine returns a tier and the specific
  rules that triggered it
- The result is stored as a distinct `risk_assessments` record — never
  overwrites clinician-entered data
- Engine runs fully offline

**Definition of done:** a documented rule set (thresholds) is implemented,
unit-tested, and surfaced in the UI with its reasoning visible.

**Risks:** rule thresholds are illustrative rule-of-thumb values (adapted
from standard public health reference guidelines like WHO Integrated Management
of Childhood Illness / adult triage heuristics) and are explicitly not
clinically validated for production diagnostic use. This limitation is
transparently disclosed in the UI and documentation rather than hidden, and
does not block Phase 4 execution for the hackathon.

**Deferred:** formal clinical panel validation, any trained ML/LLM-based risk model.

---

## Phase 5 — Referral + Closed-Loop Tracking

**Status:** Completed

**Objective:** Referrals can be created from a triage/consultation outcome
and tracked through their full lifecycle, visible to all authorized parties.

**Features:** referral creation, status transitions (Created → Accepted →
Patient Reached → Consulted → Treatment → Follow-up → Completed), referral
status history.

**Dependencies:** Phase 3, Phase 4 (a referral is often triggered by a risk
flag, though not exclusively).

**Files/modules affected:** `features/referral/`,
`storage/referralRepository.ts`, referral status-transition validation
(Postgres function/Edge Function).

**Acceptance criteria:**
- A referral's status is always derivable from an append-only history — no
  status field that can be overwritten with no trace
- Invalid status transitions are rejected server-side, not just client-side
- Referral status is visible to the ASHA worker, patient, and receiving
  doctor

**Definition of done:** a referral can be walked through its full lifecycle
by different roles and the status is consistent across all of them after
sync.

**Risks:** cross-facility referral requires a notion of "facility" in the
data model even though the Facility Dashboard itself is out of MVP scope —
this phase adds the minimal `facility` reference needed, without building
facility-side features.

**Deferred:** facility performance monitoring, facility dashboards.

---

## Phase 6 — Doctor Consultation + Teleconsultation

**Status:** Completed

**Objective:** A doctor can review a patient/referral and conduct a
consultation via text or store-and-forward messaging; write a prescription;
update referral status.

**Features:** consultation view, text-based `ConsultationChannel`,
store-and-forward messaging, digital prescription, follow-up scheduling.

**Dependencies:** Phase 3, Phase 5.

**Files/modules affected:** `features/doctor/`, `features/consultation/`
(new), `storage/prescriptionRepository.ts`.

**Acceptance criteria:**
- A doctor can see relevant patient history before responding
- A consultation can happen fully via text, working even if one party is
  offline at the time (store-and-forward)
- A prescription is created and becomes part of the patient's care journey
- A follow-up can be scheduled from this screen

**Definition of done:** a referral can be consulted on end-to-end without
requiring live audio/video.

**Risks:** audio/video is explicitly deferred here — if a stakeholder expects
live video in the MVP demo, that expectation needs to be reset against
Architecture.md's reasoning before this phase starts.

**Deferred:** audio/video channels (vendor SDK not yet selected — Phase 2+
future work, tracked but not scheduled).

---

## Phase 7 — Care-Gap + Follow-up Detection

**Status:** Completed

**Objective:** The system detects and surfaces missed appointments, stalled
referrals, and missed follow-ups to the relevant ASHA worker/doctor.

**Features:** care-gap detection sweep (server-side, e.g., scheduled Edge
Function), care-gap list view.

**Dependencies:** Phase 3, Phase 5, Phase 6.

**Files/modules affected:** `features/caregaps/`, a Postgres/Edge Function
job, `storage/careGapRepository.ts`.

**Acceptance criteria:**
- A referral with no status change past a defined threshold is surfaced as a
  care gap
- A missed follow-up is surfaced to the relevant ASHA worker
- Care gaps are visible, not just logged

**Definition of done:** the MVP's most valuable care gaps (stalled referral,
missed follow-up) are detected and shown — not an attempt to model every
possible gap type.

**Risks:** thresholds ("stalled" = how many days) need a reasonable default
and should be configurable, not hardcoded permanently.

**Deferred:** vaccination-specific reminders, medicine refill reminders
beyond the basic follow-up case.

---

## Phase 8 — Multilingual + Health Literacy

**Status:** Completed

**Objective:** UI is available in English, Hindi, and Marathi on the core demo path;
medical language is simplified; TTS voice output is available for key patient-facing instructions.

**Features:** i18n wiring (`react-i18next` + `expo-localization`), translated
string catalogs for the demo screens, simplified-language content review, `expo-speech` for
reading key instructions aloud. Narrowed for hackathon scope to full translation of
the actual demo path screens (Auth, Patient Registration, Care Journey, Vitals/Triage,
Referral, Prescriptions).

**Dependencies:** threaded through screens built so far.

**Files/modules affected:** `src/core/i18n.ts`, translation catalogs in `src/core/i18n/`,
string extraction across demo flow screens.

**Acceptance criteria:**
- Core demo path screens are fully localized in English, Hindi, and Marathi
- TTS voice playback functions reliably for patient instructions
- Switching languages in the UI dynamically re-renders demo screens without errors

**Definition of done:** switching language in settings or role screens seamlessly
updates the demo path UI without untranslated raw keys.

**Risks:** translations on non-demo screens may retain fallback English text; acceptable
for hackathon evaluation.

**Deferred:** full linguistic certification across secondary/edge-case screens,
voice input (speech-to-text).

---

## Phase 9 — Facility / Public Health Features

**Status:** Deferred — out of hackathon scope

**Objective:** Give facility/public-health administrators visibility into
referral completion, waiting times, and care gaps across facilities.

**Features:** facility dashboard, performance monitoring, resource
availability overview.

**Hackathon Scope Decision:** Deferred — out of hackathon scope. Do not implement.
Judges evaluate the frontline patient↔ASHA↔doctor offline care loop; an analytics
dashboard is secondary and carries high build overhead.

**Dependencies:** Phases 5, 6, 7 must be live and generating real data first.

**Deferred:** entirely out of hackathon scope.

---

## Phase 10 — Demo Polish + Reliability

**Status:** Completed

**Objective:** Ensure rock-solid demo presentation and offline reliability. Produce a standalone
installable Android APK via `eas build --profile preview --platform android` so the live demo
does not depend on venue Wi-Fi or local Metro bundler connection. Verify the complete offline
journey works seamlessly with airplane mode / connectivity disabled.

**Features:**
- Standalone Android APK preview build configuration via EAS
- End-to-end verification of the core offline demo loop (offline registration → vitals entry → triage flag → referral creation → airplane mode toggle → sync upon reconnect)
- UI polish and demo data seeding/reset triggers for rapid presentation cycles
- Edge-case stability checks on offline caching and SQLite database queries

**Dependencies:** MVP demo path phases (Phases 0–7).

**Acceptance criteria:**
- Standalone Android APK installs cleanly and boots without Metro or live dev server connection
- The core offline flow operates perfectly with device connectivity fully disabled (airplane mode)
- Data staged offline syncs immediately upon reconnecting to network without loss or duplication
- Role switching and demo data resets allow repeat walkthroughs without re-installing

---

## Phase 7 (Post-Architecture) — Real-Data End-to-End Product Validation

**Status:** Completed

**Objective:** Prove that Jan-Aarogya's actual MVP healthcare journey works end-to-end using real Supabase data, real staff authentication, the mock patient OTP abstraction, offline SQLite storage, bidirectional synchronization, RLS, and the actual UI across 25 specific validation checkpoints.

**Validation Scope (25 Checkpoints):**
1. ASHA real authentication
2. Doctor real authentication
3. Patient mock OTP
4. Session persistence/logout
5. Real patient creation
6. Real encounter creation
7. Real vitals and symptoms
8. Transparent rule-based triage
9. Real referral creation
10. Referral status transition
11. Doctor receives referral
12. Doctor consultation
13. Prescription creation
14. Follow-up creation
15. Care-gap generation
16. Supabase → SQLite inbound synchronization
17. SQLite → Supabase outbound synchronization
18. Offline operation
19. Retry after failed sync
20. Version conflict quarantine
21. Tombstone/deletion handling
22. RLS adversarial tests
23. Cross-role access tests
24. Duplicate sync tests
25. App restart/session recovery tests

**Dependencies:** All architecture phases (Phases 0 through 6).

**Acceptance criteria:**
- All 25 automated checkpoints in `phase7EndToEndValidation.ts` pass cleanly.
- Zero mock patient or referral records used as production test evidence.
- Clean isolation of test fixtures (`val_test_*`).
- In-app test console (`ValidationRunnerScreen.tsx`) executes full suite on device under `__DEV__`.

---

## Phase 11 — Patient Authentication Migration (Patient ID + Salted 6-Digit PIN)

**Status:** Completed

**Objective:** Completely eliminate SMS OTP, Twilio, Firebase, and obsolete mock fallback OTPs for patient login. Replace with field-friendly ASHA enrollment, unique human-readable Patient IDs (`JA-RG-XXXXXX`), salted SHA-256 multi-round key stretching (`src/core/pinCrypto.ts`), lockout protection, and ASHA-assisted PIN resets.

**Acceptance Criteria:**
- 3-step field enrollment wizard in `RegisterPatientScreen.tsx` with duplicate detection and PIN confirmation.
- Salted SHA-256 PIN hashing with 1,000 iterative key-stretching rounds and 0 plaintext logging.
- `PatientLoginScreen.tsx` with 5-attempt rate limiting and 15-minute temporary lockout.
- Obsolete phone/OTP screens deleted; TypeScript compiler verified with 0 errors.

---

## Phase 12 — Master System Workflow, Observable Repositories & Real-Time Data Consistency

**Status:** Completed

**Objective:** Enforce a single connected healthcare workflow across Patient, ASHA, and Doctor roles with immediate local SQLite persistence, reactive observable repositories, and RLS-scoped Supabase Realtime channel synchronization.

**Acceptance Criteria:**
- Observable event subscriptions in `patientRepository.ts`, `referralRepository.ts`, and `encounterRepository.ts`.
- `realtimeService.ts` for Supabase Realtime `postgres_changes` ingestion.
- `EditPatientModal.tsx` for field-friendly demographic updates with strict role boundaries.
- Immediate UI updates across `CareJourneyScreen.tsx`, `PatientListScreen.tsx`, and `DoctorReferralQueueScreen.tsx`.
- Master Real-Time & Workflow Acceptance Suite (`src/features/validation/realtimeConsistencyTest.ts`) covering Tests A through F.

---

## Phase 13 — Admin Management & User Provisioning System

**Status:** Completed

**Objective:** Implement an in-app Administrator operations console allowing authorized administrators to manage staff accounts (Doctors, ASHA Workers, Administrators), configure the statewide Maharashtra facility network across all 36 districts, allocate village catchments, inspect live SQLite health and sync diagnostics, and monitor tamper-evident security audit trails without opening the Supabase Dashboard.

**Features & Components Delivered:**
1. **Deno Edge Functions**:
   - `create-staff-account`: Server-side privileged account creation via `auth.admin.createUser`, authoritative `profiles` insertion, and audit logging.
   - `manage-staff-account`: Lifecycle management (activate, suspend, deactivate) and facility/catchment reassignment.
2. **Admin Service & Repositories**:
   - `src/services/adminService.ts`: Truthful metric calculation, offline network guards, edge function orchestration.
   - `src/storage/repositories/profileRepository.ts`: SQLite local profile caching with reactive subscriber bus.
   - `src/storage/repositories/auditEventRepository.ts`: Tamper-evident audit queries (`getAllEvents`, `getEventsByEntity`, `getEventsByType`).
3. **Admin Healthcare Operations Screens**:
   - `AdminDashboardScreen.tsx`: Real-time system overview, quick action buttons, navigation to sub-consoles.
   - `AdminUsersScreen.tsx`: Searchable staff & patient directory with role filtering tabs (`All`, `Patients`, `ASHA`, `Doctors`, `Admins`).
   - `CreateDoctorScreen.tsx`: 2-step Doctor onboarding with specialization, facility selector, and generated Doctor ID (`JA-DOC-XXXXXX`).
   - `CreateASHAWorkerScreen.tsx`: 2-step ASHA onboarding with cascading District ➔ Taluka ➔ Village catchment picker (`JA-ASHA-XXXXXX`).
   - `UserDetailsScreen.tsx`: Detailed staff inspection, status toggling (Active / Suspended / Deactivated), facility reassignment, and audit history.
- `FacilityManagementScreen.tsx`: Statewide Maharashtra healthcare facility directory with tier filtering and Add Facility modal.
   - `CatchmentManagementScreen.tsx`: Interactive village catchment allocation console for ASHA workers.
   - `SystemHealthScreen.tsx`: Live SQLite table row counts, sync queue diagnostics, and storage verification.
   - `AuditLogScreen.tsx`: Filterable append-only audit trail viewer.
   - `AdminNavigator.tsx`: Native stack navigation tree.
4. **50-Scenario Acceptance Suite (`src/features/validation/adminManagement50Test.ts`)**:
   - 50/50 test scenarios passing cleanly across Admin Operations, Security Invariants, Longitudinal Workflows, Offline Resilience, and Account Lifecycles.

---

## Phase 14 — Centralized Multilingual Localization & Real-Device Voice Architecture

**Status:** Completed

**Objective:** Build a single authoritative localization and text-to-speech (TTS) voice guidance system across English, Hindi (`हिंदी`), and Marathi (`मराठी`), ensuring 100% key parity, offline persistence, clinical terminology precision, and speech playback synchronization.

**Features & Components Delivered:**
1. **Centralized Localization System (`src/localization/`)**:
   - Canonical English schema (`en.ts`) with 100% strict key parity in Hindi (`hi.ts`) and Marathi (`mr.ts`).
   - `languageService.ts`: SQLite/AsyncStorage persistence, dynamic runtime switching without app restart, reactive subscriber listeners.
   - `clinicalTerminology.ts`: Standardized preservation of clinical units (mmHg, bpm, SpO2, mg/dL, °F) and clinical terms.
   - `errorMapper.ts`: Localized clinical and network error codes.
2. **Centralized Voice Service (`src/services/voiceService.ts`)**:
   - Unified Expo Speech wrapper with BCP-47 locale resolution (`en` ➔ `en-IN`, `hi` ➔ `hi-IN`, `mr` ➔ `mr-IN`).
   - Speech interruption and reentrancy locking preventing concurrent audio overlapping.
   - Language change listener that immediately stops ongoing speech when the user switches languages.
   - Reusable `AudioGuidanceButton.tsx` with dynamic localized labels (`Listen` / `सुनें` / `ऐका`).

---

## Phase 15 — Real-Device Multilingual UI Completeness, Stepper Localization & Privacy Hardening

**Status:** Completed

**Objective:** Forensically eliminate all hardcoded English strings, untranslated inner section cards, and technical UUID privacy leaks discovered during real-device Android field tests.

**Deliverables & Hardening:**
1. **Dictionary Parity Expansion (373 Typed Keys)**:
   - Expanded `en.ts`, `hi.ts`, and `mr.ts` with complete keys for Profile sections, My Care snapshot, Referral search/tabs, Next Step CTA banners, and longitudinal Timeline metadata.
2. **Screen-Level Multilingual Integration**:
   - `ProfileScreen.tsx` & `PatientMyCareSnapshot.tsx`: Localized all section headers (`PERSONAL INFORMATION`, `MY CARE`, `PREFERENCES`, `SECURITY & PRIVACY`, `SUPPORT & ACCOUNT`, `LINKED HOUSEHOLD PROFILES`), row labels, and verified role badges.
   - `ReferralTrackingScreen.tsx` & `ReferralCard.tsx`: Localized search placeholder, filter tabs (`Active`, `Follow-up`, `Completed`, `All`), status badges (`दर्ज हुआ`, `अस्पताल निर्देशित`, `स्वीकृत`, etc.), and audit trail toggle buttons.
   - `ReferralStatusStepper.tsx`: Dynamic localization of all 8 lifecycle stages, step descriptions, and "CURRENT STEP" indicators.
   - `PatientNextStepCard.tsx`: Localized urgency pill (`URGENT ACTION` ➔ `जरूरी कार्रवाई` / `तातडीची कृती`) and action CTA buttons (`View Referral Pass` ➔ `रेफरल पास देखें` / `रेफरल पास पहा`).
   - `CareJourneyScreen.tsx`: Localized "CURRENT CARE STATUS", risk tiles, care loop status (`✓ Up to date` ➔ `✓ अद्यतित` / `✓ अद्ययावत`), and masked patient contact numbers for self-view.
3. **Zero-UUID Technical Privacy Protection**:
   - `encounterRepository.ts` line 666 sanitization: Replaced raw UUID string leaks (`Conducted by DOCTOR (8b3d9eed-...)`) with clean localized actor titles (`Conducted by Medical Officer` / `डॉक्टर द्वारा जांच`) or official staff identifiers (`JA-DOC-XXXXXX`).
4. **Automated Verification**:
   - Real-device test suite (`scripts/test_real_device_multilingual_privacy_e2e.mjs`) passing 36/36 checks.
   - Full verification suites passing 100% across localization completeness, consistency, runtime switching, voice mapping, and core sync pipelines.
