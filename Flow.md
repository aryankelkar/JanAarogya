# Jan-Aarogya — Master System Workflow & Execution Flows

> **Production Architecture Truth:** All workflows operate offline-first with immediate local SQLite persistence, version-aware FIFO sync queue ingestion, and RLS-protected Supabase Realtime synchronization.

---

## 1. Master Longitudinal Clinical Workflow (End-to-End)

```
                    ┌─────────────────────────────────────────────────┐
                    │ ASHA Field Worker Login                         │
                    │ StaffLoginScreen ➔ authService.signInWithEmail  │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 1: 3-Step Field Enrollment                 │
                    │ RegisterPatientScreen ➔ generatePatientID()     │
                    │ patientRepository.create() ➔ SQLite patients    │
                    │ Unique ID: JA-RG-XXXXXX + Salted SHA-256 PIN    │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 2: Clinical Vitals & Symptom Intake        │
                    │ RecordVitalsScreen ➔ encounterRepository        │
                    │ Atomic Write: encounters, vitals, symptoms      │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 3: Multi-Factor Rule-Based Triage          │
                    │ riskEngine.evaluateRisk({ vitals, symptoms })   │
                    │ Computes: Tier (Low/Med/High/Emergency), Action │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 4: Facility Referral Creation              │
                    │ CreateReferralScreen ➔ referralRepository.create│
                    │ Atomic: referrals (status='Created'), history   │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 5: Bidirectional Sync & Realtime Channel   │
                    │ syncEngine.pushMutations() ➔ Supabase referrals │
                    │ realtimeService.ts ➔ Doctor Facility Queue      │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 6: Doctor Intake & Consultation            │
                    │ DoctorReferralQueueScreen ➔ updateStatus()      │
                    │ Transition: Created ➔ Accepted ➔ Reached ➔      │
                    │ Consulted ➔ WriteRx ➔ Follow-up Scheduled       │
                    └────────────────────────┬────────────────────────┘
                                             │
                                             ▼
                    ┌─────────────────────────────────────────────────┐
                    │ Step 7: Referral Completion & Care Journey      │
                    │ transition('Completed') ➔ Care Gap Evaluator    │
                    │ CareJourneyScreen ➔ Observable Dynamic Update   │
                    └─────────────────────────────────────────────────┘
```

---

## 2. Concrete Workflow Execution Traces

### Workflow A: ASHA-Assisted Patient Enrollment & PIN Creation
1. **Trigger Screen**: `RegisterPatientScreen.tsx`
2. **Component / Hook**: `handleCompleteEnrollment()`
3. **Identity & Crypto**:
   - `generatePatientIdentifier('RG')` in `src/core/patientIdGenerator.ts` ➔ generates `JA-RG-XXXXXX`.
   - `generateSalt()` + `hashPin(pin, salt)` in `src/core/pinCrypto.ts` ➔ salted SHA-256 (1,000 rounds).
4. **Service / Repository**: `patientRepository.create()` in `src/storage/repositories/patientRepository.ts`.
5. **Local SQLite Persistence**: `INSERT INTO patients` with `patient_identifier`, `pin_hash`, `pin_salt`, `demographics` JSON.
6. **Sync Queue Mutation**: `syncQueueRepository.enqueue()` ➔ `INSERT INTO sync_queue (entity_type='patients', operation='insert')`.
7. **Remote Store**: Supabase `public.patients` table with unique constraint on `patient_identifier`.
8. **RLS Authorization**: `registered_by_asha_id = auth.uid()` or assigned catchment policy.
9. **UI Reaction**: `patientRepository.emitPatientEvent({ type: 'created' })` ➔ `PatientListScreen.tsx` automatically refreshes.

---

### Workflow B: Patient Dual-Identifier Login & Care Journey Access
1. **Trigger Screen**: `PatientLoginScreen.tsx`
2. **Component / Hook**: `useAuth.loginWithPatientId({ patientIdentifier, pin })` OR `useAuth.loginWithPhoneAndPin({ phone, pin })`.
3. **Service Layer**:
   - `authService.signInWithPatientId()` / `authService.signInWithPhoneAndPin()` in `src/services/authService.ts`.
   - `patientAuthService.loginWithPatientIdAndPin()` / `patientAuthService.loginWithPhoneAndPin()` in `src/services/patientAuthService.ts`.
