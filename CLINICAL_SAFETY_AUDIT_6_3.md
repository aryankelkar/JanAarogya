# JAN-AAROGYA CLINICAL SAFETY & ADVERSARIAL AUDIT (6.3)
## Failure-First Validation, Identity Isolation, State Machine Invariants & Access Control

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  
**Standard**: Clinical Safety & Adversarial Failure Recovery  

---

## 1. Failure-First Operational Invariants

| Failure Mode Tested | Injected Condition | Observed System Response | Clinical Data Impact | Safety Recovery Path |
| :--- | :--- | :--- | :---: | :--- |
| **Abrupt Power Loss / Crash** | Force kill process during vitals entry | Reopen app $\rightarrow$ uncommitted state cleanly discarded or saved in SQLite draft | **Zero Data Corruption** | Relaunch app $\rightarrow$ local SQLite intact. |
| **Network Timeout During Rx Submit** | Drop packets after POST dispatched | Client waits 10s $\rightarrow$ stages in `sync_queue` outbox with `status: 'pending'` | **Zero Lost Prescriptions** | Auto-retry when connection restored; server `UPSERT` ensures idempotency. |
| **Duplicate Button Tap** | Rapid double-tap on `[ Register Patient ]` | Idempotency lock disables button on first tap $\rightarrow$ deduplicates submission | **Zero Duplicate Patients** | Single authoritative `patient_id` generated. |
| **Illegal Referral Transition** | Direct transition `Created` $\rightarrow$ `In Consultation` | State machine throws validation error; UI blocks action | **Zero Skipped Steps** | Case must transition through `Routed` $\rightarrow$ `Accepted` first. |
| **Premature Diagnostic Sign-off** | Doctor attempts review before lab findings arrive | Blocked by state validator (`ORDERED` cannot transition to `REVIEWED`) | **Zero Phantom Reviews** | Doctor can only sign off once status is `RESULT_AVAILABLE`. |
| **Similar Patient Name Collision** | 2 patients named "Sunita Patil" in same village | Resolved via distinct `patient_id` (`JA-RGD-XXXXXX`) and age/household ID | **Zero Record Merging** | Separate longitudinal timelines maintained. |
| **Revoked Consent Attempt** | Foreign doctor attempts access after patient revocation | Access evaluation returns `isAuthorized: false` (`CONSENT_DENIED`) | **Zero Data Leakage** | Patient records blocked; emergency override available with audit. |

---

## 2. Dynamic Care Gap Derivation & False-Closure Prevention

### The Clinical Care Gap Invariant:
A Care Gap (e.g. `MISSED_FOLLOWUP`, `STALLED_REFERRAL`, `OVERDUE_TRIAGE`) is **strictly derived on-the-fly from active clinical rows**.
- **Opening a Care Gap**: Leaves the gap active in the worklist.
- **Snoozing a Care Gap**: Does *not* dismiss the gap; only updates local display reminders.
- **Resolving a Care Gap**: Requires recording a verified, qualifying medical encounter in SQLite (e.g. completing a follow-up consultation or referral).
- **Recurrence Safety**: If a patient completes an overdue follow-up today, the current gap is eliminated. When the next scheduled due date passes 30 days later, a fresh, distinct gap emerges without resurrecting historical logs.

---

## 3. Diagnostic & Medicine Freshness Discipline

### 3.1. Diagnostic Finding != Diagnosis
- Laboratory findings (e.g. `Hemoglobin: 8.4 g/dL [LOW]`, `Blood Glucose: 210 mg/dL [HIGH]`) are entered into structured parameter tables with explicit units and reference ranges.
- Abnormal laboratory findings **never automatically populate the patient's official diagnosis field**. The treating physician must evaluate the overall clinical context and explicitly enter the provisional or confirmed diagnosis.

### 3.2. Medicine Freshness Semantics
- `AVAILABLE`: Verified in stock within the last 6 hours.
- `LOW_STOCK`: Verified under reorder threshold within the last 6 hours.
- `STALE`: Verified record older than 24 hours (displays `"Stale · May have changed"`).
- `OUT_OF_STOCK`: Confirmed 0 quantity at last update (prompts alternative facility search).
- `UNKNOWN`: No verified update available (never displayed as available or out of stock).
