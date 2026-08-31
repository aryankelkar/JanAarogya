# JAN-AAROGYA 7.0: REAL END-TO-END PATIENT JOURNEY AUDIT
## Step-by-Step Code Trace, Data Contracts, Storage Transitions & Operational Proof

**Audit Date**: August 30, 2026  
**Auditor**: Lead Clinical Systems Architect & Security Engineer (Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Rural Healthcare Delivery Guidelines  
**Classification Standard**: `PROVEN`, `PARTIALLY PROVEN`, `TEST-HARNESS ONLY`, `SIMULATED`, `UNVERIFIED`, `FALSE`, `EXTERNALLY DEPENDENT`

---

## 1. Complete Patient Journey Architecture Diagram

```
+---------------------------------------------------------------------------------------------------------------------------------------------+
|                                                   REAL END-TO-END PATIENT JOURNEY MAP                                                       |
|                                                                                                                                             |
|  [1. ENROLLMENT]         [2. ASHA VISIT]             [3. LOCAL PERSISTENCE]        [4. SYNC PIPELINE]          [5. DOCTOR WORKSPACE]        |
|  RegisterPatientScreen   RecordVitalsScreen          SQLite Atomic Transaction     syncEngine.ts (FIFO)        DoctorConsultationWorkspace  |
|  patientRepository       evaluateRisk (18 Rules)     encounters, vitals,           Topological Push            10s Handoff Snapshot         |
|  Dual-ID PIN Crypto      Advisory CDS Engine         symptoms, risk_assessments    Supabase REST Sync          Diagnosis, Rx, Follow-up     |
|          │                      │                            │                            │                               │                 |
|          ▼                      ▼                            ▼                            ▼                               ▼                 |
|  [6. CARE GAP CLOSURE] ◄─ [7. ASHA SYNC BACK] ◄─── [8. CLOUD STATE] ◄──────── [9. OUTBOX ENQUEUE] ◄──── [10. CONSULTATION SAVED]          |
|  CareGapsWorklistScreen   Longitudinal Timeline       public.encounters, vitals,    sync_queue entries for      Prescriptions, Referrals,   |
|  Evidence Encounter       CareJourneyScreen.tsx       referrals, prescriptions      prescriptions, followups    Follow-ups in SQLite        |
+---------------------------------------------------------------------------------------------------------------------------------------------+
```

---

## 2. Granular Step-by-Step Journey Audit Table

| Step # | Journey Step / Clinical Action | UI Screen & Component | Service / Function | Storage Repository | Local SQLite Table(s) & Keys | Outbox Sync Mutation | Supabase Remote Table | Receiving UI / Component | Real Code Status |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **1** | **Patient Registration** | `RegisterPatientScreen.tsx`<br>`AppTextInput.tsx` | `patientRepository.register()`<br>`hashPin()` (PBKDF2/SHA256) | `patientRepository.ts`<br>`accountPatientRepository.ts` | `patients` (`id`, `patient_identifier`, `pin_hash`, `demographics`) | `{ entityType: 'patients', operation: 'insert' }` | `public.patients` (`id`, `demographics`, `household_id`) | `PatientListScreen.tsx`<br>`PatientIdentityCard.tsx` | **PROVEN** |
| **2** | **Citizen Login & Auth** | `PatientLoginScreen.tsx`<br>`PINInput.tsx` | `patientAuthService.login()` | `accountPatientRepository.ts` | `account_patients`<br>`patients` | N/A (Auth session) | N/A (Local credential validation) | `PatientHomeScreen.tsx` | **PROVEN** |
| **3** | **ASHA Selects Patient** | `PatientListScreen.tsx`<br>`PatientCard.tsx` | `patientRepository.getById()` | `patientRepository.ts` | `patients` (`id = ?`) | N/A | N/A | `PatientDetailScreen.tsx` | **PROVEN** |
| **4** | **Record Vitals & Screening** | `RecordVitalsScreen.tsx`<br>`AppTextInput.tsx` | `vitalsEntrySchema.parse()` | `vitalsRepository.ts` | Staged in state (`systolicBp`, `diastolicBp`, `heartRate`, `spO2`, `temp`, `sugar`) | N/A (Pre-save) | N/A | `RecordVitalsScreen.tsx` | **PROVEN** |
| **5** | **Reported Symptoms** | `RecordVitalsScreen.tsx`<br>`ChipSelector.tsx` | Symptom severity selector | In-Memory state | Staged in state (`description`, `severity`, `durationDays`) | N/A (Pre-save) | N/A | `RecordVitalsScreen.tsx` | **PROVEN** |
| **6** | **Deterministic Triage Evaluation** | `RecordVitalsScreen.tsx`<br>`LiveCDSCard.tsx` | `evaluateRisk()` in `riskCalculator.ts` | Pure deterministic rule engine (18 clinical rules) | Evaluated in-memory (`tier`, `triggeredRules`, `explanation`) | N/A | N/A | `RecordVitalsScreen.tsx`<br>StatusBadge (`EMERGENCY`) | **PROVEN** |
| **7** | **Atomic Encounter Save** | `RecordVitalsScreen.tsx`<br>`[ Save Visit ]` | `encounterRepository.createEncounter()` | `encounterRepository.ts` | `encounters`, `vitals`, `symptoms`, `risk_assessments` in single `withTransaction` | 4 distinct sync outbox mutations enqueued atomically | `public.encounters`<br>`public.vitals`<br>`public.symptoms`<br>`public.risk_assessments` | `PatientDetailScreen.tsx` | **PROVEN** |
| **8** | **Create Referral Escalation** | `CreateReferralScreen.tsx`<br>`FacilityPicker.tsx` | `referralRepository.create()` | `referralRepository.ts` | `referrals` (`id`, `patient_id`, `from_facility`, `to_facility`, `urgency`, `reason`, `status`) | `{ entityType: 'referrals', operation: 'insert' }` | `public.referrals` | `ReferralTrackingScreen.tsx` | **PROVEN** |
| **9** | **Background Sync Push** | `SyncStatusBar.tsx` | `syncEngine.syncAll()` | `syncQueueRepository.ts` | `sync_queue` (FIFO topological priority) | HTTP POST / REST upsert | Supabase PostgreSQL tables | `SyncStatusBar.tsx` (Synced) | **PROVEN** |
| **10** | **Doctor Device Sync Pull** | `DoctorReferralQueueScreen.tsx` | `syncEngine.pullRemoteWatermark()` | `referralRepository.ts` | Local SQLite updated with cloud referrals | N/A (Inbound pull) | `public.referrals` | `DoctorReferralQueueScreen.tsx` | **PROVEN** |
| **11** | **Doctor Referral Queue Display** | `DoctorReferralQueueScreen.tsx` | `getDoctorQueue({ filter: 'all' })` | `referralRepository.ts` | `referrals` (Sorted by urgency & timestamp) | N/A | N/A | `DoctorReferralQueueScreen.tsx`<br>Tabs: New, In Progress, Urgent | **PROVEN** |
| **12** | **Doctor Claim / Accept** | `DoctorReferralQueueScreen.tsx`<br>`[ Accept Case ]` | `referralRepository.acceptReferralWithLock()` | `referralRepository.ts`<br>`referralStateMachine.ts` | `referrals.status = 'Accepted'`, `referral_status_history` | `{ entityType: 'referrals', operation: 'update' }` | `public.referrals` | `DoctorReferralDetailScreen.tsx` | **PROVEN** |
| **13** | **10-Second Case Handoff** | `DoctorConsultationWorkspaceScreen.tsx` | `getLatestVitals()`, `getSymptoms()` | `encounterRepository.ts`<br>`vitalsRepository.ts` | `vitals`, `symptoms`, `risk_assessments` | N/A | N/A | 10-Second Snapshot Card<br>Delta BP Comparison | **PROVEN** |
| **14** | **Prescription Authoring** | `DoctorConsultationWorkspaceScreen.tsx`<br>`MedicationEntry.tsx` | `prescriptionRepository.create()` | `prescriptionRepository.ts` | `prescriptions` (`id`, `encounter_id`, `doctor_id`, `items`, `notes`) | `{ entityType: 'prescriptions', operation: 'insert' }` | `public.prescriptions` | `DoctorConsultationWorkspaceScreen.tsx` | **PROVEN** |
| **15** | **Consultation Completion** | `DoctorConsultationWorkspaceScreen.tsx`<br>`[ Complete Consultation ]` | `handleCompleteConsultation()` | Sequential repo calls: `encounterRepo`, `prescriptionRepo`, `followupRepo`, `referralRepo` | `encounters`, `prescriptions`, `followups`, `referrals` | 4 separate sync mutations | `public.encounters`, `prescriptions`, `followups`, `referrals` | Calm Confirmation Card | **PARTIALLY PROVEN** *(Non-atomic across 4 separate repo calls)* |
| **16** | **Diagnostic Order Closed-Loop** | `DiagnosticOrderingScreen.tsx`<br>`DiagnosticWorklistScreen.tsx` | `diagnosticRepository.createOrder()`<br>`updateResult()` | `diagnosticRepository.ts` | `diagnostic_orders` (6-stage lifecycle) | `{ entityType: 'diagnostic_orders' }` *(Local SQLite only)* | Missing on remote Supabase | `DiagnosticWorklistScreen.tsx` | **PARTIALLY PROVEN** *(Cloud table missing)* |
| **17** | **Care Gap Auto-Closure** | `CareGapsWorklistScreen.tsx` | `careGapRepository.resolveCareGapWithEncounterEvidence()` | `careGapRepository.ts` | `care_gaps` (`resolved_at`, `resolved_by_id`) | `{ entityType: 'care_gaps', operation: 'update' }` | `public.care_gaps` | `CareGapsWorklistScreen.tsx` (Resolved badge) | **PROVEN** |
| **18** | **Longitudinal Timeline Coherence** | `CareJourneyScreen.tsx`<br>`TimelineEventCard.tsx` | `encounterRepository.getCareJourneyTimeline()` | `encounterRepository.ts` | Queries 10 relational tables in SQLite | N/A (Aggregated Read Path) | N/A | `CareJourneyScreen.tsx`<br>Reverse-chronological cards | **PROVEN** |

---

## 3. Real-World Audit Findings Across the Journey

1. **Encounter 2.0 Persistence (Steps 4-7)**:
   - **Ground Truth**: `encounterRepository.createEncounter` is 100% atomic in SQLite.
   - **Contract Proof**: Enqueues Encounter, Vitals, Symptoms, and Risk Assessment in the same SQLite transaction with full attribution.

2. **Doctor Consultation Completion Atomicity (Step 15)**:
   - **Deficiency Identified**: `DoctorConsultationWorkspaceScreen.tsx` executes 4 separate repository calls (`encounterRepository.createEncounter`, `prescriptionRepository.create`, `followupRepository.create`, `referralRepository.updateStatus`) across separate transactions.
   - **Impact**: If process dies after encounter creation, prescription and referral progression are dropped.
   - **Remediation**: Needs a single unified atomic transaction `consultationRepository.completeConsultationAtomically()`.

3. **Diagnostic Coordination & Medicine Cloud Persistence (Step 16)**:
   - **Ground Truth**: Fully functional in local SQLite, but Supabase schema currently lacks `public.diagnostic_orders`, `public.facility_medicines`, and `public.patient_consents`.
   - **Impact**: Sync Engine safely quarantines these tables locally without crashing, but cross-device cloud sync for diagnostics is local-first pending remote table deployment.
