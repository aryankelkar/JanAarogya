# JAN-AAROGYA DEMO READINESS & 5-MINUTE SIH WALKTHROUGH (6.4)
## Structured Demonstration Script, Role Journeys & Evaluation Guide

**Audit Date**: August 30, 2026  
**Auditor**: Antigravity Forensic Engineering  

---

## 1. Five Core Demonstration User Journeys

### Journey 1: ASHA Frontline Health Worker (Field Intake & Referral)
1. **Login**: ASHA logs in with PIN $\rightarrow$ Village catchment dashboard loads.
2. **Identify Patient**: Selects *"Sunita Patil"* from village list or search.
3. **Record Vitals**: Enters BP (165/105 mmHg), SpO2 (96%), Pulse (92 bpm), Headache.
4. **Digital Triage**: Engine calculates **HIGH RISK (Stage 2 Hypertension)** with clinical explanation.
5. **Create Referral**: Selects *"Karjat Sub-District Hospital"* $\rightarrow$ Enters clinical reason $\rightarrow$ Saves offline.
6. **Sync**: Status bar confirms outbox staged $\rightarrow$ Connects to network $\rightarrow$ Sync pushes to cloud.
7. **Result**: Case instantly appears on destination hospital doctor queue.

---

### Journey 2: Medical Officer / Specialist (Hospital Intake & Care Delivery)
1. **Login**: Doctor logs in $\rightarrow$ Hospital Intake Queue loads.
2. **Prioritization**: High-risk / Emergency referrals appear at top of list.
3. **10-Second Clinical Snapshot**: Doctor reviews vitals history, symptoms, and ASHA triage notes.
4. **Accept Referral**: Doctor clicks `[ Accept Referral ]` $\rightarrow$ Patient arrival confirmed.
5. **Consultation**: Enters clinical findings $\rightarrow$ Provisional Diagnosis: *Essential Hypertension*.
6. **Digital Prescription**: Prescribes *Amlodipine 5mg OD (30 days)* and *Paracetamol 500mg SOS*.
7. **Diagnostic Order**: Orders *Complete Blood Count (CBC)* at SDH lab.
8. **Follow-up**: Schedules 7-day BP stabilization checkup.
9. **Complete**: Clicks `[ Complete Consultation ]` $\rightarrow$ Atomic transaction saves Rx, updates referral to `Completed`, and notifies ASHA tablet.

---

### Journey 3: Patient Citizen Portal (Empowerment & Care Journey)
1. **Login**: Patient enters mobile number / Patient ID (`JA-RGD-204911`) + 6-digit PIN.
2. **Health Summary**: Views active medications (*Amlodipine 5mg*) and upcoming appointments.
3. **Longitudinal Care Journey**: Views chronological timeline: Vitals $\rightarrow$ Hospital Visit $\rightarrow$ Prescription $\rightarrow$ Diagnostic Order $\rightarrow$ Follow-up.
4. **Next Steps**: Screen answers *"What do I need to do now?"* with clear date reminders.

---

### Journey 4: Closed-Loop Diagnostic Coordination (Lab Tech $\rightarrow$ Doctor)
1. **Lab Intake**: Lab technician sees pending CBC order routed from Khandas PHC.
2. **Sample Collection**: Records sample collected timestamp $\rightarrow$ Status: `SAMPLE_COLLECTED`.
3. **Result Entry**: Enters Hemoglobin (`8.4 g/dL [LOW]`), Platelets (`2.1 lakhs [NORMAL]`) $\rightarrow$ Status: `RESULT_AVAILABLE`.
4. **Doctor Review**: Treating doctor receives alert $\rightarrow$ Signs off with clinical note: *"Prescribe Iron & Folic Acid 100mg daily for 60 days"*.
5. **Timeline Integration**: Longitudinal record updates with green `Diagnostic: CBC (REVIEWED)` badge.

---

### Journey 5: Acute Emergency Escalation (108 Ambulance Dispatch)
1. **Emergency Intake**: Patient presents with BP 190/125 mmHg, SpO2 88%, severe chest pain.
2. **Immediate Warning**: UI renders prominent **🚨 IMMEDIATE MEDICAL EMERGENCY DETECTED** banner.
3. **108 Action**: Direct 1-tap `[ Call 108 Emergency Ambulance ]` prompt with patient coordinates.
4. **Queue Invariant**: Referral is locked at **Rank #1** on the hospital emergency queue.

---

## 2. 5-Minute SIH Hackathon Presentation Script

| Time | Presenter Action | Screen / Feature Shown | What the Evaluator Sees |
| :---: | :--- | :--- | :--- |
| **0:00 - 1:00** | ASHA registers patient in disconnected village, captures vitals (BP 165/105). | `RegisterPatientScreen`<br>`RecordVitalsScreen` | 100% offline intake; triage flags High Risk with clinical reason; referral created. |
| **1:00 - 2:00** | Doctor logs in at Karjat SDH. Case is at top of queue. Doctor reviews 10s summary. | `DoctorReferralQueueScreen`<br>`DoctorReferralDetailScreen` | Emergency/urgent priority sorting; facility isolation; instant acceptance. |
| **2:00 - 3:00** | Doctor completes consultation, prescribes Amlodipine 5mg, and orders CBC test. | `DoctorConsultationWorkspaceScreen`<br>`WritePrescriptionScreen` | Digital prescription authoring; diagnostic ordering; atomic completion. |
| **3:00 - 4:00** | Lab attaches structured findings; Doctor signs off; ASHA worklist updates. | `DiagnosticOrderDetailScreen`<br>`CareGapsWorklistScreen` | Closed-loop diagnostic table; real-time ASHA handoff; zero stalled care gaps. |
| **4:00 - 5:00** | Patient logs in to Citizen Portal; views complete care journey and next steps. | `CareJourneyScreen`<br>`SyncStatusBar` | Unified chronological timeline; human-readable sync status (`✓ Saved on this device`). |
