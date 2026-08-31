# JAN-AAROGYA 11.2: LEGACY USER MIGRATION & RECONCILIATION REPORT

**Audit Date**: 2026-08-30  
**Status**: IDEMPOTENT & ZERO DATA LOSS VERIFIED  
**Service**: `src/services/legacyUserMigrationService.ts`

---

## 1. Classification of Discovered Accounts

| Account / Identifier | Discovered Status | Cloud Identity Linked? | Migration Action Taken |
| :--- | :--- | :--- | :--- |
| `JA-DOC-120338` (`usr_doc_karjat_01`) | Canonical Staff | Yes (`usr_doc_karjat_01`) | Identity chain preserved |
| `JA-ASHA-019284` (`usr_asha_karjat_01`) | Canonical Staff | Yes (`usr_asha_karjat_01`) | Identity chain preserved |
| `JA-THN-836914` (`patient_1787942723731_ujlgku9`) | Cloud Patient | Yes (Live Supabase) | Demographics & PIN Hash rehydrated |
| `JA-THA-324452` (`patient_1787998890653_0ytitv8`) | Cloud Patient | Yes (Live Supabase) | Demographics & PIN Hash rehydrated |
| `JA-RGD-727002` (`pat_flow_1788007727002`) | Cloud Patient | Yes (Live Supabase) | Demographics & PIN Hash rehydrated |

---

## 2. Safety Invariants Enforced During Migration

1. **Zero Duplicate Accounts**: Repeated migration runs produce 0 duplicate records.
2. **Preserved Foreign Keys**: Encounters, vitals, prescriptions, and referrals remain tied to their original patient UUIDs.
3. **No Guessing / Admin Review Gate**: Ambiguous accounts without matching canonical identifiers are flagged for administrator resolution.
