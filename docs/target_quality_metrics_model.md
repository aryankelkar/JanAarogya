# Target Public Health Quality & Outcome Metrics Model

## 1. Governance & Truthful Data Standard
Jan-Aarogya equips district medical officers, civil surgeons, and program coordinators with real-time operational governance.
Every indicator displayed in the administrative portal complies with three strict truthfulness principles:
1. **Zero Fabricated Metrics**: If data for a calculation is missing or statistically insufficient (e.g. < 5 events), the dashboard displays *"Insufficient data for calculation"*; it never displays a dummy percentage or synthetic placeholder.
2. **Explicit Denominators & Timeframes**: Every KPI explicitly declares its source table, calculation formula, cohort time period (e.g., *Last 30 Days*), and denominator.
3. **Data Freshness Timestamp**: Indicators show the exact timestamp of computation (e.g., *"Updated 12 mins ago from live health record sync"*).

---

## 2. Core Public Health Quality Indicators

```
┌────────────────────────────────────────────────────────────────────────┐
│                   DISTRICT PUBLIC HEALTH QUALITY DASHBOARD             │
│                      District: Pune · Taluka: Baramati                 │
│                 Cohort: Last 30 Days · Freshness: Live (5s)            │
├────────────────────────────────────────────────────────────────────────┤
│  1. Referral Completion Rate:          84.2%  (144 / 171 referrals)    │
│  2. High-Risk Follow-up Adherence:     91.8%  (45 / 49 maternal/NCD)   │
│  3. Overdue Follow-ups:                8 cases requiring ASHA visit    │
│  4. Median Diagnostic Turnaround:      1.8 days (Order ──► Dr Review)  │
│  5. Medicine Fulfillment Rate:         88.5%  (Full: 81%, Partial: 7%) │
│  6. Active Medicine Stockout Outages:  4 essential drugs in 2 PHCs     │
│  7. Median Consultation Wait Time:     28 mins (Arrival ──► Intake)    │
│  8. Unresolved Care Blockers:          19 patients awaiting action     │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Mathematical Definitions & Data Sources

### Indicator 1: Referral Completion Rate
- **Definition**: Percentage of referrals that completed clinical intake and care plan formulation at the receiving facility.
- **Formula**:
  $$\text{Completion Rate} = \frac{\text{Count of referrals with status } \texttt{COMPLETED}}{\text{Total referrals created in cohort}} \times 100$$
- **Drop-off Rate**:
  $$\text{Drop-off Rate} = \frac{\text{Count of referrals stuck in } \texttt{CREATED} \text{ or } \texttt{ROUTED} > 7 \text{ days}}{\text{Total referrals created in cohort}} \times 100$$
- **Source**: `referrals.status`, `referral_status_history`.

### Indicator 2: High-Risk Follow-up Adherence
- **Definition**: Percentage of patients flagged with `HIGH` or `EMERGENCY` risk (Maternal High-Risk, Hypertensive crisis, Severe Malnutrition) who received a documented follow-up observation by an ASHA within the clinically mandated window (e.g. 72 hours).
- **Formula**:
  $$\text{HR Follow-up Rate} = \frac{\text{Completed high-risk tasks within } \le \text{due\_at}}{\text{Total high-risk tasks created in cohort}} \times 100$$
- **Source**: `asha_tasks`, `care_episodes.care_program`, `followups`.

### Indicator 3: Diagnostic Turnaround Time (TAT)
- **Definition**: Median elapsed duration from doctor investigation order creation to doctor clinical review and action.
- **Formula**:
  $$\text{Median TAT} = \text{MEDIAN}(\texttt{diagnostic\_orders.reviewed\_at} - \texttt{diagnostic\_orders.ordered\_at})$$
- **Source**: `diagnostic_orders.ordered_at`, `diagnostic_orders.reviewed_at`.

### Indicator 4: Medicine Prescription Fulfillment & Stockout Impact
- **Definition**: Percentage of prescribed medicines fully dispensed to the patient versus partially dispensed or unfulfilled due to facility pharmacy stockouts.
- **Formula**:
  - Full Fulfillment:
    $$\frac{\text{Rx items with } \texttt{dispensed\_quantity} \ge \texttt{prescribed\_quantity}}{\text{Total prescribed Rx items in cohort}} \times 100$$
  - Partial Fulfillment:
    $$\frac{\text{Rx items with } 0 < \texttt{dispensed\_quantity} < \texttt{prescribed\_quantity}}{\text{Total prescribed Rx items in cohort}} \times 100$$
- **Source**: `prescriptions`, `dispensing_records`, `care_obligations`.

### Indicator 5: Consultation Waiting Time
- **Definition**: Median elapsed time between patient arrival at the facility desk (`PATIENT_REACHED`) and active clinician intake (`IN_CONSULTATION`).
- **Formula**:
  $$\text{Median Wait Time} = \text{MEDIAN}(\texttt{consultations.started\_at} - \texttt{appointments.arrival\_at})$$
- **Source**: `appointments`, `consultation_queues`.

---

## 4. SIH Outcome Acceptance Metrics

When evaluating the impact of Jan-Aarogya in production and field testing, verify the following empirical outcomes:

### A. Access & Travel Reduction
- **Avoided Travel Distance**: Kilometers saved by resolving assessments, minor ailments, and routine follow-ups locally in the village through independent ASHA care without unnecessary hospital transit.
- **Local Care Rate**: Percentage of ASHA encounters closed with `LOCAL_MONITORING` or routine counseling rather than upward facility referral.

### B. Care Continuity & Longitudinal Health Records
- **Closed Episode Rate**: Percentage of `CareEpisodes` that reach formal clinical resolution (`CLOSED`) versus lingering in an unmanaged or abandoned state.
- **Longitudinal Coherence**: 100% of patient encounters, vitals, prescriptions, and test results are linked to a single canonical patient record across multiple visits and facilities.

### C. Accountability & Closed-Loop Feedback
- **Doctor ──► ASHA Feedback Loop**: Percentage of doctor consultations that emit actionable follow-up instructions to the village ASHA, and percentage of those tasks completed by the ASHA within 7 days.
- **Supply Chain Traceability**: Number of stockout-induced partial dispensations automatically resolved by rerouting the patient to an adjacent facility or receiving fresh dispensary stock.
