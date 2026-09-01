# Jan-Aarogya: Forensic Localization & Voice Gap Audit

## 1. Executive Summary
This forensic audit categorizes all discovered user-facing, spoken, clinical, and internal technical strings across the Jan-Aarogya platform. It explicitly documents what has been translated, what must remain in English, what must remain canonically untranslated to protect database/API integrity, and what voice-friendly adaptations have been implemented.

---

## 2. Classification Matrix of Discovered Strings

### Category 1: MUST TRANSLATE (User-Facing Presentation)
- **Authentication**: Sign-in tabs, helper texts, PIN guidance, welcome cards, family profile selector.
- **Patient Journey**: Next step action cards, timeline summaries, emergency instructions, prescription view.
- **ASHA Field Operations**: Patient registration, vital signs entry, triage alerts, care gaps worklist.
- **Doctor Workflow**: Referral queue status, patient intake dialogs, fallback routing modal, diagnostic orders.
- **System Synchronization**: Sync hub, offline alerts, queue counters.
- **Accessibility**: Screen reader hints, speaker action labels, button descriptions.
- **Total Keys Migrated**: 260 keys in canonical `en.ts`, with 100% parity in `hi.ts` and `mr.ts`.

### Category 2: SHOULD REMAIN ENGLISH (Clinical & Technical Precision)
- **Medical Standard Units**: `mmHg`, `SpO2`, `bpm`, `°F`, `mg/dL`, `Rx`.
- **Administrative Terms**: Supabase, PostgreSQL, SQLite, RLS, FHIR, Sync Engine.
- **Doctor Specialized Terms**: Medical Officer, Investigation, Differential Diagnosis.

### Category 3: MUST REMAIN CANONICAL / NEVER TRANSLATE (Database & Identity Safety)
- **Patient Identifiers**: `JA-THN-XXXXXX`, `JA-RG-XXXXXX`.
- **Staff Identifiers**: `JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`, `JA-ADM-XXX`.
- **Facility IDs**: `fac_karjat_sdh`, `fac_khandas_phc`, `fac_kashele_chc`.
- **Database Column Names**: `systolic_bp`, `diastolic_bp`, `pin_hash`, `to_facility_id`.
- **Referral FSM Domain States**: `Created`, `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Consulted`, `Treatment`, `Follow-up`, `Completed`.
- **Sync States**: `idle`, `syncing`, `success`, `partial_failure`, `failed`, `offline`.

### Category 4: CLINICAL TERMINOLOGY REVIEWED
- Role-sensitive entries in `src/localization/clinicalTerminology.ts`:
  - Patients see simple colloquial Hindi/Marathi (e.g. `मरीज`, `डॉक्टर जांच चालू है`).
  - Doctors see precise clinical English paired with regional translations (e.g. `In Consultation (परामर्श चालू)`).

### Category 5: VOICE-FRIENDLY ACOUSTIC ADAPTATIONS
- Expanded Blood Pressure: `BP: 140/90 mmHg` $\rightarrow$ `Blood pressure is 140 over 90 millimeters of mercury` (EN) / `रक्तचाप 140 बटा 90 है` (HI) / `रक्तदाब 140 छेद 90 आहे` (MR).
- Stripped UUIDs: Internal GUIDs are omitted from voice synthesis to prevent acoustic confusion for rural citizens.
