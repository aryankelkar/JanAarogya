# JAN-AAROGYA FINAL SIH EVIDENCE & PRESENTATION REPORT (6.6)
## Evaluator Demonstration Script, Deterministic Dataset & Proven Outcomes

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. The 5-Minute Closed-Loop Demonstration Script

| Time | Presenter Action | Screen Demonstrated | Evaluator Observation |
| :---: | :--- | :--- | :--- |
| **0:00 - 1:00** | ASHA registers patient in disconnected village; records vitals (BP 165/105). | `RegisterPatientScreen`<br>`RecordVitalsScreen` | 100% offline intake; digital triage flags High Risk with clinical reason; referral created. |
| **1:00 - 2:00** | Doctor logs in at Karjat SDH. Priority case appears at top of queue. Doctor reviews 10s snapshot. | `DoctorReferralQueueScreen`<br>`DoctorReferralDetailScreen` | Emergency/urgent priority sorting; facility boundary isolation; instant acceptance. |
| **2:00 - 3:00** | Doctor conducts consultation, prescribes Amlodipine 5mg, and orders CBC test. | `DoctorConsultationWorkspaceScreen`<br>`WritePrescriptionScreen` | Digital prescription authoring; diagnostic ordering; atomic transaction completion. |
| **3:00 - 4:00** | Lab attaches structured findings; Doctor signs off; ASHA worklist receives update. | `DiagnosticOrderDetailScreen`<br>`CareGapsWorklistScreen` | Closed-loop diagnostic table; real-time ASHA handoff; zero stalled care gaps. |
| **4:00 - 5:00** | Patient logs in to Citizen Portal; views complete care journey and next steps. | `CareJourneyScreen`<br>`SyncStatusBar` | Unified chronological timeline; human-readable sync status (`✓ Saved on this device`). |

---

## 2. The 11 Core Demo Cases

1. **Anita Deshmukh**: Routine primary care fever.
2. **Ramesh Shinde**: Uncontrolled hypertension / urgent referral.
3. **Suresh Jadhav**: Acute emergency SpO2 88% / **Rank #1 on queue**.
4. **Pooja More**: Stalled referral (>24h SLA) care gap.
5. **Sunita Patil**: Overdue third-trimester ANC follow-up.
6. **Savita More**: Obstetric Ultrasound pending at hospital lab.
7. **Kiran Gaikwad**: Abnormal CBC (Hb 8.4 g/dL) awaiting doctor review.
8. **Dilip Patil**: Metformin out of stock at PHC $\rightarrow$ Karjat SDH recommended.
9. **Laxmi Shinde**: Assisted teleconsultation with low-bandwidth voice/chat fallback.
10. **Meena Bhil**: Second-trimester IFA supplementation care gap.
11. **Ganesh Pawar**: Completed closed-loop cataract surgery referral.
