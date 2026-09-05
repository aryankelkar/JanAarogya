# SIH 26133 Outcome Metrics & Empirical Evaluation Framework

## 1. Executive Framework
Smart India Hackathon (SIH) 26133 evaluates solutions on **demonstrable outcomes**, not merely feature volume.
Jan-Aarogya measures health system improvements across six empirical dimensions:
1. **Access & Travel Reduction**
2. **Referral Completion & Continuity**
3. **Diagnostic Coordination & Turnaround**
4. **Medicine Availability & Fulfillment**
5. **High-Risk Follow-up & Accountability**
6. **Public Health Quality & Facility Efficiency**

---

## 2. Quantitative Metric Definitions & Benchmarks

| Metric Domain | Metric Name | Mathematical Formula | Data Source | SIH Target Benchmark |
| :--- | :--- | :--- | :--- | :--- |
| **Access** | **Avoided Travel Distance (km)** | $\sum (\text{Distance to DH} - \text{Distance to local PHC/SC}) \times \text{Local Encounters}$ | `encounters`, `facilities.coordinates` | $\ge 15\text{ km}$ median savings per averted referral |
| **Access** | **Local Care Resolution Rate** | $\frac{\text{Encounters resolved by ASHA / PHC without upward referral}}{\text{Total community encounters}} \times 100$ | `encounters.encounter_type`, `referrals` | $\ge 70\%$ of primary assessments resolved locally |
| **Referral** | **Referral Completion Rate** | $\frac{\text{Referrals reaching } \texttt{COMPLETED} \text{ (intake + care plan)}}{\text{Total referrals created}} \times 100$ | `referrals.status`, `consultations` | $\ge 85\%$ completion (Baseline in rural PHCs: ~35%) |
| **Referral** | **Referral Drop-off Rate** | $\frac{\text{Referrals in } \texttt{CREATED} \text{ or } \texttt{ROUTED} > 7 \text{ days}}{\text{Total referrals created}} \times 100$ | `referrals.status`, `referral_status_history` | $\le 15\%$ drop-off |
| **Referral** | **Median Time to Consultation** | $\text{MEDIAN}(\texttt{consultations.started\_at} - \texttt{referrals.created\_at})$ | `consultations`, `referrals` | $\le 48\text{ hours}$ (Routine) / $\le 4\text{ hours}$ (Urgent) |
| **Diagnostics** | **Diagnostic Turnaround Time (TAT)** | $\text{MEDIAN}(\texttt{diagnostic\_orders.reviewed\_at} - \texttt{diagnostic\_orders.ordered\_at})$ | `diagnostic_orders` | $\le 48\text{ hours}$ (District labs) / Immediate (POC) |
| **Diagnostics** | **Doctor Review Rate** | $\frac{\text{Diagnostic orders with } \texttt{DOCTOR\_REVIEWED} \text{ or } \texttt{ACTIONED}}{\text{Diagnostic orders with } \texttt{RESULT\_AVAILABLE}} \times 100$ | `diagnostic_orders.status` | $\ge 95\%$ of received results reviewed by doctor |
| **Medicines** | **Prescription Full Fulfillment Rate** | $\frac{\text{Rx items with } \texttt{dispensed\_quantity} \ge \texttt{prescribed\_quantity}}{\text{Total prescribed Rx items}} \times 100$ | `prescriptions`, `dispensing_records` | $\ge 80\%$ full fulfillment from public dispensary |
| **Medicines** | **Unresolved Medicine Obligation Rate** | $\frac{\text{Active obligations with type } \texttt{MEDICINE\_DISPENSING}}{\text{Total medicine obligations created}} \times 100$ | `care_obligations` | Monitored to zero within 14 days |
| **Follow-up** | **High-Risk Follow-up Adherence** | $\frac{\text{High-risk ASHA tasks completed within } \le \text{due\_at}}{\text{Total high-risk ASHA tasks assigned}} \times 100$ | `asha_tasks`, `care_episodes.severity` | $\ge 90\%$ maternal & hypertensive follow-up |
| **Quality** | **Median Consultation Waiting Time** | $\text{MEDIAN}(\texttt{consultations.started\_at} - \texttt{appointments.checked\_in\_at})$ | `appointments` | $\le 30\text{ minutes}$ in facility OPD |

---

