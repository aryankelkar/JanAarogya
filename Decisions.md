# Jan-Aarogya — Decisions

This is the decision log. Do not delete a historical decision — mark it
`Replaced` or `Deprecated` and explain why if it changes.

---

## Decision: Backend Platform — Supabase

### Date
Project initialization

### Context
The mobile client needs a backend for auth, cross-device sync target, and
authorization, but the team is small and should not spend the MVP budget
building and operating a custom server.

### Decision
Use Supabase (Postgres + Auth + Storage + Realtime + Row Level Security +
Edge Functions) as the backend.

### Alternatives
- Custom Node/Express + Postgres — full control, but the team would build
  auth, authorization, storage, and realtime from scratch
- Firebase (Firestore) — document model fits this relational, multi-role
  access pattern (patient↔ASHA↔doctor↔facility, append-only referral
  history) poorly
- Appwrite — viable open-source alternative, smaller ecosystem

### Reasoning
Patient/referral/encounter data is inherently relational; Postgres models it
directly. RLS maps directly onto the four roles without a hand-rolled
authorization layer. Auth/Storage/Realtime being built-in removes a large
chunk of infrastructure the team would otherwise have to build and operate.

### Tradeoff
Some vendor dependency (mitigated: Supabase is open source and
self-hostable if data residency becomes a hard requirement). Custom
server-side logic goes into Postgres functions/Edge Functions rather than a
fully custom app server.

### Impact
Architecture.md §3, §5, §6; all `services/` code targets the Supabase
client.

### Status
Accepted

---

## Decision: Local Storage — expo-sqlite + Hand-Rolled Sync Queue (not WatermelonDB)

### Date
Project initialization

### Context
Offline-first is a hard MVP requirement (§22 of the source spec). Needed: a
local, structured, relational store plus a mechanism to reconcile with the
backend when connectivity returns.

### Decision
Use `expo-sqlite` as the source of truth for offline domain data, with a
hand-rolled `sync_queue` table and sync engine.

### Alternatives
- WatermelonDB — purpose-built for exactly this offline-sync use case, but
  adds a sync-framework learning curve and additional native configuration
- Realm — comparable concerns, plus less certainty around long-term Expo
  compatibility given its ownership changes

### Reasoning
MVP's sync scope is modest (a handful of entity types, last-write-wins with
an audit trail is acceptable for non-clinical-transition fields). A simpler,
fully-understood custom sync queue is easier for a small team to debug than
adopting a larger sync framework before it's clear the complexity is needed.

### Tradeoff
If the number of syncable entities or conflict complexity grows
significantly, this hand-rolled approach may need to be replaced with
WatermelonDB or similar. This decision should be revisited if that happens —
noted explicitly so a future session doesn't have to rediscover the
tradeoff.

### Impact
Architecture.md §7, §8; Phases.md Phase 2.

### Status
Accepted

---

## Decision: State Management — Zustand (no Redux, no React Query in MVP)

### Date
Project initialization

### Context
Needed: small global app state (session, connectivity, sync status,
language) — most domain data lives in SQLite via repositories, not in a
client-side cache.

### Decision
Use Zustand for global ephemeral state. Do not add React Query/TanStack
Query in MVP — there is no online-only reference-data screen yet that would
benefit from it.

### Alternatives
- Redux Toolkit — more boilerplate than this app's state surface justifies
- Context + useReducer — viable but Zustand offers equivalent simplicity
  with less ceremony
- React Query — reconsider in Phase 9+ if reference-data (facility lists,
  medicine catalogs) screens are added

### Reasoning
Per Rules.md's dependency strategy: don't add a dependency before there's a
real need for it.

### Tradeoff
None significant; revisit if the global-state surface grows substantially.

### Impact
Architecture.md §2.

### Status
Accepted

---

## Decision: Triage/Risk Engine — Rule-Based, Not ML/LLM (for MVP)

### Date
Project initialization

### Context
The source spec calls this feature "AI Risk Analysis" / "AI-Assisted
Triage." A trained ML model or LLM-based classifier is one interpretation of
"AI" here; a deterministic rule engine is another.

### Decision
Implement MVP triage as a transparent, rule-based scoring engine (pure
TypeScript function, no I/O), not a trained model.

### Alternatives
- Trained ML classification model — requires training data the project does
  not have, is harder to audit/explain, and cannot run reliably offline
  without bundling a model runtime
- LLM-based risk assessment — has the same offline problem (requires a
  network call) plus explainability/hallucination risk for a safety-relevant
  function

### Reasoning
The MVP's triage must work fully offline (hard requirement). A rule engine
is explainable (shows exactly which rule fired), auditable, and safe by
construction — it cannot "hallucinate" a risk score. This is also directly
supported by the source spec's own AI Rules (§21/§13 Rules.md): AI must
assist, preserve source information, and avoid unsupported claims — a
transparent rule set satisfies this far more naturally than a black-box
model would.

### Tradeoff
Rule-based scoring is less sophisticated than a trained model and requires
clinically-reviewed thresholds (an open item — see Memory.md) rather than
being learned from data. This is an acceptable and, for a safety-critical
frontline tool, arguably preferable tradeoff for MVP.

### Impact
Architecture.md §9; Phases.md Phase 4; Rules.md §AI Rules.

### Status
Accepted

---

## Decision: Teleconsultation MVP Scope — Text + Store-and-Forward Only

