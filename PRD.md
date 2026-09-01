# Jan-Aarogya — Product Requirements Document (PRD)

Status: Living document. Update as scope evolves.

---

## 1. Problem

Rural and underserved communities face fragmented, discontinuous healthcare:

- Long travel distances to reach specialists or diagnostics
- Shortage of doctors, diagnostic equipment, and facility resources
- Patients move between Sub-Centres → PHCs → Rural Hospitals → District Hospitals
  without their medical information following them
- Referrals are made but not tracked to completion — patients get "lost" between
  facilities
- Follow-ups and care gaps (missed vaccinations, missed medicines, missed
  check-ins) go undetected
- Poor/intermittent internet connectivity makes always-online apps unusable
- Language barriers and low health literacy make medical information hard to
  understand and act on
- Frontline workers (ASHA workers) lack digital tools that work in the field,
  offline, in the local language

The core failure is **discontinuity**: information and care-status do not
travel with the patient. Jan-Aarogya exists to fix that, not to replace the
public health system.

## 2. Target Users

| User | Role in system |
|---|---|
| Patient | Receives care, may be digitally assisted by an ASHA worker |
| ASHA Worker | Registers patients, performs triage, creates referrals, works offline in the field |
| Doctor | Reviews cases, consults remotely, prescribes, schedules follow-ups |
| Public Health / Facility Administrator | Monitors referral completion, workload, care gaps (post-MVP) |

## 3. User Pain Points

**Patient:** doesn't know where their records are, doesn't understand medical
instructions, doesn't know referral status, misses follow-ups, can't reach a
doctor easily.

**ASHA Worker:** paper-based records, no offline tool, no visibility into
whether a referral was ever acted on, no structured way to flag high-risk
cases.

**Doctor:** no patient history when patient arrives from another facility,
no structured case summary, referrals arrive with no context, no way to
schedule/track follow-ups across facilities.

**Facility Administrator:** no visibility into referral backlogs, waiting
times, or care gaps across facilities they oversee (post-MVP concern).

## 4. Product Vision

A patient's healthcare journey should stay connected as they move through the
system:

```
Patient → ASHA/Local Care → Sub-Centre/PHC → Rural Hospital → District Hospital
→ Specialist → Treatment → Follow-up → Completed Care
```

Jan-Aarogya is the connective layer across this journey — offline-capable,
multilingual, and built so that a referral, once created, cannot silently
disappear.

## 5. Goals

- Give every registered patient a portable digital care record
- Make referrals a trackable, closed-loop process
- Let ASHA workers and patients operate fully offline, syncing later
- Surface high-risk patients earlier via transparent triage rules
- Let doctors understand a case quickly via a structured (not black-box) summary
- Detect and surface care gaps (missed follow-ups, referrals, vaccinations)
- Support local languages and low health literacy throughout

## 6. Non-Goals (for Hackathon MVP and near-term)

- Not a full Hospital Information System / EMR replacement
- Not replacing ASHA/PHC/district workflows — augmenting them
- Not integrating a live commercial SMS OTP gateway (uses Email/Password and mock OTP / role presets for offline/demo reliability)
- Not building live video teleconsultation in MVP (connectivity-dependent, high build cost — see Architecture.md §Teleconsultation)
- Not building the Facility/Public Health Administrator dashboard (Phase 9 is deferred entirely out of hackathon scope)
- Not pursuing ABDM/NDHM/FHIR interoperability in MVP (flagged as a future compliance track, see §14 Assumptions)
- Not implementing a trained ML risk model — triage uses transparent, explainable rule-of-thumb heuristics (e.g. WHO/IMCI-style thresholds) explicitly labeled as non-clinically-validated decision support
- Not translating all ancillary/secondary screens — full localization is narrowed to the active demo path screens (Auth, Registration, Timeline, Triage, Referral, Prescriptions)
- Not implementing maps/bed-availability/medicine-availability in MVP (depends on external data sources of uncertain reliability)

## 7. MVP Scope (Production-Hardened System)

