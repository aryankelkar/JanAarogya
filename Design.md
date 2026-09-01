# Jan-Aarogya — Design

Status: Living document. Design principles first, screen-level detail grows
as screens are built.

---

## 1. Design Principles

```
Clarity → Trust → Speed → Accessibility → Low cognitive load
```

A visually impressive interface that makes a healthcare workflow harder to
understand is a failure, regardless of polish. Every screen should be
answerable at a glance: *what is this, what's its status, what do I do next.*

Design for the actual user: low digital literacy, local-language readers,
ASHA-assisted workflows, older users, small/low-end screens, and
intermittent connectivity — not for a best-case, high-literacy, always-online
user.

## 2. Visual Language

- **Color is never the only signal.** Every status (synced/pending, referral
  stage, risk tier) is communicated by icon + label + color together.
- **Semantic color palette (draft, to refine with real screens):**
  - Green — completed / synced / low risk
  - Amber — pending / syncing / medium risk
  - Red — urgent / error / high risk / emergency
  - Blue — informational / in progress
- High contrast, limited palette — avoid decorative color that competes with
  status color.
- Generous spacing over dense layouts; one primary action per screen where
  possible.

## 3. Typography

- A typeface with solid Devanagari + Latin script support (e.g., Noto Sans)
  so Hindi/Marathi and English render consistently — no separate font
  pipeline per language.
- Minimum 16sp for body text; respect the device's system font-scaling
  setting rather than fighting it.
- Avoid long unbroken paragraphs — short lines, clear headings, chunked
  content.

## 4. Core Components

- **Buttons:** large touch targets (44–48dp minimum height), clear label text
  (not icon-only for primary actions)
- **Inputs:** always labeled, generous touch area, inline validation errors
  in plain language (not error codes)
- **Cards:** patient card, referral card, appointment card — consistent
  layout so a user learns the pattern once
- **Status badges:** consistent shape/position across the app for sync
  status, referral stage, and risk tier
- **Navigation:** bottom tabs for primary navigation within a role; avoid
  deep hierarchical menus
- **Forms:** progressive/chunked (e.g., patient registration in short steps),
  not one long overwhelming form
- **Alerts/modals:** used sparingly; reserved for genuinely blocking
  decisions or emergency escalation, not routine confirmations
- **Loading / empty / error / success states:** every screen that fetches or
  submits data defines all four explicitly — no screen ships with only the
  "happy path" state designed

## 5. Offline & Sync Indicators

A persistent, unobtrusive indicator (not a blocking modal) shows:
- Current connectivity state
- Number of items pending sync
- Last successful sync time

This is always visible where relevant, since "am I offline and does that
matter right now" is a constant, real question for this app's users.

## 6. AI-Generated Content Indicators

Any AI-generated content (a risk-engine flag, later an AI case summary) is:
- Visually distinct (e.g., a consistent icon + subdued/dashed-border
  treatment), never styled identically to clinician-confirmed data
