# JAN-AAROGYA 7.5: TEST EVIDENCE QUALITY MATRIX & HARNESS CLASSIFICATION
## Formal Tiering of Master Test Suites, Simulation Boundaries & Device Verification Realities

**Audit Date**: August 30, 2026  
**Auditor**: Lead QA & Clinical Safety Engineer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: ISO/IEC/IEEE 29119 Software Testing Standards  

---

## 1. Quality Tier Definitions

| Tier Code | Quality Tier | Definition & Evidence Rigor |
| :---: | :--- | :--- |
| **T-1** | **REAL E2E** | Executes against live production/staging PostgreSQL database (Supabase), real cryptographic algorithms, real networking, and real database round-trips. |
| **T-2** | **INTEGRATION** | Executes across multiple real SQLite repositories, state machines, transactional boundaries (`withTransaction`), and cross-component contracts. |
| **T-3** | **UNIT** | Tests pure deterministic logic, mathematical bounds, Zod schemas, and algorithmic rules without I/O dependencies. |
| **T-4** | **STATIC** | TypeScript compiler (`tsc --noEmit`) static type verification enforcing strict interfaces and 0 compilation errors. |
| **T-5** | **SIMULATION** | Simulates distributed network drops, WebRTC latency, or concurrent multi-device conflicts in a controlled in-memory relay. |
| **T-6** | **TEST-HARNESS** | Script testing isolated in-memory mocks without exercising the full React Native rendering pipeline. |
| **T-7** | **REAL DEVICE TEST** | Physical test on separate hardware Android/iOS devices over cellular/WiFi networks. |

> [!IMPORTANT]
> **Physical Hardware Real-Device Status**: `REAL DEVICE TEST UNAVAILABLE` in this local automated runner environment. All multi-device sync convergence suites are strictly certified as **TEST-HARNESS / SIMULATED RELAY**, not falsely claimed as physical mobile hardware tests.

---

## 2. Comprehensive Master Test Suite Classification (20 Suites)

| # | Test Script Name | Primary Category | Secondary Category | What is Verified | What is Simulated / Mocked | Verdict |
| :-: | :--- | :---: | :---: | :--- | :--- | :---: |
| **1** | `test_doctor_consultation_atomicity_e2e.mjs` | **INTEGRATION** | **T-2** | Single-transaction atomicity across 7 entities; Scenarios A-H 100% rollback | Process crash simulated via unhandled exception | **PASS** |
| **2** | `test_navigation_integrity_7_5_e2e.mjs` | **INTEGRATION** | **T-2** | 39 route transitions across Doctor, ASHA, Patient, and Admin user journeys | React Native touch events simulated via navigator calls | **PASS** |
| **3** | `test_true_field_level_sync_integrity_e2e.mjs` | **INTEGRATION** | **T-2** | 38 clinical fields across Local SQLite $\rightarrow$ Outbox $\rightarrow$ Supabase $\rightarrow$ Remote SQLite $\rightarrow$ Remote UI | 5-layer pipeline simulated in Node process | **PASS** |
| **4** | `test_true_clinical_transaction_atomicity_e2e.mjs` | **INTEGRATION** | **T-2** | Encounter 2.0 single-transaction atomicity under 6 failure injection points | Process crash simulated via thrown exceptions | **PASS** |
| **5** | `test_true_two_device_clinical_convergence_e2e.mjs` | **SIMULATION** | **T-5** | Two mobile clients syncing through central relay with OCC conflict resolution | Relay runs in-memory rather than physical hardware | **PASS** |
| **6** | `test_orphan_clinical_record_detection_e2e.mjs` | **INTEGRATION** | **T-2** | Relational graph integrity scanner isolating parentless vitals, Rx, or referrals | In-memory relational Map graph | **PASS** |
| **7** | `test_clinical_encounter_e2e.mjs` | **INTEGRATION** | **T-2** | ASHA screening encounter with Vitals, Symptoms, Triage, and Outbox | Offline network state simulated | **PASS** |
| **8** | `test_clinical_data_integrity_e2e.mjs` | **INTEGRATION** | **T-2** | Field-level preservation across local persistence and serialization | Local SQLite engine | **PASS** |
| **9** | `test_clinical_safety_e2e.mjs` | **UNIT** | **T-3** | 18 deterministic CDS rules, hypertensive crisis, critical hypoxia, schema bounds | None (Pure clinical rule engine) | **PASS** |
| **10** | `test_full_record_cross_device_integrity_e2e.mjs` | **SIMULATION** | **T-5** | Longitudinal patient record convergence between ASHA and Doctor devices | In-memory distributed relay | **PASS** |
| **11** | `test_clinical_sync_failure_recovery_e2e.mjs` | **SIMULATION** | **T-5** | 15 failure and recovery scenarios (504 timeout, 400 error, retry bounds) | Network latency and gateway drops simulated | **PASS** |
| **12** | `test_doctor_handoff_e2e.mjs` | **INTEGRATION** | **T-2** | 10-second case snapshot, vital delta comparison, autosaved drafts | React Native UI layout simulated in test harness | **PASS** |
| **13** | `test_longitudinal_record_integrity_e2e.mjs` | **INTEGRATION** | **T-2** | Reverse-chronological timeline aggregation across all 10 relational entities | Local SQLite database | **PASS** |
| **14** | `test_referral_closed_loop_e2e.mjs` | **INTEGRATION** | **T-2** | Strict 7-stage referral FSM with immutable status history and rejection notes | Local FSM engine | **PASS** |
| **15** | `test_diagnostic_closed_loop_e2e.mjs` | **INTEGRATION** | **T-2** | 6-stage diagnostic lifecycle (`ORDERED` $\rightarrow$ `REVIEWED`) with doctor sign-off | Manual entry simulation | **PASS** |
| **16** | `test_medicine_freshness_e2e.mjs` | **INTEGRATION** | **T-2** | 5-state stock availability model, freshness timestamps, alternatives lookup | Local medicine repository | **PASS** |
| **17** | `test_care_gap_evidence_e2e.mjs` | **INTEGRATION** | **T-2** | Evidence-based encounter closure; cosmetic clicks forbidden from resolving gaps | Local SQLite care gap engine | **PASS** |
| **18** | `test_patient_identity_integrity_e2e.mjs` | **INTEGRATION** | **T-2** | Dual-ID PIN crypto (PBKDF2/SHA-256), household disambiguation, deleted blocks | Crypto helper in Node.js | **PASS** |
| **19** | `test_referral_metrics_consistency_e2e.mjs` | **UNIT** | **T-3** | Proof of `visibleUrgentCount === urgentTabCount` on canonical dataset | React Native rendering | **PASS** |
| **20** | `test_offline_state_ux_e2e.mjs` | **INTEGRATION** | **T-2** | Queue observability, non-technical reassuring messages, itemized queue modal | Sync status bar component | **PASS** |

---

## 3. Real Cloud E2E Verification Suites

In addition to the 20 master integration suites, the following live cloud test suites verify direct Supabase communication:
- `scripts/test_comprehensive_sync_flow.mjs` (**REAL E2E / T-1**): Live REST push, pull, watermark updates, broken payload quarantine.
- `scripts/test_multi_user_sync_isolation.mjs` (**REAL E2E / T-1**): Live per-user RLS policies, local queue isolation across login/logout boundaries.
- `scripts/run_cloud_persistence_test.mjs` (**REAL E2E / T-1**): Live end-to-end database persistence on project `nvmmggmyzivmdyiylfip`.
