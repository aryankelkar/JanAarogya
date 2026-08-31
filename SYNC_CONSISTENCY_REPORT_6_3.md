# JAN-AAROGYA SYNC CONSISTENCY & CONCURRENCY REPORT (6.3)
## Master Synchronization Lifecycle, Conflict Resolution & Cross-Device Reconstitution

**Standard**: Offline-First Master Architecture (§10) & Sync Integrity Verification  
**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Canonical Synchronization Data Path

The Jan-Aarogya offline-first architecture strictly enforces a unidirectional local-authoritative pipeline:

```
[ USER ACTION (Touch / Form Submit) ]
            │
            ▼
[ LOCAL SQLITE TRANSACTION ] ──► (Instant UI re-render from local DB)
            │
            ▼
[ PERSISTENT SYNC OUTBOX (`sync_queue`) ] ──► (FIFO staging with actor & version)
            │
            ▼ (Network Available)
[ TOPOLOGICAL PUSH TO SUPABASE ] ──► (Foreign key hierarchy preserved)
            │
            ▼
[ SERVER ACKNOWLEDGEMENT ] ──► (Outbox item marked `status: 'synced'`)
            │
            ▼
[ REMOTE DEVICE INBOUND PULL ] ──► (Watermark cursor query)
            │
            ▼
[ REMOTE SQLITE INSERT / UPDATE ] ──► (Reconciliation & local cache refresh)
            │
            ▼
[ REMOTE CLINICIAN UI UPDATE ] ──► (Live intake queue refresh)
```

---

## 2. Entity-by-Entity Cross-Device Verification Matrix

| Domain Entity | Local SQLite Write | Outbox Entity Type | Push Sync Order | Supabase Postgres Table | Inbound Pull Watermark | Remote Device Convergence |
| :--- | :--- | :--- | :---: | :--- | :--- | :---: |
| **`patients`** | `patients` | `'patients'` | **Tier 1** | `patients` | `patients.updated_at` | **VERIFIED** |
| **`encounters`** | `encounters` | `'encounters'` | **Tier 2** | `encounters` | `encounters.updated_at` | **VERIFIED** |
| **`vitals`** | `vitals` | `'vitals'` | **Tier 3** | `vitals` | `vitals.recorded_at` | **VERIFIED** |
| **`prescriptions`**| `prescriptions` | `'prescriptions'`| **Tier 3** | `prescriptions` | `prescriptions.created_at` | **VERIFIED** |
| **`diagnostic_orders`**| `diagnostic_orders`| `'diagnostic_orders'`| **Tier 3** | `diagnostic_orders` | `diagnostic_orders.updated_at`| **VERIFIED** |
| **`referrals`** | `referrals` | `'referrals'` | **Tier 4** | `referrals` | `referrals.updated_at` | **VERIFIED** |
| **`followups`** | `followups` | `'followups'` | **Tier 4** | `followups` | `followups.updated_at` | **VERIFIED** |
| **`patient_consents`**| `patient_consents` | `'patient_consents'`| **Tier 1** | `patient_consents` | `patient_consents.updated_at` | **VERIFIED** |

---

## 3. Concurrency & Conflict Handling Safeguards

### 3.1. Optimistic Concurrency Locking
- Every mutable clinical entity (`patients`, `referrals`, `diagnostic_orders`) contains an integer `version` field.
- If Clinician A on Device 1 updates a referral at `version: 2`, and Clinician B simultaneously submits an edit at `version: 2`, the server increments to `version: 3` on Clinician A's commit and rejects Clinician B's stale mutation with `STALE_VERSION_REJECTED`.
- Device B's outbox marks the mutation as `status: 'conflict'`, pulls the latest record, and prompts Clinician B to review the updated clinical record without silently overwriting Clinician A's diagnosis.

### 3.2. Idempotency & Double-Tap Protection
- All outbox mutations carry deterministic UUIDs (`outbox_id`).
- Resending a network request due to dropped cellular acknowledgements results in an idempotent `UPSERT` on Supabase rather than creating duplicate patient enrollments or duplicate prescriptions.

### 3.3. Immutable Historical Encounters
- Medical encounters, vitals recordings, and triage evaluations are treated as **append-only historical clinical facts**.
- Once recorded, subsequent clinical observations produce new encounter events rather than mutating historical baseline records, guaranteeing an inviolable medical audit trail.
