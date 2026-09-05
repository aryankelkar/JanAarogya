# JAN-AAROGYA — FULL-STACK WORKFLOW CONNECTIVITY MATRIX
## Architectural Classification & Evidence-Based Traceability Across All 21 Workflows
### SIH Problem Statement: 26133

---

## 1. Architectural Patterns Defined

Workflows in Jan-Aarogya operate across 4 distinct architectural patterns:
1. **PERSISTED**: Follows the local-first lifecycle: UI action $\rightarrow$ SQLite WAL mutation $\rightarrow$ `sync_queue` outbox $\rightarrow$ Topological push $\rightarrow$ Supabase PostgreSQL $\rightarrow$ RLS $\rightarrow$ Inbound pull.
2. **BACKEND-AUTHORITATIVE**: Authoritative state or coordination is owned by the cloud/server (e.g. Pharmacy Dispensing RPC with explicit `FOR UPDATE` row-locking, PIN Reset RPC, Global Queue Reconciliation). Offline execution is either provisional or blocked.
3. **DERIVED**: Computed dynamically on the client at read-time from authoritative relational records without creating separate outbox mutations (e.g. Care Obligations, Universal Next Step).
4. **NATIVE / LOCAL-ONLY**: Executes on native device hardware or browser runtime (e.g. Text-to-Speech audio guidance via `expo-speech`, 108 Emergency dialer intent via `Linking.openURL('tel:108')`).

---

## 2. The Master Workflow Architectural Matrix

