# JAN-AAROGYA AUTH 11.0: READ-ONLY FORENSIC AUDIT REPORT
**Document Version:** 11.0-FORENSIC-AUDIT  
**Audit Date:** 2026-08-30  
**Scope:** Identity Architecture, Historical User Creation Paths, Supabase Auth Integration, and Cross-Device Rehydration Boundary Analysis  
**Standard:** Jan-Aarogya Production Multi-Device Rehydration & Authorization Standard

---

## 1. Executive Forensic Answers (Questions A through M)

### A. What is the canonical authentication identity?
The canonical authentication identity is the **Supabase Auth User UUID (`auth.users.id`)** issued by Supabase Auth (or the deterministic canonical staff identifier `usr_asha_karjat_01`, `usr_doc_karjat_01`, `usr_admin_raigad_01` mapped to `auth.users`). Device IDs or client session tokens are NEVER canonical identities.

### B. What is the canonical application user identity?
The canonical application user identity is stored in PostgreSQL table **`public.users.id`** and SQLite table **`profiles.id`**. It is a 1:1 match with `auth.users.id`.

### C. What is the canonical patient clinical identity?
The canonical patient clinical identity is the permanent identifier **`JA-RG-XXXXXX`** (stored in `patients.patient_identifier`) paired with the permanent relational primary key **`patients.id`** (e.g. `patient_1725000000000_abc123` or `pat_sunita_patil_01`).
> **Critical Invariant:** `auth.users.id` $\neq$ `patients.id`. The authentication account maps to the patient account, which in turn maps to the clinical patient record. A patient's clinical ID MUST NEVER change merely because their login method changes.

### D. What is the canonical ASHA identity?
The canonical ASHA identity is **`profiles.id` / `public.users.id`** (e.g. `usr_asha_karjat_01`), paired with the operational Staff Identifier **`ASHA-MH-001`**, assigned to facility `fac_khandas_phc` and village catchment `Kopri Village`.

### E. What is the canonical doctor identity?
The canonical Doctor identity is **`profiles.id` / `public.users.id`** (e.g. `usr_doc_karjat_01`), paired with Staff Identifier **`DOC-MH-001`**, assigned to hospital facility `fac_karjat_sdh`.

### F. How are these identities related?
```text
[ Supabase Auth Identity (auth.users.id) ]
                     │
                     ▼
[ Application User (public.users.id / SQLite profiles.id) ]
                     │
        ┌────────────┴────────────┐
        ▼                         ▼
 [ Staff Identity ]        [ Patient Account ]
   - ASHA-MH-XXX             - JA-RG-XXXXXX
   - DOC-MH-XXX              - account_patients (Shared Family Phone)
   - Scope: Facility/Catchment       │
                                     ▼
                          [ Patient Clinical ID (patients.id) ]
                                     │
                                     ▼
                          [ Clinical Records ]
                          - Encounters
                          - Vitals & Symptoms
                          - Referrals
                          - Prescriptions
                          - Care Obligations
```

### G. Which database owns each identity?
- **Authentication Credentials**: Owned by **Supabase Auth (`auth.users`)**.
- **Application User Profiles**: Authoritatively owned by **Supabase PostgreSQL (`public.users`)** and cached locally in SQLite (`profiles`).
- **Patient Identities**: Authoritatively registered in **Supabase (`public.patients`)** and cached in SQLite (`patients`).

### H. Which database owns clinical records?
- **Local Device**: SQLite WAL acts as the local-first operational master during offline fieldwork.
- **Cloud Central**: Supabase PostgreSQL (`public.encounters`, `public.vitals`, `public.referrals`, `public.prescriptions`, etc.) is the authoritative cloud replica after synchronization.

### I. What does Device B use during login?
Device B uses the raw user-entered credential (Staff ID `DOC-MH-001`, Email `doctor.karjat@janaarogya.gov.in`, Phone `9876543211`, or Patient ID `JA-RG-482917`) + Secret (Password or 6-digit PIN). It resolves this credential through `resolveCanonicalStaff()`, Supabase Auth (`supabase.auth.signInWithPassword`), or remote lookup against `public.users` / `public.patients`.

### J. What does Device B use during initial data bootstrap?
Device B invokes `initialCloudHydrationService.bootstrapNewDevice()`, which queries Supabase using the authenticated user's ID, role, and facility scope:
1. `patients` $\rightarrow$ downloads patients registered in catchment/facility.
2. `encounters`, `vitals`, `symptoms`, `referrals`, `prescriptions`, `followups`, `care_gaps` $\rightarrow$ downloads all relational records.
3. Materializes them into local SQLite using idempotent primary key upserts (`applyRemoteUpdate()`).

### K. What happens if the local SQLite database is empty?
On Device B (fresh install / empty SQLite WAL):
1. The login service resolves the user from Supabase `public.users` or `CANONICAL_STAFF_ACCOUNTS` and saves the profile to SQLite `profiles`.
2. `initialCloudHydrationService` pulls remote cloud tables and populates SQLite.
3. The UI renders the fully populated workspace without flashing `0 records`.

### L. What happens if the user already exists locally?
If the user exists in local SQLite, `authService` verifies local status/credentials, performs quick local validation, attempts remote synchronization in the background, and seamlessly opens the session.

### M. What happens if the user exists remotely but not locally?
1. `authService` finds no local SQLite row $\rightarrow$ queries remote Supabase `public.users` / `auth.users`.
2. Reconstructs the profile and saves it into local SQLite `profiles`.
3. Triggers `initialCloudHydrationService` to download all clinical records.

---

## 2. Historical User Creation Pathways Inventory

