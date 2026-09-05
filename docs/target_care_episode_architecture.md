# Jan-Aarogya — Target Care Episode Architecture

**Document Version**: 2.0  
**Status**: Approved Architecture Specification  

---

## 1. The Core Philosophy

In Jan-Aarogya, **`referral` is no longer the central patient-care object**.

The central object is the **`CareEpisode`**.

```text
                               PATIENT
                                  │
                                  ▼
                            CARE EPISODE
                                  │
          ┌───────────────────────┼───────────────────────┐
          │                       │                       │
          ▼                       ▼                       ▼
      Encounter               Referral            Investigation Order
    (Vitals/Symptoms)   (Situation-Dependent)        (Diagnostics)
          │                       │                       │
          ├───────────────────────┼───────────────────────┤
          │                       │                       │
          ▼                       ▼                       ▼
    Prescription              Follow-up               ASHA Task
    & Dispensing          (Scheduled Review)     (Home BP, Test Coord)
          │                       │                       │
          └───────────────────────┴───────────────────────┘
                                  │
                                  ▼
                           Care Obligation
                   (Dynamic Patient/Provider Status)
```

---

## 2. Canonical Data Model: `care_episodes`

```sql
CREATE TABLE IF NOT EXISTS care_episodes (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE', -- 'ACTIVE', 'COMPLETED', 'ESCALATED', 'CLOSED'
  started_at TEXT NOT NULL,
  closed_at TEXT,
  primary_care_need TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_role TEXT NOT NULL DEFAULT 'asha', -- 'asha', 'doctor', 'patient'
  facility_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_episodes_patient ON care_episodes(patient_id, status);
```

### Zero Duplication Principle:
The `CareEpisode` **does not duplicate clinical parameters** (it does not store vitals, blood pressure, or medicine strings). It acts purely as the **relational thread** that links:
- `encounters.care_episode_id`
- `referrals.care_episode_id`
- `diagnostic_orders.care_episode_id`
- `prescriptions.care_episode_id`
- `followups.care_episode_id`
- `asha_tasks.care_episode_id`

---

## 3. Care Episode Lifecycle

```text
[Episode Opened]
Triggered by:
- ASHA recording an assessment / visit for a new care need
- Doctor initiating consultation for a walk-in or direct patient
- Patient direct check-in at a Primary Health Centre
       │
       ▼
   [ACTIVE]
   ├── Encounters recorded (Vitals, observations)
   ├── Diagnostic tests ordered, samples collected, results verified
   ├── Prescriptions authored & medicines dispensed
   └── ASHA tasks executed & progress reported
       │
       ▼
  [EVALUATION] ──► Can be:
   ├── ESCALATED: Emergency protocol or higher tertiary referral triggered
   ├── CONTINUED: Further follow-up visit scheduled
   └── CLOSED: Treatment complete, symptoms resolved, obligations satisfied
```
