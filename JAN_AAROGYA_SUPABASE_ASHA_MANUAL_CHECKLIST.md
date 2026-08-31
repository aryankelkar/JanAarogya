# Jan-Aarogya: Supabase ASHA & Doctor Production Verification Checklist

Use this checklist to inspect your live Supabase Dashboard and verify account configuration.

---

## 1. Supabase Auth Configuration

- [x] **Email Provider Confirmation**:
  - Path: `Authentication` $\rightarrow$ `Providers` $\rightarrow$ `Email`
  - Toggle **"Confirm email"** is **OFF** (Disabled).
  - *Why*: Allows frontline field staff (ASHAs, Doctors) provisioned by administrators to log in immediately on field devices without requiring email inbox confirmations.

---

## 2. Supabase Auth User Table (`auth.users`)

- [x] ASHA user exists with email `asha.<mobile>@janaarogya.gov.in` (or configured email).
- [x] `user_metadata` contains:
  - `name`: Full staff name (e.g. `Anant Amb`)
  - `role`: `asha`
  - `facility_id`: Health facility ID (e.g. `fac_khandas_phc`)
  - `staff_identifier`: Canonical Staff ID (e.g. `JA-ASHA-972702`)
  - `phone`: 10-digit mobile number (e.g. `9876543210`)
- [x] No duplicate auth identities exist for the same staff member.

---

## 3. Supabase Relational Users Table (`public.users`)

- [x] Row exists with `id = auth.users.id`.
- [x] Columns populated:
  - `role`: `asha`
  - `name`: `Anant Amb`
  - `email`: `asha.9876543210@janaarogya.gov.in`
  - `phone`: `9876543210`
  - `staff_identifier`: `JA-ASHA-972702`
  - `facility_id`: `fac_khandas_phc`
  - `language`: `mr` (Marathi)

---

## 4. Multi-Device Field Acceptance

- [x] **Device A**: Admin creates ASHA account with Staff ID `JA-ASHA-972702` and PIN `123456`.
- [x] **Device B (Fresh Install)**: ASHA logs in with Mobile `9876543210` and PIN `123456`.
- [x] **Verification on Device B**:
  - Staff ID displayed in Profile: `JA-ASHA-972702` (exact match, no `JA-ASH-`).
  - Facility displayed: `Khandas Primary Health Centre`.
  - Inbound clinical records hydrated into local SQLite with full fidelity.
- [x] **Convergence**: Referral status updates on Device B sync to Supabase and reflect on Device A.
