# Target Security Model: Cryptography, Authentication & RLS Boundaries

## 1. Security Architecture Principles
Jan-Aarogya protects highly sensitive community and clinical healthcare records across rural and semi-urban Maharashtra. The security architecture adheres to four foundational rules:
1. **Zero Client-Side Security Boundaries**: Client-side UI checks (`if (role === 'DOCTOR')`) are strictly for navigation routing and user ergonomics. The database and backend APIs enforce all permissions unconditionally via Row-Level Security (RLS) and PostgreSQL functions.
2. **Fail Closed**: In any ambiguous state, network failure, or permission mismatch, access is denied.
3. **No Synthetic Sessions**: If authentication fails, the application clears state and returns to the login screen. It never fabricates fallback offline sessions with synthetic credentials.
4. **Zero Plaintext Exposure**: PINs and passwords are never stored in plaintext, logged to consoles, returned in HTTP responses, or embedded in client bundles.

---

## 2. Patient Authentication & Household Profile Model

### Multi-Patient Shared Household Architecture
In rural Maharashtra, multiple family members (grandparents, parents, children) frequently share a single mobile smartphone:
- **Phone Number**: Functions as a household contact identifier, not a cryptographic primary key.
- **Patient ID**: Unique identifier (e.g. `MH-PAT-004128`) assigned to each individual citizen.
- **6-Digit Salted PIN**: Used for patient login.
- **`account_patients` Table**: Maps a single authenticated phone device to multiple associated patient records within the household, allowing rapid profile switching without PIN re-entry if configured for family use.

### Cryptographic Invariants:
- Local offline PIN verification uses `pinCrypto.ts` implementing `PBKDF2-HMAC-SHA256` with 10,000 iterations and a unique 16-byte random salt per patient.
- Remote authentication validates via the Supabase secure RPC `verify_patient_pin(p_patient_id, p_pin_hash)`.

---

## 3. Staff Authentication & Profile Unification
Staff members authenticate via Supabase Auth credentials (email/staff ID + strong password).

### Canonical 1:1 Identity Invariant:
```
auth.users (Supabase Managed Identity)
     │
     ▼ (id === id)
public.users (Application User Account)
     │
     ▼ (id === id)
public.profiles (Role, Staff ID, Catchment, Facility Assignment)
```

### Standardized Staff ID Formats:
- ASHA Workers: `JA-ASHA-XXXXXX` (e.g., `JA-ASHA-401102`)
- Medical Officers / Doctors: `JA-DOC-XXXXXX` (e.g., `JA-DOC-102934`)
- Pharmacists / Chemists: `JA-CHM-XXXXXX` (e.g., `JA-CHM-503811`)
- System Administrators: `JA-ADM-XXXX` (e.g., `JA-ADM-0012`)

---

## 4. PIN Reset & Privilege Separation Hierarchy
PIN reset authority is strictly constrained to prevent social engineering and unauthorized account takeovers:

```
┌────────────────────────────────────────────────────────┐
│                      ADMINISTRATOR                     │
│ Can reset PIN/Password for: Patient, ASHA, Doc, Chemist│
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│                      ASHA WORKER                       │
│ Can reset PIN ONLY for: Patients in her registered     │
│ catchment / village whom she registered or manages     │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│                  DOCTOR & PHARMACIST                   │
│ ZERO PIN RESET AUTHORITY. Strict clinical/dispensing   │
│ scope only. Fail closed on any reset request.          │
└────────────────────────────────────────────────────────┘
```

---

## 5. PostgreSQL Row-Level Security (RLS) Matrix

RLS policies are enforced on every table using PostgreSQL session claims (`auth.uid()`, `get_auth_role()`, `get_auth_facility_id()`):

| Resource | Patient Access | ASHA Access | Doctor Access | Chemist Access | Admin Access |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `patients` | Self only | Registered catchment | Active intake / referral | Dispensing active Rx | System-wide audit |
| `care_episodes` | Self only | Registered catchment | Active consultation / clinic | Linked Rx verification | Read-only aggregate |
| `encounters` | Self only | Created by self / catchment | Assigned facility / clinic | Disallowed | Read-only aggregate |
| `vitals` / `symptoms` | Self only | Registered catchment | Assigned facility / clinic | Disallowed | Disallowed (Anonymized) |
| `referrals` | Self only | Originator / catchment | Receiving facility / Doctor | Disallowed | Read-only aggregate |
| `diagnostic_orders` | Self only | Registered catchment | Ordering & reviewing doctor | Disallowed | Operational aggregate |
| `prescriptions` | Self only | Coordinating ASHA | Prescribing & consulting doc | Dispensing facility | System-wide audit |
| `dispensing_records` | Self only | Catchment visibility | Prescribing doctor | Facility dispensary | Financial / Inventory |
| `asha_tasks` | Disallowed | Assigned ASHA only | Assigning doctor | Disallowed | Operational monitoring |

---

## 6. Private Storage Bucket Security
- Clinical media, scanned reports, and prescriptions reside in two private storage buckets:
  1. `diagnostic_documents`
  2. `prescription_documents`
- Public access is disabled on both buckets.
- Storage policies in `storage.objects`:
  - `SELECT`: Restricted to users with matching `has_document_access(storage.objects.name)` function.
  - `INSERT`: Restricted to verified Doctors, Lab Techs, and ASHAs during an active consultation or order.
- Signed URLs have a maximum time-to-live (TTL) of 900 seconds (15 minutes).
