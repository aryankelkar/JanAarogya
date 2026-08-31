# JAN-AAROGYA 10.2: SYNC CONSISTENCY & AUTHORITATIVE TRUTH AUDIT

## 1. Executive Summary & Root Cause Analysis

### 1.1 The Observed Contradiction
In prior versions, the application UI exhibited a visible sync-state contradiction:
- **Header Badge**: Displayed `3 updates pending` (in amber).
- **Sync Status Modal**: Displayed `Pending Upload: 0 records`, `Last Sync: Just now`, and `✓ ALL CHANGES SYNCED: All local healthcare entries and clinical updates are securely backed up in the cloud registry.`

### 1.2 Forensic Root Cause Investigation
The contradiction occurred because four disparate subsystems derived disjoint fractions of sync state using conflicting SQL filters and unsynchronized React component states:

```text
[LEGACY FLAWED DATA FLOW (Split-Brain Architecture)]

SQLite sync_queue Table
 ├── getPendingCount()      --> Filtered: attempts = 0 AND last_error IS NULL.
 │                               (Evaluated to 0 when retryable network attempts were present)
 │
 ├── getQueueSummary()      --> Counted retryableError globally across all users without isolation.
 │
 ├── getAllQueueItems(uid)  --> Filtered by activePatientId / currentUserId.
 │                               (Evaluated to 0 when patient ID was unset or user ID differed)
 │
 └── sessionStore.pending   --> Stored partial count; rarely recomputed in lockstep with queue changes.

[Resulting UI Split-Brain]:
  • SyncStatusBadge computed: totalWaiting = pendingCount + retryableCount (evaluating to 3) -> "3 updates pending"
  • SyncStatusModal computed: pendingQueueItems = queueItems (evaluating to 0) -> "0 records" & "ALL CHANGES SYNCED"
  • In addition, the modal claimed records were "backed up in cloud" even while mutations sat unacknowledged in local SQLite!
```

---

## 2. Corrected 10.2 Authoritative Sync Architecture

### 2.1 Single Canonical Sync State
A single canonical contract `CanonicalSyncState` is now derived directly from SQLite `sync_queue` records:

```typescript
export interface CanonicalSyncState {
  pendingUploadCount: number; // Mutations with attempts === 0 and last_error IS NULL
  failedCount: number;        // Unrecoverable permanent errors (attempts >= 5 or PERMANENT:)
  retryingCount: number;      // Temporary retryable failures (attempts < 5)
  conflictCount: number;      // Mutations flagged for clinical conflict resolution
  totalWaitingCount: number;  // pendingUploadCount + retryingCount + failedCount + conflictCount
  hasUnsyncedChanges: boolean;// totalWaitingCount > 0
  categories: { [entityType: string]: number }; // Database-derived entity breakdown
}
```

```text
[CORRECTED 10.2 UNIFIED ARCHITECTURE]

                      authoritative SQLite sync_queue table
                                        │
                                        ▼
                   syncQueueRepository.getCanonicalSyncState()
                                        │
                                        ▼
                             CanonicalSyncState
       ┌────────────────────────────────┴────────────────────────────────┐
       ▼                                                                 ▼
useSync() Hook                                                    Session Store
       │                                                                 │
       ├────────────────────────────────────────┐                        │
       ▼                                        ▼                        ▼
[Header Badge]                          [Sync Status Modal]             [Desktop Navbar]
• 0 pending: "Synced"                   • 0 pending: "0 changes"        • 0 pending: "✓ Synced"
• >0 pending: "X changes waiting"       • >0 pending: "X changes"       • >0 pending: "X Waiting"
• Real-time reactive updates            • Breakdown by entity category  • Invariant: 100% agreement
```

---

## 3. Strict State Definitions & Messaging Semantics

