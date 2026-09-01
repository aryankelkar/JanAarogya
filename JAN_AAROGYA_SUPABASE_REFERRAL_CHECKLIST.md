# JAN-AAROGYA: SUPABASE REFERRAL SCHEMA & RLS CHECKLIST

**Document Purpose**: Authoritative Checklist for Supabase Referral Tables, Triggers & Policies  
**Version**: 13.0  
**Date**: 2026-09-01  

---

## 1. Schema & Constraints Checklist

- [x] **Primary Table**: `public.referrals` with primary key `id TEXT`.
- [x] **Foreign Keys**:
  - `patient_id REFERENCES public.patients(id) ON DELETE CASCADE`
  - `encounter_id REFERENCES public.encounters(id) ON DELETE SET NULL`
  - `from_facility_id REFERENCES public.facilities(id) ON DELETE SET NULL`
  - `to_facility_id REFERENCES public.facilities(id) ON DELETE SET NULL`
- [x] **FSM Trigger**: `validate_referral_transition()` trigger attached `BEFORE UPDATE OF status ON public.referrals`.
  - Supports `Created` -> `Routed`, `Accepted`, `Patient Reached`, `In Consultation`, `Cancelled`.
  - Supports `Routed` -> `Accepted`, `Patient Reached`, `In Consultation`, `Rejected`, `Cancelled`.
  - Supports `Accepted` -> `Patient Reached`, `In Consultation`, `Cancelled`.
  - Supports `Patient Reached` -> `In Consultation`, `Cancelled`.
  - Supports `In Consultation` -> `Consultation Completed`, `Consulted`, `Treatment Recorded`, `Treatment`, `Follow-up`, `Completed`.
- [x] **Audit Table**: `public.referral_status_history` with foreign key `referral_id REFERENCES public.referrals(id) ON DELETE CASCADE`.

---

## 2. Row-Level Security (RLS) Checklist

- [x] **RLS Enabled**: `ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;`
- [x] **SELECT Policy**:
  - ASHA can read referrals created by them or for patients in their catchment.
  - Doctor can read referrals assigned to their facility (`to_facility_id = public.auth_user_facility()`) or unrouted in block (`to_facility_id IS NULL`).
- [x] **INSERT Policy**:
  - Authenticated ASHA and Doctor users can insert new referrals.
- [x] **UPDATE Policy**:
  - Receiving facility doctors can update referral status (intake, consultation, treatment, completion) and route unrouted referrals.