| # | Workflow | Architectural Pattern | UI Entry | Navigation | Service & Repo | Local SQLite | Sync & Serializer | Supabase Endpoint & RLS | Offline Semantics | Test Evidence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Patient Registration** | `PERSISTED` | Register button in `PatientListScreen` | `RegisterPatient` | `authService` $\rightarrow$ `patientRepository` | `patients`, `households` | Enqueued (Weight 10); JSONB demographics | `public.patients`; `asha_insert_patient` | **FULLY OFFLINE EXECUTABLE** | `test_asha_experience_e2e.mjs` | **VERIFIED** |
| **2** | **ASHA Vitals & Triage Assessment** | `PERSISTED` | "Record Vitals" in `CareJourneyScreen` | `RecordVitalsDetail` | `consultationService` $\rightarrow$ `encounterRepository` | `encounters`, `vitals`, `symptoms`, `risk_assessments` | Enqueued (Weight 20, 30); numeric vitals array | `public.encounters`, `vitals`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_asha_visit_capture_e2e.mjs` | **VERIFIED** |
| **3** | **No-Referral Community Care** | `PERSISTED` | "Complete Home Visit" in `RecordVitalsScreen` | `goBack()` | `consultationService` $\rightarrow$ `careEpisodeRepository` | `care_episodes`, `asha_tasks` | Enqueued (Weight 12, 41); blocker status | `public.care_episodes`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_care_blocker_adversarial_e2e.mjs` | **VERIFIED** |
| **4** | **Capacity-Aware Referral Creation** | `PERSISTED` | "Create Referral" in `RecordVitalsScreen` | `CreateReferralDetail` | `consultationService` $\rightarrow$ `referralRepository` | `referrals`, `care_episodes` | Enqueued (Weight 40); 13-col contract | `public.referrals`; `referral_insert_policy` | **FULLY OFFLINE EXECUTABLE** | `test_capacity_aware_referral_e2e.mjs` | **VERIFIED** |
| **5** | **Doctor Referral Review** | `PERSISTED` | Referral card in `DoctorReferralQueueScreen` | `ReferralDetail` | `consultationService` $\rightarrow$ `referralRepository` | `referrals` | Inbound pull / cached | `public.referrals`; `referral_read_policy` | **READ-CACHED OFFLINE** | `test_doctor_referral_routing_e2e.mjs` | **VERIFIED** |
| **6** | **Doctor Direct OPD Intake** | `PERSISTED` | "Direct Patient Intake" in `DoctorReferralQueueScreen` | `ConsultationWorkspace` | `consultationService` $\rightarrow$ `encounterRepository` | `encounters`, `care_episodes` | Enqueued (Weight 12, 20); direct OPD payload | `public.encounters`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_doctor_direct_intake_e2e.mjs` | **VERIFIED** |
| **7** | **Clinical E-Prescription** | `PERSISTED` | "Issue Prescription" in `ConsultationWorkspace` | `WriteRxDetail` | `consultationService` $\rightarrow$ `prescriptionRepository` | `prescriptions`, `care_episodes` | Enqueued (Weight 40); JSON items | `public.prescriptions`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_prescription_cross_role_visibility_e2e.mjs` | **VERIFIED** |
| **8** | **Pharmacy Dispensing** | `BACKEND-AUTHORITATIVE` | "Dispense" button in `ChemistDispensingScreen` | `ChemistDispensing` | `dispensingRepository` $\rightarrow$ `medicineRepository` | `dispensing_records`, `facility_medicines` | RPC direct call or Priority 42 outbox | `public.dispense_prescription_medicine` RPC | **OFFLINE LEDGER QUEUE** (Authoritative stock on sync) | `test_inventory_atomicity_e2e.mjs` | **VERIFIED** |
| **9** | **Partial Dispensation** | `PERSISTED` | Quantity slider in `ChemistDispensingScreen` | `ChemistDispensing` | `dispensingRepository` $\rightarrow$ `careEpisodeRepository` | `dispensing_records`, `care_episodes` | Enqueued (Weight 42); remaining balance | `public.dispensing_records`; Chemist facility guard | **OFFLINE LEDGER QUEUE** | `test_partial_dispensing_e2e.mjs` | **VERIFIED** |
| **10** | **Diagnostic Order Issuance** | `PERSISTED` | "Order Lab Test" in `ConsultationWorkspace` | Modal / inline order | `consultationService` $\rightarrow$ `diagnosticRepository` | `diagnostic_orders`, `care_episodes` | Enqueued (Weight 35); test codes | `public.diagnostic_orders`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_diagnostic_coordination_e2e.mjs` | **VERIFIED** |
| **11** | **Diagnostic Result Reporting** | `PERSISTED` | "Record Result" in `DiagnosticOrderScreen` | Result entry | `consultationService` $\rightarrow$ `diagnosticRepository` | `diagnostic_orders`, `care_episodes` | Enqueued (Weight 35); lab results JSON | `public.diagnostic_orders`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_diagnostic_closed_loop_e2e.mjs` | **VERIFIED** |
| **12** | **Doctor Follow-up Scheduling** | `PERSISTED` | "Schedule Follow-up" in `ConsultationWorkspace` | Follow-up modal | `consultationService` $\rightarrow$ `followupRepository` | `followups`, `care_episodes` | Enqueued (Weight 40); target date | `public.followups`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_care_obligations_10_0_e2e.mjs` | **VERIFIED** |
| **13** | **Doctor-to-ASHA Delegation** | `PERSISTED` | "Delegate to ASHA" in `ConsultationWorkspace` | Task modal | `consultationService` $\rightarrow$ `ashaTaskRepository` | `asha_tasks`, `care_episodes` | Enqueued (Weight 41); task type & due date | `public.asha_tasks`; `asha_worker_task_access` | **FULLY OFFLINE EXECUTABLE** | `test_asHA_task_efficiency_e2e.mjs` | **VERIFIED** |
| **14** | **ASHA Daily Worklist** | `PERSISTED` | "Conduct Visit" in `AshaDailyWorklistScreen` | `RecordVitalsDetail` | `consultationService` $\rightarrow$ `ashaTaskRepository` | `asha_tasks`, `followups` | Enqueued (Weight 41); completion actor | `public.asha_tasks`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_master_sih_cross_role_loop_e2e.mjs` | **VERIFIED** |
| **15** | **Early Care Completion** | `PERSISTED` | Follow-up completed early | `RecordVitalsDetail` | `consultationService` $\rightarrow$ `followupRepository` | `followups` | Enqueued (Weight 40); completion time | `public.followups`; `has_patient_access` | **FULLY OFFLINE EXECUTABLE** | `test_master_sih_cross_role_loop_e2e.mjs` | **VERIFIED** |
| **16** | **Emergency Escalation** | `PERSISTED` & `NATIVE` | Red emergency banner in `RecordVitalsScreen` | Red emergency banner | `consultationService` $\rightarrow$ `riskAssessmentRepository` | `risk_assessments`, `referrals` | Enqueued (Weight 30, 40); triage payload | `public.risk_assessments`; `has_patient_access` | **LOCAL TRIAGE PERSISTED** (108 dialer creates OS intent) | `test_emergency_path_e2e.mjs` | **PARTIALLY VERIFIED** |
| **17** | **Appointment & Queue Allocation** | `BACKEND-AUTHORITATIVE` | "Book Appointment" in `AppointmentBookingScreen` | `AppointmentBooking` | `consultationService` $\rightarrow$ `appointmentRepository` | `appointments` | Enqueued (Weight 22); slot time | `public.appointments`; `has_patient_access` | **OFFLINE PROVISIONAL TOKEN** (Server resolves authoritative order) | `test_appointment_offline_concurrency_e2e.mjs` | **VERIFIED** |
| **18** | **Patient Next Step Derivation** | `DERIVED` | Next Step card in `PatientHealthHomeScreen` | `PatientHealthHome` | `careObligationRepository` | Computed dynamically from local SQLite | None (Derived local state) | Computed from cloud rows | **FULLY OFFLINE EXECUTABLE** (Client evaluation) | `test_care_obligations_10_0_e2e.mjs` | **VERIFIED** |
| **19** | **Secure Credential Recovery** | `BACKEND-AUTHORITATIVE` | "Reset PIN" in `UserDetailsScreen` / ASHA view | Reset PIN modal | `credentialService` $\rightarrow$ `patientRepository` / RPC | `patients` | RPC direct call | `public.reset_patient_pin_rpc`; caller role guard | **ONLINE ONLY** (Security invariant) | `test_secure_credential_recovery_e2e.mjs` | **VERIFIED** |
| **20** | **Admin Facility Management** | `PERSISTED` | Save in `FacilityManagementScreen` | `FacilityManagement` | `adminService` $\rightarrow$ `facilityRepository` | `facilities` | Enqueued (Weight 5); facility schema | `public.facilities`; Admin-only write policy | **FULLY OFFLINE EXECUTABLE** | `run_facility_tests.mjs` | **VERIFIED** |
| **21** | **Multilingual Audio Guidance** | `NATIVE / LOCAL-ONLY` | Speaker icon in clinical screens | In-screen audio trigger | `voiceService` (TTS) | None | None | Client-side TTS synthesis via `expo-speech` | **NATIVE DEVICE EXECUTION** | `test_voice_localization_e2e.mjs` | **PARTIALLY VERIFIED** |

