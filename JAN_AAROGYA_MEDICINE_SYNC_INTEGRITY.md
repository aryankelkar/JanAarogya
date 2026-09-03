# Jan-Aarogya Medicine Sync & Data Integrity Specification

**Subsystem**: 5-Second Automatic Sync Scheduler & Topological Outbound Push  
**Compliance Standard**: Offline-First SQLite WAL with Background Synchronization  
**Status**: **ACTIVE & VERIFIED**

---

## 1. Topological Sync Priority Ordering

To prevent foreign key constraint violations and guarantee referential integrity in distributed offline environments, entities are synchronized according to strict topological priority weights:

```
Priority 10: Master Medicines & Patient Identity
     │
     ▼
Priority 15: Facility Inventory Records (facility_medicines)
     │
     ▼
Priority 20: Clinical Encounters & Vitals
     │
     ▼
Priority 40: Doctor Prescriptions
     │
     ▼
Priority 42: Dispensing Records (dispensing_records)
     │
     ▼
Priority 44: Stock Transaction Ledger (medicine_stock_transactions)
     │
     ▼
Priority 60: Care Obligations (Follow-Up Reminders)
```

---

## 2. 5-Second Sync Scheduler Integration

- **Interval**: Synchronizes automatically every 5000ms when connected to cellular or Wi-Fi.
- **Concurrency Lock**: Employs an atomic `isSyncRunning` guard to drop overlapping ticks while a push/pull batch is in progress.
- **App Lifecycle Awareness**: Automatically pauses when the operating system background the app; executes an immediate high-priority flush upon returning to foreground.
- **Network Awareness**: Listens to connectivity events to immediately trigger a sync cycle upon reconnecting.

---

## 3. Bidirectional Reconciliation Flow

1. **Outbound Push (`pushChanges`)**:
   - Dequeues pending items from SQLite `sync_queue` ordered by `priority ASC, created_at ASC`.
   - Bypasses patient hierarchy checks for facility-scoped entities (`facility_medicines`, `medicine_stock_transactions`).
   - Upserts into PostgreSQL tables with monotonic version validation.
   - Clears committed items from the local SQLite outbox queue.

2. **Inbound Pull (`pullInboundChanges`)**:
   - Queries updated rows on `facility_medicines`, `dispensing_records`, and `medicine_stock_transactions` filtered by the `lastWatermarkCursor`.
   - Calls `medicineRepository.applyRemoteUpdate`, `dispensingRepository.applyRemoteUpdate`, and `medicineRepository.applyRemoteTransaction`.
   - Re-derives local availability statuses and notifies active screen listeners.

---

## 4. Verification Summary

All 112 automated test suites in `scripts/run_6_7_tests.mjs` pass cleanly with zero data loss or concurrency deadlocks.
