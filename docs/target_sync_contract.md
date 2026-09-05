# Target Synchronization Contract & Topological Outbox Architecture

## 1. Core Synchronization Philosophy
Jan-Aarogya operates under a strict **local-first, offline-authoritative** model:
1. Every write operation is written immediately to local SQLite inside an atomic transaction.
2. A corresponding mutation is placed in `sync_queue` (the Outbox).
3. Background synchronization operates on an automatic 5-second interval during active foreground app usage, triggered additionally on network reconnection or `AppState` active transitions.
4. **No WebSockets or Supabase Realtime** are used. Foreground polling and transactional watermarks keep bandwidth consumption low and battery usage minimal on low-end Android hardware.

---

## 2. Sync States & Queue Lifecycle

```
[ PENDING ] ──────────► [ IN_FLIGHT ] ──────────► [ SYNCED ] (Pruned after retention)
     ▲                       │
     │                       ├── (Network / Timeout) ──► [ RETRYABLE_ERROR ] (Exponential backoff)
     │                       │
     │                       ├── (Schema / Unrecoverable) ──► [ PERMANENT_ERROR ] (Quarantine)
     │                       │
     │                       ├── (Server version higher) ──► [ CONFLICT ] (Logged for resolution)
     │                       │
     │                       └── (Parent entity not yet synced) ──► [ DEPENDENCY_BLOCKED ]
     │                                                                     │
     └─────────────────────────────────────────────────────────────────────┘
                             (Unblocked once parent succeeds)
```

### State Definitions:
- `PENDING`: Enqueued and ready for upload.
- `IN_FLIGHT`: Currently locked by active sync worker batch.
- `SYNCED`: Successfully acknowledged by Supabase with server timestamp applied.
- `RETRYABLE_ERROR`: Transient network failure, HTTP 502/503, timeout. Subject to exponential backoff.
- `PERMANENT_ERROR`: Schema mismatch (e.g. PostgREST `PGRST204`), bad foreign key payload, invalid constraint. Quarantined to prevent infinite battery-draining retry loops.
- `CONFLICT`: Remote version diverged. Flagged for review; client does not blindly overwrite server updates.
- `DEPENDENCY_BLOCKED`: The entity requires a parent entity that is either pending or failed. Will not be dispatched until the parent achieves `SYNCED`.

---

## 3. Strict Topological Dependency Ordering
Entities are processed strictly according to foreign key topological priority. Child entities are never dispatched before parent entities:

| Priority | Entity Table | Remote Target | Required Parents |
| :---: | :--- | :--- | :--- |
| **1** | `patients` | `patients` | None |
| **2** | `care_episodes` | `care_episodes` | `patient_id` |
| **3** | `encounters` | `encounters` | `patient_id`, `care_episode_id` |
| **4** | `vitals`, `symptoms`, `risk_assessments` | `vitals`, `symptoms`, `risk_assessments` | `encounter_id` |
| **5** | `referrals` | `referrals` | `patient_id`, `care_episode_id` |
| **6** | `diagnostic_orders` | `diagnostic_orders` | `patient_id`, `care_episode_id` |
| **7** | `diagnostic_results` | `diagnostic_results`| `diagnostic_order_id` |
| **8** | `prescriptions` | `prescriptions` | `patient_id`, `encounter_id` |
| **9** | `dispensing_records` | `dispensing_records`| `prescription_id`, `facility_id` |
| **10** | `followups` | `followups` | `patient_id`, `encounter_id` |
| **11** | `asha_tasks` | `asha_tasks` | `patient_id`, `care_episode_id` |

### Invariant: Zero Synthetic Parents
If an entity references a missing parent, the engine **never** fabricates a dummy parent record. It marks the mutation `DEPENDENCY_BLOCKED` until the parent record is created or retrieved.

---

## 4. Prohibition of `INSERT OR REPLACE`
In SQLite, executing `INSERT OR REPLACE INTO parent_table ...` performs a hidden `DELETE` followed by an `INSERT`. This cascades and deletes all child records (`vitals`, `symptoms`, `prescriptions`) due to `ON DELETE CASCADE` foreign keys.

### Strict Standard:
All clinical and operational upserts must use explicit conflict targets:
```sql
INSERT INTO encounters (id, patient_id, care_episode_id, encounter_type, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  care_episode_id = excluded.care_episode_id,
  encounter_type = excluded.encounter_type,
  updated_at = excluded.updated_at;
```

---

## 5. Exponential Backoff & Error Categorization

```typescript
const BACKOFF_SCHEDULE_MS = [
  5_000,   // Retry 1: 5s
  10_000,  // Retry 2: 10s
  20_000,  // Retry 3: 20s
  40_000,  // Retry 4: 40s
  80_000,  // Retry 5: 80s
  160_000, // Retry 6: 160s
  300_000, // Max Backoff: 5 minutes
];
```

### Error Classification Rules:
```typescript
export function classifySyncError(error: any): 'RETRYABLE_ERROR' | 'PERMANENT_ERROR' {
  const code = error?.code || '';
  const message = error?.message || '';

  // Network timeouts, 5xx server errors, connection resets
  if (code === 'ETIMEDOUT' || code === 'ENOTFOUND' || error?.status >= 500) {
    return 'RETRYABLE_ERROR';
  }

  // PostgREST schema errors, column not found, constraint violations
  if (code.startsWith('PGRST') || code === '23505' || code === '23503' || code === '42703') {
    return 'PERMANENT_ERROR';
  }

  // RLS access denied: token might be expired (retry once after refresh) or permanent permission failure
  if (error?.status === 403 || error?.status === 401) {
    return 'PERMANENT_ERROR';
  }

  return 'RETRYABLE_ERROR';
}
```

---

## 6. Remote Serialization Allowlist
Every database table must have an explicit serialization mapper that strips local metadata before pushing to Supabase. Local fields like `_sync_status`, `is_dirty`, `draft_step`, `local_cached_at` must never leak into Supabase requests.

### Example Contract: `serializeCareEpisodeForSync`
```typescript
export function serializeCareEpisodeForSync(local: CareEpisodeRow) {
  return {
    id: local.id,
    patient_id: local.patient_id,
    status: local.status,
    started_at: local.started_at,
    closed_at: local.closed_at,
    primary_care_need: local.primary_care_need,
    created_by: local.created_by,
    created_by_role: local.created_by_role,
    facility_id: local.facility_id,
    version: local.version,
    created_at: local.created_at,
    updated_at: local.updated_at,
  };
}
```

---

## 7. Canonical Sync Count Query
The UI badge and sync dashboard must execute the exact same canonical aggregation query as the sync engine:

```sql
SELECT
  COUNT(CASE WHEN status = 'PENDING' THEN 1 END) as pending_count,
  COUNT(CASE WHEN status = 'IN_FLIGHT' THEN 1 END) as in_flight_count,
  COUNT(CASE WHEN status = 'RETRYABLE_ERROR' THEN 1 END) as retryable_count,
  COUNT(CASE WHEN status = 'PERMANENT_ERROR' THEN 1 END) as failed_count,
  COUNT(CASE WHEN status = 'DEPENDENCY_BLOCKED' THEN 1 END) as blocked_count
FROM sync_queue;
```
This completely eliminates discrepancies where the UI reported "0 pending" while failed or retryable mutations remained blocked in the outbox.