- Always labeled "AI suggestion" or equivalent, never presented as fact
- Always paired with the underlying reason ("flagged because: SpO2 88%,
  reported fever") — never a bare score

## 7. Accessibility

- Screen-reader labels on interactive elements
- Touch targets sized for field use (not seated-at-a-desk precision)
- Avoid relying on gesture-only interactions with no visible affordance
- Error messages describe what happened and what to do, in plain language
- Support system text scaling

## 8. Key Screens (initial set — template extends to further screens as built)

### Patient Registration (ASHA-assisted)
- **Purpose:** create a new patient record
- **User:** ASHA worker (primary), patient (may be present/assisting)
- **Entry point:** "Register Patient" from ASHA home
- **Main actions:** enter demographic info, save (works offline)
- **Data shown:** form fields, save confirmation
- **States:** empty form, validation errors, offline-save success, synced
  confirmation (later)
- **Errors:** validation errors inline; never a raw failure with no
  explanation
- **Navigation:** returns to patient list / care journey on save
- **Edge cases:** duplicate patient (same name/village) — flagged for
  ASHA review, not silently merged or silently allowed

### Triage / Vitals Entry
- **Purpose:** record vitals/symptoms and see the resulting risk tier
- **User:** ASHA worker or doctor
- **Entry point:** from a patient's care journey, "Add Visit"
- **Main actions:** enter vitals/symptoms, submit
- **Data shown:** input fields, resulting tier + triggered rules
- **States:** entering, calculated (with explanation shown), saved
- **Errors:** out-of-range vital values flagged before submission
- **Navigation:** returns to care journey with the new encounter visible
- **Edge cases:** missing/incomplete vitals — engine should state what's
  missing rather than guessing

### Referral Tracking
- **Purpose:** view/update a referral's status
- **User:** ASHA worker, patient (view), doctor (update)
- **Entry point:** from care journey or a referral list
- **Main actions:** view status history, advance status (role-permitted
  only)
- **Data shown:** current stage, full history, involved facilities
- **States:** each of the seven closed-loop stages, plus a distinct visual
  state for a stalled/care-gap referral
- **Errors:** invalid transition attempt explained, not just blocked
- **Navigation:** links back to the patient's full care journey
- **Edge cases:** referral stalled past threshold — visually flagged as a
  care gap, not just quietly sitting in its last state

### Doctor Case View
- **Purpose:** give a doctor the relevant history before/during consultation
- **User:** Doctor
- **Entry point:** from doctor's queue/referral list
- **Main actions:** review history, respond (text/store-and-forward),
  prescribe, update referral status, schedule follow-up
- **Data shown:** relevant vitals/symptoms/history/prior encounters,
  risk-engine flag if present (clearly labeled)
- **States:** loading history, ready, sending response, sent/queued (if
  offline)
- **Errors:** clear indication if patient/data is only partially available
  (e.g., not yet synced)
- **Navigation:** back to doctor's queue after action
- **Edge cases:** patient offline at time of doctor's response — message
  queued for delivery on next patient/ASHA sync

### ASHA Household View *(Phase 2 feature — documented for architectural continuity, not built in MVP)*
- **Purpose:** see health needs across a household
- **User:** ASHA worker
- Deferred; noted here only so the data model (household reference on patient) isn't designed to preclude it later.

### Patient Login (Patient ID + PIN)
- **Purpose:** secure, cellular-carrier-independent patient login
- **User:** Patient / Family Member
- **Screen:** `PatientLoginScreen.tsx`
- **Fields:** Patient ID (e.g. `JA-RG-482917`), 6-digit numeric PIN (password masked with eye toggle)
- **Error Handling:** Generic invalid credential messages; explicit countdown timer on 15-minute temporary lockout
- **ASHA Assisted Path:** Direct action to find ASHA worker for forgotten ID or PIN reset

### Demographic Profile Editor (EditPatientModal)
- **Purpose:** authorized ASHA / Doctor updates to verified patient demographic records
- **User:** ASHA worker, Doctor
- **Visual Boundaries:**
  - *System Identifier Box (Immutable)*: Prominently displays Patient ID (`JA-RG-XXXXXX`) with blue shield badge and explanation that clinical records remain permanently linked.
  - *Field Inputs*: First Name, Last Name, Age, Gender selector, Quick Village Chips (`Khandas`, `Shivajinagar`, `Kashele`, `Bhivpuri`, `Tiware`, `Karjat Town`), Village text input, Mobile Number, ABHA ID.
- **Micro-Interactions**: Instant local save with green confirmation banner and zero-delay UI update across all active screens.

### Admin Operations Console Design
- **Purpose:** Centralized administrative control over health workers, facilities, and system security
- **User:** Healthcare Administrator
- **Screens:**
  - `AdminDashboardScreen`: Real-time operational cards (Patients, Doctors, ASHAs, Facilities, Referrals, Sync Queue), Quick Action buttons (`+ Add Doctor`, `+ Add ASHA`, `+ Add Patient`), Operations Grid (`Users`, `Facilities`, `Catchments`, `System Health`, `Audit Logs`).
  - `AdminUsersScreen`: Search & filter tabs (`All`, `Patients`, `ASHA`, `Doctors`, `Admins`), unified list cards with role/status badges, instant search across Name, ID, Phone, Email.
  - `CreateDoctorScreen` & `CreateASHAWorkerScreen`: 2-step onboarding wizards with auto-generated identifiers (`JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`), facility picker, and cascading Maharashtra District ➔ Taluka ➔ Village catchment selector.
  - `UserDetailsScreen`: Staff credential and status inspector, facility reassignment modal, status switcher (Active / Suspended / Deactivated), and tamper-evident audit history.
  - `FacilityManagementScreen`: Maharashtra statewide facility network directory across all 5 tiers with Add Facility modal.
  - `CatchmentManagementScreen`: Interactive taluka-wise ASHA catchment allocation console.
  - `SystemHealthScreen`: SQLite table row metrics, sync queue diagnostics, and storage verification.
  - `AuditLogScreen`: Searchable, filterable append-only audit trail with JSON metadata inspector.

### Multilingual UI & Voice Design Specifications
- **Script Harmony**: Uniform font metrics and line heights across Latin and Devanagari scripts to prevent vertical layout shifting during runtime language switching between English, Hindi (`हिंदी`), and Marathi (`मराठी`).
- **Dynamic Action Button Labels**: Action buttons and banners dynamically reflect current localization state (e.g. `URGENT ACTION` ➔ `जरूरी कार्रवाई` / `तातडीची कृती`, `View Referral Pass` ➔ `रेफरल पास देखें` / `रेफरल पास पहा`).
- **AudioGuidanceButton (`AudioGuidanceButton.tsx`)**:
  - Compact circular or pill button with audio waveform / speaker icon and dynamic label (`Listen` / `सुनें` / `ऐका`).
  - Active audio pulse indicator during speech output.
  - Tapping toggles between play and instant stop.
  - Automatically cancels playback when the user toggles application language.
- **ReferralStatusStepper (`ReferralStatusStepper.tsx`)**:
  - Three-tier visual progression:
    1. *Completed Chips*: Green checkmark chips with timestamp for past milestones.
    2. *Current State Card*: Prominent card with active pulsing cyan/blue dot, large localized stage name (`अस्पताल निर्देशित`, `स्वीकृत`, `मरीज पहुँचा`, etc.), step description, and `CURRENT STEP` badge.
    3. *Upcoming Progression*: Muted arrow-delimited sequence indicating remaining hospital milestones.
- **Privacy-Preserving Card Headers**:
  - Care Journey timeline cards display clean clinical designations (`Conducted by Medical Officer` / `डॉक्टर द्वारा जांच` or `JA-DOC-XXXXXX`) with 0 raw hex UUIDs.
  - Patient contact numbers in self-view are masked (`+91 66*** ***11`).
