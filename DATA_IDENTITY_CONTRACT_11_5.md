# JAN-AAROGYA 11.5: CANONICAL DATA & IDENTITY CONTRACT

**Contract Version**: 11.5  
**Core Invariant**: ONE PERSON $\rightarrow$ ONE AUTHORITATIVE CLOUD IDENTITY $\rightarrow$ ONE CANONICAL APPLICATION ID $\rightarrow$ ONE CLINICAL RECORD $\rightarrow$ MANY AUTHORIZED DEVICES $\rightarrow$ CONSISTENT STATE

---

## 1. Authoritative Identity Hierarchy

```
┌────────────────────────────────────────────────────────┐
│  Supabase Auth (auth.users.id)                         │
│  • Provider UUID                                       │
│  • Secure JWT with Role/Facility Claims                │
└───────────────────────────┬────────────────────────────┘
                            │ 1:1 Foreign Key
┌───────────────────────────▼────────────────────────────┐
│  Application Profile (public.users.id)                 │
│  • Primary Key = auth_user_id                          │
│  • Clinical Role (doctor | asha | admin | patient)     │
│  • Primary Facility ID (e.g. fac_karjat_sdh)           │
│  • Canonical Staff/User Identifier (e.g. JA-DOC-120338)│
└───────────────────────────┬────────────────────────────┘
                            │ 1:Many Domain Linkages
┌───────────────────────────▼────────────────────────────┐
│  Domain Records & Encounters                           │
│  • Patients (`patient_identifier`, `pin_hash`)         │
│  • Encounters (`performed_by = public.users.id`)       │
│  • Vitals / Symptoms (`recorded_by = users.id`)        │
│  • Referrals (`from_facility_id`, `to_facility_id`)    │
│  • Prescriptions (`doctor_id = public.users.id`)       │
└────────────────────────────────────────────────────────┘
```

---

## 2. Role-by-Role Canonical Identity Mapping

### 2.1 Doctor
- **Auth ID**: `usr_doc_karjat_01` (in `auth.users`)
- **Public User Profile**: `usr_doc_karjat_01` (in `public.users`)
- **Canonical Staff ID**: `JA-DOC-120338`
- **Role**: `doctor`
- **Facility Assignment**: `fac_karjat_sdh` (Karjat Sub-District Hospital)
- **Clinical Records**: Authored encounters, consultations, prescriptions, referral acceptance.

### 2.2 ASHA Frontline Worker
- **Auth ID**: `usr_asha_karjat_01` (in `auth.users`)
- **Public User Profile**: `usr_asha_karjat_01` (in `public.users`)
- **Canonical Staff ID**: `JA-ASHA-019284`
- **Role**: `asha`
- **Facility Assignment**: `fac_karjat_sdh`
- **Clinical Records**: Registered patients, screening encounters, triage vitals, initial referral creation.

### 2.3 Patient
- **Auth ID**: Not authenticated via email/password; authenticated via **Patient Identifier + Argon2id/PBKDF2 PIN**.
- **Canonical Patient ID**: `JA-THN-836914`, `JA-THA-324452`, `JA-RGD-727002` (in `patients.patient_identifier`)
- **Internal UUID**: `patient_1787942723731_ujlgku9`, `pat_flow_1788007727002`
- **Clinical Records**: Subject of all longitudinal records, encounters, vitals, prescriptions, care gaps, referrals.

### 2.4 Admin
- **Auth ID**: `usr_admin_pune_01` (in `auth.users`)
- **Public User Profile**: `usr_admin_pune_01` (in `public.users`)
- **Canonical Staff ID**: `JA-ADM-001`
- **Role**: `admin`
- **Scope**: Facility-wide operations, audit oversight, zero clinical write access.

---

## 3. Disambiguation of Authentication States

1. **`ONLINE_AUTHENTICATION`**:
   - Supabase Auth validates credentials against cloud servers over HTTPS.
   - JWT tokens stored in hardware keychain (`expo-secure-store`).
   - SQLite profile upserted and initial cloud hydration triggered.
2. **`OFFLINE_SESSION_RESTORATION`**:
   - Device was previously authenticated online.
   - Valid JWT or local profile verified in `expo-secure-store`.
   - Local SQLite replica loaded without network access.
3. **`INVALID_CREDENTIALS`**:
   - Credentials rejected by Supabase Auth.
   - **MANDATORY INVARIANT**: Application strictly reports `Invalid login credentials` and blocks entry. Local fallback directory NEVER masquerades as a successful cloud session.
