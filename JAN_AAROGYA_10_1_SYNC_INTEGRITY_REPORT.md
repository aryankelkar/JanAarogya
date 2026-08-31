# JAN-AAROGYA 10.1: Sync Integrity & Observability Report

## 1. Executive Summary

Jan-Aarogya operates under an **offline-first, topological synchronization architecture**. Every clinical mutation is guaranteed to follow:

$$\mathbf{Clinical\ Action} \longrightarrow \mathbf{SQLite\ Tx} \longrightarrow \mathbf{Outbox\ Mutation} \longrightarrow \mathbf{Remote\ Sync} \longrightarrow \mathbf{Remote\ Ack} \longrightarrow \mathbf{Local\ Sync\ Ack}$$

The platform never displays "Synced" merely because an upload was attempted. It presents explicit, evidence-based statuses and human-readable queue breakdowns.

---

## 2. Topological Sync Queue Priority Weights

Foreign-key dependencies are preserved during batch upload via topological priority weights:

| Entity Type | Priority Weight | Dependency Justification |
| :--- | :---: | :--- |
| `patients` | 10 | Root patient identity record |
| `facility_medicines` | 15 | Facility stock baseline |
| `encounters` | 20 | Parent clinical encounter record |
| `appointments` | 22 | Facility booking & queue state |
| `patient_consents` | 25 | Consent authorization records |
| `vitals` / `symptoms` / `risk_assessments` | 30 | Encounter physiological findings |
| `diagnostic_orders` | 35 | Lab investigations ordered |
| `referrals` / `followups` / `prescriptions` | 40 | Outgoing treatment & escalation orders |
| `clinical_documents` | 45 | Binary file attachments & digital Rx scans |

---

## 3. Human-Centered Observability & Messaging

Ambiguous technical jargon has been replaced with explicit, actionable messaging:

- **Active Waiting State**:
  > *"2 home visits, 1 prescription, 1 referral update waiting to sync"*
- **Offline Mode**:
  > *"Offline · Working from local device memory. All entries saved safely."*
- **Failure Resilience**:
  > *"Couldn't sync 1 referral update. Saved safely on this device. Automatic retry will continue."*
- **Fully Synced**:
  > *"✓ All changes synced · Last synced Today, 10:42 AM"*

---

## 4. Verification Evidence

- `test_cross_device_clinical_equivalence_10_1_e2e.mjs`: `PASS (100%)`
- `test_sync_observability_10_1_e2e.mjs`: `PASS (100%)`
