# Jan-Aarogya — ASHA-to-Doctor Clinical Handoff: Current State & Target Specification

**Document Version:** 1.0  
**Context:** SIH Problem Statement 26133 — Closed-Loop Care Coordination  
**Auditor:** Antigravity Forensic Engineering  

---

## 1. Executive Summary

In a community healthcare continuum, the referral handoff represents the critical bridge between frontline community screening and facility-based clinical consultation. A doctor evaluating a referred patient must not receive an opaque statement like "Ram Rav was referred for high BP." Instead, they must receive a structured, provenance-preserving clinical handoff containing the frontline ASHA's exact observations, vitals, symptoms, reported severity, and access barriers.

---

## 2. Current Implementation Audit

### 2.1 Referral Data Structure in SQLite & Remote Schema
The canonical `referrals` entity currently has the following relational definition in [`src/storage/schema.ts`](file:///c:/SIH/JanAarogya/src/storage/schema.ts):
```sql
CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT,
  care_episode_id TEXT,
  created_by TEXT NOT NULL,
  from_facility TEXT NOT NULL,
  to_facility TEXT NOT NULL,
  from_facility_id TEXT,
  to_facility_id TEXT,
  urgency TEXT NOT NULL DEFAULT 'routine',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Created',
  status_history TEXT NOT NULL DEFAULT '[]',
  care_need_id TEXT,
  accepted_by TEXT,
  accepted_at TEXT,
  redirected_by TEXT,
  redirected_at TEXT,
  redirect_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT
);
```
- `encounter_id` and `care_episode_id` exist as nullable relational foreign keys in SQLite.
- **Sync Contract Invariant:** Remote Supabase `public.referrals` table only contains 13 verified columns (`id`, `patient_id`, `created_by`, `from_facility`, `to_facility`, `from_facility_id`, `to_facility_id`, `reason`, `status`, `status_history`, `version`, `created_at`, `updated_at`). `serializeReferralForSync` strictly strips `encounter_id` and `urgency` when pushing to cloud to preserve remote schema stability.

### 2.2 Current Doctor Referral Detail Screen
In [`src/features/referral/screens/DoctorReferralDetailScreen.tsx`](file:///c:/SIH/JanAarogya/src/features/referral/screens/DoctorReferralDetailScreen.tsx):
- **Current Data Loading:**
  1. Queries `referralRepository.getById(referralId)`.
  2. Queries `patientRepository.getById(ref.patientId)`.
  3. Queries `encounterRepository.getVitalsByPatient(pat.id)` and takes `vitalsList[0]`.
- **Current Screen Sections:**
  1. Patient Summary & Route (Patient name, meta, urgency badge, fromFacility -> toFacility).
  2. Care Modality Selector (In-person vs Telemedicine) + Primary Action (`[ Intake Patient ]`, `[ Route to Facility ]`, `[ Start Consultation ]`).
  3. Clinical Indication & Physiological Vitals (Displays string `currentReferral.reason` and general vitals tile).
  4. Prescription & Medicines summary.
  5. Care Journey Stepper (`CANONICAL_CARE_STEPS`).
  6. Care Team attribution (Referring ASHA, Destination Facility, Attending Clinician).
  7. Follow-up handoff details (if scheduled).
  8. Technical audit trail.

---

## 3. Identified Gaps in Current Handoff

| Dimension | Current Implementation | Target Clinical Handoff Specification |
| :--- | :--- | :--- |
| **Source Encounter Link** | Referrals created from `RecordVitalsScreen` via `CreateReferralScreen` did not receive `encounterId` in route parameters; `encounter_id` remained `NULL` on many rows. | `encounter_id` and `care_episode_id` passed directly into referral creation, locking the referral to the specific ASHA assessment. |
| **Visit Focus Visibility** | Doctor sees only generic reason text; Visit Focus (e.g. `BP_NCD`, `FEVER`) is not clearly identified as the assessment context. | Explicit banner: **ASHA Visit Focus:** `BP Assessment & Monitoring` (or corresponding focus). |
| **Symptom Granularity** | Symptoms from the ASHA encounter are not displayed in `DoctorReferralDetailScreen`; only the merged reason string is shown. | Dedicated **Reported Symptoms** list showing each symptom, patient-reported severity (`mild`, `moderate`, `severe`), and duration. |
| **Access Barriers** | Doctor does not see why patient might struggle with care adherence (e.g. transport, cost, distance). | Structured **Access Considerations** card (e.g. `Travel Burden`, `No Transport`, `Cost / Wage Loss`). |
| **ASHA Observations vs Doctor Clinical Notes** | Notes are merged into the reason string or not displayed. | Clean distinction: **ASHA Observation Note** with provenance attribution (e.g. `"Headache since yesterday. Patient reports weakness."`). |
| **Baseline Comparison** | Doctor must check historical records manually to know if BP is new or chronic. | **Previous Baseline Comparison** prominently shown (e.g. `"Previous BP: 111/82 mmHg · Today's BP: 168/102 mmHg (+57/+20)"`). |
| **Truthful Absence of Data** | If a vital was unmeasured, some tiles show `--` or omit context. | Displays explicit localized label: `"Not recorded"` or `"Not available"`. Zero fake values. |

---

## 4. Target ASHA Clinical Handoff Component Structure

The Doctor Referral Detail screen must render an authoritative **ASHA Clinical Handoff Card** formatted as follows:

```
┌─────────────────────────────────────────────────────────────┐
│ 🏥 ASHA REFERRAL & FIELD ASSESSMENT HANDOFF                │
│                                                             │
│ Patient: Ram Rav (59 yrs · Male · Bhiwpuri)                 │
│ Patient ID: JA-PAT-081294                                   │
│ Referred by: ASHA Worker (Shivajinagar Sub-Centre)          │
│ Visit Focus: Blood Pressure Assessment & Monitoring         │
│ Urgency: Doctor Review Recommended                          │
├─────────────────────────────────────────────────────────────┤
│ 📊 ASSESSMENT SUMMARY (Source Encounter: enc_17885...)      │
│   • BP: 168/102 mmHg (Repeat: 164/100 mmHg)                 │
│   • Pulse: 92 bpm                                           │
│   • SpO2: 97%                                               │
│   • Temperature: 98.4°F                                     │
│   • Blood Glucose: Not recorded                             │
│                                                             │
│ 🩺 REPORTED SYMPTOMS                                        │
│   • Severe Headache (Duration: 2–3 days · Severe)           │
│   • Dizziness (Duration: Today · Moderate)                  │
│                                                             │
│ 🚧 ACCESS CONSIDERATIONS                                    │
│   • Travel Burden (Remote distance / terrain)               │
│   • No Transport Available                                  │
│                                                             │
│ 📝 ASHA OBSERVATION NOTE                                    │
│   "Patient reports throbbing headache since yesterday.      │
│    Took paracetamol with no relief. Seated rest 5 min."     │
│                                                             │
│ 📈 PREVIOUS RELEVANT BASELINE                               │
│   • Previous BP: 111/82 mmHg (recorded 2 weeks ago)         │
│                                                             │
│ 🎯 ADVISORY PROTOCOL RECOMMENDATION                         │
│   "Doctor review recommended based on today's BP reading."  │
├─────────────────────────────────────────────────────────────┤
│ [ Intake Patient ]    [ Start Clinical Consultation ]       │
└─────────────────────────────────────────────────────────────┘
```

---

## 5. Doctor Direct Intake & Queue Behavior

1. **Intake Flow:**
   When the patient arrives at the doctor's facility, the doctor clicks `[ Intake Patient ]` or `[ Start Consultation ]`.
2. **State Transition:**
   - `Created` / `Routed` -> `Patient Reached` -> `In Consultation`.
   - Records `intakeDoctorId`, `intakeFacilityId`, `intakeAt`, increments `version`, and records an audit event.
3. **Queue Preservation Invariant:**
   - The referral does **not** disappear from the doctor's view when intaken. It moves from the `new` filter to `in_progress` / `all` and updates the queue counter accordingly.
4. **Consultation Workspace Integration:**
   - In `DoctorConsultationWorkspaceScreen`, opening the referral displays the identical ASHA handoff in the 10-second case snapshot.
   - The doctor conducts examination, enters diagnosis, prescribes medications, orders diagnostics, and delegates ASHA tasks to close the care loop.
