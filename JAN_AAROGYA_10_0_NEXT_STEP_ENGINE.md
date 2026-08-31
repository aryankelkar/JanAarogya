# JAN-AAROGYA 10.0: Next-Step Engine Specification

## 1. Objective

The Next-Step Engine transforms complex longitudinal clinical timelines into a single, crystal-clear answer to the user's primary question:

- **Patient**: *"What do I need to do next?"*
- **ASHA**: *"Which patient needs me today, and what is the exact action?"*
- **Doctor**: *"Which patient needs immediate clinical attention, and what is the next clinical action?"*

---

## 2. Deterministic Priority Hierarchy

When a patient has multiple active care obligations, the Next-Step Engine resolves exactly ONE Primary Next Step using a strict 5-layer deterministic tie-breaking hierarchy:

```mermaid
flowchart TD
    A[Active Obligations for Patient] --> B{Layer 1: Clinical Urgency}
    B -->|emergency| E1[Emergency Triage Priority 95-100]
    B -->|urgent| E2[Urgent Lab/Care Priority 75-90]
    B -->|routine| C{Layer 2: Numerical Priority}
    C --> D{Layer 3: Operational Delay / Overdue Days}
    D --> E{Layer 4: Earliest Due Date}
    E --> F[Layer 5: Lexicographical ID Tie-breaker]
```

### Hierarchy Breakdown:

1. **Layer 1: Clinical Urgency Weight**
   - `emergency` (Weight: 4)
   - `urgent` (Weight: 3)
   - `high` (Weight: 2)
   - `routine` (Weight: 1)
2. **Layer 2: Numerical Priority** (0 to 100 integer)
3. **Layer 3: Overdue Days Aging** (Descending: larger overdue days rank higher within same urgency)
4. **Layer 4: Due Date** (Ascending: earlier due dates rank higher)
5. **Layer 5: Stable Lexicographical Obligation ID** (Guarantees zero UI jitter)

---

## 3. Separation of Urgency vs. Delay

A critical architectural invariant enforced by the Next-Step Engine is the **Separation of Clinical Urgency and Operational Delay**.

| Clinical Event | Clinical Urgency | Overdue Days | Next-Step Placement |
| :--- | :--- | :--- | :--- |
| **Severe Chest Pain / SpO2 < 90%** | `emergency` | 0 | **Top Rank (Emergency Action)** |
| **Elevated Troponin / Lab Review** | `urgent` | 0 | **Second Rank (Urgent Review)** |
| **Routine BP Check (5 Days Overdue)** | `routine` | 5 | **Third Rank (Overdue Follow-up)** |
| **Upcoming Routine Checkup (Due in 3d)**| `routine` | 0 | **Fourth Rank (Scheduled Care)** |

> [!IMPORTANT]
> The 5-day overdue routine follow-up will display "5 days overdue", but it will **never leapfrog** an urgent lab review or emergency referral.

---

## 4. UI Representation

- **When Action Pending**:
  - `WHAT`: Action Title & Type
  - `WHEN`: Dynamic relative due date ("Due today", "3 days overdue")
  - `WHERE`: Assigned facility name ("PHC Khed")
  - `WHY`: Clear clinical explanation ("Your last BP: 138/86 mmHg")
  - `CTA`: Single dominant action button (e.g. `[ View Details ]`, `[ Check In ]`, `[ Record Visit ]`)
- **When Up to Date**:
  - Reassuring "You're up to date" card with green badge.
  - Secondary action: `[ View Health Summary › ]`.

---

## 5. Verification & Test Coverage

Verified by `scripts/test_care_obligations_10_0_e2e.mjs` (Scenarios 1 through 8, 33 through 36).
