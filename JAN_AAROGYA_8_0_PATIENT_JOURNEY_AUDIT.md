# JAN-AAROGYA 8.0: CANONICAL PATIENT JOURNEY AUDIT
## Exhaustive Step-by-Step State Flow, Data Contracts, Attributable Metadata & Transition Invariants

**Execution Date**: August 30, 2026  
**Auditor**: Lead Clinical Systems Architect (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Rural Healthcare Delivery Guidelines  

---

## 1. Canonical Patient Journey Architecture Diagram

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                           CANONICAL 8.0 PATIENT JOURNEY MAP                                             |
|                                                                                                                         |
|  [1. CITIZEN REGISTRATION]                                                                                              |
|  RegisterPatientScreen -> patientRepository.register()                                                                 |
|  Attribution: { patient_id: 'pat_...', registered_by: 'asha_1', facility: 'fac_sc', version: 1 }                       |
|           │                                                                                                             |
|           ▼                                                                                                             |
|  [2. COMMUNITY SCREENING VISIT]                                                                                         |
|  RecordVitalsScreen -> evaluateRisk() (18 deterministic CDS rules)                                                      |
|  Attribution: { encounter_id: 'enc_1', vitals_id: 'vit_1', symptoms_id: 'sym_1', risk_id: 'risk_1' }                    |
|           │                                                                                                             |
|           ├───────────────────────────────────────────────┐                                                             |
|           ▼ [ROUTINE / NORMAL]                            ▼ [ACUTE EMERGENCY / URGENT]                                  |
|  [3A. LOCAL CARE & EDUCATION]                    [3B. REFERRAL ESCALATION]                                              |
|  Routine lifestyle counseling recorded           CreateReferralScreen -> referralRepository.create()                    |
|  Care gap scheduled                              Status: Created -> Routed to SDH/DH                                    |
|           │                                               │                                                             |
|           │                                               ▼                                                             |
|           │                                      [4. FACILITY INTAKE & TRIAGE QUEUE]                                    |
|           │                                      DoctorReferralQueueScreen -> Rank #1 Emergency Sorting                 |
|           │                                      Doctor accepts referral with OCC lock (Status: Accepted)               |
|           │                                               │                                                             |
|           │                                               ▼                                                             |
|           │                                      [5. DOCTOR 10-SECOND CASE HANDOFF]                                     |
|           │                                      DoctorConsultationWorkspaceScreen                                      |
|           │                                      Vitals delta comparison + symptoms + CDS reasoning                     |
|           │                                               │                                                             |
|           │                                               ▼                                                             |
|           │                                      [6. UNIFIED ATOMIC CONSULTATION COMPLETION]                             |
|           │                                      consultationService.completeConsultation() (1 Single withTransaction)  |
|           │                                      ├─ Encounter (type: 'consultation', performed_by: 'doc_1')             |
|           │                                      ├─ Prescription (items: [...], notes: '...')                           |
|           │                                      ├─ Follow-up (due_date: '2026-09-06', instructions: '...')             |
|           │                                      ├─ Referral Transition (status: 'Completed' / 'Follow-up')             |
|           │                                      └─ Care Gap Auto-Resolution (resolved_by: encounter_id)                |
|           │                                               │                                                             |
|           └───────────────────────┬───────────────────────┘                                                             |
|                                   │                                                                                     |
|                                   ▼                                                                                     |
|  [7. CLOUD SYNC & CROSS-DEVICE REPLICATION]                                                                             |
|  FIFO sync_queue -> Supabase REST -> Watermark pull into ASHA SQLite                                                    |
|                                   │                                                                                     |
|                                   ▼                                                                                     |
|  [8. LONGITUDINAL RECORD & OUTCOME CONTINUITY]                                                                          |
|  CareJourneyScreen -> 10-Entity Reverse-Chronological Timeline -> Coherent closed-loop patient story                      |
+-------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Granular Step-by-Step Transition & Attribution Matrix

| Step # | Journey Phase | Triggering Action & Screen | Service / Method | Local Storage State | Attribution Contract | Outbox Sync Mutation | Cloud Supabase Row | Verified Status |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **1** | **Patient Registration** | ASHA taps Register $\rightarrow$ `RegisterPatientScreen.tsx` | `patientRepository.register()` | `patients` (`id`, `patient_identifier`, `pin_hash`, `demographics`) | `patient_id`<br>`registered_by_asha_id`<br>`primary_facility_id`<br>`version: 1` | `{ entityType: 'patients', priority: 10 }` | `public.patients` (`id`, `demographics`, `household_id`) | **VERIFIED** |
| **2** | **Community Screening Visit** | ASHA records vitals $\rightarrow$ `RecordVitalsScreen.tsx` | `encounterRepository.createEncounter()` | `encounters`, `vitals`, `symptoms`, `risk_assessments` in 1 transaction | `encounter_id`<br>`patient_id`<br>`performed_by: asha_id`<br>`provenance: 'asha_entered'` | 4 outbox mutations (Priorities 20 & 30) | `public.encounters`<br>`public.vitals`<br>`public.symptoms`<br>`public.risk_assessments` | **VERIFIED** |
| **3** | **Triage CDS Advisory** | Real-time calculation on vitals/symptoms | `evaluateRisk()` (18 Rules) | Evaluated in-memory & stored in `risk_assessments` | `tier: 'emergency'`<br>`triggered_rules: ['RULE_HTN_CRISIS']`<br>`provenance: 'rule_engine'` | `{ entityType: 'risk_assessments' }` | `public.risk_assessments` | **VERIFIED** |
| **4** | **Referral Escalation** | ASHA routes to SDH $\rightarrow$ `CreateReferralScreen.tsx` | `referralRepository.create()` | `referrals` (`status: 'Created'`, `status_history: [...]`) | `referral_id`<br>`created_by: asha_id`<br>`from_facility_id`<br>`to_facility_id` | `{ entityType: 'referrals', priority: 40 }` | `public.referrals` | **VERIFIED** |
| **5** | **Receiving Doctor Queue** | Doctor opens queue $\rightarrow$ `DoctorReferralQueueScreen.tsx` | `referralRepository.getDoctorQueue()` | Filtered from single canonical dataset in SQLite | `toFacilityId: facility_id`<br>`urgency: 'emergency'` (Rank #1) | N/A (Read Path) | N/A | **VERIFIED** |
| **6** | **Doctor Claim / Accept** | Doctor accepts case $\rightarrow$ `[ Accept Case ]` | `referralRepository.acceptReferralWithLock()` | `referrals.status = 'Accepted'`, `referral_status_history` | `changed_by: doc_id`<br>`role: 'doctor'`<br>`version: version + 1` | `{ entityType: 'referrals', operation: 'update' }` | `public.referrals` | **VERIFIED** |
| **7** | **10-Second Handoff Review**| Doctor reviews snapshot $\rightarrow$ `DoctorConsultationWorkspaceScreen.tsx` | `encounterRepository.getVitalsByPatient()` | Vitals delta comparison + symptoms + CDS reasoning | Read path with patient identity lock | N/A (Read Path) | N/A | **VERIFIED** |
| **8** | **Atomic Consultation Save**| Doctor completes visit $\rightarrow$ `[ Complete Consultation ]` | `consultationService.completeConsultation()` | Atomically commits `encounters`, `prescriptions`, `followups`, `referrals`, `care_gaps`, `audit_events` | `encounter_id`<br>`doctor_id`<br>`facility_id`<br>`version: version + 1` | 5 outbox mutations (Priorities 20 & 40) | `public.encounters`<br>`public.prescriptions`<br>`public.followups`<br>`public.referrals`<br>`public.care_gaps` | **VERIFIED** |
| **9** | **Diagnostic Order Loop** | Doctor orders lab investigation $\rightarrow$ `DiagnosticOrderingScreen.tsx` | `diagnosticRepository.createOrder()` | `diagnostic_orders` (`status: 'ORDERED'`) | `test_id`, `ordered_by: doc_id`, `destination_facility_id` | Enqueued in local outbox | *Pending Cloud DDL* | **VERIFIED (Local-First)** |
| **10**| **Follow-up & Care Gap Closure**| ASHA visits patient on due date $\rightarrow$ Records followup vitals | `careGapRepository.resolveCareGapWithEncounterEvidence()` | `care_gaps.resolved_at = now`, `resolved_by_id = enc_id` | `patient_id`<br>`resolved_by_id: encounter_id` | `{ entityType: 'care_gaps', operation: 'update' }` | `public.care_gaps` | **VERIFIED** |
| **11**| **Longitudinal Record Coherence**| Patient / ASHA opens timeline $\rightarrow$ `CareJourneyScreen.tsx` | `encounterRepository.getCareJourneyTimeline()` | Queries all 10 relational entities sorted descending | Full attributable history presented cleanly | N/A (Read Path) | N/A | **VERIFIED** |