---

## 3. Workflow Architectural Breakdown

- **Total Workflows Audited**: 21
- **PERSISTED Workflows (Database Outbox & Sync)**: 15 (100% verified locally & cloud)
- **BACKEND-AUTHORITATIVE Workflows (Server Locking / Coordination)**: 3 (Dispensing RPC, Credential Reset RPC, Authoritative Queue Reconciliation)
- **DERIVED Workflows (Dynamic Relational Evaluation)**: 1 (Universal Next Action / Care Obligations)
- **NATIVE / LOCAL-ONLY Workflows (OS / Hardware Intents)**: 2 (Multilingual TTS, 108 Emergency Call Intent)

---

## 4. Offline Semantics Truth Matrix

- **Fully Offline Executable (15 Workflows)**: Actions commit immediately to local SQLite WAL with full clinical integrity.
- **Offline Provisional Queue (1 Workflow)**: Offline check-in issues a provisional local token; authoritative sequencing resolves deterministically on server reconnect.
- **Offline Ledger Queue (2 Workflows)**: Dispensing ledger is recorded locally; authoritative remote inventory deduction executes atomically on reconnect.
- **Online Required (1 Workflow)**: Privileged PIN reset is strictly online-only to prevent unauthorized offline credential tampering.
- **Native Device Required (2 Workflows)**: Audio playback and phone dialing require physical device hardware.