4. **Repository Queries**:
   - Option A: `patientRepository.getByIdentifier(patientIdentifier)` in `src/storage/repositories/patientRepository.ts`.
   - Option B: `patientRepository.getByContactNumber(phone)` in `src/storage/repositories/patientRepository.ts`.
5. **Security & Lockout Validation**:
   - Checks `isAccountLocked(lockoutUntil)` in `src/core/pinCrypto.ts` (5 failed attempts ➔ 15-minute temporary lockout).
   - Verifies constant-time salted hash `verifyPin(pin, salt, hash)`.
   - On single patient match: resets failed counter via `recordAuthAttempt(patientId, true)`.
   - On multiple shared-phone dependents: returns `requiresFamilySelection: true` ➔ `FamilyMemberSelectorModal.tsx` prompts for explicit profile selection and server-side authorization confirmation.
6. **Secure Session Persistence**: Persists patient token and identity in `expo-secure-store`.
7. **Session Store**: `useSessionStore.getState().setUserProfile({ id, role: 'patient', name })` + `setActivePatientId(patientId)`.
8. **Navigation Resolution**: `RootNavigator.tsx` resolves `currentRole === 'patient'` ➔ renders `PatientNavigator` (`CareJourney`, `Referrals`, `Reminders`, `Profile`).

---

### Workflow C: Healthcare Staff Authentication & Server-Side Role Resolution (ASHA / Doctor / Admin)
1. **Trigger Screen**: `StaffLoginScreen.tsx`
2. **Component / Hook**: `useAuth.loginWithEmail({ email, password })`
3. **Service Layer**: `authService.signInWithEmail()` in `src/services/authService.ts`.
4. **Supabase Auth Ingestion**: `supabase.auth.signInWithPassword({ email, password })` ➔ authenticates user credentials and returns session JWT.
5. **Authoritative Profile Query**:
   - `supabase.from('profiles').select('*').eq('id', auth.uid()).single()`
   - Strictly extracts `role` (`asha`, `doctor`, `admin`), `facility_id`, `assigned_catchment`, `assigned_block`, `administrative_scope`.
   - If profile or role is unassigned, authentication is rejected with an administrative notice.
6. **Secure Session Persistence**: Persists staff token and verified `User` object in `expo-secure-store`.
7. **Session Store**: `useSessionStore.getState().setUserProfile({ id, role, name, facilityId, assignedCatchment, assignedBlock })`.
8. **Navigation Resolution**: `RootNavigator.tsx` strictly routes:
   - `role === 'asha'` ➔ `AshaNavigator` (`PatientsList`, `RegisterPatient`, `CareGaps`, `Profile`)
   - `role === 'doctor'` ➔ `DoctorNavigator` (`ConsultQueue`, `ReferralTracking`, `Profile`)
   - `role === 'admin'` ➔ `AdminNavigator` (`AdminOverview` - restricted system management)

---

### Workflow C: Clinical Visit, Vitals & Risk Triage
1. **Trigger Screen**: `RecordVitalsScreen.tsx`
2. **Component / Hook**: `handleSaveEncounter()`
3. **Triage Engine**: `riskEngine.evaluateRisk({ vitals, symptoms })` in `src/features/triage/riskEngine.ts`.
4. **Repository**: `encounterRepository.createEncounter()` in `src/storage/repositories/encounterRepository.ts`.
5. **Atomic SQLite Transaction**:
   - `INSERT INTO encounters (patient_id, type='triage', performed_by, facility_id, version=1)`
   - `INSERT INTO vitals (systolic_bp, diastolic_bp, heart_rate, sp_o2, temperature_fahrenheit, glucose)`
   - `INSERT INTO symptoms (description, severity, duration_days)`
   - `INSERT INTO sync_queue` (3 mutation records in single atomic block).
