# JAN-AAROGYA 8.0: CROSS-ROLE HANDOFF & DOCTOR WORKSPACE AUDIT
## 10-Second Clinical Handoff, Vital Delta Comparison, Urgency Separation & Atomic Consultation Workspace

**Execution Date**: August 30, 2026  
**Auditor**: Lead Clinical Systems Architect (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §10, §11, Architecture.md §11, Doctor Experience 3.0 Specs  
**Target Code**: `src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx`, `src/services/consultationService.ts`  

---

## 1. The 10-Second Clinical Case Snapshot

When a Medical Officer opens a referred patient, `DoctorConsultationWorkspaceScreen.tsx` synthesizes frontline screening data into an immediate **10-Second Clinical Snapshot Card** before active consultation begins:

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                           10-SECOND CLINICAL CASE SNAPSHOT                                              |
|                                                                                                                         |
|  [PATIENT] Pooja More · 28F · Kashele Village · JA-THN-910245                                                           |
|  [ROUTE]   Kashele Sub-Centre ──► Karjat Sub-District Hospital (SDH)                                                    |
|  [URGENCY] ⚠️ EMERGENCY (Rank #1 on Intake Queue) · Referred by ASHA Sunita Patil                                       |
|  [REASON]  Acute hypertensive crisis (178/112 mmHg) with severe throbbing headache and blurred vision                   |
|                                                                                                                         |
|  [PHYSIOLOGICAL VITALS & DELTA COMPARISON]                                                                              |
|  • Blood Pressure:    178/112 mmHg   (▲ +38/+22 mmHg vs Baseline on 20 Aug: 140/90 mmHg)                                |
|  • Heart Rate:        92 bpm         (Normal: 60 - 100 bpm)                                                             |
|  • SpO2:              96%            (Normal: 95 - 100%)                                                                |
|  • Blood Glucose:     165 mg/dL      (Elevated post-prandial)                                                           |
|  • Temperature:       99.1 °F        (Mild elevation)                                                                   |
|                                                                                                                         |
|  [SYMPTOMS & SEVERITY]                                                                                                  |
|  • Severe Throbbing Headache (Severe · 3 days duration)                                                                 |
|  • Dizziness and Visual Aura (Moderate · 2 days duration)                                                               |
|                                                                                                                         |
|  [DETERMINISTIC CDS REASONING]                                                                                          |
|  • Rule Triggered: RULE_HTN_CRISIS (Systolic >= 180 or Diastolic >= 110)                                                |
|  • Recommendation: Immediate clinician evaluation for pre-eclampsia / hypertensive emergency                           |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Separation of Clinical Urgency vs Operational Waiting

Jan-Aarogya strictly separates intrinsic **Clinical Urgency** from extrinsic **Operational Waiting Time**:

| Patient Scenario | Clinical Urgency | Operational Status | Queue Classification | Why Separation is Mandatory |
| :--- | :---: | :---: | :---: | :--- |
| **Acute Chest Pain (Arrived 5m ago)** | **EMERGENCY** | Active | **Rank #1 (Emergency)** | Critical pathology requiring immediate physician intervention. |
| **Routine Eye Check (Waiting 17 hours)** | **ROUTINE** | Needs Attention | **Routine (Operational Flag)** | Prolonged waiting time demands queue attention but must NEVER falsely escalate clinical triage tier to Emergency. |
| **Severe Hypoxia SpO2 84%** | **EMERGENCY** | Active | **Rank #1 (Emergency)** | Life-threatening clinical failure overriding all routine queues. |

---

## 3. Structured Doctor Consultation Flow & Atomic Commit

Active consultation follows a structured progressive accordion leading to an atomic domain commit:

```
[1. CLINICAL SNAPSHOT] ──► [2. ASSESSMENT] ──► [3. DIAGNOSIS] ──► [4. MANAGEMENT PLAN]
                                                                        │
[8. COMPLETE CONSULT] ◄── [7. REVIEW SUMMARY] ◄── [6. FOLLOW-UP] ◄── [5. PRESCRIPTION & LABS]
         │
         ▼
consultationService.completeConsultation()
ONE DATABASE TRANSACTION:
├─ 1. encounters (type: 'consultation', status: 'completed')
├─ 2. prescriptions (items: JSON, notes: '...')
├─ 3. followups (due_date: '2026-09-06', instructions: '...')
├─ 4. referrals (status: 'Completed' / 'Follow-up', version: version + 1)
├─ 5. care_gaps (resolved_at: now, resolved_by: encounter_id)
├─ 6. audit_events (event: 'CONSULTATION_COMPLETED')
└─ 7. sync_queue (5 outbox mutations staged atomically)
```
