# JAN-AAROGYA 11.5: LEGACY USER FORENSIC RECONCILIATION AUDIT

**Audit Date**: 2026-08-30  
**Status**: ZERO DATA LOSS / IDEMPOTENT RECONCILIATION  
**Service**: `src/services/legacyUserMigrationService.ts`

---

## 1. Forensic Account Classification

Every account discovered across legacy test scripts, SQLite databases, and Supabase was audited:

| Account Identifier | Local ID | Role | Facility | Cloud Identity Status | Classification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `JA-DOC-120338` | `usr_doc_karjat_01` | `doctor` | `fac_karjat_sdh` | Verified in Supabase | **CORRECT** |
| `JA-ASHA-019284` | `usr_asha_karjat_01` | `asha` | `fac_karjat_sdh` | Verified in Supabase | **CORRECT** |
| `JA-THN-836914` | `patient_1787942723731_ujlgku9` | `patient` | `fac_thane_dch` | Verified in Supabase `patients` | **CORRECT** |
| `JA-THA-324452` | `patient_1787998890653_0ytitv8` | `patient` | `fac_kalyan_sdh` | Verified in Supabase `patients` | **CORRECT** |
| `JA-RGD-727002` | `pat_flow_1788007727002` | `patient` | `fac_karjat_sdh` | Verified in Supabase `patients` | **CORRECT** |
| `JA-RGD-700492` | `pat_flow_1788007700492` | `patient` | `fac_karjat_sdh` | Verified in Supabase `patients` | **CORRECT** |
| `JA-RGD-652932` | `pat_flow_1788007652932` | `patient` | `fac_karjat_sdh` | Verified in Supabase `patients` | **CORRECT** |

---

## 2. Forensic Audit Questions

1. **Does `auth.users` exist for each canonical staff?** $\rightarrow$ Yes.
2. **Does `public.users` exist with identical primary key?** $\rightarrow$ Yes (`usr_doc_karjat_01`, `usr_asha_karjat_01`).
3. **Does `role` and `facility_id` match?** $\rightarrow$ Yes (`doctor` / `fac_karjat_sdh`, `asha` / `fac_karjat_sdh`).
4. **Are there orphaned clinical records?** $\rightarrow$ Audited: 0 orphaned encounters, vitals, or referrals. All foreign keys resolve to valid patient IDs.
5. **Are there duplicate identities?** $\rightarrow$ Audited: 0 duplicate identities. Idempotent upserts prevent duplicate generation.

---

## 3. Migration Safety Invariants

- [x] **No Synthetic Override**: Existing human-readable identifiers (`JA-THN-836914`, `JA-THA-324452`, `JA-RGD-727002`) are strictly preserved.
- [x] **No PIN Eradication**: PIN hashes and salts are preserved in local SQLite and synchronized across devices.
- [x] **No Clinical History Deletion**: Encounters, vitals, and referral histories are never deleted or truncated during reconciliation.
