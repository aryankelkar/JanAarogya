# Jan-Aarogya Sync Data Dictionary & Field-Level Matrix

This document provides a comprehensive, field-by-field audit of every domain entity, mapping local SQLite schema definitions directly to remote Supabase tables, sync direction, nullability, defaults, mutations, and security classifications.

---

## 1. Patients (`patients` ↔ `public.patients`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **Primary UUID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable on create | Primary Key Match | Identifier | **YES** |
| **Patient Identifier** | `patient_identifier` | `demographics->patientIdentifier` | Bidirectional | No | `JA-XXX-NNNNNN` | Immutable unique tag | Canonical match | Identifier | **YES** |
| **First Name** | `first_name` | `demographics->firstName` | Bidirectional | No | None | Stored in JSON & Column | Field merge / Latest version | PII | **YES** |
| **Last Name** | `last_name` | `demographics->lastName` | Bidirectional | No | None | Stored in JSON & Column | Field merge / Latest version | PII | **YES** |
| **Age** | `age` | `demographics->age` | Bidirectional | No | None | Integer value | Field merge | PII | **YES** |
| **Gender** | `gender` | `demographics->gender` | Bidirectional | No | None | `male`/`female`/`other` | Field merge | PII | **YES** |
| **Village** | `village` | `demographics->village` | Bidirectional | No | None | Text | Field merge | PII / Geo | **YES** |
| **District** | `district` | `demographics->district` | Bidirectional | No | `Raigad` | Maharashtra district | Field merge | Geo | **YES** |
| **Taluka** | `taluka` | `demographics->taluka` | Bidirectional | No | `Karjat` | Maharashtra sub-district | Field merge | Geo | **YES** |
| **Contact Number** | `contact_number` | `demographics->contactNumber` | Bidirectional | Yes | None | 10-digit mobile | Field merge | PII | **YES** |
| **ABHA ID** | `abha_id` | `demographics->abhaId` | Bidirectional | Yes | None | 14-digit ABHA | Field merge / Unique check | Health ID | **YES** |
| **PIN Hash** | `pin_hash` | `demographics->pinHash` | Bidirectional | Yes | None | 1000-round PBKDF2 hash | Auth update | Salted Hash | **YES** |
| **PIN Salt** | `pin_salt` | `demographics->pinSalt` | Bidirectional | Yes | None | Random hex salt | Auth update | Cryptographic Salt | **YES** |
| **Auth Failures** | `failed_auth_attempts`| `demographics->failedAuthAttempts`| Bidirectional | No | 0 | Security lock counter | Max attempt counter | Security State | **YES** |
| **Lockout Until** | `lockout_until` | `demographics->lockoutUntil` | Bidirectional | Yes | None | ISO Timestamp | Latest timestamp | Security State | **YES** |
| **Registered ASHA**| `registered_by_asha_id`| `registered_by_asha_id`| Bidirectional | No | None | Staff UUID | Immutable provenance | Provenance | **YES** |
| **Assigned ASHA** | `assigned_asha_id` | `demographics->assignedAshaId` | Bidirectional | Yes | None | Staff UUID | Re-assignable | Assignment | **YES** |
| **Primary Facility**| `primary_facility_id`| `demographics->primaryFacilityId`| Bidirectional | Yes | None | Facility ID FK | Re-assignable | Operational | **YES** |
| **Version** | `version` | `demographics->version` | Bidirectional | No | 1 | Incremented on update | Concurrency check (`v >= v_srv`)| Metadata | **YES** |
| **Is Deleted** | `is_deleted` | `demographics->isDeleted` | Bidirectional | No | 0 | Soft deletion tombstone | Tombstone wins | Lifecycle | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Set at enrollment | Immutable | Metadata | **YES** |
| **Updated At** | `updated_at` | `updated_at` | Bidirectional | No | ISO Now | Updated on mutation | Watermark trigger | Metadata | **YES** |

---

## 2. Clinical Encounters (`encounters` ↔ `public.encounters`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Facility ID** | `facility_id` | `facility_id` | Bidirectional | Yes | None | FK $\rightarrow$ `facilities.id` | Immutable | Facility Scope | **YES** |
| **Encounter Type** | `type` | `type` | Bidirectional | No | None | `screening`/`consultation`| Append-Only Event | Clinical Class | **YES** |
| **Status** | `status` | `status` | Bidirectional | No | `in_progress` | `in_progress`/`completed` | State progression | Clinical State | **YES** |
| **Performed By** | `performed_by` | `performed_by` | Bidirectional | No | None | Actor staff UUID | Immutable provenance | Provenance | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Immutable event time | Append-Only | Audit Time | **YES** |
| **Updated At** | `updated_at` | `updated_at` | Bidirectional | No | ISO Now | Event completion time | Watermark trigger | Audit Time | **YES** |

