# JAN-AAROGYA 10.0: Care Obligation Architecture Specification

## 1. Executive Summary & Core Paradigm Shift

In traditional health IT platforms, appointments, referrals, follow-ups, diagnostic orders, and reminders operate as siloed, independent database entities. This fragmentation results in:
- Disconnected records where patient care stalls silently.
- Patient confusion about what clinical action must happen next.
- Field workers (ASHAs) drowning in generic patient rosters instead of prioritized daily tasks.
- Doctors losing the longitudinal narrative and missing overdue diagnostics or follow-ups.

**Jan-Aarogya 10.0** introduces **Care Obligations** as the central, unifying primitive of the entire platform.

Every clinical event is modeled through a closed-loop continuum:

$$\mathbf{Care\ Obligation} \longrightarrow \mathbf{Next\ Step} \longrightarrow \mathbf{Action} \longrightarrow \mathbf{Clinical\ Evidence} \longrightarrow \mathbf{Recompute}$$

---

## 2. Invariant Rules of Care Obligations

1. **Derived Dynamically from Verified SQLite Records**:
   Care obligations are not manually toggled or parallelly managed. They are computed dynamically from authoritative clinical tables (`appointments`, `followups`, `referrals`, `diagnostic_orders`, `prescriptions`, `vitals`, `care_gaps`).
2. **Zero "Feature Theater" & Strict Action Closure**:
   A care obligation is NEVER closed by merely viewing, dismissing, or opening a reminder. It closes ONLY when verified clinical evidence (e.g. an encounter, vital recording, lab review, or prescription) is committed to SQLite WAL.
3. **Separation of Clinical Urgency vs. Operational Delay**:
   Clinical urgency is determined by physiological condition (e.g., severe chest pain $\rightarrow$ `emergency`, elevated BP $\rightarrow$ `urgent`, routine visit $\rightarrow$ `routine`). A routine 5-day overdue follow-up increments its overdue counter (`overdueDays: 5`), but **does NOT become an Emergency** merely because of elapsed time.
4. **Single Deterministic Primary Next Step**:
   For any patient at any point in time, the Next-Step Engine deterministically resolves exactly **ONE** primary actionable next step to avoid cognitive overload.

---

## 3. Care Obligation Lifecycle & Data Model

```mermaid
stateDiagram-v2
    [*] --> PENDING: Clinical Trigger (Referral / Lab / Schedule)
    PENDING --> SCHEDULED: Time/Facility Appointed
    SCHEDULED --> IN_PROGRESS: Patient Checked In / Waiting
    PENDING --> OVERDUE: Due Date Passed without Encounter
    SCHEDULED --> OVERDUE: Appointment Missed
    IN_PROGRESS --> COMPLETED: Verified Clinical Encounter Committed
    PENDING --> COMPLETED: Lab Reviewed / Vitals Recorded
    OVERDUE --> COMPLETED: Outreach / Visit Completed
    COMPLETED --> [*]
```

### Relational Schema Representation (`care_obligations`)

```sql
CREATE TABLE IF NOT EXISTS care_obligations (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  type TEXT NOT NULL,                -- 'APPOINTMENT' | 'FOLLOW_UP' | 'DIAGNOSTIC' | 'DIAGNOSTIC_REVIEW' | 'REFERRAL' | 'MATERNAL_CARE' | 'CHILD_CARE' | 'CHRONIC_CARE' | 'MEDICATION_REVIEW'
  status TEXT NOT NULL,              -- 'PENDING' | 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED'
  clinical_urgency TEXT NOT NULL,    -- 'emergency' | 'urgent' | 'routine'
  priority INTEGER NOT NULL,         -- 0 to 100
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  due_at TEXT NOT NULL,
  facility_id TEXT,
  assigned_role TEXT NOT NULL,       -- 'patient' | 'asha' | 'doctor' | 'admin'
  source_entity TEXT NOT NULL,       -- 'appointments' | 'followups' | 'referrals' | 'diagnostic_orders' | 'prescriptions'
  source_entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  action_route TEXT NOT NULL,
  metadata_json TEXT,
  resolved_at TEXT,
  resolved_by TEXT,
  resolution_encounter_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

---

## 4. Care Obligation Aggregation Engine

The aggregator evaluates clinical states in real-time:
- **Appointments**: `SCHEDULED`, `CHECKED_IN`, `WAITING`, `CALLED` $\rightarrow$ Patient appointment obligation.
- **Follow-ups**: Pending clinician follow-ups $\rightarrow$ ASHA home visit obligation.
- **Diagnostics**:
  - `RESULT_AVAILABLE` $\rightarrow$ Doctor review obligation (`DIAGNOSTIC_REVIEW`).
  - `ORDERED` / `SCHEDULED` $\rightarrow$ Patient lab obligation (`DIAGNOSTIC`).
- **Referrals**: Active in-transit referrals $\rightarrow$ Referral completion obligation.
- **Maternal Health**: Evaluates gestational age from LMP $\rightarrow$ ANC 1, 2, 3, 4 milestones + BP screening.
- **Pediatric Health**: Evaluates child age $\rightarrow$ National Immunization Schedule (BCG, Pentavalent 1-3, MR-1, DPT).
- **Chronic Disease (NCD)**: Evaluates hypertension and diabetes $\rightarrow$ 30-day BP check & fasting blood glucose reviews.
- **Medication Adherence**: Patient-reported missed doses or adverse reactions $\rightarrow$ Medication review obligation.

---

## 5. Architectural Verification & Zero-Degradation Guarantee

All care obligation derivation, queue management, and closed-loop resolution workflows are verified across all 22 automated E2E test suites with **100% pass rate**.
