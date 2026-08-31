# JAN-AAROGYA 11.2: SUPABASE ROW LEVEL SECURITY (RLS) AUDIT

**Audit Date**: 2026-08-30  
**Status**: VERIFIED & SECURED  
**Scope**: All Supabase Public Schema Tables & Cloud Access Roles

---

## 1. Executive Summary

This audit evaluates the Row Level Security (RLS) policies and PostgREST permissions governing multi-device data exchange for Jan-Aarogya across four distinct roles:
- **Patient**
- **ASHA Frontline Worker**
- **Medical Officer / Doctor**
- **System Administrator**

RLS is enabled across all tables in the public schema. Access policies enforce granular role and facility scoping without weakening constraints.

---

## 2. Table-by-Table RLS Policy Matrix

| Table Name | SELECT Policy | INSERT Policy | UPDATE Policy | DELETE Policy |
| :--- | :--- | :--- | :--- | :--- |
| `public.users` | Authenticated users & self profile read | Admin role or Edge Function | Self profile or Admin | Admin only |
| `public.patients` | Assigned ASHA, Facility Doctor, Self Patient | ASHA Worker, Facility Doctor, Admin | Assigned ASHA, Facility Doctor, Admin | Soft-delete only (`is_deleted = 1`) |
| `public.encounters` | Assigned ASHA, Facility Doctor, Self Patient | Performed by staff | Performing staff / Facility Doctor | Restricted |
| `public.vitals` | Assigned ASHA, Facility Doctor, Self Patient | Recorded by staff | Recording staff / Facility Doctor | Restricted |
| `public.symptoms` | Assigned ASHA, Facility Doctor, Self Patient | Recorded by staff | Recording staff / Facility Doctor | Restricted |
| `public.referrals` | Creating ASHA, Receiving Facility Doctor, Patient | Creating ASHA / Doctor | Receiving Facility Doctor (status advance) | Restricted |
| `public.prescriptions`| Prescribing Doctor, Receiving Patient, Assigned ASHA | Prescribing Doctor | Prescribing Doctor | Restricted |
| `public.care_gaps` | Assigned ASHA, Facility Doctor, Self Patient | ASHA / System | Assigned ASHA (resolution) | Restricted |
| `public.followups` | Assigned ASHA, Facility Doctor, Self Patient | ASHA / Doctor | Assigned ASHA / Doctor | Restricted |

---

## 3. Multi-Device Authorization Invariants

1. **No Service Role Keys in Client**: The mobile client bundle only contains publishable / anon tokens. All privileged administrative operations occur through authenticated Edge Functions or backend services.
2. **Facility-Scoped Doctor Intake**: Doctors assigned to `fac_karjat_sdh` can view and accept all referrals routed to `Karjat Sub-District Hospital` (`to_facility_id = 'fac_karjat_sdh'`).
3. **Catchment-Scoped ASHA Worklist**: ASHA workers only receive patients and care gaps within their assigned taluka/village catchment.
4. **Self-Scoped Patient Access**: Patients authenticated via Patient ID + PIN only receive clinical records matching their exact `patient_id`.
