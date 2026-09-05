# SIH 26133 Traceability Matrix: Public Health Access, Quality & Outcomes

## 1. Executive Alignment with Smart India Hackathon (SIH) 26133
**SIH Problem Statement Focus:** *Accessibility and Quality of Public Healthcare Services in Rural and Underserved Regions.*

Jan-Aarogya is not merely a clinical workflow tracker. It addresses the systemic structural failures of rural healthcare delivery: excessive travel burden, specialist shortages, diagnostic stockouts, delayed referrals, medicine stockouts, care discontinuity, and lack of administrative accountability.

---

## 2. Master Traceability Matrix

| # | SIH Problem / Rural Barrier | Jan-Aarogya Capability | Existing System Component | Required Modification / Addition | Database Entity | UI Presentation | Automated & Empirical Test | Measurable Public Health Outcome |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Long Travel Distances** | Capability-based facility routing; Local ASHA care | `facilities`, `facility_capabilities` | Facility matching by care need & verified transit distance | `facilities`, `care_episodes.access_barriers` | Facility recommendation with travel km & road route badge | `TC-ACC-01`: Haversine & capability filtering test | Reduction in median patient travel km; % care delivered locally |
| **2** | **Specialist Shortage** | Teleconsultation & targeted upward referral | `referrals`, `encounters` | Specialist triage & teleconsultation request initiation | `referrals.specialty_required`, `care_episodes` | "Teleconsult / Specialist Review" action in ASHA & Doctor workspace | `TC-SPEC-01`: Specialist queue routing test | Median days to specialist review; teleconsult completion rate |
| **3** | **Diagnostic Unavailability** | Multi-facility test scheduling & travel reduction | `diagnostic_orders`, `facility_diagnostics` | Test availability verification across network; alternative facility suggestion | `diagnostic_orders`, `diagnostic_availability_logs` | "Scheduled at [PHC/SDH]" with alternate suggestion if stockout | `TC-DIAG-01`: Network availability test with stockout fallback | Diagnostic turnaround time (TAT); % tests performed within 5 km |
| **4** | **Fragmented Records** | Longitudinal Care Episode & Patient Timeline | `patients`, `encounters`, `timeline` | Canonical `CareEpisode` uniting visits, vitals, Rx, labs, and follow-ups | `care_episodes`, `care_episode_events` | Unified chronological Patient Care Summary; no siloed records | `TC-EPIS-01`: Multi-encounter episode linkage test | % patients with unified longitudinal record; zero lost history |
| **5** | **Delayed Referrals** | Priority-graded escalation & direct intake bypass | `referrals`, `riskEngine` | State machine supporting emergency bypass (`CREATED` -> `PATIENT_REACHED`) | `referrals`, `referral_status_history` | High-visibility priority badge (Routine vs Urgent vs Emergency) | `TC-REF-01`: Direct intake state bypass test | Median hours from referral creation to clinical consultation |
| **6** | **Poor Referral Completion** | Closed-loop referral tracking & drop-off analytics | `referrals`, `followups` | Referral lifecycle analytics: drop-off tracking, overdue alerts | `referrals`, `referral_kpi_snapshots` | Admin: "Referral Completion %"; ASHA: "Active Referrals" | `TC-REF-02`: Referral drop-off calculation test | Referral completion rate (target >85%); drop-off reduction |
| **7** | **Poor Follow-up** | Closed-loop Doctor -> ASHA task delegation | `followups`, `care_gaps` | Canonical `asha_tasks` with due dates, priority, and progress loop | `asha_tasks`, `care_obligations` | ASHA: "Doctor Tasks" tab; Doctor: "Task Updates" review | `TC-TASK-01`: Task dispatch, execution & doctor update test | High-risk follow-up completion rate; overdue task rate |
| **8** | **Medicine Stockouts** | Real-time stock visibility & alternative access | `medicines`, `facility_medicines`, dispensing RPC | Partial dispensing obligations (`obl_rx_<id>_item_<idx>`) + alternative stock | `facility_medicines`, `care_obligations` | Patient: Remaining balance alert; Chemist: Atomic dispense | `TC-MED-01`: Partial fulfillment & stock-locking test | % prescription fulfillment; % patients obtaining full course |
| **9** | **Intermittent Connectivity** | Offline-authoritative SQLite & 5s Outbox Sync | SQLite, `sync_queue`, `syncEngine` | Topological dependency order, exponential backoff, zero `INSERT OR REPLACE` | SQLite WAL, `sync_queue` | "Saved on phone" -> "Syncing" -> "Saved securely" | `TC-SYNC-01`: Full offline visit save & reconnect test | 100% field visit preservation; zero data loss in offline mode |
| **10**| **Low Health Literacy / Languages** | Trilingual UI (EN/HI/MR) + Natural Speech TTS | `i18n`, `voiceService` | Plain-language clinical explanations; spoken numbers & dosages | `locales/*.json`, TTS config | Spoken instructions: "Take 1 pill morning after meal" | `TC-TTS-01`: Regional speech synthesis & translation test | Patient comprehension of care plan; zero technical jargon in UI |
| **11**| **Financial Hardship / Affordability** | Public scheme eligibility & cost barrier logging | `patients`, `access_barriers` | Capture affordability barriers in assessment; highlight free public drugs | `care_episodes.access_barriers`, `schemes` | "Eligible for PMJAY / MJPJAY" badge; zero cost public tests | `TC-AFF-01`: Scheme eligibility & barrier capture test | Out-of-pocket expenditure minimization; public facility utilization |
| **12**| **Emergency Delays** | Dedicated Emergency Escalation protocol | `riskEngine`, Next Action Engine | Immediate stabilization cards, 108 ambulance prompt, priority facility | `care_episodes.severity = 'RED'`, `emergency_logs` | High-contrast Red Alert card with direct call triggers | `TC-EMG-01`: Red flag trigger & escalation dispatch test | Time to emergency facility arrival; emergency survival rate |
| **13**| **Facility Readiness Mismatches** | Verified capability & operational freshness | `facilities`, `facility_capacity` | Explicit timestamped freshness; "Availability not reported" state | `facilities`, `facility_capabilities` | "Last updated 2h ago" vs "Live beds not reported" | `TC-FAC-01`: Freshness evaluation & zero-fake-data test | Accurate patient routing; zero re-referrals due to missing services |
| **14**| **Long Waiting Times / Queues** | Transparent appointment & queue lifecycle | `appointments`, `doctor_queue` | Structured states: Requested -> Scheduled -> Queue -> Intake | `appointments`, `consultation_queues` | Truthful queue position or "Live queue unavailable" | `TC-QUE-01`: Queue state progression test | Median OPD waiting time reduction; predictable care slots |
| **15**| **Lack of Quality Governance** | Aggregate Public Health Quality Dashboard | Admin dashboard | Non-identifiable aggregate epidemiological and operational KPIs | `public_health_kpis`, `audit_logs` | Quality KPI summary (Referral %, Overdue follow-ups, TAT) | `TC-PUB-01`: Aggregate KPI computation test | Complete district-level operational visibility without privacy leaks |

