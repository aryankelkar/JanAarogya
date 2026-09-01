# Jan-Aarogya — Architectural & Engineering Rules

> **Production Standard:** Strict Engineering Invariants for Offline-First Healthcare Systems.

---

## 1. Code & TypeScript Standards

- TypeScript strict mode everywhere; 0 compilation errors (`npm run ts:check`).
- Naming: `PascalCase` for components and types, `camelCase` for functions and variables, `useX` for hooks.
- Business logic never lives in components — it lives in hooks, services, rule engines, or repositories.
- Error handling: Repositories and services return typed objects; components catch and show user-friendly messages.
- No `console.log` in production code — use centralized `logger` with sensitive parameter redaction.
- Exported functions must include concise JSDoc comments explaining intent.

---

## 2. React Native & UI/UX Standards

- Functional components and hooks only — no class components.
- Safe Area insets and keyboard handling on all interactive screens.
- Use `FlatList` for dynamic lists; never map unbounded arrays inside `ScrollView`.
- Style exclusively via `StyleSheet.create` and centralized design tokens in `theme.ts`.
- Include `accessibilityLabel` and `accessibilityRole` on interactive touch targets.
- Universal vector icons (`AppIcon`) only — zero emojis or raw unicode glyphs.

---

## 3. Architecture & Data Flow Layering

```
Component (UI View Only)
   │
   ▼
Hook (Screen Orchestration)
   │
   ▼
Domain Service / Rule Engine
   │
   ▼
Repository (Observable SQLite Layer)
   │
   ▼
SQLite Database (expo-sqlite) ➔ Sync Queue ➔ Supabase
```

- **Local-First Persistence**: Every user action persists to SQLite within an atomic transaction before any network call.
- **Observable Repositories**: Repositories maintain active subscribers (`subscribe`, `subscribeToPatient`) and emit events on mutations (`create`, `update`, `applyRemoteUpdate`).
- **Data Freshness**: Local-first 0ms retrieval on mount with asynchronous background remote freshness verification.
- **Single Source of Truth**: Authoritative cloud store is Supabase/PostgreSQL; local SQLite is the offline working store. The UI never holds independent state.

---

## 4. Security & Healthcare Data Protection

- **Zero Plaintext PIN Storage / Logging**: Patient 6-digit PINs are hashed using salted SHA-256 (1,000 iterative key-stretching rounds). PINs are never stored or logged in plaintext.
- **Rate Limiting & Lockout**: 5 consecutive failed PIN attempts trigger a mandatory 15-minute temporary lockout.
- **Auth Tokens in Secure Storage**: JWT tokens stored exclusively in `expo-secure-store`.
- **Server-Side Authorization**: Supabase Row-Level Security (RLS) is the final authority. Client-side role checks are UX conveniences only.
- **Immutable Patient Identifiers**: Changing a contact phone number must NOT alter the immutable patient UUID or human-readable Patient ID (`JA-RG-XXXXXX`). Clinical history remains permanently attached to the patient UUID.
- **Field-Editing Boundaries**:
  - *Patient-Editable*: Preferred language, approved contact number.
  - *ASHA/Staff-Managed*: Verified clinical demographics (First/Last Name, Age, Gender, Village, Address, ABHA ID).
  - *System-Generated (Immutable)*: Patient ID (`JA-RG-XXXXXX`), internal UUID, version, timestamps.

---

## 5. Clinical Safety & Decision Support Rules

- AI and heuristic engines assist; they never impersonate clinical authority.
- Deterministic Triage Rule Engine (`src/features/triage/riskEngine.ts`) exposes explicit rule triggers and explanations, never an opaque score.
- Consequential clinical actions (referral acceptance, consultation sign-off, prescription generation) require explicit human clinician action.
- Conflicting offline edits are quarantined with `CONFLICT_FLAG` in `syncQueueRepository` without overwriting clinical data.

---

## 6. Role-Based Multi-User Experience Invariants