## 3. The 6 SIH Verification Scenarios (Demonstration Protocol)

To validate the platform under real-world conditions, execute the following 6 traceable end-to-end scenarios:

### Scenario A: Rural Access & Travel Reduction (Village-Level Resolution)
- **Problem Solved**: Long travel distances, specialist shortages, poor connectivity.
- **Workflow**:
  1. ASHA visits patient in remote hamlet (offline, no cellular data).
  2. Records BP and blood sugar. `riskEngine` evaluates: `MODERATE` (Controlled Hypertension).
  3. Next Action Engine recommends: `LOCAL_MONITORING` & lifestyle counseling.
  4. Encounter saved locally in SQLite; ASHA schedules routine follow-up.
- **Measurable Outcome**: Zero unnecessary travel; patient receives care in village; 0 km transit burden.

### Scenario B: Diagnostic Discontinuity & Network Coordination
- **Problem Solved**: Irregular diagnostics, fragmented records.
- **Workflow**:
  1. Doctor orders `HBA1C` during consultation.
  2. Local Sub-Centre lacks analyzer; system identifies nearest capable facility: *SDH Baramati (8.4 km) - Test reported available*.
  3. ASHA assists patient in attending test on designated date.
  4. Lab uploads result (9.2%); Doctor receives pending review notification.
  5. Doctor reviews result, adjusts Metformin dosage, and issues updated prescription.
- **Measurable Outcome**: Closed-loop diagnostic turnaround in <48 hours; zero lost test records.

### Scenario C: Referral Completion & Drop-Off Mitigation
- **Problem Solved**: Delayed referrals, patient loss to follow-up.
- **Workflow**:
  1. ASHA identifies pregnant woman with severe anemia (Hb 6.8 g/dL).
  2. Creates Urgent Referral to Taluka Hospital.
  3. System triggers Direct Intake Bypass when patient arrives at hospital desk (`CREATED` -> `PATIENT_REACHED` -> `IN_CONSULTATION`).
  4. Medical Officer administers IV Iron Sucrose, updates clinical record, and completes referral.
  5. System generates post-discharge ASHA task: "Check vitals on Day 7".
- **Measurable Outcome**: Referral completed; zero administrative drop-off; automated ASHA post-referral loop.

### Scenario D: High-Risk Follow-up & Maternal Continuity
- **Problem Solved**: High maternal mortality, missed chronic care visits.
- **Workflow**:
  1. Hospital obstetrician discharges high-risk postpartum mother.
  2. Care Episode categorized under `care_program: 'MATERNAL'`, `severity: 'HIGH'`.
  3. Doctor assigns ASHA task: "Home visit Day 3: check BP, lochia, and newborn feeding".
  4. ASHA receives task on "Today's Work" queue, completes home visit, records observations.
  5. Doctor reviews completed task update in hospital portal.
- **Measurable Outcome**: 100% adherence to 72-hour maternal follow-up protocol.

### Scenario E: Medicine Access & Partial Dispensing Obligation
- **Problem Solved**: Medicine stockouts, interrupted treatment regimens.
- **Workflow**:
  1. Doctor prescribes 30 tablets of Amlodipine 5mg.
  2. PHC Pharmacy has only 10 tablets in stock.
  3. Pharmacist dispenses 10 tablets via atomic RPC with row locking (`FOR UPDATE`).
  4. System emits care obligation: `obl_rx_<id>_item_0` with status `PARTIAL` (20 tablets remaining).
  5. System displays alternative facility: *Sub-District Hospital has reported stock (Freshness: 4h ago)*.
  6. ASHA coordinates collection of remaining 20 tablets when dispensary stock arrives.
- **Measurable Outcome**: Continuous medication therapy; zero stockout-induced abandonment.

### Scenario F: Independent ASHA Operation (No Referral Manufactured)
- **Problem Solved**: Over-referral, overwhelmed secondary/tertiary facilities.
- **Workflow**:
  1. ASHA conducts routine elder screening.
  2. Patient reports mild seasonal headache; BP 122/78 (Normal), Temp 98.4°F (Normal).
  3. System outputs: `LOCAL_MONITORING`.
  4. ASHA logs counseling, closes encounter locally.
- **Measurable Outcome**: Zero manufactured referrals; primary healthcare gatekeeping preserved.