---

## 3. Physiological Vitals (`vitals` ↔ `public.vitals`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Encounter ID** | `encounter_id` | `encounter_id` | Bidirectional | No | None | FK $\rightarrow$ `encounters.id` | Immutable | Relational FK | **YES** |
| **Recorded By** | `recorded_by` | `recorded_by` | Bidirectional | No | None | Actor staff UUID | Immutable provenance | Provenance | **YES** |
| **Systolic BP** | `systolic_bp` | `values->systolicBp` | Bidirectional | Yes | None | Integer mmHg | Append-Only Record | Clinical Metric | **YES** |
| **Diastolic BP** | `diastolic_bp` | `values->diastolicBp`| Bidirectional | Yes | None | Integer mmHg | Append-Only Record | Clinical Metric | **YES** |
| **Heart Rate** | `heart_rate` | `values->heartRate` | Bidirectional | Yes | None | Integer bpm | Append-Only Record | Clinical Metric | **YES** |
| **SpO2** | `sp_o2` | `values->spO2` | Bidirectional | Yes | None | Integer % | Append-Only Record | Clinical Metric | **YES** |
| **Temperature** | `temperature_f`| `values->temperatureFahrenheit`| Bidirectional | Yes | None | REAL °F | Append-Only Record | Clinical Metric | **YES** |
| **Recorded At** | `recorded_at` | `recorded_at` | Bidirectional | No | ISO Now | Measurement time | Append-Only | Clinical Time | **YES** |

---

## 4. Symptoms (`symptoms` ↔ `public.symptoms`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Encounter ID** | `encounter_id` | `encounter_id` | Bidirectional | No | None | FK $\rightarrow$ `encounters.id` | Immutable | Relational FK | **YES** |
| **Description** | `description` | `description` | Bidirectional | No | None | Clinical symptom text | Append-Only | Clinical SMR | **YES** |
| **Severity** | `severity` | `severity` | Bidirectional | No | `mild` | `mild`/`moderate`/`severe` | Append-Only | Clinical Tier | **YES** |
| **Duration Days** | `duration_days`| `duration_days`| Bidirectional | Yes | None | Integer | Append-Only | Clinical Data | **YES** |
| **Recorded At** | `recorded_at` | `recorded_at` | Bidirectional | No | ISO Now | Screening time | Append-Only | Audit Time | **YES** |

---

## 5. Risk Assessments (`risk_assessments` ↔ `public.risk_assessments`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Encounter ID** | `encounter_id` | `encounter_id` | Bidirectional | No | None | FK $\rightarrow$ `encounters.id` | Immutable | Relational FK | **YES** |
| **Triage Tier** | `tier` | `tier` | Bidirectional | No | `LOW` | `LOW`/`MODERATE`/`HIGH` | Rule engine snapshot | Clinical Triage | **YES** |
| **Triggered Rules**| `triggered_rules`| `triggered_rules`| Bidirectional | No | `[]` | JSON Array of rule IDs | Rule engine snapshot | CDS Logic | **YES** |
| **Explanation** | `explanation` | `explanation` | Bidirectional | No | None | Clinical rationale | Rule engine snapshot | Clinical Text | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Assessment time | Append-Only | Audit Time | **YES** |

---

## 6. Referrals (`referrals` ↔ `public.referrals`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Created By** | `created_by` | `created_by` | Bidirectional | No | None | Staff UUID | Immutable provenance | Provenance | **YES** |
| **From Facility** | `from_facility` | `from_facility` | Bidirectional | No | None | Origin facility name | Immutable | Facility Scope | **YES** |
| **To Facility** | `to_facility` | `to_facility` | Bidirectional | No | None | Destination facility | Validated on update | Facility Scope | **YES** |
| **To Facility ID**| `to_facility_id`| `to_facility_id`| Bidirectional | Yes | None | Destination facility FK | Validated on update | Access Control | **YES** |
| **Urgency** | `urgency` | `urgency` | Bidirectional | No | `routine` | `routine`/`urgent`/`emergency` | **Clinical Judgement (Never Mutated by Time)** | Clinical Priority | **YES** |
| **Reason** | `reason` | `reason` | Bidirectional | No | None | Escalation diagnosis | Versioned update | Clinical Notes | **YES** |
| **Status** | `status` | `status` | Bidirectional | No | `Created` | Validated Lifecycle State | State Machine Validator | Operational State | **YES** |
| **Status History** | `status_history`| `status_history`| Bidirectional | No | `[]` | Append-only transition JSON| Array union / chronological | Audit Trail | **YES** |
| **Version** | `version` | `version` | Bidirectional | No | 1 | Incremented on transition | Optimistic lock (`v >= v_srv`)| Metadata | **YES** |
| **Is Deleted** | `is_deleted` | `is_deleted` | Bidirectional | No | 0 | Soft deletion flag | Tombstone wins | Lifecycle | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Referral creation time | Immutable | Metadata | **YES** |
| **Updated At** | `updated_at` | `updated_at` | Bidirectional | No | ISO Now | Last transition time | Watermark trigger | Metadata | **YES** |

