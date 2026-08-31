# JAN-AAROGYA 11.5: SUPABASE MANUAL CONFIGURATION & VERIFICATION CHECKLIST

**Audit Date**: 2026-08-30  
**Target Environment**: Live Supabase Project (`https://nvmmggmyzivmdyiylfip.supabase.co`)

---

## 1. Developer Manual Inspection Checklist

The developer must verify the following items directly in the Supabase Dashboard:

### 1.1 Authentication $\rightarrow$ Users
- [ ] Ensure `doc.karjat@janaarogya.gov.in` exists with ID `usr_doc_karjat_01` (or matching UUID).
- [ ] Ensure `asha.karjat@janaarogya.gov.in` exists with ID `usr_asha_karjat_01`.
- [ ] Ensure Email Confirmations are disabled for internal offline-first staff provisioning.

### 1.2 Table Editor $\rightarrow$ `public.users`
- [ ] Ensure `usr_doc_karjat_01` has `role = 'doctor'`, `facility_id = 'fac_karjat_sdh'`, `staff_identifier = 'JA-DOC-120338'`.
- [ ] Ensure `usr_asha_karjat_01` has `role = 'asha'`, `facility_id = 'fac_karjat_sdh'`, `staff_identifier = 'JA-ASHA-019284'`.

### 1.3 Table Editor $\rightarrow$ Clinical Tables
- [ ] `public.patients`: Confirm rows have `demographics` JSON containing `firstName`, `lastName`, `patientIdentifier`, `pinHash`, `pinSalt`.
- [ ] `public.encounters`: Confirm `patient_id` foreign keys resolve to `public.patients.id`.
- [ ] `public.referrals`: Confirm `to_facility_id` maps to valid facility strings (`fac_karjat_sdh`, `fac_thane_dch`).

### 1.4 Storage $\rightarrow$ Buckets
- [ ] Confirm private bucket `clinical-documents` exists.
- [ ] Confirm Public Access is **DISABLED** on `clinical-documents`.
- [ ] Confirm RLS Policies are applied allowing authenticated doctors/ASHAs to upload and download objects.

---

## 2. Items That Cannot Be Fixed From Mobile Code Alone

1. **Privileged Staff Auth User Creation**: If creating new staff accounts from scratch without an existing user, an administrative Edge Function or backend service must be invoked because the mobile client intentionally lacks the `SUPABASE_SERVICE_ROLE_KEY`.
2. **Storage Bucket Creation**: Private bucket provisioning must be performed in Supabase Dashboard / Terraform / SQL migration.
3. **Database Level Indexes & Constraints**: Primary key and foreign key constraint enforcement in PostgreSQL must be provisioned via database migration scripts.
