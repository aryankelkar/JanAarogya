# JAN-AAROGYA 10.0: BASELINE FORENSIC AUDIT
## Closed-Loop Care Coordination, Patient Next-Step & Operational Continuity

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §7-§13, Architecture.md §4, §7, §11, Decisions.md, HL7 FHIR R4  

---

## 1. What Already Exists

1. **Deterministic Care Gap CDS Engine (`src/features/careGaps/services/careGapEngine.ts`)**:
   - Evaluates active SQLite clinical records on-the-fly.
   - Separates `clinicalUrgency` (`emergency`, `urgent`, `high`, `routine`) from `operationalAge` (`daysOverdue`, `hoursStalled`).
   - Rationale object: `expectedAction`, `dueDateText`, `lastRecordedContext`, `statusText`.
   - Evaluates `MISSED_VISIT`, `INCOMPLETE_FOLLOW_UP`, `STALLED_REFERRAL`, `OVERDUE_TRIAGE`.

2. **Atomic Single-Transaction Consultations (`consultationService.ts`)**:
   - Atomically commits Encounter, Prescription, Clinical Document, Followup, Referral FSM transition, and Care Gap auto-resolution inside a single `withTransaction` block.

3. **Closed-Loop Referrals FSM (`referralStateMachine.ts`)**:
   - 7-stage state machine (`Created` $\rightarrow$ `Accepted` $\rightarrow$ `PatientReached` $\rightarrow$ `InConsultation` $\rightarrow$ `TreatmentRecorded` $\rightarrow$ `FollowUpScheduled` $\rightarrow$ `Completed` / `Cancelled`).
   - Append-only audit history in `referral_status_history`.

4. **Closed-Loop Diagnostic Ordering (`diagnosticRepository.ts`)**:
   - Lifecycle: `ORDERED` $\rightarrow$ `SCHEDULED` $\rightarrow$ `SAMPLE_COLLECTED` $\rightarrow$ `PROCESSING` $\rightarrow$ `RESULT_AVAILABLE` $\rightarrow$ `REVIEWED`.
   - Facility capability catalog in `facility_diagnostics` and `diagnostic_tests`.

5. **Freshness-Aware Medicine Availability (`medicineRepository.ts`)**:
   - 5 explicit freshness states: `AVAILABLE`, `LOW_STOCK`, `OUT_OF_STOCK`, `UNKNOWN`, `STALE`.
   - Zero-fabrication timestamps and therapeutic alternative lookup.

6. **Prescription Documents & Supporting Evidence (`clinicalDocumentRepository.ts`)**:
   - Strict 5-point relational linkage (`patient_id`, `encounter_id`, `prescription_id`, `facility_id`, `checksum`).
   - Private bucket storage, local SQLite persistence, Priority 45 sync outbox.

7. **Patient Demographics & Security PIN Authentication (`patientAuthService.ts`)**:
   - Patient ID (`JA-PAT-XXXXXX`) + 6-digit confidential PIN authentication with PBKDF2 hashing and lockout defense.
   - Shared family phone disambiguation (`account_patients`).

---

## 2. What is Partially Implemented

1. **Appointments & Clinic Queue**:
   - Referral state machine handles facility transfer, but clinic-level scheduled appointment booking, waiting time tracking (`scheduled_at`, `checked_in_at`, `called_at`), and live queue positioning are not yet represented in a unified relational model.
2. **Proactive Reminder Scheduling**:
   - `notifications_reminders` table exists in SQLite schema, but needs a centralized engine deriving reminders dynamically from care obligations.
3. **Maternal, Child & Chronic Care Pathways**:
   - General encounters and triage exist, but structured ANC schedules, immunization milestones, and chronic disease review intervals (Hypertension, Diabetes, Asthma/COPD) need to be formalized as obligations.
4. **Diagnostic Result Review Action**:
   - Diagnostic table supports `RESULT_AVAILABLE` and `REVIEWED`, but doctor notification and Next Step integration require closed-loop completion.

---

## 3. What is Missing

1. **Centralized Care Obligation Primitive & Next-Step Engine**:
   - A single unified pipeline where every patient has ONE primary Next Step answering: *"What do I need to do next?"*
2. **ASHA Daily Focused Field Worklist**:
   - A prioritized "Today's Work" view grouping tasks by village, priority, and due time with single dominant CTAs.
3. **Patient Care Summary ("My Health") & Doctor Unified Clinical Snapshot**:
   - Clean, jargon-free summary cards for patients and doctors consolidating vitals, medicines, active care, and next actions.
4. **Admin Quality & Data Quality Dashboards**:
   - Evidence-based metric cards with explicit denominators and forensic anomaly detection (unreviewed labs, stale stock, unsynced mutations).

---

## 4. What Can Be Reused

- `careGapEngine.ts` scoring and tie-breaking algorithms.
- `withTransaction` atomicity in SQLite repository layers.
- FIFO Topological sync queue outbox (`syncQueueRepository.ts`).
- Semantic vector icons (`AppIcon.tsx`) and design system tokens (`theme.ts`).
- Dual-identifier authentication and patient identity confirmation.

---

## 5. What Must NOT Be Duplicated

- **DO NOT** create a second clinical persistence layer.
- **DO NOT** create independent next-step logic in separate screens.
- **DO NOT** create separate maternal or pediatric EMR silos.
- **DO NOT** mark obligations as resolved from mere UI view/acknowledgment without clinical encounter evidence.
- **DO NOT** escalate operational delay into false clinical emergencies.

---

## 6. Target 10.0 Architecture Blueprint

$$\begin{aligned}
\text{Clinical Records (Visits, Referrals, Labs, Rx)} &\longrightarrow \mathbf{Care\ Obligations} \\
&\longrightarrow \begin{cases} \mathbf{Care\ Gap\ Engine} & \text{(What is overdue/broken?)} \\ \mathbf{Next\ Step\ Engine} & \text{(What should be done next?)} \end{cases} \\
&\longrightarrow \mathbf{Role\ UI\ (Patient / ASHA / Doctor / Admin)} \\
&\longrightarrow \mathbf{Clinical\ Action\ \&\ Encounter} \\
&\longrightarrow \mathbf{SQLite\ WAL} \longrightarrow \mathbf{Sync\ Outbox} \longrightarrow \mathbf{Supabase} \\
&\longrightarrow \mathbf{Recomputation\ \&\ Closure}
\end{aligned}$$