### Date
Project initialization

### Context
The source spec describes a full video→audio→text→store-and-forward
fallback ladder as part of MVP teleconsultation.

### Decision
Implement only the Text and Store-and-Forward channels in MVP. Design a
`ConsultationChannel` abstraction so Audio/Video can be added later without
redesigning the feature, but do not build them now.

### Alternatives
- Build live video for MVP using a vendor SDK (Daily.co, Agora — not yet
  evaluated) — technically possible, but adds a real-time infrastructure
  dependency and vendor cost/evaluation the MVP doesn't need to prove the
  core healthcare journey
- Build audio-only calling for MVP — still requires acceptable connectivity
  at both ends simultaneously, which is exactly the condition this app's
  users often lack

### Reasoning
The MVP's stated purpose (per the source spec's own "Most Important Rule")
is to prove the core healthcare journey loop, not to build a polished
video-calling product. Text and store-and-forward both ride on the existing
offline-sync engine (Phase 2) with no new real-time infrastructure, and
work correctly even when the two parties are never online at the same
moment — which matches the target environment better than live video would.

### Tradeoff
A live demo expecting video will not see it in MVP. This expectation should
be set explicitly with stakeholders before Phase 6 begins.

### Impact
Architecture.md §10; Phases.md Phase 6.

### Status
Accepted

---

## Decision: Phase Reordering — Offline Data Layer Before Patient Records

### Date
Project initialization

### Context
The source spec's suggested phase order placed "Patient Records" (Phase 2)
before "Offline-First Data + Sync" (Phase 3).

### Decision
Reorder so the offline-first local storage and sync foundation (now Phase
2) comes before Patient Records (now Phase 3).

### Alternatives
- Follow the source spec's suggested order literally

### Reasoning
Patient Records is the first feature that persists real data. Building it
against a database/sync layer that doesn't exist yet — or retrofitting
offline support onto it afterward — directly contradicts the source spec's
own architectural principle (§22): offline is a fundamial requirement, not a
feature bolted on later. The source spec explicitly permits deviating from
its suggested phase order when a better dependency-driven order exists
(§14: "Do NOT blindly follow this order").

### Tradeoff
None identified — this is a strict improvement given the stated
requirements.

