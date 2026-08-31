# JAN-AAROGYA 11.2: CLOUD DATA OWNERSHIP & QUERY SCOPE AUDIT

**Audit Date**: 2026-08-30  
**Scope**: Codebase Query Scope, Filter Audits, Identity Domain Disambiguation

---

## 1. Explicit Identity Domain Mapping

Jan-Aarogya cleanly separates three distinct identity domains to prevent identity collision:

```
┌────────────────────────────────────────────────────────┐
│  Domain 1: Supabase Auth Identity (auth.users.id)      │
│  • Provider UUID (e.g. usr_doc_karjat_01)              │
│  • Session tokens & JWT claims                         │
└───────────────────────────┬────────────────────────────┘
                            │ 1:1 Mapping
┌───────────────────────────▼────────────────────────────┐
│  Domain 2: Application User Identity (public.users.id) │
│  • Primary Key: usr_doc_karjat_01                      │
│  • Clinical Role, Facility Binding, Catchment Scope    │
└───────────────────────────┬────────────────────────────┘
                            │ 1:1 Mapping
┌───────────────────────────▼────────────────────────────┐
│  Domain 3: Human-Facing Canonical Identifier           │
│  • Doctor: JA-DOC-120338                               │
│  • ASHA: JA-ASHA-019284                                │
│  • Patient: JA-THN-836914, JA-THA-324452               │
└────────────────────────────────────────────────────────┘
```

---

## 2. Query Filter Audit Results

All repository queries across SQLite and Supabase PostgREST were audited for ownership consistency:

- **`patientRepository`**:
  - Direct ID queries use `id = ?` (e.g. `patient_1787942723731_ujlgku9`).
  - Human identifier lookups use `UPPER(patient_identifier) = UPPER(?)` or JSON `patientIdentifier`.
  - Contact number lookups normalize to 10-digit standard.
- **`referralRepository`**:
  - Doctor intake queues filter by `to_facility_id = ? OR to_facility_id IS NULL`.
  - ASHA referral tracking filters by `created_by = ?` or `patient_id = ?`.
- **`encounterRepository`**:
  - Chronological timelines filter by `patient_id = ?`.
  - Author attribution filters by `performed_by = ?`.
