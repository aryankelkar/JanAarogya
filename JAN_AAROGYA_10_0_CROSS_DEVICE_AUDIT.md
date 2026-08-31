# JAN-AAROGYA 10.0: Cross-Device & Sync Convergence Audit

## 1. Executive Summary

Jan-Aarogya is deployed across disparate physical devices:
- ASHA Worker mobile tablets in remote villages (offline 90% of the day).
- PHC Reception desks managing appointment check-ins.
- Medical Officer consultation laptops.
- Patient smartphones checking medication reminders and lab results.

---

## 2. Topological Sync Order & Entity Priorities

To prevent foreign-key constraint violations when syncing across devices, mutations are staged in the SQLite Outbox (`sync_queue`) with topological priorities:

| Entity Type | Priority Weight | Dependency Justification |
| :--- | :---: | :--- |
| `patients` | 10 | Root entity for all clinical care |
| `facility_medicines` | 15 | Facility inventory definitions |
| `encounters` | 20 | Parent entity for all clinical findings |
| `appointments` | 22 | Facility booking & queue states |
| `patient_consents` | 25 | Consent authorizations |
| `vitals` / `symptoms` / `risk_assessments` | 30 | Clinical data captured during encounter |
| `diagnostic_orders` | 35 | Lab investigations ordered |
| `referrals` / `followups` / `prescriptions` | 40 | Outgoing care actions and orders |
| `clinical_documents` | 45 | Binary file attachments & prescription scans |

---

## 3. Convergence & Conflict Resolution Invariants

1. **Deterministic Last-Write-Wins with Lamport Timestamp / Version**:
   - Each clinical record contains `version` and `updated_at`.
   - Concurrent updates converge deterministically.
2. **Idempotent Retry**:
   - Sync retries re-evaluate deterministic primary keys and unique checksums, eliminating duplicate record creation.
3. **Local SQLite WAL Durability**:
   - All mutations are committed to the local SQLite database in Write-Ahead Logging (WAL) mode before network transmission.
   - Complete device reboot or sudden battery loss results in **zero data loss**.

---

## 4. Verification Results

Verified in `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 29, 30, 31, 32, 40):
- Offline encounter survival: `PASS`
- Offline appointment check-in survival: `PASS`
- Idempotent sync retry: `PASS`
- Cross-device patient state convergence: `PASS`
- Zero fake sync: `PASS`
