# JAN-AAROGYA 8.0: PRODUCTION GAP & EXTERNAL DEPENDENCY REPORT
## Honest Engineering Boundaries, External Infrastructure Dependencies & SIH Claim Discipline

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Reliability Engineer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Rural Healthcare Delivery Guidelines  

---

## 1. Evidence Quality Tiering & Harness Classification

Every capability in Jan-Aarogya is strictly categorized into one of 7 quality tiers:

| Tier Code | Quality Tier | Definition | Examples in Repository |
| :---: | :--- | :--- | :--- |
| **T-1** | **REAL E2E** | Live cloud PostgreSQL database (Supabase), real networking, real cryptography, live round-trips. | `test_comprehensive_sync_flow.mjs`<br>`test_multi_user_sync_isolation.mjs` |
| **T-2** | **INTEGRATION** | Multiple real SQLite repositories, single-transaction boundaries (`withTransaction`), state machines. | `test_doctor_consultation_atomicity_e2e.mjs`<br>`test_navigation_integrity_7_5_e2e.mjs` |
| **T-3** | **UNIT** | Pure deterministic logic, Zod validation schemas, mathematical boundary tests. | `test_clinical_safety_e2e.mjs`<br>`test_referral_metrics_consistency_e2e.mjs` |
| **T-4** | **STATIC** | TypeScript static type verification (`tsc --noEmit`) with 0 compilation errors. | `npm run ts:check` |
| **T-5** | **SIMULATION** | Multi-device concurrent conflict resolution simulated in an in-memory relay harness. | `test_true_two_device_clinical_convergence_e2e.mjs` |
| **T-6** | **TEST-HARNESS** | Script testing isolated mocks without exercising React Native UI layers. | `test_offline_state_ux_e2e.mjs` |
| **T-7** | **EXTERNAL INFRASTRUCTURE** | Government, hospital hardware, or national gateway connections requiring live official credentials. | NHA Production ABDM, State 108 CAD |

---

## 2. Unresolved External Infrastructure Dependencies

The following 4 capabilities are **EXTERNALLY DEPENDENT** on external government/telecom/hospital infrastructure:

### 1. ABDM National Production Gateway Credentials (`T-7 / EXTERNAL DEPENDENCY`)
- **Verified Reality**: Full HL7 FHIR R4 profile mappers (`Patient`, `Observation`, `MedicationRequest`, `ServiceRequest`, `DiagnosticReport`) and ABDM Sandbox Connector implemented and verified.
- **External Blocker**: National Health Authority (NHA) production gateway integration requires government-issued production digital signing certificates and whitelisted domain IPs.

### 2. State 108 Emergency Ambulance CAD Dispatch (`T-7 / EXTERNAL DEPENDENCY`)
- **Verified Reality**: Emergency triage attaches GPS location coordinates and elevates acute cases to Rank #1 on receiving hospital queues.
- **External Blocker**: Direct ambulance dispatch webhooks require formal partnership with state emergency management providers (e.g. GVK EMRI CAD).

### 3. Automated Laboratory Analyzer Serial Interface (`T-7 / EXTERNAL DEPENDENCY`)
- **Verified Reality**: Closed-loop 6-stage diagnostic coordination with **Structured Manual Result Entry** and physician sign-off.
- **External Blocker**: Machine-to-cloud automated ingestion requires RS-232 / HL7 analyzer serial cable bridges at individual hospital laboratory devices.

### 4. State Drug Warehouse (e-Aushadhi) Sync (`T-7 / EXTERNAL DEPENDENCY`)
- **Verified Reality**: Freshness-aware pharmacy inventory tracking with 5 availability states, freshness badges (`15m ago`, `Stale`), and therapeutic alternatives lookup.
- **External Blocker**: Real-time warehouse-to-pharmacy stock reconciliation requires scheduled batch ETL integrations with state e-Aushadhi inventory servers.

---

## 3. SIH 2024 Presentation Claim Boundaries

### What is SAFE and PROVEN to Claim:
1. *"Jan-Aarogya is a 100% offline-first clinical workstation where ASHA workers and doctors record visits, vitals, triage, prescriptions, and referrals with zero internet connectivity."*
2. *"Doctor consultation completion is strictly atomic: encounter, prescription, follow-up, referral progression, and sync outbox commit within a single database transaction."*
3. *"Referral queues enforce mathematical consistency between tab counts and visible lists using a single canonical dataset."*
4. *"Emergency triage rules deterministically elevate critical patients to Rank #1 on receiving hospital queues."*
5. *"The platform features FHIR R4 compatibility and an isolated ABDM Sandbox Ready consent architecture."*
6. *"Care gaps are evidence-driven and only close upon verified clinical encounter records."*

### What Must NEVER Be Claimed:
1. **NEVER CLAIM**: *"We have certified live production NHA ABDM integration."* (State: *"ABDM Sandbox Ready and FHIR R4 Compliant."*)
2. **NEVER CLAIM**: *"We track pharmacy stock in real time via satellite / IoT sensors."* (State: *"Freshness-aware facility availability with alternative facility recommendations."*)
3. **NEVER CLAIM**: *"We connect directly to laboratory blood analyzer machines via IoT."* (State: *"Structured closed-loop manual result entry with doctor sign-off."*)