6. **UI Reaction**: Screen immediately confirms save (0ms network dependency) and navigates to `CareJourneyScreen.tsx` or `CreateReferralScreen.tsx`.

---

### Workflow D: Closed-Loop Referral Lifecycle (7-Step Finite State Machine)
1. **Creation**:
   - `CreateReferralScreen.tsx` ➔ `referralRepository.create()`.
   - SQLite: `referrals (status='Created')` + initial `referral_status_history` entry.
   - Enqueues `sync_queue` item with `version = 1`.
2. **Outbound Push & Realtime Broadcast**:
   - `syncEngine.pushMutations()` pushes record to Supabase `public.referrals`.
   - Supabase Realtime channel `postgres_changes` on `referrals` broadcasts event to receiving facility doctor.
3. **Doctor Intake (DoctorReferralQueueScreen.tsx)**:
   - Doctor views prioritized queue sorted by Urgency / Triage score.
   - Doctor taps "Accept Referral" ➔ `referralRepository.updateStatus(id, 'Accepted', docId, 'doctor')`.
   - `referralStateMachine.canTransition('Created', 'Accepted')` validates forward transition.
   - Appends normalized row in `referral_status_history`.
4. **Subsequent Status Progression**:
   - `Accepted` ➔ `Patient Reached` (Intake verified).
   - `Patient Reached` ➔ `Consulted` (Doctor clinical consultation completed).
   - `Consulted` ➔ `WriteRx` (`prescriptionRepository.create()`) + Follow-up (`followupRepository.create()`).
   - Follow-up completed ➔ `Completed` (Referral cycle closed).
5. **UI Reaction**: `referralRepository.subscribe()` immediately re-renders ASHA `ReferralTrackingScreen`, Doctor `DoctorReferralQueueScreen`, and Patient `CareJourneyScreen`.

---

### Workflow E: Real-Time Patient Profile Editing
1. **Trigger**: `CareJourneyScreen.tsx` ➔ Taps "Edit Demographics" ➔ opens `EditPatientModal.tsx`.
2. **Field Boundaries Enforced**:
   - *Patient-Editable*: Language preferences, approved contact numbers.
   - *ASHA-Managed*: Verified demographics (First/Last Name, Age, Gender, Village, Address, ABHA ID).
   - *System-Generated (Read-Only)*: `patient_identifier` (`JA-RG-XXXXXX`), internal UUID, version.
3. **Repository**: `patientRepository.update(id, { demographics })`:
   - Increments `version = version + 1`.
   - Updates local SQLite `patients` table.
   - Atomically enqueues `sync_queue` mutation (`operation='update'`).
4. **UI Reaction**: `patientRepository.emitPatientEvent({ type: 'updated' })` triggers:
   - `CareJourneyScreen.tsx`: updates patient identity card in place with 0ms delay.
   - `PatientListScreen.tsx`: refreshes patient card and village filter chips.
   - `DoctorReferralQueueScreen.tsx`: updates patient demographic cache.
5. **Sync & Propagation**: When online, `syncEngine` pushes updated version to Supabase. Other connected devices receive `postgres_changes` via `realtimeService.ts` and merge via `patientRepository.applyRemoteUpdate()`.

---

### Workflow F: Version-Aware Conflict Quarantine (CONFLICT_FLAG)
1. **Scenario**: Device A (offline) edits Patient Village to "Shivajinagar". Device B (offline) edits same Patient Village to "Kashele". Both records have local `version = 5`.
2. **Reconnection**: Device A connects and pushes mutation. Remote record becomes `version = 6`.
3. **Device B Ingestion**:
   - Device B attempts to push its mutation with `version = 5`.
   - `syncEngine.pushSingleItem()` queries remote version (`remoteRecord.version = 6 > localVersion = 5`).
   - Detects concurrency collision: returns `{ isConflict: true }`.
4. **Quarantine Action**:
   - `syncQueueRepository.markConflict(itemId, 'Remote record version ahead of local')`.
   - Preserves both payloads in SQLite for clinical review without dropping data.
   - `useSessionStore.getState().setConflictCount(count)`.
   - Non-blocking: subsequent unrelated items in the queue continue processing.

