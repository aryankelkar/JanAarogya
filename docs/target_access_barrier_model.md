# Target Access Barrier Model: The "Why is Care Delayed?" Blocker Engine

## 1. Background & Rationale
In traditional healthcare management systems, patients are represented statically (e.g. "Active Referral" or "Prescription Issued"). If the patient does not receive treatment, the system is silent.
Under Jan-Aarogya, the platform actively asks and computes:
> **Why hasn't this patient received or completed care?**

By tracking structural barriers, Jan-Aarogya shifts responsibility from blaming the rural patient to identifying and mitigating health system barriers.

---

## 2. Canonical Care Blocker Engine

For every active `CareEpisode`, the system deterministically evaluates pending obligations, referrals, lab orders, prescriptions, and reported barriers to derive the **Current Care Blocker**:

```
                               ┌───────────────────────────┐
                               │     ACTIVE CARE EPISODE   │                                              │
      ┌──────────────────────────────────────┼──────────────────────────────────────┐
      │                                      │                                      │
      ▼                                      ▼                                      ▼
[ Clinical Obligations ]           [ Facility & Stock ]             [ Patient Access ]
- Doctor consultation pending       - Diagnostic unequipped         - Travel burden (terrain/time/transit/cost)
- Lab result pending review         - Medicine out of stock         - No transit available
- Follow-up date overdue            - Facility bed census down      - Financial hardship / daily wage loss
      │                                      │                                      │
      └──────────────────────────────────────┼──────────────────────────────────────┘
                                             │
                                             ▼
                               ┌───────────────────────────┐
                               │   CANONICAL CARE BLOCKER  │
                               └───────────────────────────┘
```

### Enumeration of Canonical Care Blockers:
1. `WAITING_FOR_PATIENT`: Scheduled appointment, routine follow-up, or self-monitoring pending.
2. `WAITING_FOR_DOCTOR`: Patient reached clinic; awaiting clinician intake or consultation.
3. `WAITING_FOR_REFERRAL`: Referral initiated; awaiting facility routing acknowledgment or transfer.
4. `WAITING_FOR_FACILITY`: Bed capacity or specialized equipment confirmation pending.
5. `WAITING_FOR_INVESTIGATION`: Test ordered; sample collection or laboratory processing pending.
6. `WAITING_FOR_RESULT_REVIEW`: Laboratory processing completed; result uploaded, awaiting clinician review.
7. `WAITING_FOR_MEDICINE`: Prescription issued; patient awaiting pharmacy dispensing or stock balance collection.
8. `WAITING_FOR_FOLLOWUP`: Clinical consultation concluded; scheduled community visit / ASHA observation pending.
9. `WAITING_FOR_TRANSPORT`: Patient unable to reach facility due to multi-factor travel burden, terrain, cost, or missing transit.
10. `EMERGENCY_ACTION_REQUIRED`: Critical clinical escalation or triage red-flag requiring immediate intervention.
11. `RESOLVED`: Complete closed loop achieved; all care obligations and episodes resolved.

---

## 3. Unified State, Four Role-Specific Presentations
A single canonical blocker state is translated into four distinct, human-centered UI presentations:

| Canonical Blocker | Patient Presentation ("What happens next?") | ASHA Field Presentation ("Action needed") | Doctor Clinical Workspace ("Care blocker") | Public Health Admin Aggregate |
| :--- | :--- | :--- | :--- | :--- |
| `WAITING_FOR_INVESTIGATION` | *"Your lab sample has been collected and is being tested."* | *"Ensure patient submits lab sample at Sub-Centre."* | *"Lab processing: CBC & HbA1c result pending."* | *"42 diagnostic orders awaiting laboratory results."* |
| `WAITING_FOR_RESULT_REVIEW` | *"Your test results were received. Dr. Deshmukh is reviewing them."* | *"Alert patient when doctor review is finished."* | *"Action Required: Review abnormal HbA1c (9.4%)."* | *"18 diagnostic results awaiting clinician review."* |
| `WAITING_FOR_MEDICINE` | *"10 tablets collected. 20 tablets remaining to be collected from PHC."* | *"Check if patient collected remaining Amlodipine balance."* | *"Partial dispensing active (10/30 dispensed)."* | *"27 prescriptions partially dispensed due to local stockouts."* |
| `WAITING_FOR_TRANSPORT` | *"Transit assistance being coordinated via Gram Panchayat / 108."* | *"Help arrange transportation to Sub-district Hospital."* | *"Care delayed: Patient reports excessive travel burden."* | *"14 patients delayed due to transit/geographic barriers."* |
| `EMERGENCY_ACTION_REQUIRED` | *"Emergency escalation active. Proceed to emergency facility immediately."* | *"URGENT: Accompany patient or coordinate emergency transport."* | *"RED ALERT: Patient vitals in emergency triage range."* | *"3 emergency escalations currently active across district."* |

---

## 4. Access Barrier Capture Protocol & Semantic Invariants
Frontline ASHA workers capture explicit access barriers during community assessments or follow-up visits using progressive disclosure:

```
[ What are you checking today? ] ──► [ Blood Pressure / NCD ]
                                              │
                                              ▼
                                    [ Record Measurements ]
                                              │
                                              ▼
                                    [ Any barriers to care? ] (Optional tap)
                                              │
                    ┌─────────────────────────┴─────────────────────────┐
                    ▼                                                   ▼
         [ Geographic / Transit ]                            [ Economic & Supply ]
         - Travel burden (time, terrain, distance)           - Medicine out of stock
         - Public transit unavailable / costly               - Diagnostic unavailable
         - Patient unable to travel / mobility               - Out-of-pocket cost / wage loss
```

### 5. Multi-Factor Travel Burden Invariant:
> **Crucial Architectural Rule**: `TRAVEL_BURDEN` is a multi-dimensional composite factor. Distance is merely one optional quantitative parameter alongside:
> - **Estimated Travel Time**: (e.g. > 90 minutes due to unpaved roads).
> - **Terrain Challenges**: (e.g. hilly ghat sections, seasonal monsoon washouts).
> - **Transport Availability**: (e.g. only one bus per day or no direct public transit).
> - **Economic Costs**: (e.g. auto rickshaw fare exceeding daily household wage, lost day's earnings).
> - **Caregiver & Mobility Constraints**: (e.g. frail/bedridden patient, dependent infant care).
>
> **Under no circumstances should `distance >20 km` or any single arbitrary distance threshold be treated as the semantic trigger or definition of a travel barrier.**

### Barrier Persistence:
Barriers are stored as structured JSON arrays in `care_episodes.access_barriers` and emitted into `care_obligations` as actionable coordination tasks:
- Example: `{"type": "MEDICINE_UNAVAILABLE", "description": "Amlodipine 5mg out of stock at Karjat Sub-Centre", "reportedAt": "2026-09-05T08:00:00Z"}`
- This empowers public health administrators to visualize actionable supply chain and rural transit bottlenecks in real time.
