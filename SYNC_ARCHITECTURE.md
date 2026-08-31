# Jan-Aarogya Offline-First Sync Architecture & Concurrency Model

---

## 1. System Overview & Core Invariants

Jan-Aarogya implements a robust, bidirectional, offline-first synchronization architecture tailored for rural and frontline healthcare:
1. **Immediate Local Persistence**: All reads and writes occur directly against a local SQLite database on the device. Network connectivity is never a prerequisite for clinical operations.
2. **Atomic Outbox Staging**: Every domain mutation commits its state and an outbox queue record atomically within the same SQLite transaction.
3. **Topological Dependency Push**: Outbound mutations are pushed in strict relational dependency order (`patients` $\rightarrow$ `encounters` $\rightarrow$ `vitals`/`symptoms` $\rightarrow$ `referrals`/`prescriptions`/`followups`) with automated parent resolution to eliminate foreign-key constraint violations.
4. **Watermark Inbound Pull**: Inbound sync queries Supabase for changes with `updated_at > lastWatermarkCursor`, advancing the cursor to the cycle start time to guarantee zero missed concurrent writes.
5. **Local Derivation of Metrics & Care Gaps**: Dashboard counters, operational triage attention, and Care Gaps are recomputed locally on each device from synchronized authoritative clinical records rather than synchronizing stale derived numbers.
6. **Separation of Clinical Priority & Operational Attention**: Clinical priority (`routine`, `urgent`, `emergency`) is a medical judgment stored permanently in the database; operational waiting-time escalation is evaluated at runtime and never mutates the underlying clinical record.

---

## 2. Bidirectional Data Flow Lifecycle

```
[ FRONT-LINE USER MUTATION ]
             │
             ▼
[ SQLITE TRANSACTION ] ──► (Local Domain Row Committed + Sync Outbox Entry Staged Atomically)
             │
             ▼
[ UI IMMEDIATELY UPDATED ]
             │
             ▼
   Is Device Online?
    ├── NO  ──► [ Status: PENDING in SQLite Outbox ] ──► (Safe across app restart & crashes)
    └── YES ──► [ SYNC WORKER: TOPOLOGICAL PUSH ]
                     │
                     ▼
           [ SUPABASE / POSTGRES BATCH UPSERT ]
                     │
                     ▼
           [ SERVER ACKNOWLEDGEMENT (HTTP 200/201) ]
                     │
                     ├──► Outbox Item Marked SYNCED / Reconciled
                     └──► Local Record synced_at Updated
                               │
                               ▼
           [ INBOUND WATERMARK PULL (updated_at > cycleStartTime) ]
                               │
                               ▼
           [ LOCAL CONFLICT & CONCURRENCY RESOLUTION ]
                               │
                               ▼
           [ LOCAL RECOMPUTATION OF CARE GAPS & TRIAGE COUNTERS ]
```

---

## 3. Concurrency & Conflict Strategy per Entity

| Entity Layer | Concurrency Model | Conflict Resolution Policy |
| :--- | :--- | :--- |
| **Patient Demographics** | Optimistic Versioning (`version` field) | Latest version merges non-conflicting fields; stale versions reject with `CONFLICT`. |
| **Clinical Encounters** | Append-Only Immutable | Cannot be updated destructively; new observations create distinct timestamped records. |
| **Vitals & Symptoms** | Append-Only Clinical Stream | Tied to specific encounters with provenance; never overwritten. |
| **Risk Assessments** | Rule Engine Snapshot | Linked to encounter timestamp; immutable CDS record. |
| **Referrals** | Validated State Machine | Transitions validated against canonical lifecycle (`Created` $\rightarrow$ `Routed` $\rightarrow$ `Accepted` $\rightarrow$ `In Consultation` $\rightarrow$ `Completed`). Contradictory updates flag `CONFLICT`. |
| **Prescriptions** | Immutable Doctor Orders | Authoritative medication orders signed by doctor; corrections create versioned addendums. |
| **Follow-ups** | Operational Terminal State | Finalized `Completed` status takes precedence over `pending`. |
| **Consultation Messages** | Chronological Append-Only | Messages sequenced by monotonic `created_at` timestamp. |

---

## 4. Crash Recovery & Atomicity Guarantees

| Crash Phase | System State on Crash | Recovery Behavior on App Restart |
| :--- | :--- | :--- |
| **Phase A: Before Domain Commit** | No data written to SQLite | Transaction rolls back cleanly; zero partial state. |
| **Phase B: Between Domain & Outbox** | Blocked by SQLite transaction | Both domain record and outbox item are committed together; partial state impossible. |
| **Phase C: Offline Storage** | Stored in SQLite `sync_queue` | Outbox items persist across app kills; processed upon network restoration. |
| **Phase D: Mid-Upload Network Cut** | Request fails or times out | Sync item transitions to `retryable_error` with incremented `attempts`; retried with exponential backoff. |
| **Phase E: Server Write Before ACK** | Record written on Supabase, ACK lost | Client retries push; server executes idempotent upsert using stable PK; ACK returned; outbox marked `synced`. |
| **Phase F: ACK Before Local Queue Delete**| Record synced on server, local queue dirty | Subsequent push confirms server presence, marks queue item `reconciled`, updates local `synced_at`. |

---

## 5. Watermark Safety Guarantee

To prevent race conditions during inbound pull:
1. `cycleStartTime` is captured at the very beginning of the sync cycle.
2. The pull query retrieves all remote records where `updated_at > lastWatermarkCursor`.
3. Upon cycle completion, `lastWatermarkCursor` is advanced strictly to `cycleStartTime`.
4. Any record modified on Supabase while the pull was in flight will have `updated_at >= cycleStartTime` and is guaranteed to be retrieved in the subsequent incremental pull cycle.

---

## 6. Multi-User & Shared Device Isolation

1. **Session Purge**: On sign-out, `useSessionStore` resets `userId`, `role`, `token`, and `activePatientId`, clearing in-memory caches.
2. **User-Scoped Outbox Queries**: SQLite `sync_queue` queries include `WHERE user_id = :currentUserId` so that pending mutations from User A cannot be viewed or manipulated by User B.
3. **Facility Boundaries**: Clinician referral queues filter by `to_facility_id = :assignedFacilityId`, preventing unauthorized access to patient cases across different health centers.