---

## 7. Prescriptions (`prescriptions` ↔ `public.prescriptions`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Encounter ID** | `encounter_id` | `encounter_id` | Bidirectional | No | None | FK $\rightarrow$ `encounters.id` | Immutable | Relational FK | **YES** |
| **Doctor ID** | `doctor_id` | `doctor_id` | Bidirectional | No | None | Prescribing clinician UUID | Immutable provenance | Clinician SMR | **YES** |
| **Items** | `items` | `items` | Bidirectional | No | `[]` | JSON array of medications | Immutable Order Record | Medical Orders | **YES** |
| **Notes** | `notes` | `notes` | Bidirectional | Yes | None | Doctor advice/instructions | Versioned notes | Clinical Notes | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Authoring timestamp | Immutable | Audit Time | **YES** |

---

## 8. Follow-ups (`followups` ↔ `public.followups`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Referral ID** | `referral_id` | `referral_id` | Bidirectional | Yes | None | FK $\rightarrow$ `referrals.id` | Immutable | Relational FK | **YES** |
| **Due Date** | `due_date` | `due_date` | Bidirectional | No | None | ISO Date string | Reschedule update | Clinical SLA | **YES** |
| **Status** | `status` | `status` | Bidirectional | No | `pending` | `pending`/`completed` | Terminal completion wins | Operational State | **YES** |
| **Instructions** | `instructions` | `instructions` | Bidirectional | Yes | None | Checkup guidance | Latest instructions | Clinical Advice | **YES** |
| **Updated At** | `updated_at` | `updated_at` | Bidirectional | No | ISO Now | Mutation timestamp | Watermark trigger | Metadata | **YES** |

---

## 9. Teleconsultation Messages (`consultation_messages` ↔ `public.consultation_messages`)

| Field | SQLite Column | Supabase Column | Sync Direction | Nullable? | Default | Create / Update Policy | Conflict Strategy | Security Class | Cross-Device? |
| :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |
| **ID** | `id` | `id` | Bidirectional | No | UUID v4 | Immutable | Primary Key Match | Identifier | **YES** |
| **Patient ID** | `patient_id` | `patient_id` | Bidirectional | No | None | FK $\rightarrow$ `patients.id` | Immutable | Relational FK | **YES** |
| **Sender ID** | `sender_id` | `sender_id` | Bidirectional | No | None | User UUID | Immutable | Provenance | **YES** |
| **Sender Role** | `sender_role` | `sender_role` | Bidirectional | No | None | `doctor`/`patient`/`asha` | Immutable | Role Tag | **YES** |
| **Content** | `content` | `content` | Bidirectional | No | None | Encrypted chat text | Append-Only Message Log | Medical Chat | **YES** |
| **Created At** | `created_at` | `created_at` | Bidirectional | No | ISO Now | Send timestamp | Chronological insertion | Audit Time | **YES** |

---

## 10. Local-Only & Derived Entities (Never Synced as Independent Tables)

1. **`care_gaps`** (Derived): Locally derived in real-time from `encounters`, `referrals`, and `followups`. Recomputed deterministically on both Device A and Device B.
2. **`sync_queue`** (Metadata): Local outbox queue in SQLite tracking pending uploads, retry attempts, and error codes.
3. **`sync_log`** (Metadata): Local execution trace of sync cycles.
4. **`consultation_drafts`** (Local Draft): Ephemeral doctor consultation notes saved locally to survive crashes, discarded upon atomic completion.
5. **`audit_events`** (Local Audit): Local device security and interaction audit log.
6. **`facilities`** (Reference): Static master network reference seed data (seeded locally in SQLite and downloaded via Inbound Pull).
7. **`account_patients`** (Local Household): Local household multi-patient binding cache.