| Pathway | Introduction Phase | Implementation Code | ID Format Generated | Storage Destination | Remote Sync Status | Cross-Device Behavior |
|---|---|---|---|---|---|---|
| **P1: Demo Seeder** | Phase 1–4 | `src/core/demoDataSeeder.ts` | String IDs (`pat_anita_201`, `pat_ramesh_202`) with `registeredByAshaId: 'asha_khandas_1'` | Local SQLite `patients` only | ❌ No remote sync. No `profiles` rows. | Device B has 0 records unless demo seeder is run locally. |
| **P2: Admin Staff Provisioning** | Phase 5.0–7.5 | `src/services/adminService.ts` (`createDoctor`, `createASHAWorker`) | Client UUID (`generateUUID()`), Staff ID (`DOC-MH-XXXXXX`) | SQLite `profiles` + attempted `supabase.from('profiles')` | ⚠ Failed silently because remote table is `public.users`. | Device B cannot find user in Supabase $\rightarrow$ Login Failed. |
| **P3: UI Demo Switcher** | Phase 8.0–10.0 | UI mock selectors & `useSessionStore` | Static strings (`doctor_1`, `asha_1`, `admin_1`) | In-memory / `SecureStore` | ❌ Local session only. | Device B cannot authenticate. |
| **P4: Patient Registration** | Phase 10.0 | `patientAuthService.ts` & `patientRepository.create()` | `patient_${Date.now()}_...`, `JA-RG-XXXXXX`, PBKDF2 hash | SQLite `patients` + Supabase `public.patients` | ✓ Synced to `public.patients` with demographics JSONB. | Device B fetches patient via `fetchRemoteByIdentifier()` and hydrates. |
| **P5: Canonical Staff Directory** | Phase 11.0 | `src/core/staffDirectory.ts` & `authService.ts` | Deterministic IDs (`usr_doc_karjat_01`, `usr_asha_karjat_01`) | SQLite `profiles` + Supabase `public.users` | ✓ Full multi-device deterministic mapping. | Device B logs in seamlessly and hydrates all 9 clinical tables. |

---

## 3. Remote Data Reconciliation Table

| Account Identifier | Local SQLite ID | Supabase Auth ID | public.users ID | Role | Facility / Catchment | Classification |
|---|---|---|---|---|---|---|
| `asha.kopri@janaarogya.gov.in` / `ASHA-MH-001` | `usr_asha_karjat_01` | `usr_asha_karjat_01` | `usr_asha_karjat_01` | `asha` | Khandas PHC · Kopri Village | **✓ VALID / CORRECTLY LINKED** |
| `doctor.karjat@janaarogya.gov.in` / `DOC-MH-001` | `usr_doc_karjat_01` | `usr_doc_karjat_01` | `usr_doc_karjat_01` | `doctor` | Karjat SDH | **✓ VALID / CORRECTLY LINKED** |
| `admin@janaarogya.gov.in` / `ADM-MH-000001` | `usr_admin_raigad_01` | `usr_admin_raigad_01` | `usr_admin_raigad_01` | `admin` | Statewide Administration | **✓ VALID / CORRECTLY LINKED** |
| `JA-RG-482917` / `+919833001122` | `pat_sunita_patil_01` | N/A (PIN auth) | N/A | `patient` | Karjat Block | **✓ VALID / CORRECTLY LINKED** |
| Legacy Admin-Provisioned Doctor | `c9b1...-4a12` (UUID) | Missing | Missing (targeted `profiles`) | `doctor` | Karjat SDH | **⚠ LEGACY UNLINKED (Fixed in 11.0)** |
| Legacy Admin-Provisioned ASHA | `f4e2...-9b71` (UUID) | Missing | Missing (targeted `profiles`) | `asha` | Kopri Village | **⚠ LEGACY UNLINKED (Fixed in 11.0)** |
| Legacy Demo Patient (`pat_anita_201`) | `pat_anita_201` | Missing | N/A | `patient` | Khandas | **⚠ LEGACY DEMO RECORD** |

---

## 4. Root Cause & Boundary Analysis

### Where the Identity Chain Broke:
1. **The Remote Table Name Divergence**:
   - `adminService.ts` wrote to `supabase.from('profiles')`.
   - The PostgreSQL schema in Supabase has the table named `public.users`.
   - PostgREST returned HTTP 404/PGRST204, so the newly provisioned staff member was never created in Supabase.
   - When Device B attempted login, Supabase had no record of this user $\rightarrow$ Login Failed.
2. **Incomplete Pull Coverage**:
   - `pullInboundChanges()` in `syncEngine.ts` only pulled `patients`, `referrals`, and `care_gaps`.
   - Even if encounters or vitals existed in Supabase, Device B never pulled them.
3. **Missing Repository Remote Handlers**:
   - `encounterRepository`, `prescriptionRepository`, `followupRepository` had no inbound upsert logic.

---

## 5. Architectural Remediation Summary

1. **Repaired `adminService.ts`**:
   - Updated remote mutations to target `public.users` with schema matching: `id`, `role`, `name`, `phone`, `email`, `language`, `created_at`, `updated_at`.
2. **Built `legacyUserMigrationService.ts`**:
   - Scans SQLite for unlinked legacy profiles and patients.
   - Atomically pushes missing profiles to Supabase `public.users` and missing patients to `public.patients`.
   - Preserves all clinical primary keys (`id`), foreign keys (`patient_id`, `doctor_id`, `performed_by`), and audit logs.
3. **Full 9-Entity Inbound Rehydration**:
   - Expanded `pullInboundChanges()` and implemented `initialCloudHydrationService.ts`.
