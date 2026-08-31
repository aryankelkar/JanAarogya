# JAN-AAROGYA SYNC OPERATIONAL & OBSERVABILITY GUIDE (6.4)
## Frontline Observability, Humanized Status & Sync Failure Recovery

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Frontline Sync Status Banner Specification

The Jan-Aarogya synchronization interface provides clear, reassuring status to frontline health workers in low-connectivity rural areas:

```
┌─────────────────────────────────────────────────────────────┐
│  ✓ Saved on this device                                    │
│  4 items waiting to sync                                    │
│                                                             │
│  • Patient Registrations : 2                                │
│  • Vitals Screenings     : 1                                │
│  • Hospital Referrals    : 1                                │
│                                                             │
│  Last Successful Sync: Today, 10:42 AM                      │
│  Network Status: Offline · Working locally                  │
│                                                             │
│  [ Retry Sync Now ]                                         │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. Operational Questions Answered by Sync UI

| Frontline Question | UI Response & Mechanism | Technical Implementation |
| :--- | :--- | :--- |
| **Is my data safely saved?** | **"✓ Saved on this device"** is permanently visible whenever local SQLite writes complete. | Local transaction commit prior to outbox queueing. |
| **What is waiting to sync?** | Shows exact breakdown by humanized category (e.g. *Patients: 2, Vitals: 1*). | SQL `SELECT entity_type, COUNT(*) FROM sync_queue WHERE status = 'pending' GROUP BY entity_type`. |
| **When was the last successful sync?** | Shows relative timestamp (e.g. *Today, 10:42 AM* or *25 mins ago*). | Stored in persistent `sync_logs` table. |
| **What failed and why?** | Technical errors are translated into plain language (e.g. *"Unable to reach health cloud. Working safely offline"*). | `sanitizeUserErrorMessage` masks raw stack traces, UUIDs, and SQL errors. |
| **Can I retry manually?** | **[ Retry Sync Now ]** button triggers immediate outbox worker flush if network is detected. | Calls `syncEngine.syncAll()`. |

---

## 3. Conflict Resolution & Error Recovery Playbook

1. **Transient Network Disconnect**:
   - Outbox items remain in `status: 'pending'`.
   - The sync worker automatically retries with exponential backoff (2s, 4s, 8s, up to 5 attempts).
2. **Version Conflict (Concurrent Clinician Edit)**:
   - Mutation is flagged as `status: 'conflict'`.
   - The sync engine pulls the newest record from the cloud and prompts the user to review the updated clinical record without silently overwriting the other doctor's diagnosis.
3. **App Killed During Upload**:
   - The outbox is stored in persistent SQLite on device storage.
   - When the app is relaunched, the outbox worker resumes processing from the exact un-synced queue position.