1. **Offline-First Sync Engine**: Local SQLite with Write-Ahead Logging (WAL) + version-aware FIFO queue + 5-second automatic background sync with cloud Supabase authority.
2. **Production Multilingual Localization & Voice**: 100% parity across English, Hindi (`हिंदी`), and Marathi (`मराठी`) with 373 typed canonical keys, offline persistence, and centralized text-to-speech (TTS) voice guidance.
3. **AI-Assisted Triage & Risk Prioritization**: Rule-based, offline-capable, transparent rule-of-thumb thresholds adapted from WHO/IMCI guidelines.
4. **Teleconsultation & Clinical Intake**: Structured clinical consultation, referral triage, and store-and-forward clinical messaging.
5. **Digital Patient Records & Care Journey**: Longitudinal timeline feed of visits, vitals, triage flags, prescriptions, and referrals with zero technical UUID leakage.
6. **Closed-Loop Referral Tracking**: Strict 8-stage finite state machine (`Created` ➔ `Routed` ➔ `Accepted` ➔ `Patient Reached` ➔ `In Consultation` ➔ `Treatment` ➔ `Follow-up` ➔ `Completed`) with immutable audit trails.
7. **Care-Gap & Follow-up Detection**: Proactive identification of missed checkups, stalled referrals (> 3 days), and overdue triage reviews.
8. **Healthcare Staff & Network Administration**: In-app administrative console for provisioning Doctors (`JA-DOC-XXXXXX`), ASHA Workers (`JA-ASHA-XXXXXX`), and managing statewide 36-district Maharashtra facility hierarchies.

## 8. Future Features (Phase 2 / Phase 3+)

- Audio/video teleconsultation via a vendor SDK (WebRTC)
- Live IoT diagnostic device Bluetooth integration (pulse oximeters, ECG, BP monitors)
- Household health view (maternal/child/chronic follow-ups at household level)
- Live pharmacy inventory & ward-level bed telemetry integration
- Real-time ambulance tracking & GPS emergency dispatch integration
- ABDM / NDHM Milestone 1–3 certification with national health ID (ABHA) gateway

## 9. Functional Requirements

**Patient / Assisted Citizen**
- Register with essential demographic information offline with secret 6-digit PIN.
- Dual-identifier login via Patient ID (`JA-RG-XXXXXX`) or Registered Mobile Number (`+91XXXXXXXXXX`).
- Disambiguate multi-member households sharing a single family mobile number.
- Access longitudinal Care Journey: visits, prescriptions, referrals, follow-up schedule.
- Listen to spoken audio explanations of medical guidance in Hindi, Marathi, or English.
- View active referral pass and track hospital progression.

**ASHA Worker**
- Enroll village catchment patients offline and assign permanent Patient IDs.
- Record clinical vitals and symptoms with instant decision support.
- Create hospital referrals to appropriate tier facilities across Maharashtra.
- Resolve flagged care gaps and conduct household follow-ups.
- Reset patient 6-digit PINs in person on the field device.

**Doctor / Medical Officer**
- Review referred patient's complete longitudinal history prior to consultation.
- Perform clinical intake, acknowledge physical patient arrival, and advance referral state.
- Write digital prescriptions (Rx) and order diagnostic laboratory/radiology investigations.
- Schedule village ASHA follow-up home visits and close the referral loop.

**Administrator**
- Provision staff accounts (`JA-DOC-XXXXXX`, `JA-ASHA-XXXXXX`, `JA-ADM-XXXXXX`) via secure serverless Edge Functions.
- Map and manage public healthcare facilities across all 36 districts and 6 administrative divisions.
- Allocate village catchments and inspect system health diagnostics without patient chart privacy breaches.

**System Engine**
- Automatic 5-second background synchronization scheduler with reentrancy protection and offline durability.
- Single source of truth: PostgreSQL master on cloud, SQLite working store locally.
- Strict data privacy: Zero raw hex UUIDs or unmasked personal numbers exposed in patient-facing UI.

## 10. Non-Functional Requirements

- **Offline-First Durability**: 100% of core clinical and registration workflows operate with zero internet connectivity using SQLite WAL mode.
- **Multilingual UI & Voice**: Full UI translation across English, Hindi, and Marathi with 373 typed keys, zero fallback leaks, and localized text-to-speech audio guidance (`en-IN`, `hi-IN`, `mr-IN`).
- **Privacy & Security**: Zero plaintext PIN storage (salted SHA-256 with 1,000 iterative rounds), rate-limited authentication, zero service-role keys in client bundles, and complete raw UUID redaction from patient view.
- **Performance**: Instantaneous 0ms screen rendering from local SQLite on low-to-mid-range Android devices, with asynchronous cloud freshness verification.
- **Interoperability**: Strict domain enum canonicalization (ASCII database models) with translation at the presentation boundary.

## 11. User Stories (representative, not exhaustive)

- As an ASHA worker, I can register a new patient while offline in a village
  with no signal, and have it sync automatically once I'm back at the
  Sub-Centre.
- As an ASHA worker, I can record a patient's vitals and symptoms and see an
  immediate, explainable risk flag if something looks concerning.
- As a patient, I can see the status of my referral to the district hospital
  so I know what to do next.
- As a doctor, I can open a referred patient's case and see their relevant
  history without asking them to repeat it.
- As a doctor, I can mark a referral as "Consulted" and schedule a follow-up,
  and the ASHA worker/patient sees the update once they're back online.
- As an ASHA worker, I can see which of my registered patients have a pending
  referral or missed follow-up.