---

### Workflow G: Statewide Maharashtra Geographic Cascading & Facility Discovery
1. **Geographic Hierarchy Structure**:
   - State: `Maharashtra`
   - Divisions (6): `Konkan`, `Pune (Western Maharashtra)`, `Nashik (North Maharashtra)`, `Chhatrapati Sambhajinagar (Marathwada)`, `Amravati (Western Vidarbha)`, `Nagpur (Eastern Vidarbha)`.
   - Districts (36): All 36 official districts indexed with 2-4 letter regional codes (e.g. `PUN`, `RGD`, `RTG`, `NSK`, `CSN`, `NGP`, `KOL`, `NAN`).
   - Talukas & Localities: Data-driven cascading taluka datasets per district.
2. **Patient Registration Cascading Flow (`RegisterPatientScreen.tsx`)**:
   - Step 1: Demographics (First Name, Last Name, Age, Gender).
   - Step 2: Location Selector:
     - User selects Maharashtra District from searchable modal (`geographicRepository.getDistricts()`).
     - Talukas dynamically populate for selected district (`geographicRepository.getTalukas(district)`).
     - User selects Taluka and inputs Village / Locality + Address landmark.
   - Step 3: Assigned Patient ID auto-prefixes regional code (e.g. `JA-PUN-XXXXXX`, `JA-RGD-XXXXXX`, `JA-NGP-XXXXXX`), and user configures private 6-digit PIN.
3. **Data-Driven Referral Facility Discovery (`CreateReferralScreen.tsx`)**:
   - Referring facility (source) loads from ASHA's sub-centre / catchment.
   - Destination facility dynamically discovered via `facilityRepository.getReferralDestinations(patientDistrict, sourceFacilityId)`.
   - Query filters higher-tier healthcare facilities (`phc`, `chc`, `sub_district_hospital`, `district_hospital`) within the patient's district, supplemented by statewide medical colleges and tertiary civil hospitals.
   - Referral record stores exact `toFacilityId` and `toFacility` metadata without hardcoding single-block presets.

---

### Workflow H: Admin Provisioning, Lifecycle & Governance Flow
1. **Admin Authentication**:
   - Healthcare Administrator authenticates via official email + password (`profiles.role = 'admin'`).
   - Admin Navigator mounts `AdminDashboardScreen` with live aggregate queries (`getSystemMetrics()`).
2. **Doctor Onboarding Flow (`CreateDoctorScreen.tsx`)**:
   - Step 1: Admin inputs Full Name, Official Email, Phone, Specialization, and selects assigned CHC/SDH/DH facility.
   - Step 2: System generates unique Doctor ID (`JA-DOC-XXXXXX`) and presents review summary.
   - Step 3: Admin confirms ➔ calls `create-staff-account` Edge Function ➔ creates Supabase Auth user, writes `public.profiles`, and records `ADMIN_CREATED_DOCTOR` in `audit_events`.
   - Step 4: Doctor receives invitation email with account setup link to configure their private password.
3. **ASHA Onboarding Flow (`CreateASHAWorkerScreen.tsx`)**:
   - Step 1: Admin inputs Name, Phone, and cascades Maharashtra District ➔ Taluka ➔ Catchment Village + Sub-Centre.
   - Step 2: System generates ASHA ID (`JA-ASHA-XXXXXX`).
   - Step 3: Admin confirms ➔ calls `create-staff-account` Edge Function ➔ persists account & logs `ADMIN_CREATED_ASHA`.
4. **Staff Lifecycle Management (`UserDetailsScreen.tsx`)**:
   - Status transitions (Active ➔ Suspended ➔ Deactivated) execute via `manage-staff-account` Edge Function.
   - Deactivated accounts are immediately blocked from logging in.
   - All historical clinical records signed by the deactivated clinician remain 100% intact and linked to patient histories.
   - Tamper-evident `ADMIN_DEACTIVATED_ACCOUNT` audit log is appended immutably.

---