---

## 3. The Access & Care Coordination Architecture

To solve rural healthcare access, Jan-Aarogya wraps every `CareEpisode` with two accompanying dimensions:

```
                          ┌─────────────────────────────┐
                          │         CARE EPISODE        │
                          │   (Canonical Patient Core)  │
                          └──────────────┬──────────────┘
                                         │
       ┌─────────────────────────────────┼─────────────────────────────────┐
       ▼                                 ▼                                 ▼
┌───────────────────────────┐ ┌───────────────────────────┐ ┌───────────────────────────┐
│      CLINICAL EVENTS      │ │      ACCESS BARRIERS      │ │    COORDINATION EVENTS    │
│  - Vitals & Symptoms      │ │  - Travel Distance (>20km)│ │  - Direct Doctor Intake   │
│  - Assessment & Risk      │ │  - Transport Missing      │ │  - Capability Referral    │
│  - Diagnoses (ICD-10)     │ │  - Diagnostic Stockout    │ │  - Multi-facility Order   │
│  - Prescriptions          │ │  - Medicine Stockout      │ │  - ASHA Delegated Task    │
│  - Lab Results & Verification│ - Financial Hardship     │ │  - High-Risk Follow-up    │
│  - Doctor Decision & Plan │ │  - Literacy / Language    │ │  - Transparent Appt Queue │
└───────────────────────────┘ └───────────────────────────┘ └───────────────────────────┘
```

This structural triangle ensures that clinical documentation is always evaluated in the context of the physical, geographic, and economic barriers preventing care completion.
