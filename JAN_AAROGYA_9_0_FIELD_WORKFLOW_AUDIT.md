# JAN-AAROGYA 9.0: REAL OFFLINE FIELD WORKFLOW & CROSS-ROLE HANDOFF AUDIT
## Full 19-Step Frontline ASHA Workflow, Kill/Restart Recovery & Bidirectional Doctor Handoff

**Execution Date**: August 30, 2026  
**Auditor**: Lead Clinical Workflow Specialist (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §9, §10, §11, ASHA Frontline Operations Guide  

---

## 1. 19-Step Frontline ASHA Offline-First Field Workflow

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                      FRONTLINE ASHA 19-STEP OFFLINE FIELD WORKFLOW                                      |
|                                                                                                                         |
|  [STEP 1] Login as ASHA Sunita Patil (JA-ASHA-286072) with 6-digit PIN.                                                 |
|  [STEP 2] Open Patient Registry (`PatientListScreen.tsx`).                                                              |
|  [STEP 3] Search patient: "Pooja More" (Kashele Village).                                                               |
|  [STEP 4] Open patient file (`CareJourneyScreen.tsx`).                                                                   |
|  [STEP 5] Tap [ Record Community Visit ] (`RecordVitalsScreen.tsx`).                                                    |
|  [STEP 6] Measure & input physiological vitals (BP: 178/112, HR: 92, SpO2: 96%, Temp: 99.1°F, Glucose: 165).           |
|  [STEP 7] Select symptoms: Severe Throbbing Headache (Severe), Blurred Vision (Moderate).                               |
|  [STEP 8] Real-time Triage CDS triggers: EMERGENCY (Rule: RULE_HTN_CRISIS, Systolic >= 180 or Diastolic >= 110).       |
|  [STEP 9] Review recommendation: "Immediate physician evaluation for hypertensive emergency / pre-eclampsia".          |
|  [STEP 10] Tap [ Create Referral ] to Karjat Sub-District Hospital (`CreateReferralScreen.tsx`).                        |
|  [STEP 11] LOSE NETWORK COMPLETELY (Airplane mode / zero cellular connectivity).                                       |
|  [STEP 12] Tap [ Save Referral & Visit ] -> Atomically written to SQLite tables and sync_queue outbox.                  |
|  [STEP 13] FORCE KILL APPLICATION (Swipe app out of recent apps / OS process termination).                             |
|  [STEP 14] RESTART APPLICATION (Cold boot).                                                                             |
|  [STEP 15] VERIFY LOCAL PERSISTENCE: Patient file contains new encounter, vitals, CDS assessment, and referral.       |
|  [STEP 16] RECONNECT NETWORK (WiFi / 4G cellular restored).                                                             |
|  [STEP 17] SyncStatusBar displays: "✓ Saved securely on this device · 2 changes waiting to sync".                       |
|  [STEP 18] Tap [ Sync Now ] -> FIFO topological push executes across priority levels (10 -> 20 -> 30 -> 40).            |
|  [STEP 19] SyncStatusBar updates: "✓ All changes synchronized · Last sync: Today, 5:20 PM".                             |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Complete Bidirectional Doctor Handoff & Outcome Continuity

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                          BIDIRECTIONAL CROSS-ROLE HANDOFF FLOW                                          |
|                                                                                                                         |
|  [DEVICE B: KARJAT SDH DOCTOR DESKTOP]                                                                                  |
|  1. Dr. Sharma logs in -> Watermark pull ingests Pooja More's emergency referral into local SQLite.                    |
|  2. Opens Doctor Queue -> Pooja More appears at Rank #1 (EMERGENCY badge + 10-Second Case Snapshot).                   |
|  3. Reviews vitals delta: BP 178/112 mmHg (▲ +38/+22 mmHg vs 20 Aug baseline).                                         |
|  4. Taps [ Accept Case ] -> Referral state machine transitions to "Accepted" with OCC lock.                             |
|  5. Conducts consultation -> Diagnoses: Gestational Hypertension -> Authors treatment plan.                            |
|  6. Prescribes: Labetalol 100mg (1 tablet BD for 14 days).                                                              |
|  7. Orders diagnostic: Urine Albumin dipstick and complete blood count.                                                 |
|  8. Schedules follow-up: "Recheck BP in 7 days (06-Sep-2026)".                                                           |
|  9. Taps [ Complete Consultation ] -> Single atomic transaction commits all 7 entities and enqueues outbox mutations.   |
|                                                                                                                         |
|                                                     │ (Cloud Sync via Supabase REST)                                    |
|                                                     ▼                                                                   |
|  [DEVICE A: ASHA TABLET SYNC BACK]                                                                                      |
|  1. ASHA device pulls updated records on next sync cycle.                                                              |
|  2. Referral status updates to "Completed".                                                                             |
|  3. Prescription appears in patient's active medication list.                                                           |
|  4. 7-Day BP follow-up task automatically populates ASHA's daily worklist.                                             |
|  5. Active ANC Care Gap recomputes and auto-resolves with consultation encounter evidence.                              |
|  6. Reverse-chronological timeline displays complete closed-loop care story with zero orphan records.                  |
+-------------------------------------------------------------------------------------------------------------------------+
```
