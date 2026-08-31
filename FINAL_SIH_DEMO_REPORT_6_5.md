# JAN-AAROGYA FINAL SIH DEMO REPORT (6.5)
## 5-Minute Evaluator Script, Demo Narrative & Evaluator Alignment

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. 5-Minute SIH Closed-Loop Demonstration Narrative

```
[ MINUTE 1: Frontline Field Intake & Offline Triage ]
  - ASHA opens tablet in remote village with ZERO connectivity.
  - Registers patient Sunita Patil -> Records vitals: BP 165/105 mmHg, SpO2 96%, Severe Headache.
  - Deterministic triage flags HIGH RISK (Stage 2 Hypertension) with clinical reason.
  - Creates referral to Karjat Sub-District Hospital.
  - Status bar confirms: "✓ Saved on this device · 3 items waiting to sync".

[ MINUTE 2: Hospital Doctor Queue & 10-Second Comprehension ]
  - Doctor logs in at Karjat SDH.
  - High-risk case appears at top of queue.
  - 10-Second Clinical Snapshot shows: Sunita Patil, 32y, Khandas · BP 165/105 · Waiting 12m.
  - Doctor clicks [ Accept Referral ] -> Patient arrival confirmed.

[ MINUTE 3: Consultation, Digital Prescription & Lab Order ]
  - Doctor conducts consultation -> Enters diagnosis: "Essential Hypertension".
  - Prescribes Amlodipine 5mg OD (30 days) and Paracetamol 500mg SOS.
  - Orders Complete Blood Count (CBC) diagnostic test at hospital lab.
  - Schedules 7-day BP follow-up checkup.

[ MINUTE 4: Diagnostic Findings, Sign-off & Closed-Loop Sync ]
  - Lab technician enters CBC findings (Hb 8.4 g/dL [LOW]) into structured table.
  - Treating doctor reviews and signs off with clinical advice.
  - Doctor clicks [ Complete Consultation ] -> Atomic commit updates referral to "Completed".
  - ASHA tablet receives real-time completion notification.

[ MINUTE 5: Patient Empowerment & Longitudinal Timeline ]
  - Patient logs into Citizen Portal using PIN.
  - Next Step card answers: "What should I do now?" -> "Visit Khandas PHC on Sept 6 for follow-up".
  - Care Journey displays complete unified chronological timeline: Vitals -> Referral -> Rx -> Lab -> Follow-up.
```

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
