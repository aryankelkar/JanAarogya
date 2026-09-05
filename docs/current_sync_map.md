# Jan-Aarogya — Current Sync Map & Contract Audit

**Audit Date**: September 5, 2026  
**Scope**: `src/features/sync/syncEngine.ts`, `syncSchedulerService.ts`, `syncQueueRepository.ts`  

---

## 1. Sync Architecture Overview

Jan-Aarogya implements a strict **offline-first local-outbox sync architecture**:
- Realtime WebSockets are **intentionally disabled** in favor of periodic 5-second polling when the app is in the foreground.
- All writes are committed locally to SQLite first, then staged into the local `sync_queue` table.
- When network connectivity is established, `syncEngine.syncAll()` executes a two-phase synchronization cycle:
  1. **Outbound Push (Local SQLite -> Supabase)**: Processes queued items in topological priority order.
  2. **Inbound Pull (Supabase -> Local SQLite)**: Pulls remote changes updated since the persistent high-watermark.

```text
               ┌────────────────────────────────────────────────────────┐
               │                OFFLINE CLIENT (DEVICE)                 │
               │                                                        │
               │  User Action ──► SQLite Transaction ──► sync_queue     │
               └───────────────────────────┬────────────────────────────┘
                                           │
                                  Network Available
                                  (5-sec Scheduler)
                                           │
                                           ▼
               ┌────────────────────────────────────────────────────────┐
               │                   OUTBOUND PUSH PHASE                  │
               │                                                        │
               │  1. Read sync_queue (attempts < 5, status != blocked)  │
               │  2. Sort by ENTITY_PRIORITY_WEIGHTS                    │
               │  3. Sanitize Payload (Allowlisted Columns Only)        │
               │  4. Execute Supabase UPSERT (.upsert(payload))         │
               │  5. On Success: Delete from sync_queue                 │
               │  6. On Error: Classify Error & Apply Backoff           │
               └───────────────────────────┬────────────────────────────┘
                                           │
                                           ▼
               ┌────────────────────────────────────────────────────────┐
               │                    INBOUND PULL PHASE                  │
               │                                                        │
               │  1. Read sync_metadata ('last_pulled_at_<table\>')      │
               │  2. Query Supabase: .gt('updated_at', watermark)       │
               │  3. For each remote row: Call applyRemoteUpdate()      │
               │  4. Apply with ON CONFLICT(id) DO UPDATE SET           │
               │  5. Update watermark in sync_metadata                  │
               └────────────────────────────────────────────────────────┘
```

---

## 2. Topological Dependency Ordering (`ENTITY_PRIORITY_WEIGHTS`)

To avoid foreign key constraint violations in PostgreSQL, mutations are sorted by weight before transmission:

```text
Priority 5:  facilities
Priority 10: medicines, patients
Priority 12: facility_capabilities
Priority 14: facility_capacity
Priority 15: facility_medicines
Priority 20: encounters
Priority 22: appointments
Priority 25: patient_consents
Priority 28: care_needs
Priority 30: vitals, symptoms, risk_assessments
Priority 35: diagnostic_orders
Priority 40: referrals, care_gaps, followups, prescriptions, consultation_messages
Priority 42: dispensing_records
Priority 44: medicine_stock_transactions
Priority 45: clinical_documents
```

---

## 3. Remote Serialization Allowlists

To prevent local SQLite-only columns from causing `PGRST204` schema mismatch errors in Supabase, each table uses an explicit allowlist:

### `public.referrals` Allowlist (16 Columns)
```typescript
[
  'id', 'patient_id', 'created_by', 'from_facility', 'to_facility',
  'from_facility_id', 'to_facility_id', 'reason', 'status', 'status_history',
  'care_need_id', 'accepted_by', 'accepted_at', 'redirected_by',
  'redirected_at', 'redirect_reason'
]
```
*Forbidden Local Columns Stripped*: `encounter_id`, `urgency`, `is_deleted`.

### `public.patients` Allowlist (18 Columns)
```typescript
[
  'id', 'patient_identifier', 'first_name', 'last_name', 'age', 'gender',
  'village', 'district', 'taluka', 'contact_number', 'abha_id', 'demographics',
  'registered_by_asha_id', 'primary_facility_id', 'assigned_asha_id',
  'pin_hash', 'pin_salt', 'version'
]
```

### `public.encounters` Allowlist (8 Columns)
```typescript
[
  'id', 'patient_id', 'facility_id', 'type', 'status', 'performed_by',
  'actor_type', 'version'
]
```

---

## 4. Error Classification & Exponential Backoff

When an outbound push fails, the error is categorized into one of five states:

| Category | Typical Causes | Action | Backoff Delay |
| :--- | :--- | :--- | :--- |
| `RETRYABLE_NETWORK` | HTTP 502/503/504, Timeout, Offline | Increments attempt count, status = `retryable_error` | 5s, 10s, 20s, 40s, 80s (max 300s) |
| `AUTH_EXPIRED` | 401 Unauthorized, JWT Expired | Pauses queue processing until session refreshed | Immediate retry on re-auth |
| `DEPENDENCY_BLOCKED` | Parent entity missing on server | Status = `dependency_blocked` | Retried after parent syncs |
| `CONFLICT` | Remote version > local version | Quarantined in `sync_reconciliation_audit` | Manual / rule-based resolution |
| `PERMANENT_ERROR` | Schema violation (PGRST204), 400 Bad Request | Status = `permanent_error` | Never retried automatically |

---

## 5. Audit Findings & Bugs in Current Sync Map

1. **Parallel Fetch in `encounterRepository`**: `encounterRepository.syncPatientDataFromCloud` directly executes Supabase `.select()` queries for `dispensing_records` and `diagnostic_orders` independently of `syncEngine`. This creates race conditions where the local database is updated outside the watermark system.
2. **Missing Outbox Entities**: `care_episodes` and `asha_tasks` do not exist in the sync priority map or serialization allowlists.
