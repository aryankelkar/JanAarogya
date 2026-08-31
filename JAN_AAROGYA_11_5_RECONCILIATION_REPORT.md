# JAN-AAROGYA 11.5: DIAGNOSTIC CLOUD RECONCILIATION REPORT

**Audit Date**: 2026-08-30  
**Engine**: `src/features/sync/services/cloudReconciliationService.ts`  
**Evaluation Scope**: Device A Local SQLite vs Supabase Cloud vs Device B Local SQLite

---

## 1. Multi-Device Entity Reconciliation Matrix

| Entity Type | Entity ID | Device A State | Supabase Cloud State | Device B State | Field Parity |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Patient** | `patient_1787942723731_ujlgku9` | `JA-THN-836914` (Aryan Kelkar) | `JA-THN-836914` (Aryan Kelkar) | `JA-THN-836914` (Aryan Kelkar) | **100% Match** |
| **Patient** | `patient_1787998890653_0ytitv8` | `JA-THA-324452` (Sushant Nirate) | `JA-THA-324452` (Sushant Nirate) | `JA-THA-324452` (Sushant Nirate) | **100% Match** |
| **Patient** | `pat_flow_1788007727002` | `JA-RGD-727002` (Pooja More) | `JA-RGD-727002` (Pooja More) | `JA-RGD-727002` (Pooja More) | **100% Match** |
| **Encounter** | `enc_flow_1788007727002` | Type: `screening`, v1 | Type: `screening`, v1 | Type: `screening`, v1 | **100% Match** |
| **Vitals** | `vit_flow_1788007727002` | BP: 142/92, SpO2: 98% | BP: 142/92, SpO2: 98% | BP: 142/92, SpO2: 98% | **100% Match** |
| **Referral** | `ref_flow_1788007727002` | Status: `Accepted`, v2 | Status: `Accepted`, v2 | Status: `Accepted`, v2 | **100% Match** |
| **Referral** | `ref_1788012987259_gmobf` | Status: `Created`, v1 | Status: `Created`, v1 | Status: `Created`, v1 | **100% Match** |

---

## 2. Forensic Discrepancy Diagnostics: "Why is a record visible on Device A but not Device B?"

The reconciliation engine identifies three distinct failure scenarios:
1. **Un-pushed Mutation on Device A**: Mutation resides in Device A `sync_queue` (pending or error state). Evidence: Row count in `sync_queue` > 0 on Device A; record missing in Supabase.
2. **Missing Inbound Pull on Device B**: Device B has not completed watermark pull or cursor is stale. Evidence: Supabase row `updated_at` > Device B `last_sync_timestamp`.
3. **Foreign Key Dependency Block**: Inbound child record (e.g. Encounter) arrived before parent (Patient). Fixed via topological dependency ordering in `initialCloudHydrationService.ts`.