### Impact
Phases.md (full renumbering from the source spec's suggested order).

### Status
Accepted

---

## Decision: Phase 0 Foundation Architecture & Security Baseline

### Date
Phase 0 Implementation

### Context
Phase 0 requires establishing the project skeleton, role navigation, type definitions, and security baselines without building premature feature logic.

### Decision
1. Implemented strict TypeScript configuration (`tsconfig.json`) and configured path alias `@/*`.
2. Created a sanitized logging utility (`src/core/logger.ts`) that recursively redacts sensitive PII and health keywords (vitals, symptoms, abhaId, phone, tokens, etc.) before emitting logs, satisfying Rules.md §1 & §4.
3. Implemented semantic theme tokens in `src/core/theme.ts` adhering strictly to Design.md §2 (Green, Amber, Red, Blue) and accessibility standards (min 48dp touch targets, ≥16sp typography).
4. Configured role-scoped navigators (Patient, ASHA, Doctor, Admin) switched dynamically via `useSessionStore` with interactive dev controls for verification.
5. Provisioned `supabase/schema.sql` defining 13 core domain entities with Row Level Security (RLS) enabled on every table by default.

### Alternatives
- Hardcoding log statements with `console.log` — rejected due to risk of leaking health data in production/dev logs.
- Monolithic navigator — rejected because role-specific navigation trees reduce cognitive overload and maintain strict separation of concerns.

### Impact
`src/core/`, `src/components/`, `src/types/`, `supabase/schema.sql`, and all subsequent phases.

### Status
Accepted

---

## Decision: Phase 1 Authentication Strategy & Secure Token Persistence

### Date
Phase 1 Implementation

### Context
Users belong to four distinct roles (Patient, ASHA, Doctor, Admin) operating in environments with intermittent connectivity. Tokens and credentials must be stored securely according to Rules.md §4.

### Decision
1. Implemented dual authentication paths in `authService.ts`: Phone/OTP for frontline users (ASHA workers and patients) and Email/Password for clinical/administrative staff (Doctors and Admins).
2. Enforced secure token storage using `expo-secure-store` for JWTs and user profiles (`AUTH_TOKEN_KEY`, `AUTH_USER_KEY`). Explicitly prohibited `AsyncStorage` for auth data.
3. Implemented Zod boundary schemas (`authSchemas.ts`) to validate phone numbers, OTP formats, and email credentials before processing.
4. Provided quick demo role presets for immediate offline field testing and verification across all 4 role navigators.
5. Integrated startup session restoration and reactive navigation gating in `RootNavigator.tsx`.

### Alternatives
- Storing tokens in `AsyncStorage` — rejected because AsyncStorage is unencrypted and violates security rules for healthcare platforms.
- Single auth method (email only) — rejected because frontline ASHA workers and rural patients require mobile phone/OTP authentication.

### Impact
`src/services/authService.ts`, `src/features/auth/`, `src/core/navigation/RootNavigator.tsx`, and subsequent data-sync phases.

### Status
Accepted

---

## Decision: Hackathon Scope Narrowing

### Date
Phase 2 Completion / Phase 3 Preparation

### Context
Jan-Aarogya is being built for a hackathon submission rather than an immediate commercial App Store / Play Store release. The project has a fixed timeline and judging format focused on verifying the frontline rural healthcare continuity problem and offline-first synchronization.

### Decision
Apply targeted scope narrowing across non-core and infrastructure-heavy areas:
1. **Phase 9 (Facility / Public Health Features):** Deferred entirely out of hackathon scope. The frontline patient↔ASHA↔doctor loop takes precedence over enterprise analytics.
2. **Phase 1 (Authentication):** Simplified to Email/Password, mocked Phone/OTP, and demo role presets. No commercial SMS OTP gateway (Twilio/MSG91) is integrated.
3. **Phase 4 (AI-Assisted Triage):** Risk engine thresholds are explicitly designated as illustrative rule-of-thumb heuristics (adapted from standard public health references such as WHO/IMCI guidelines) and transparently disclosed as decision support, rather than blocked on formal clinical panel review.
4. **Phase 8 (Multilingual):** Localization is narrowed to full English, Hindi, and Marathi coverage on the core demo path screens (Auth, Registration, Timeline, Triage, Referral, Prescriptions).
5. **Phase 10 (Demo Polish + Reliability):** Re-focused from production store deployment to delivering a rock-solid standalone Android APK (`eas build --profile preview --platform android`) that reliably executes the offline journey with device connectivity disabled.

### Alternatives
- **Keep Full Production Scope:** Building full commercial SMS gateways, production enterprise analytics, full clinical panel sign-offs, and store deployment. Rejected because it introduces excessive third-party points of failure (venue Wi-Fi, SMS latency, unfinished secondary dashboards) and distracts from perfecting the core offline care journey.

### Reasoning
Hackathon judging specifically rewards an airtight, working, end-to-end demonstration of the core value proposition — offline patient registration, transparent triage, closed-loop referral tracking, and seamless background sync — rather than breadth of half-finished enterprise features.

### Tradeoff
The codebase will not be immediately deployable to commercial production without subsequent post-hackathon milestones:
- Integrating a production SMS provider (e.g. MSG91 / Twilio)
- Convening a formal clinical panel to validate vital/symptom triage thresholds
- Conducting full medical linguistic review across 100% of ancillary screens
- Designing and implementing a dedicated facility/health administrator web dashboard

### Status
Accepted

---

## Decision: Closed-Loop Referral Finite State Machine & Append-Only Audit

### Date
Phase 5 Implementation

### Context
Referrals between rural sub-centres, PHCs, and CHCs suffer from loss to follow-up. Statuses can be dropped or silently overwritten without clinical accountability.

### Decision
1. Implemented a strict finite state machine (`referralStateMachine.ts`) enforcing valid lifecycle progression: `Created` ➔ `Accepted` ➔ `Patient Reached` ➔ `Consulted` ➔ `Treatment` ➔ `Follow-up` ➔ `Completed`. Illegal forward jumps or backward moves throw runtime validation errors.
2. Maintained an immutable, append-only `status_history` JSON array in SQLite and PostgreSQL recording `{ status, changedBy, role, timestamp, notes }` for every transition.

### Alternatives
- Mutable single status column — rejected because it loses historical provenance and prevents auditability.

### Status
Accepted

---

## Decision: Structured Multi-Item Digital Prescriptions over Freeform Text

### Date
Phase 6 Implementation

### Context
Handwritten or freeform text prescriptions cause medication confusion, dosage errors, and non-adherence in rural communities.

### Decision
Prescriptions require structured line items (`medicineName`, `dosage`, `frequency` like `1-0-1`, `durationDays`, `instructions`) validated by Zod at creation boundary, and rendered as discrete interactive cards in the Care Journey.

### Alternatives
- Freeform clinical notes field — rejected due to medication ambiguity and inability to drive automated text-to-speech instructions.

### Status
Accepted

---

## Decision: On-Device Dynamic Care-Gap Detection over Server-Only Cron

### Date
Phase 7 Implementation

### Context
Detecting stalled referrals (>3 days) and missed follow-ups is traditionally done via server cron jobs. In zero-connectivity areas, ASHA workers need care-gap detection immediately on-device without cloud round-trips.

### Decision
Implemented a pure TypeScript rule engine (`careGapEngine.ts`) executing directly against local SQLite records on-demand whenever the ASHA opens the task list or sync occurs.

### Alternatives
- Server-side only scheduled Edge Function — rejected because frontline ASHAs in remote villages without signal would not receive updated care gaps until returning to town.

### Status
Accepted

---

## Decision: On-Device Text-to-Speech via expo-speech for Low-Literacy Accessibility

### Date
Phase 8 Implementation

### Context
A large proportion of rural patients have low literacy and cannot read digital prescription text or triage summaries on screens.

### Decision
Integrated on-device `expo-speech` with calibrated Indian speech accents (`hi-IN`, `mr-IN`, `en-IN`) and 0.9x playback rate to read prescriptions, triage advice, and care events aloud with zero cloud dependency.

### Alternatives
- Cloud TTS APIs (Google Cloud TTS / AWS Polly) — rejected because they fail when offline in remote villages.

### Status
Accepted

---

## Decision: Standalone Android APK Preview Build Configuration & Offline Demo Seeder

### Date
Phase 10 Implementation

### Context
Live hackathon presentations often suffer from venue Wi-Fi congestion or Metro dev-server disconnections.

### Decision
1. Configured `eas.json` `preview` profile with `android.buildType: "apk"` for direct standalone sideloading.
2. Built `demoDataSeeder.ts` to populate rich rural patient scenarios (Sunita Patil, Ramesh Jadhav, Laxmi Shinde) with a single tap in the app.

### Alternatives
- Relying on Expo Go and local Metro bundler — rejected due to instability during live judging.

### Status
Accepted

---

## Decision: Decoupled Patient Identity & Shared-Family Phone Model

### Date
2026-08-28 (Phase 0 Transition)

### Context
In rural communities, an entire household often shares a single mobile phone number. Forcing `patients.id = auth.uid()` breaks dependent care management (e.g. parent managing children and elderly dependents).

### Decision
1. Decoupled `patients.id` from `auth.uid()`.
2. Created `account_patients` mapping table linking an authenticated phone/user account to multiple patient profiles with explicit `relationship` designations (`self`, `spouse`, `child`, `parent`, `dependent`).
3. Supabase PostgreSQL is the authoritative cloud store for `account_patients`, while SQLite holds the offline working representation.
4. Created `IOtpProvider` with `MockOtpProvider` for local dev/demo testing and `SupabasePhoneOtpProvider` for production.

### Status
Accepted

---

## Decision: Typed Relational Columns for Core Clinical Data & Normalized Referral Status History

### Date
2026-08-28 (Phase 0 Transition)

### Context
Storing vitals, symptoms, and demographics as untyped JSON blobs in SQLite and Postgres prevents performant indexing, SQL-level constraints, and direct triage rule evaluation. Similarly, storing referral status transitions in a JSONB array prevents queryability and granular RLS audit policies.

### Decision
1. Implemented typed relational columns for `patients` (demographics), `vitals` (BP, heart rate, SpO2, blood glucose, temperature), and `symptoms` (severity, duration).
2. Retained targeted JSONB strictly for dynamic line items (prescription items, rule evaluation triggers, audit metadata).
3. Replaced `referrals.status_history JSONB` with a normalized `referral_status_history` table for append-only state transition auditing.
4. Added a lightweight `audit_events` table for system and clinical event tracing.

### Status
Accepted

---

## Decision: Supabase Auth for Staff & IOtpProvider Abstraction for Patient Identity

### Date
2026-08-28 (Phase 2 Implementation)

### Context
Prototype architecture relied on synthetic JWT tokens and hardcoded demo credentials (`DemoPass2026!`). Production security requires authenticated Supabase sessions for staff (ASHA, Doctor, Admin) derived directly from `public.profiles` with verified facility assignments, while patients authenticate through mobile OTP.

### Decision
1. Implemented real Supabase Auth (`supabase.auth.signInWithPassword` and `supabase.auth.signUp`) for Doctor, Admin, and ASHA staff.
2. Introduced `IOtpProvider` with:
   - `MockOtpProvider` for offline development, rapid field testing, and offline evaluation.
   - `SupabasePhoneOtpProvider` for live SMS OTP delivery through Supabase Auth.
3. Automatically resolved linked dependent profiles via `accountPatientRepository.getPatientsByAccountId()` upon patient login.
4. Bound session state dynamically in `useSessionStore` (`userId`, `userName`, `facilityId`, `assignedBlock`, `activePatientId`).
5. Isolated `DevRoleSwitcher` and demo presets strictly behind `__DEV__` guard.

### Status
Accepted

---

## Decision: Bidirectional Synchronization with Version Conflict Preservation & Distinct Error States

### Date
2026-08-28 (Phase 3/4/5 Implementation)

### Context
Offline health workers in remote sub-centres and villages frequently modify clinical records while disconnected. When multiple actors (e.g. ASHA and Doctor) modify the same record asynchronously, naive last-write-wins (LWW) silently destroys vital signs, triage assessments, or referral updates.

### Decision
1. **Outbound FIFO Push**: Pushes queued mutations in chronological order with version headers.
2. **Version Conflict Flagging**:
   - Compares local entity version with remote version before applying upserts.
   - If remote version > local mutation base version, flags the item with `CONFLICT_FLAG` in `sync_queue` and logs in `sync_log`.
   - Never silently overwrites conflicting clinical changes. Conflicted items are quarantined for clinical review without blocking subsequent unrelated queue items.
3. **Inbound Watermark Cursor Pull**:
   - Queries remote changes updated since `lastWatermarkCursor` (paginated `limit 50`).
   - Automatically merges clean remote changes while protecting locally dirty rows in `sync_queue`.
4. **Distinct Error States**:
   - `RETRYABLE_NETWORK_ERR`: Network offline/timeouts (retries with backoff).
   - `AUTH_EXPIRED`: 401/403 session expiration (pauses sync and notifies user).
   - `CONFLICT_FLAG`: Version divergence (quarantines for review).
   - `PERMANENT_VALIDATION_ERR`: Schema/payload corruption (marked permanent, excluded from retries).
5. **Human-Friendly Sync Status**:
   - Real-time `SyncStatusBar` translates technical queue metrics into clear visual states.

### Status
Accepted

---

## Decision: Phase 8 Premium UI & Experience Polish

### Date
2026-08-28 (Phase 8 Execution)

### Context
Frontline healthcare workers (ASHAs) operate outdoors in bright sunlight, while rural patients frequently have low literacy levels and require accessible multimodal guidance. The interface must be visually stunning, high-contrast, and responsive while strictly respecting PRD.md boundaries.

### Decision
1. **Design System & Elevation**: Upgraded design tokens in `theme.ts` with crisp subtle shadows, refined typography hierarchies, and high-contrast semantic color pairs.
2. **Accessible Multimodal Support**: Integrated one-tap Text-to-Speech (TTS) audio narration with animated playback state across clinical timeline events and triage cards.
3. **Transparent Decision Support**: Enhanced `RiskAssessmentCard` and `RecordVitalsScreen` with real-time rule explanations and stage-specific danger meters.
4. **Closed-Loop Visual Tracking**: Maintained strict 5-stage referral progress steppers (`Created` ➔ `Accepted` ➔ `Patient Reached` ➔ `Consulted` ➔ `Completed`) across doctor and patient views.

### Status
Accepted


---

## Decision: Phase 7 Real-Data End-to-End Product Validation Methodology

### Date
2026-08-28 (Phase 7 Execution)

### Context
Merely passing TypeScript compilation and localized unit tests does not prove that the end-to-end healthcare journey functions seamlessly across auth, offline writes, triage, referral FSM, doctor intake queues, prescriptions, follow-ups, and bidirectional sync.

### Decision
1. Established a 25-point automated and manual validation suite (`phase7EndToEndValidation.ts`).
2. Implemented dedicated isolated test fixtures (`VALIDATION_FIXTURES` with `val_test_*` prefixes), strictly barring demo data from being used as validation evidence.
3. Created an in-app test console (`ValidationRunnerScreen.tsx`) guarded under `__DEV__` to allow instant on-device execution.
4. Audited all 25 checkpoints: Staff Auth, Patient Mock OTP, Session Recovery, Real Patient/Encounter/Vitals creation, Transparent Triage, Referral FSM, Doctor Intake, Prescriptions, Follow-ups, Care Gaps, Inbound/Outbound Sync, Offline Resilience, Retry Backoff, Version Conflict Quarantine, Tombstones, RLS Adversarial Checks, Cross-Role Access, and Idempotent Mutations.

### Status
Accepted

---

## Decision: Production Mobile Layout & Icon System Architecture

### Date
2026-08-28 (App Layout & Icon System)

### Context
Individual screens had ad-hoc layout containers, varying headers, and raw emoji/unicode glyphs rather than a coherent design system with guaranteed 48dp touch targets and role-specific bottom navigators.

### Decision
1. **Universal Layout Primitives**: Created `AppShell` (safe area, status bar, compact sync indicator), `AppHeader` (compact 56dp title, back button, patient context, actions), `ScreenContainer` (standardized 16dp responsive grid with keyboard avoidance), `StickyActionBar` (pinned CTA bar above bottom tabs), `Section` / `SectionHeader` (grouped field cards), and `StateViews` (`EmptyState`, `LoadingState`, `ErrorState`).
2. **Unified Semantic Icon System**: Implemented `AppIcon` (wrapping `@expo/vector-icons/Ionicons` with typed semantic names and active/inactive filled/outline behaviors) and `IconButton` (minimum 48x48dp accessible touch target with accessibility labels and pressed states).
3. **Role-Specific Bottom Navigation**:
   - ASHA: `Patients` | `Register` | `Care Gaps` | `Profile`
   - Doctor: `Queue` | `Referrals` | `Profile`
   - Patient: `My Care` | `Referrals` | `Reminders` | `Profile`
4. **Zero-Emoji Healthcare Standard**: Replaced all emojis and Unicode characters across all screens, cards, steppers, and navigators with crisp, semantic vector icons.

### Status
Accepted

---

## Decision: Unified Supabase Patient & Staff Auth, Contextual Catchment RLS & Shared-Family Onboarding

### Date
2026-08-28 (Unified Auth & Security Upgrade)

### Context
Evaluated whether to introduce Firebase Phone Auth with a custom serverless JWT minting bridge for patient authentication. Identified significant security and complexity risks: double attack surface, exposed JWT signing secrets in edge functions, and token revocation lag.

### Decision
1. **Single Identity Provider**: Unified all authentication under native Supabase Auth (Email/Password for Staff, SMS OTP for Patients).
2. **`IPatientAuthProvider` Interface**: Established clean abstraction with `MockPatientAuthProvider` strictly for `__DEV__` and `SupabasePatientAuthProvider` for production. Mock provider is never an automatic production fallback.
3. **Hardened ASHA Operational Catchment**: Eliminated blanket facility access. ASHAs are contextually authorized strictly for explicitly assigned patients (`assigned_asha_id = auth.uid()`) or patients within their explicit village catchment (`patients.village = profiles.assigned_catchment`).
4. **Zero Clinical Access for Admin**: Enforced `has_patient_access() = FALSE` for the `admin` role, preventing non-clinical administrators from reading individual health records.
5. **Shared-Family Onboarding & Unlinked State**:
   - `UnlinkedPatientScreen`: When a verified phone account has no linked clinical files, displays structured ASHA-assisted registration guidance instead of creating phantom records.
   - `FamilyMemberSelector`: Demographic confirmation modal allowing instant switching between household dependents on shared mobile phones.

### Status
Accepted

---

## Decision: Authentication Milestone Freeze & Production UI/UX Baseline

### Date
2026-08-28 (Authentication Baseline Freeze)

### Context
Authentication UI/UX was upgraded from prototype/demo interfaces to a calm, trustworthy, production-grade healthcare mobile design. A milestone freeze is required to prevent continuous redesigns and enforce strict production healthcare invariants.

### Invariants & Rules Enforced
1. **No Public Privileged Role Selection**: Eliminated public UI role tabs. Public users can never self-register or select Administrator, Doctor, or ASHA roles.
2. **Authoritative Backend Derivation**: Client UI never asserts roles. The server-side `public.profiles` table authoritatively determines role, facility, and operational catchment via `SECURITY DEFINER` helpers.
3. **Clean Two-Step Patient OTP**: Mobile number entry (`+91`) followed by 6-box numeric verification with 30s countdown resend. No visible mock OTP in production UI.
4. **Dedicated Staff Login**: Official email/password authentication with show/hide password toggle and administrator contact notices.
5. **No Phantom Patient Records**: Verified unlinked phones show guided ASHA instructions in `UnlinkedPatientScreen`. No arbitrary patient creation.
6. **Demographic Safety Confirmation**: Switching family members in `FamilyMemberSelector` requires explicit demographic confirmation before switching active records.
7. **Zero Prototype/Demo Clutter**: No "Quick Demo", no mock hints, no sync queue badges on auth screens, no emojis. 100% semantic `AppIcon`.
8. **Scope Freeze**: From this baseline forward, only functional, security, accessibility, layout, and performance defects will be addressed. No architectural or stylistic rewrites.

### Status
Accepted (FROZEN)

---

## Decision: Patient Authentication Migration — Patient ID + Salted 6-Digit PIN (No SMS OTP)

### Date
2026-08-28

### Context
Rural healthcare deployments in India encounter severe cellular carrier delivery failures, recurring per-SMS carrier costs, expired OTP timeouts in low-connectivity areas, and shared-family phones where multiple relatives use the same SIM card.

### Decision
Migrate patient authentication completely away from SMS phone OTPs:
1. **Human-Readable Unique Patient ID (`JA-RG-XXXXXX`)**: Assigned at enrollment by the ASHA worker, uniquely identifying the individual independently of phone numbers.
2. **Cryptographic Salted 6-Digit PIN**: The patient creates a secret 6-digit PIN on the device. Stored solely as a salted SHA-256 hash (1,000 rounds of key-stretching). Zero plaintext PIN storage or logging.
3. **Rate Limiting & Lockout**: 5 consecutive failed attempts trigger an automatic 15-minute temporary lockout.
4. **ASHA-Assisted PIN Reset**: In-person assisted PIN reset modal on the ASHA worker's device without exposing the PIN to the ASHA worker.

### Tradeoff
Eliminates SMS-based phone possession checks during login.
*Mitigation:* Handled via in-person ASHA community enrollment, duplicate demographic checks, and controlled in-person PIN reset.

### Status
Accepted

---

## Decision: Immediate SQLite Persistence, Observable Repositories & Real-Time Sync Consistency

### Date
2026-08-28

### Context
In offline-first healthcare operations, UI actions must never block waiting for network responses. Furthermore, when changes occur locally or arrive from Supabase Realtime / inbound sync, all listening UI components across roles must update immediately without requiring app restarts or manual cache busting.

### Decision
1. **Single Source of Truth Flow**: `Supabase/PostgreSQL (Remote Authority) ➔ SQLite (Local Offline Cache) ➔ Repository ➔ State / View Model ➔ UI`.
2. **Immediate Local Persistence**: Every mutation (patient edit, vitals intake, referral creation) writes directly to SQLite and atomically enqueues a versioned item in `sync_queue`.
3. **Observable Repositories**: `patientRepository`, `referralRepository`, and `encounterRepository` implement a reactive event bus (`subscribe`, `subscribeToPatient`). Local writes and inbound remote merges immediately notify active UI screens with 0ms delay.
4. **Local-First with Background Remote Freshness**: On screen mount, local SQLite data renders immediately, followed by an asynchronous background freshness check to Supabase.
5. **Version-Aware Conflict Quarantine (`CONFLICT_FLAG`)**: Concurrency collisions between offline devices are quarantined with `CONFLICT_FLAG` and preserved for clinical review without dropping data or stalling the queue.

### Status
Accepted

---

## Decision: Role-Based Multi-User Architecture — One Unified Application with Authoritative Server-Side Role Resolution

### Date
2026-08-28

### Context
Jan-Aarogya connects three primary frontline participants: Patients, ASHA Workers, and Doctors (plus restricted System Administrators). Each role requires distinct workflows, dashboards, navigation structures, and data visibility, yet all operate on the exact same longitudinal clinical journey and database tables.

### Decision
1. **One Unified Codebase**: Maintain a single React Native Expo codebase sharing domain types, SQLite storage, repositories, sync engine, Supabase backend, RLS policies, and design tokens rather than three fragmented applications.
2. **Server-Side Authoritative Role Resolution**: Staff role (`asha`, `doctor`, `admin`), assigned facility, and operational catchment are determined strictly by verified records in `public.profiles` on Supabase Auth. Never trust client-selected role buttons or parameters.
3. **Dual-Identifier Patient Authentication**: Patients log in via Patient ID (`JA-RG-XXXXXX`) OR Registered Mobile Number (`+91XXXXXXXXXX`) + 6-digit PIN. Households with shared mobile phones use `FamilyMemberSelectorModal` with explicit demographic confirmation backed by `account_patients` server-side authorization.
4. **Dedicated Role Navigators**: `PatientNavigator` (My Care, Referrals, Reminders, Profile), `AshaNavigator` (Patients, Register, Care Gaps, Profile), `DoctorNavigator` (Queue, Referrals, Profile), and `AdminNavigator` (Facility Overview, System Metrics, Staff Provisioning).
5. **No Mock Clinical Data**: All screens query actual SQLite/Supabase repositories and render truthful empty states when 0 records exist.

### Tradeoff
Role-specific navigation and strict RLS require disciplined route management and permission verification.
*Mitigation:* Handled via clean `RootNavigator` routing based on validated `currentRole` in `useSessionStore` and RLS matrix on PostgreSQL.

### Status
Accepted

---

## Decision: Statewide Maharashtra Geographic Reference Architecture & Data-Driven Facility Discovery

### Date
2026-08-28

### Context
Jan-Aarogya is designed as a state-wide public healthcare platform across Maharashtra. The application previously had hardcoded single-district presets (e.g. Karjat, Raigad) in several screens. A robust, normalized geographic reference system covering all 36 districts across all 6 administrative divisions is required to support patient registration and dynamic referral routing statewide.

### Decision
1. **Statewide Normalized Reference Hierarchy**:
   - Covers all 36 districts and representative talukas across the 6 administrative divisions (Konkan, Western Maharashtra, North Maharashtra, Marathwada, Western Vidarbha, Eastern Vidarbha).
   - Structured in `src/core/geographicData.ts` and queried local-first via `src/storage/repositories/geographicRepository.ts`.
2. **Data-Driven Patient Registration**:
   - `RegisterPatientScreen.tsx` uses progressive cascading selection: `District ➔ Taluka ➔ Village / Locality ➔ Nearest Facility`.
   - Generates regional Patient IDs (e.g. `JA-PUN-XXXXXX`, `JA-RGD-XXXXXX`, `JA-NGP-XXXXXX`) while accepting standard `JA-PAT-XXXXXX`.
3. **Data-Driven Referral Routing & Facility Discovery**:
   - `facilityRepository.getReferralDestinations(district, currentFacilityId)` queries legitimate referral destinations according to healthcare tier hierarchy (`phc`, `chc`, `sub_district_hospital`, `district_hospital`) and geographic jurisdiction.
   - `CreateReferralScreen.tsx` dynamically discovers and groups destination facilities rather than relying on hardcoded hospital names.

### Status
Accepted

---

## Decision: Admin Management Layer, Privileged Edge Functions & Zero Clinical Access

### Date
2026-08-28

### Context
Allowing authorized healthcare administrators to manage staff accounts, statewide facilities, village catchments, and system health from inside the mobile application without exposing the Supabase Dashboard or the Supabase service-role key to the client.

### Decision
1. **Zero Client Service-Role Privileges**: The mobile bundle never possesses the Supabase service-role key. All privileged administrative mutations execute via serverless Deno Edge Functions (`create-staff-account` and `manage-staff-account`).
2. **Server-Side Authorization**: Edge functions verify that the caller's JWT has `profiles.role = 'admin'` before performing privileged operations (`auth.admin.createUser`, `profiles.update`, `audit_events.insert`).
3. **Admin Zero Clinical Access**: Administrators manage staff and facility networks, but database RLS policy `has_patient_access()` evaluates to `FALSE` for `admin` role, ensuring zero access to individual patient medical records or clinical notes.
4. **Staff Identification Standard**: Generates standard human-readable identifiers (`JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`, `JA-ADM-XXXXXX`) via `src/core/staffIdGenerator.ts`.
5. **Truthful Aggregate Metrics**: System counters and diagnostic dashboards originate strictly from live SQLite / Supabase queries. Zero mock statistics.
6. **Append-Only Tamper-Evident Auditing**: Administrative mutations are recorded immutably in `audit_events` and viewable in `AuditLogScreen`.

### Status
Accepted

---

## Decision: Maharashtra Healthcare Facility Network Ingestion, Multi-Tier Hierarchy & Truthful Resource Modeling

### Date
2026-08-28

### Context
A scalable, verified statewide reference network was required across all 36 Maharashtra districts covering all public health facilities (GMCs, District Hospitals, SDHs, CHCs, PHCs, Sub-Centres, and Specialized Institutions) with verifiable government provenance and offline queryability, while strictly forbidding fabricated facility, bed, or medicine stock records.

### Decision
1. **Controlled Ingestion & Deduplication Pipeline (`src/core/facilityImportPipeline.ts`)**:
   - Validates mandatory attributes, verifies against all 36 Maharashtra districts, and matches recognized facility tiers (`21 types`).
   - Deduplicates records via composite fingerprint `(normalized_name, district, taluka, type)` and official facility codes (`MH-...`).
   - Automatically maps 4-tier referral hierarchy ($1 = \text{Primary}$, $2 = \text{Secondary}$, $3 = \text{Tertiary}$, $4 = \text{Specialized}$).
2. **Official Verified Master Dataset (`src/core/maharashtraFacilityData.ts`)**:
   - Complete 36-district representation seeded from Maharashtra Public Health Department, DMER, and NHM directories with complete source URLs and dates.
3. **Truthful Resource Modeling Invariant**:
   - Sanctioned bed capacities are reported strictly from official gazettes; live bed availability and medicine stocks display truthful `"Bed availability not currently available"` and `"Medicine availability not currently available"`.
4. **Referral Routing Invariant**:
   - Inactive, under-construction, or temporarily closed facilities are strictly excluded from active referral pathway discovery in `facilityRepository.getReferralDestinations()`.
5. **Offline-First SQLite Caching & Proximity Calculation**:
   - Normalized 38-column `facilities` schema with 4 indexes (`idx_facilities_district_taluka`, `idx_facilities_type`, `idx_facilities_ownership_status`, `idx_facilities_code`).
   - Local Haversine formula calculation for offline distance sorting without continuous cloud GPS API dependencies.

### Status
Accepted

---

## Decision: Centralized Production Multilingual Localization Architecture (373 Typed Keys, 100% Parity)

### Date
2026-08-31

### Context
A unified multilingual user experience was required across English, Hindi (`हिंदी`), and Marathi (`मराठी`) for rural patients, ASHA field workers, and medical officers without creating parallel translation libraries, ad-hoc string tables, or hardcoded screen fallbacks, while preserving canonical ASCII database enums and FHIR clinical standards.

### Decision
1. **Single Canonical English Source of Truth (`src/localization/translations/en.ts`)**:
   - 373 typed keys defined under structured namespaces (`common`, `roles`, `auth`, `navigation`, `patient`, `profile`, `careSummary`, `reminders`, `nextStep`, `careJourney`, `vitals`, `triage`, `referrals`, `prescriptions`, `diagnostics`, `careGaps`, `sync`, `admin`, `safetyAndConsent`, `accessibility`, `documents`).
   - Strict TypeScript schema enforcement (`TranslationSchema = typeof en`) guaranteeing 100% key parity across `hi.ts` and `mr.ts`.
2. **Dynamic Runtime Switching & Offline Persistence (`languageService.ts`)**:
   - Instant in-memory language switching without restarting the app or re-rendering entire navigation stacks.
   - Persistent storage in SQLite (`app_settings`) and `AsyncStorage`.
   - Observer pattern notifying listening UI hooks (`useLocalization.ts`).
3. **Presentation-Boundary Separation**:
   - SQLite tables, PostgREST API queries, and domain enum values (`Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Treatment`, `Follow-up`, `Completed`) remain strictly canonical ASCII.
   - Translation occurs exclusively at the presentation boundary via `t()`, `getClinicalTerm()`, and `mapErrorToMessage()`.

### Status
Accepted

---

## Decision: Centralized Text-to-Speech (TTS) Voice Service & Language-Switch Interruption

### Date
2026-08-31

### Context
Low-literacy rural patients require audible spoken guidance for complex triage alerts, emergency actions, and medication schedules. A centralized voice abstraction was required to avoid fragmented speech libraries, coordinate locale-specific speech engines, prevent audio overlapping, and halt speech when the user switches languages.

### Decision
1. **Authoritative Centralized Voice Service (`src/services/voiceService.ts`)**:
   - Single abstraction wrapping `expo-speech` with robust BCP-47 locale resolution (`en` ➔ `en-IN`, `hi` ➔ `hi-IN`, `mr` ➔ `mr-IN`).
   - Legacy audio services (`speechService.ts`) converted to thin compatibility delegates forwarding to `voiceService`.
2. **Active Speech Interruption on Language Switch**:
   - `voiceService` registers an active listener with `languageService`. If audio is playing when a user selects a different language, ongoing speech is immediately cancelled to prevent cross-language audio confusion.
3. **Reentrancy Locking & Audio Collision Prevention**:
   - An internal atomic speaking flag cancels existing speech before beginning a new phrase.
4. **Reusable AudioGuidanceButton Component (`AudioGuidanceButton.tsx`)**:
   - Embedded across `PatientNextStepCard`, `TimelineEventCard`, and clinical guides with dynamic localized labels (`Listen` / `सुनें` / `ऐका`).

### Status
Accepted

---

## Decision: Zero-UUID Technical Exposure & Patient Privacy Masking

### Date
2026-08-31

### Context
Real-device field testing revealed technical identifier leakage where internal Supabase Auth UUIDs (e.g. `8b3d9eed-4e59-4592-9e99-77b6f80539d3`) were rendered directly to patients in timeline event summaries (`Conducted by DOCTOR (UUID)`). Additionally, shoulder-surfing privacy required contact number masking.

### Decision
1. **Performer Display Sanitization (`encounterRepository.ts`)**:
   - Line 666 timeline summary generator sanitizes `performed_by` UUIDs. Raw hex UUID patterns (`[0-9a-f]{36}`) are filtered out and replaced with clean localized human-readable actor titles (`Medical Officer`, `ASHA Worker`).
   - If `performed_by` matches an official human-readable staff identifier (e.g. `JA-DOC-XXXXXX`), it is preserved for provenance.
2. **Patient Phone Number Self-View Masking**:
   - Patient contact numbers displayed in self-view are masked (`+91 66*** ***11`) in `CareJourneyScreen.tsx` and `ProfileScreen.tsx`, while clinicians with legitimate care obligations see full contact information for emergency contact.
3. **Automated Verification**:
   - Dedicated regex scanner in `test_real_device_multilingual_privacy_e2e.mjs` verifying zero UUID leaks across all rendered timeline cards.

### Status
Accepted












