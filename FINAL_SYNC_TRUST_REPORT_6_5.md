# JAN-AAROGYA FINAL SYNC TRUST REPORT (6.5)
## Data Integrity, Outbox Resilience, Concurrency Control & Cross-Device Reconstitution

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Unidirectional Local-Authoritative Pipeline

```
[ User Interaction ] ──► [ Local SQLite Transaction ] ──► [ Immediate Local UI Refresh ]
                                    │
                                    ▼
                         [ Persistent FIFO Outbox ] ──► (Retains state across force-kill)
                                    │
                                    ▼ (Connectivity Detected)
                         [ Topological Push Sync ] ──► (FK dependency order preserved)
                                    │
                                    ▼
                         [ Cloud Acknowledgement ] ──► (Outbox item marked 'synced')
                                    │
                                    ▼
                         [ Remote Inbound Pull ] ──► (Watermark cursor query)
                                    │
                                    ▼
                         [ Remote SQLite Reconstitution ]
```

---

## 2. Concurrency & Failure Recovery Invariants

1. **Zero Silent Overwrites**:
   - Optimistic locking compares entity integer `version`. Stale concurrent writes return `STALE_VERSION_REJECTED` and transition to `status: 'conflict'` for explicit clinician review.
2. **Crash & Battery-Loss Survival**:
   - Outbox mutations persist in SQLite storage on device. If the phone shuts down during vitals entry, restarting the phone resumes the outbox worker from the exact un-synced queue position.
3. **Idempotency Guarantee**:
   - Deterministic UUIDs on every mutation ensure duplicate network packets result in safe database `UPSERT` operations rather than duplicate patient enrollments.
