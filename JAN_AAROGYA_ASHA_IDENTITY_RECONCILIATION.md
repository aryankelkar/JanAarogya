# Jan-Aarogya: ASHA Identity Reconciliation & Legacy Migration Guide

**Document Version**: 2.0  
**Target Invariant**: ONE ASHA PERSON $\rightarrow$ ONE CANONICAL STAFF ID $\rightarrow$ ONE SUPABASE AUTH USER $\rightarrow$ ONE public.users ROW $\rightarrow$ ONE FACILITY BINDING  

---

## 1. Identity Graph & Mapping Matrix

Every field worker identity in Jan-Aarogya maps deterministically across layers:

| Layer | Value Format | Example | Authority |
| :--- | :--- | :--- | :--- |
| **Human Staff ID** | `JA-ASHA-XXXXXX` | `JA-ASHA-972702` | Canonical field identifier |
| **Mobile Number** | 10-digit numeric | `9876543210` | Field authentication identifier |
| **Supabase Auth Email** | `asha.<phone>@janaarogya.gov.in` | `asha.9876543210@janaarogya.gov.in` | Internal Auth bridge |
| **Supabase Auth UUID** | Standard UUIDv4 | `8b3d9eed-4e59-4592-9e99-77b6f80539d3` | Authoritative Auth ID |
| **public.users Row** | `id = auth.users.id` | `8b3d9eed-4e59-4592-9e99-77b6f80539d3` | Relational application user |
| **Facility Binding** | Facility ID | `fac_khandas_phc` | Primary health facility scope |
| **Catchment Binding** | Village / Locality | `Khandas Village` | Operational catchment worklist |

---

## 2. Legacy Reconciliation Rules

For accounts created during prior development milestones:

1. **`JA-ASH-XXXXXX` $\longrightarrow$ `JA-ASHA-XXXXXX`**:
   - `JA-ASH-109283` is reconciled to the canonical Karjat ASHA account `JA-ASHA-019284` (Surekha Patil).
2. **`JA-ASHA-790416` $\longrightarrow$ `JA-ASHA-972702`**:
   - `JA-ASHA-790416` generated during test provisioning is mapped to `JA-ASHA-972702` (Anant Amb).
3. **Clinical Record Preservation**:
   - All encounters, triage vitals, and referrals linked to previous temporary IDs retain valid authorship via alias resolution. No clinical records are orphaned or deleted.
