# Jan-Aarogya — Current Authentication & Security Audit

**Audit Date**: September 5, 2026  
**Scope**: Authentication, PIN security, session storage, authorization boundaries, Supabase RLS  
**Auditor**: Lead Security & Healthcare Systems Architect  

---

## 1. Authentication Architecture

### 1.1 Staff Authentication (ASHA, Doctor, Chemist, Admin)
- **Primary Mechanism**: Supabase Auth (`supabase.auth.signInWithPassword`).
- **Identity Chain**:
  ```text
  auth.users.id === public.profiles.id
  ```
- **Role Enforcement**:
  - Derived authoritatively from `public.profiles.role`.
  - Roles supported: `'patient' | 'asha' | 'doctor' | 'chemist' | 'admin'`.
  - Offline mode allows previously enrolled staff to sign in against local SQLite profile cache only if they successfully authenticated online previously.
- **Audit Assessment**: **SECURE**. Online authentication is strictly gated by Supabase Auth with server-issued JWTs.

### 1.2 Patient Authentication
- **Identifiers**: Dual support:
  1. Patient ID (`JA-RG-XXXXXX` format) + 6-digit PIN.
  2. Registered Mobile Number (+91XXXXXXXXXX) + 6-digit PIN (with family member selection for shared household phones).
- **Cryptographic Storage**:
  - PINs are salted with a 16-byte cryptographically secure random salt (`randomBytes(16)`).
  - Stretched via 1,000 iterations of SHA-256 (`src/core/pinCrypto.ts`).
  - Stored in `patients.pin_hash` and `patients.pin_salt`.
  - PINs are **never stored plaintext**, never logged, and never returned in API payloads.
- **Brute Force Protection**:
  - Accounts lock for 15 minutes after 5 consecutive failed PIN attempts (`patients.lockout_until`).
- **Audit Assessment**: **PARTIAL DEFECT IDENTIFIED**.
  - When a patient authenticates, `patientAuthService.ts` produces a client-side synthetic session token:
    ```typescript
    const token = `ja_pat_token_${patient.id}_${Date.now()}`;
    ```
  - This token is saved in `SecureStore`, but does **not** exchange for a scoped Supabase Auth JWT. As a result, direct Supabase queries executed from patient screens run under the anonymous client role, relying on client filtering rather than server-issued JWT claims.

---

## 2. Row-Level Security (RLS) Policy Audit

### 2.1 Core Authorization Helper: `public.has_patient_access(target_patient_id TEXT)`
The authoritative PostgreSQL function `has_patient_access` enforces the following boundaries:

```sql
-- Admin: ZERO individual clinical record access
IF v_role = 'admin' THEN
  RETURN FALSE;
END IF;

-- Chemist: Access limited to patients with prescriptions at chemist's facility
IF v_role = 'chemist' THEN
  RETURN EXISTS (
    SELECT 1 FROM public.prescriptions pr
    WHERE pr.patient_id = target_patient_id
      AND (pr.facility_id = v_facility_id OR pr.facility_id IS NULL)
  );
END IF;

-- ASHA: Access limited to registered patients, assigned patients, or catchment village
IF v_role = 'asha' THEN
  RETURN EXISTS (
    SELECT 1 FROM public.patients p
    WHERE p.id = target_patient_id
      AND (
        p.registered_by_asha_id = v_user_id::text
        OR p.assigned_asha_id = v_user_id::text
        OR (p.primary_facility_id = v_facility_id AND p.village = v_catchment)
      )
  );
END IF;

-- Doctor: Access governed by active referral or prescription at doctor's facility
IF v_role = 'doctor' THEN
  RETURN EXISTS (
    SELECT 1 FROM public.referrals r
    WHERE r.patient_id = target_patient_id
      AND (r.to_facility_id = v_facility_id OR r.from_facility_id = v_facility_id)
  ) OR EXISTS (
    SELECT 1 FROM public.prescriptions pr
    WHERE pr.patient_id = target_patient_id
      AND (pr.doctor_id = v_user_id::text OR pr.facility_id = v_facility_id)
  );
END IF;
```

### 2.2 Table-by-Table RLS Enforcement

| Table | RLS Active | Read Scope | Write Scope |
| :--- | :--- | :--- | :--- |
| `public.patients` | **YES** | `has_patient_access(id)` | ASHA (assigned/registered) / Admin |
| `public.encounters` | **YES** | `has_patient_access(patient_id)` | Performed by authenticated clinician |
| `public.vitals` | **YES** | `has_patient_access(patient_id)` | Performed by authenticated clinician |
| `public.prescriptions`| **YES** | Doctor (facility/patient), Chemist (facility), Patient (self) | Doctor only |
| `public.dispensing_records`| **YES**| Chemist (facility), Doctor (patient), Patient (self) | Chemist (facility) only |
| `public.facility_medicines`| **YES**| Authenticated staff | Chemist (facility), Admin |
| `public.diagnostic_orders`| **YES**| Doctor (ordering/dest), ASHA (catchment), Patient (self) | Doctor, ASHA |

---

## 3. Secret Key & Keyring Security Audit

- **Client Bundle Inspection**: Neither `service_role` key nor database superuser credentials exist in `.env` or application source code.
  - `.env` contains only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` / `ANON_KEY`.
- **Credential Storage**: On mobile devices, session tokens and user identifiers are persisted in `expo-secure-store` (backed by Android Keystore / iOS Keychain). On Web, fallback to `localStorage` is used.
- **Edge Function Security**:
  - `reset-pin` and `manage-staff-account` verify caller authorization server-side using `auth.uid()` before applying password/PIN updates.