### Workflow I: Statewide Facility Ingestion, Multi-Filter Discovery & Referral Pathway Flow
1. **Controlled Ingestion & Validation Pipeline (`src/core/facilityImportPipeline.ts`)**:
   - Master dataset (`MAHARASHTRA_VERIFIED_FACILITY_DATA`) is ingested.
   - Raw records pass mandatory name checks, district validation across all 36 Maharashtra districts, and type mapping across 21 healthcare tiers.
   - Quarantines duplicate fingerprints `(normalized_name, district, taluka, type)` and official code collisions (`MH-...`).
   - Computes data quality metrics (approved counts, breakdowns by district/type/ownership).
2. **Offline-First SQLite Seeding (`facilityRepository.seedDefaultFacilities()`)**:
   - Approved records are upserted into local SQLite `facilities` table.
   - Multi-column indexes ensure 0ms query latency for complex multi-filter discovery.
3. **Multi-Filter Facility Discovery Flow (`FacilityDiscoveryScreen.tsx`)**:
   - User inputs free-text query (name, code, district).
   - Filters by District (all 36 districts or specific district).
   - Filters by Ownership (`All`, `Government`, `Private`).
   - Filters by Facility Tier (`Medical Colleges / GMCH`, `District Hospitals`, `Sub-District Hospitals / CHCs`, `PHCs`, `Specialized Hospitals`).
   - Filters by Verified Services (24/7 Emergency, Maternal Care, Telemedicine, Pharmacy, Ambulance).
   - Live Results display verified capability badges and truthful operational status.
4. **Referral Destination Discovery (`facilityRepository.getReferralDestinations()`)**:
   - Evaluates patient location and referring tier.
   - Excludes inactive, under-construction, or temporarily closed facilities.
   - Returns eligible secondary and tertiary facilities for structured clinical transfer.

---

### Workflow J: Multilingual Language Switching & Voice Guidance Flow
1. **Trigger Screen**: `LanguageSwitcher` in `ProfileScreen.tsx` or `AppHeader.tsx`.
2. **Execution Sequence**:
   - User selects language (`en` ➔ English, `hi` ➔ `हिंदी`, `mr` ➔ `मराठी`).
   - `languageService.setLanguage(lang)` updates in-memory locale and persists to SQLite (`app_settings`) and `AsyncStorage`.
   - `languageService` dispatches subscriber notification to `useLocalization` hooks.
   - `voiceService` onLanguageChange listener halts any currently active TTS audio to prevent bilingual audio collision.
   - UI re-renders instantaneously with 0ms delay and zero layout shifting.
3. **Spoken Audio Guidance Flow (`AudioGuidanceButton.tsx`)**:
   - User taps audio guidance button on `PatientNextStepCard` or `TimelineEventCard`.
   - Component requests `voiceService.speak(textToSpeak)`.
   - `voiceService` resolves BCP-47 locale (`hi-IN` / `mr-IN` / `en-IN`), checks mutex lock, and invokes `ExpoSpeech.speak()`.
   - Button renders pulsing audio state; second tap invokes `voiceService.stop()` for immediate interruption.

---

### Workflow K: Longitudinal Care Journey & Privacy Sanitization Flow
1. **Timeline Aggregation (`encounterRepository.getCareJourneyTimeline(patientId)`)**:
   - Local SQLite queries fetch Encounters, Vitals, Symptoms, Prescriptions, Diagnostics, and Referrals.
   - Aggregates events into reverse-chronological array.
2. **Performer Sanitization & Privacy Shield**:
   - Line 666 inspects `enc.performed_by` and `enc.actor_type`.
   - Raw UUIDs (`[0-9a-f]{36}`) are strictly filtered out; summary formatted as `"Conducted by Medical Officer"` or `"Conducted by ASHA Worker"`.
   - Official staff identifiers (`JA-DOC-XXXXXX`) are preserved.
3. **Presentation & Demographics Privacy**:
   - `CareJourneyScreen.tsx` renders patient header with masked contact number (`+91 66*** ***11`) for patient self-view.
   - `TimelineEventCard` renders localized event titles, badges, and compact `AudioGuidanceButton`.