- **RULE 1**: There are three primary end-user roles: **Patient**, **ASHA Worker**, and **Doctor** (plus a restricted **Administrator** role for aggregate facility management).
- **RULE 2**: Role is derived authoritatively from authenticated server-side identity (`auth.uid() ➔ public.profiles.role`). Never trust frontend role parameters or client-side overrides.
- **RULE 3**: Patients authenticate via Patient ID (`JA-RG-XXXXXX`) OR Registered Mobile Number (`+91XXXXXXXXXX`) + 6-digit PIN.
- **RULE 4**: Healthcare staff authenticate via official email + password directly through Supabase Auth.
- **RULE 5**: ASHA workers cannot create doctor accounts or self-assign clinical privileges.
- **RULE 6**: Patients cannot create staff accounts. Public staff self-registration is strictly prohibited; staff are provisioned centrally by administrators.
- **RULE 7**: Patient ID (`JA-RG-XXXXXX`) and patient UUID are permanently immutable.
- **RULE 8**: Phone number is contact/login alias information, not patient identity. Changing a phone number must not alter UUID, Patient ID, or clinical history.
- **RULE 9**: PIN is never stored, transmitted, or logged in plaintext. Only salted SHA-256 hashes (1,000 iterative rounds) are persisted.
- **RULE 10**: Row-Level Security (RLS) is the final authorization layer. Frontend role checks are UX controls only.
- **RULE 11**: Production UI never renders mock, demo, or placeholder clinical data. A truthful empty state is rendered when 0 rows exist.
- **RULE 12**: Offline mutations must persist immediately to local SQLite in an atomic transaction before queuing.
- **RULE 13**: Workflow status in the UI must strictly reflect persisted database state. No optimistic status jumps without successful persistence.
- **RULE 14**: Referral transitions must strictly pass the finite state machine (`Created ➔ Accepted ➔ Patient Reached ➔ Consulted ➔ Treatment ➔ Follow-up ➔ Completed`).
- **RULE 15**: Real-time channel subscriptions must respect RLS scoping and never broadcast unrestricted patient records.
- **RULE 16**: Geographic hierarchy and healthcare facility routing must be data-driven and support all 36 districts of Maharashtra. The UI and repositories must dynamically filter districts, talukas, localities, and referral facilities from the database without hardcoded single-block presets.
- **RULE 17**: **Zero Service-Role Key in Mobile Client**: The Supabase service-role key must NEVER be included in the client bundle or accessible by the React Native app. All privileged provisioning executes via backend Edge Functions.
- **RULE 18**: **Admin Zero Clinical Access**: Administrators must never receive read or write access to individual medical charts, consultations, vitals, or clinical notes (`has_patient_access() = FALSE`).
- **RULE 19**: **Truthful Aggregate Diagnostics**: System diagnostics, user tables, and facility metrics must always originate from live database queries. Mock statistics (e.g. 1248, 84, 37) are strictly forbidden.
- **RULE 20**: **Append-Only Tamper-Evident Auditing**: All administrative mutations (staff creation, facility additions, status transitions, catchment assignments) must append immutable audit log entries.
- **RULE 21**: **Truthful Resource Availability Invariant**: Live hospital bed numbers and medicine stocks must NEVER be simulated with static or randomized mock numbers. If live ward-level telemetry is unintegrated, the system MUST display `"Bed availability not currently available"` and `"Medicine availability not currently available"`.
- **RULE 22**: **Operational Status Invariant in Referrals**: Inactive, under-construction, or temporarily closed facilities must NEVER be displayed as valid referral destination options in the clinical workflow. Temporarily closed facilities must explicitly state `"Currently unavailable"`.
- **RULE 23**: **Production Multilingual Localization & Key Parity**: All user-facing presentation text must resolve strictly through centralized typed translation keys (`t()`) with 100% key parity across English, Hindi (`हिंदी`), and Marathi (`मराठी`). Domain enum values, SQLite database columns, Supabase API parameters, FHIR resources, and audit codes remain strictly canonical ASCII.
- **RULE 24**: **Zero Technical Identifier & UUID Leakage**: Raw database UUIDs (e.g. `[0-9a-f]{36}`) must NEVER be exposed in patient-facing UI, timeline events, or referral tracking. Clinical actors must be rendered via clean human-friendly titles (`Medical Officer`, `ASHA Worker`) or official staff identifiers (`JA-DOC-XXXXXX`). Patient contact numbers must be masked for patient self-view.
- **RULE 25**: **Centralized Voice & Accessibility Routing**: All spoken TTS audio guidance must pass through `voiceService` with proper BCP-47 locale mapping (`en-IN`, `hi-IN`, `mr-IN`), reentrancy protection against overlapping audio, and automatic speech cancellation upon language changes.
- **RULE 26**: **Statewide Reference Provenance**: Every healthcare facility record in the database must maintain verified source attribution (`sourceName`, `sourceUrl`, `importedAt`, `verifiedAt`) connecting it to official health department directories.