## 12. Success Criteria

- % of referrals that reach "Completed" status (closed-loop rate)
- % of patient records started at first ASHA contact vs. later
- Sync success rate and average time-to-sync after connectivity returns
- % of high-risk triage flags reviewed by a doctor within a defined window
- Reduction in doctor time-to-context at start of consultation (qualitative,
  via structured record vs. none)
- % of care gaps surfaced that are subsequently actioned

## 13. Constraints

- Hackathon submission scope: prioritization of core offline-first loop reliability and standalone APK presentation over broad enterprise features
- Small team, mobile-only client (React Native + Expo + TypeScript)
- Target devices: low-to-mid-range Android phones predominant among ASHA workers and rural patients; demo evaluated via standalone Android APK (`eas build --profile preview`)
- Intermittent/zero connectivity is the core test scenario — offline writes must succeed with zero network
- Auth uses email/password and mock OTP / demo presets to avoid live SMS gateway dependencies during judging
- No assumption of a large backend engineering team — Supabase handles cloud sync and relational coordination

## 14. Assumptions

- A Supabase backend is configured for cloud synchronization when connectivity is present
- "AI" in hackathon scope means deterministic, rule-based triage heuristics (derived from WHO/IMCI guidelines) running 100% offline, clearly labeled as non-clinically-validated decision support
- Teleconsultation focuses on store-and-forward text messages running on the sync queue (audio/video deferred)
- Full localization covers the core demo journey in English, Hindi, and Marathi
- Formal ABDM/NDHM certification and production hospital dashboards (Phase 9) are deferred post-hackathon

## 15. Admin Management & User Provisioning System

### 15.1 Four-Role Canonical Model
1. **Patient**: Personal longitudinal health vault, reminders, digital prescriptions, dual ID/Phone login with PIN, shared family phone disambiguation.
2. **ASHA Worker**: Catchment community registry, offline vital recording, deterministic triage heuristics, closed-loop referral creation, home visit follow-ups.
3. **Doctor**: Multi-tier facility referral queue, OPD consultation intake, digital prescription writing, follow-up checkup scheduling.
4. **Administrator**: System governance, staff lifecycle provisioning (Doctor, ASHA, Admin), statewide facility network management, catchment village allocation, tamper-evident security audit trails, zero clinical chart access.

### 15.2 Staff Identification Standard
- **Doctor Identifier**: `JA-DOC-XXXXXX` (e.g. `JA-DOC-482917`)
- **ASHA Identifier**: `JA-ASHA-XXXXXX` (e.g. `JA-ASHA-482917`)
- **Admin Identifier**: `JA-ADM-XXXXXX` (e.g. `JA-ADM-482917`)

### 15.3 Security Invariants & Privileged Provisioning
- Zero service-role keys in mobile client bundle; all privileged provisioning and status transitions execute via secure Deno Edge Functions (`create-staff-account`, `manage-staff-account`).
- Strict Zero Clinical Access: Admin has `has_patient_access() = FALSE` ensuring complete medical chart privacy.
- Truthful data only: Zero fake counters or mock analytics; honest empty states when zero records exist.

## 16. Maharashtra-Wide Healthcare Facility Network & Referral System

### 16.1 Statewide Geographic & Tier Coverage
- **100% 36-District Representation**: Full coverage across all 6 administrative divisions (Konkan, Western Maharashtra, North Maharashtra, Marathwada, Western Vidarbha, Eastern Vidarbha).
- **Multi-Tier Institutional Hierarchy**: Primary (Sub-Centres, PHCs, HWCs), Secondary (CHCs, Rural Hospitals, Sub-District Hospitals, District Civil Hospitals), Tertiary (Government Medical Colleges / GMCH, Super Specialty Hospitals), Specialized (Regional Mental Hospitals, Women Hospitals, AYUSH).
- **Multi-Ownership Modeling**: Distinguishes Government, Local Body (BMC), Government Aided (MGIMS Sevagram), Trust, and Private facilities.

### 16.2 Data Ingestion & Quality Control
- Controlled ingestion pipeline (`src/core/facilityImportPipeline.ts`) with mandatory attribute validation, district checking, deduplication across composite fingerprints and official codes (`MH-...`), and automatic referral level assignment.
- Verified government provenance (`sourceName`, `sourceUrl`, `importedAt`, `verifiedAt`) attached to 100% of facility records.

### 16.3 Truthful Resource Invariant
- Sanctioned bed capacities recorded strictly from official gazettes.
- Live bed occupancy and medicine inventory display truthful `"Bed availability not currently available"` and `"Medicine availability not currently available"`. Zero fabricated telemetry.
- Inactive or temporarily closed facilities are excluded from active referral pathway recommendations.