| Concept | Authoritative Definition | UI Copy (Header / Modal) |
| :--- | :--- | :--- |
| **Pending Upload** | Local clinical mutations in SQLite WAL not yet acknowledged by Supabase. | `"X changes waiting to sync"` |
| **Failed Sync** | Mutations whose upload attempts exceeded threshold or suffered fatal validation. | `"Failed · Needs attention"` |
| **Retrying Sync** | Temporary network or socket dropped requests awaiting retry. | `"Retrying (Attempt N)"` |
| **Unsynced Local Data** | Local clinical records exist on device but have not been synced to cloud. | `"Saved securely on this device · Waiting to sync"` *(NEVER claim backed up)* |
| **Fully Synced** | Zero unacknowledged mutations in SQLite outbox and server 200 acknowledged. | `"Synced"` / `"✓ ALL CHANGES SYNCED · Saved on this device and synced to Jan-Aarogya cloud."` |
| **Last Sync** | The exact timestamp when the last successful remote sync cycle completed. | `"Last successful sync: [Time]"` *(Never based on button press or local write)* |

---

## 4. Hard Synchronization Invariants

$$\mathbf{Invariant\ 1:\ Header\ Badge\ Agreement}$$
$$\mathbf{HEADER\_PENDING\_COUNT} \equiv \mathbf{MODAL\_PENDING\_COUNT} \equiv \mathbf{CANONICAL\_SYNC\_STATE.totalWaitingCount}$$

$$\mathbf{Invariant\ 2:\ Honest\ Cloud\ Back-up\ Claim}$$
$$\mathbf{Display\ "Backed\ Up\ in\ Cloud"} \iff \mathbf{CANONICAL\_SYNC\_STATE.totalWaitingCount} = 0 \land \mathbf{conflictCount} = 0$$

$$\mathbf{Invariant\ 3:\ Clinical\ Urgency\ Preservation\ (Screenshot\ 2)}$$
$$\mathbf{Triage\ Physiological\ Urgency} \equiv \mathbf{Referral\ Urgency} \equiv \mathbf{Case\ Snapshot\ Header\ Urgency}$$

---

## 5. Automated E2E Verification & Test Results

The test suite (`scripts/test_sync_status_consistency_e2e.mjs`) validates all 16 core synchronization scenarios:

1. **Initial Pending Count**: Verified 0 at clean startup.
2. **Single Mutation**: Enqueuing encounter increments canonical count $0 \rightarrow 1$.
3. **Three Mutations**: Enqueuing Rx + Referral increments canonical count $1 \rightarrow 3$.
4. **Header Invariant**: Header renders `"3 changes waiting to sync"`.
5. **Modal Invariant**: Modal renders `"Waiting to sync: 3 changes"` and `"WAITING TO SYNC (3)"`.
6. **Successful Sync**: Acknowledging all 3 items transitions database $3 \rightarrow 0$.
7. **Header Convergence**: Header transitions synchronously to `"Synced"`.
8. **Modal Convergence**: Modal transitions synchronously to `"✓ ALL CHANGES SYNCED"`.
9. **Claim Truthfulness**: `"Saved on this device and synced to Jan-Aarogya cloud."` appears only at count = 0.
10. **Failed Sync Reassurance**: Network error renders `"Saved securely on this device · Waiting to sync"`.
11. **Retry Recovery**: Successful retransmission clears queue item cleanly.
12. **App Restart Durability**: Killing and restarting app restores exact 2 pending items from SQLite.
13. **Duplicate Idempotency**: Multiple concurrent manual sync triggers do not duplicate records.
14. **Inbound Pull Isolation**: Downloaded remote encounters do not increase pending upload outbox.
15. **Last Sync Semantics**: `last_successful_sync_at` updates strictly on server ACK completion.
16. **Cross-Device Convergence**: Device B pulls record without incrementing its local pending outbox.

```text
============================================================
SYNC CONSISTENCY SUITE: ALL 16 / 16 TESTS PASSED (100%)
============================================================
JAN-AAROGYA 6.7+ MASTER TEST RUN COMPLETE
Total Suites: 30
Passed Suites: 30
Failed Suites: 0
Pass Rate: 100.0%
============================================================
```

---

## 6. Doctor Consultation Workspace Enhancement (Screenshot 2)

- **Clinical Priority Invariant**: `Suspected Acute Cardiac Episode` now derives physiological emergency urgency (`EMERGENCY` with error badge) instead of falling back to `ROUTINE`.
- **Doctor Fallback Routing Integration**: If the referral is in `Created` status, the doctor is presented with the explicit `[ Route Patient to Facility ]` action opening `<DoctorReferralRoutingModal />`.
