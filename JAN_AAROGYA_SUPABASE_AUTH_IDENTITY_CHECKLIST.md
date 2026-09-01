# JAN-AAROGYA: SUPABASE AUTH & IDENTITY CHECKLIST

**Document Purpose**: Definitive Verification Checklist for Staff & Patient Identity Authority  
**Version**: 13.0  
**Date**: 2026-09-01  

---

## 1. Staff Identity Verification Checklist

- [x] **Primary Key Equality**: `auth.users.id` == `public.users.id`.
- [x] **Canonical Staff ID**: `public.users.staff_identifier` formatted as `JA-ASHA-XXXXXX`, `JA-DOC-XXXXXX`, or `JA-ADM-XXX`.
- [x] **Zero Synthetic IDs**: Staff ID is never generated randomly during login, profile editing, or hydration.
- [x] **Sole Authority Online**: Supabase Auth decides credential validity when online. No fake local sessions are manufactured when online authentication fails.
- [x] **Offline Durability**: Only previously enrolled and locally authenticated profiles with matching credentials can be restored while offline.
- [x] **Multi-Device Resolution**: Device B resolves exact `staff_identifier`, `role`, and `facility_id` upon logging in with identical credentials.

---

## 2. Patient Identity Verification Checklist

- [x] **Canonical Database Key**: `patients.id` (e.g. `patient_1788118299896_1yknro0`) is immutable and serves as relational foreign key target for `encounters`, `vitals`, `prescriptions`, `referrals`, `care_gaps`, and `consents`.
- [x] **Canonical Human Identifier**: `patients.patient_identifier` (e.g. `JA-THN-XXXXXX`) is preserved across all sync cycles.
- [x] **Zero Duplicate Patients**: Inbound sync checks `patients.id` and updates in place rather than creating new records.
- [x] **Patient PIN Security**: SHA-256 PIN hash and salt stored in `demographics` are preserved intact during remote hydration.
- [x] **Catchment Alignment**: ASHA worklist queries patients by `registered_by_asha_id` and assigned village catchment.
