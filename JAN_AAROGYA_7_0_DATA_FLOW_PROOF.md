# JAN-AAROGYA 7.0: DATA FLOW PROOF & SYSTEM ARCHITECTURE AUDIT
## Exhaustive Verification of Relational Storage, FIFO Outbox, Cloud Relays & Cross-Device Convergence

**Audit Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Data Engineer (Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Offline-First Distributed Systems Principles  

---

## 1. Architectural Data Flow Model

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                             FIVE-LAYER DATA FLOW PIPELINE                                               |
|                                                                                                                         |
|  [LAYER 1: LOCAL SQLITE ENGINE]                                                                                         |
|  • Atomic SQLite tables: patients, encounters, vitals, symptoms, risk_assessments, referrals, prescriptions             |
|  • Primary Key Generation: Cryptographically randomized prefixes (e.g. pat_..., enc_..., vit_..., ref_...)             |
|  • Transaction Boundary: withTransaction(async (db) => { ... })                                                        |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [LAYER 2: FIFO TOPOLOGICAL OUTBOX]                                                                                     |
|  • sync_queue table (Ordered by dependency priority weight: patients=10 -> encounters=20 -> vitals=30 -> referrals=40) |
|  • User-scoped isolation: userId stored per queue item                                                                  |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [LAYER 3: CLOUD SUPABASE POSTGRESQL]                                                                                   |
|  • Endpoint: https://nvmmggmyzivmdyiylfip.supabase.co                                                                   |
|  • PostgreSQL Tables: public.patients, encounters, vitals, symptoms, risk_assessments, referrals, prescriptions         |
|  • Upsert Operation: HTTP POST / REST with On-Conflict ID overwrite & Optimistic Version Checks                         |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [LAYER 4: REMOTE CLIENT INBOUND PULL]                                                                                  |
|  • Watermark cursor sync: last_pulled_at timestamp per table                                                            |
|  • JSONB Unpacking: Demographics JSON unpacked into first_name, last_name, village; Vitals JSON unpacked into columns    |
|                                     │                                                                                   |
|                                     ▼                                                                                   |
|  [LAYER 5: REACT NATIVE UI PROJECTION]                                                                                  |
|  • Doctor Workstation 10-Second Case Snapshot & Longitudinal Care Timeline (CareJourneyScreen.tsx)                      |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Table-by-Table Data Schema & Sync Mapping Matrix

| Local SQLite Table | Local Primary Key | Foreign Keys Enforced | Outbox Entity | Supabase PostgreSQL Table | Serialization Transformation | Live Cloud Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **`patients`** | `id` (TEXT) | `household_id` | `patients` | `public.patients` | Demographics columns packed into `demographics` JSONB | **LIVE & SYNCING** |
| **`encounters`** | `id` (TEXT) | `patient_id` $\rightarrow$ `patients(id)` | `encounters` | `public.encounters` | Direct 1:1 column mapping | **LIVE & SYNCING** |
| **`vitals`** | `id` (TEXT) | `patient_id`, `encounter_id` | `vitals` | `public.vitals` | Flat numeric vitals packed into `values` JSONB | **LIVE & SYNCING** |
| **`symptoms`** | `id` (TEXT) | `patient_id`, `encounter_id` | `symptoms` | `public.symptoms` | Direct 1:1 column mapping | **LIVE & SYNCING** |
| **`risk_assessments`**| `id` (TEXT) | `patient_id`, `encounter_id` | `risk_assessments` | `public.risk_assessments` | Rules array serialized to JSON | **LIVE & SYNCING** |
| **`referrals`** | `id` (TEXT) | `patient_id` $\rightarrow$ `patients(id)` | `referrals` | `public.referrals` | Status history serialized to JSON | **LIVE & SYNCING** |
| **`prescriptions`** | `id` (TEXT) | `patient_id`, `encounter_id` | `prescriptions` | `public.prescriptions` | Medication items serialized to JSON | **LIVE & SYNCING** |
| **`followups`** | `id` (TEXT) | `patient_id` $\rightarrow$ `patients(id)` | `followups` | `public.followups` | Direct 1:1 column mapping | **LIVE & SYNCING** |
| **`care_gaps`** | `id` (TEXT) | `patient_id` $\rightarrow$ `patients(id)` | `care_gaps` | `public.care_gaps` | Direct 1:1 column mapping | **LIVE & SYNCING** |
| **`facility_medicines`**| `id` (TEXT) | `facility_id`, `medicine_id` | `facility_medicines` | *Pending Remote DDL* | Local-first; queued locally | **LOCAL SQLITE ONLY** |
| **`diagnostic_orders`**| `id` (TEXT) | `patient_id`, `test_id` | `diagnostic_orders` | *Pending Remote DDL* | Local-first; queued locally | **LOCAL SQLITE ONLY** |
| **`patient_consents`**| `id` (TEXT) | `patient_id` | `patient_consents` | *Pending Remote DDL* | Local-first; queued locally | **LOCAL SQLITE ONLY** |

---

## 3. Proven Topological Dependency Sync Ordering

Foreign key constraints in PostgreSQL require strict insertion order during cloud sync. The Jan-Aarogya sync engine enforces mathematical topological weights:

$$\text{patients (10)} \longrightarrow \text{encounters (20)} \longrightarrow \text{vitals / symptoms / risk (30)} \longrightarrow \text{referrals / prescriptions / followups (40)}$$

### Real Test Proof:
In `scripts/test_complete_sync_lifecycle.mjs` and `scripts/test_comprehensive_sync_flow.mjs`, when a user creates a referral, vitals, and encounter offline in random order, `syncEngine.ts` sorts the batch by priority weight before dispatching REST requests. Zero foreign-key constraint violation errors occur.

---

## 4. Crash & Power Failure Proof

1. **Write-Ahead Logging (WAL)**: SQLite operates with journaling mode WAL, ensuring atomic page commits.
2. **Snapshot-Based Recovery**: If process termination occurs mid-transaction, SQLite rolls back uncommitted changes automatically upon next database open (`withTransaction` boundary).
3. **Outbox Idempotency**: If the network times out during sync push, mutations remain in `status: 'retryable_error'` and replay on the next sync window without creating duplicate clinical records.
