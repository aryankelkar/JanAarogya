# JAN-AAROGYA 8.0: SYNC EVIDENCE & CLOSED-LOOP CLINICAL REPORT
## Referral Lifecycle, Diagnostic Orders, Medicine Freshness, Care Gaps & Longitudinal Coherence

**Execution Date**: August 30, 2026  
**Auditor**: Lead Distributed Systems Architect (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §10, §11, Architecture.md §4, §10, §11  

---

## 1. Closed-Loop Referral Finite State Machine (FSM)

Referral lifecycles are governed by a strict 7-stage state machine with Optimistic Concurrency Control (OCC):

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                              REFERRAL LIFECYCLE FSM                                                     |
|                                                                                                                         |
|                     [Created] ───────────────► [Routed]                                                                 |
|                                                  │                                                                      |
|                                                  ▼                                                                      |
|  [Cancelled] ◄────────────────────────────── [Accepted] ──────────────► [Rejected] (Requires Clinical Reason)          |
|                                                  │                                                                      |
|                                                  ▼                                                                      |
|                                          [Patient Reached]                                                              |
|                                                  │                                                                      |
|                                                  ▼                                                                      |
|                                          [In Consultation]                                                              |
|                                                  │                                                                      |
|                                                  ▼                                                                      |
|                     [Follow-up] ◄────────────────┴─────────────────► [Completed]                                        |
+-------------------------------------------------------------------------------------------------------------------------+
```

### Illegal Transitions Strictly Blocked:
- `Created` $\rightarrow$ `Completed`: **DENIED** (Must be accepted and examined by clinician first).
- `Completed` $\rightarrow$ `Accepted`: **DENIED** (Terminal state cannot be reopened arbitrarily).
- Stale Version Update: **DENIED** by OCC version validation (`record.version >= server.version`).

---

## 2. Closed-Loop Diagnostic Coordination

Diagnostic investigations follow a 6-stage structured lifecycle:
$$\text{ORDERED} \longrightarrow \text{SCHEDULED} \longrightarrow \text{SAMPLE\_COLLECTED} \longrightarrow \text{PROCESSING} \longrightarrow \text{RESULT\_AVAILABLE} \longrightarrow \text{REVIEWED}$$

- **Attribution Contract**: Attached to `patient_id`, `encounter_id`, `ordered_by`, `destination_facility_id`.
- **Manual Structured Entry**: Lab technicians enter numeric values, reference ranges, and abnormal flags; physicians perform formal review sign-off before results attach to the longitudinal care timeline.

---

## 3. Freshness-Aware Pharmacy Stock & Therapeutic Alternatives

Medicine availability tracking enforces 5 distinct states:
1. `AVAILABLE`: Verified stock in local dispensary within fresh threshold.
2. `LOW_STOCK`: Inventory under buffer threshold (warning flag).
3. `OUT_OF_STOCK`: Zero units in local dispensary $\rightarrow$ System displays alternative facilities within district.
4. `UNKNOWN`: Stock unverified $\rightarrow$ Explicitly distinguished from Out of Stock.
5. `STALE`: Update timestamp older than 48 hours $\rightarrow$ Flagged to clinicians as uncertain supply (`Stale · Updated 2 days ago`).

---

## 4. Evidence-Based Follow-up & Care Gap Closure

Care gaps (e.g. `ANC_TRIMESTER_CHECK`, `HYPERTENSION_FOLLOWUP`, `DIABETES_SCREENING`) derive dynamically from clinical encounters:
- **Strict Invariant**: Viewing, clicking, or snoozing a care gap **CANNOT** close it.
- **Evidence Requirement**: Only when a verified clinical encounter record containing the required physiological measurements is committed to SQLite does `careGapRepository.resolveCareGapWithEncounterEvidence()` mark the gap resolved.

---

## 5. Human-Centered Longitudinal Timeline

The patient's care timeline aggregates all 10 relational entities in reverse-chronological order while hiding database implementation details (UUIDs, raw SQL keys, outbox statuses) from frontline users and citizens:

```
[ 30 AUG 2026 ] ── Follow-up Completed: Blood pressure stable (132/84 mmHg) · ASHA Sunita Patil
[ 27 AUG 2026 ] ── Prescription Issued: Labetalol 100mg (14 days) · Dr. Sharma (Karjat SDH)
[ 27 AUG 2026 ] ── Doctor Consultation: Gestational Hypertension diagnosed · Karjat SDH
[ 27 AUG 2026 ] ── Referral Accepted: Karjat Sub-District Hospital · Dr. Sharma
[ 26 AUG 2026 ] ── Emergency Referral Created: Kashele CHC ──► Karjat SDH
[ 26 AUG 2026 ] ── Screening Visit: BP 178/112 mmHg (Emergency CDS Alert) · ASHA Sunita Patil
```
