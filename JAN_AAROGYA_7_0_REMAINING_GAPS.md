# JAN-AAROGYA 7.0: REMAINING PRODUCTION GAPS & EXTERNAL DEPENDENCIES
## Honest Engineering Assessment of System Limitations, Hardware Boundaries & Pre-Pilot Milestones

**Audit Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Reliability Engineer (Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Rural Healthcare Delivery Guidelines  

---

## 1. Concrete System Gaps & Required Code Hardening

| # | Component / Layer | Identified Gap | Real World Impact | Recommended Technical Remediation | Priority |
| :-: | :--- | :--- | :--- | :--- | :---: |
| **1** | **Doctor Consultation Workspace** | `handleCompleteConsultation` in `DoctorConsultationWorkspaceScreen.tsx` calls 4 separate repository methods (`encounterRepo`, `prescriptionRepo`, `followupRepo`, `referralRepo`) across separate transactions. | If the mobile device loses battery or the app crashes during prescription save, the encounter is created in SQLite but the prescription and referral completion are dropped. | Create a single unified atomic transaction helper: `consultationRepository.completeConsultationAtomically()` wrapping all 4 inserts and outbox enqueues in 1 `withTransaction` block. | **P0** |
| **2** | **Remote Cloud Supabase DDL** | The live Supabase schema currently lacks `public.facility_medicines`, `public.diagnostic_orders`, and `public.patient_consents` tables. | While these entities function 100% locally in SQLite, cross-device synchronization for diagnostic worklists and medicine inventory is currently local-first only. | Apply SQL migration in Supabase to create `facility_medicines`, `diagnostic_orders`, and `patient_consents` with matching RLS policies. | **P1** |
| **3** | **Live WebRTC Media Server** | Video teleconsultation falls back gracefully to assisted chat and offline clinical notes when network bandwidth drops below threshold. | Low-bandwidth 2G rural sub-centres experience video dropout and must rely on the assisted chat/notes channel. | Deploy self-hosted Janus WebRTC / Coturn TURN server in Maharashtra state data center for optimal rural NAT traversal. | **P2** |

---

## 2. External Infrastructure Dependencies (Honest Reality Classification)

The following items are **EXTERNALLY DEPENDENT** on government or third-party infrastructure and must NOT be falsely claimed as complete without live government infrastructure:

### 1. ABDM Production Gateway Credentials (`EXTERNALLY DEPENDENT`)
- **Current Reality**: Fully compliant **ABDM Sandbox Ready** adapter and HL7 FHIR R4 profile serializers (`fhirMappers.ts`, `abdmSandboxConnector.ts`) implemented and verified.
- **External Dependency**: National Health Authority (NHA) production gateway integration requires government-issued production digital signing certificates and whitelisted domain IPs.

### 2. State 108 Emergency Ambulance CAD Dispatch (`EXTERNALLY DEPENDENT`)
- **Current Reality**: Application captures emergency triage tier, attaches location coordinates, and alerts receiving hospital queue.
- **External Dependency**: Automated 108 ambulance dispatch requires partnership webhooks with state emergency management providers (e.g. GVK EMRI CAD).

### 3. Automated Laboratory Analyzer Hardware (`EXTERNALLY DEPENDENT / MANUAL ENTRY`)
- **Current Reality**: Diagnostic coordination tracks 6-stage lifecycle (`ORDERED` $\rightarrow$ `REVIEWED`) with **Manual Structured Result Entry** (quantitative values, units, reference ranges, doctor sign-off).
- **External Dependency**: Direct machine-to-cloud automated ingestion requires RS-232/HL7 analyzer hardware interface bridges at individual hospital laboratory devices.

### 4. State Drug Warehouse ERP (e-Aushadhi) Sync (`EXTERNALLY DEPENDENT`)
- **Current Reality**: Pharmacy inventory tracks facility availability with humanized freshness timestamps (`15m ago`, `Stale`) and therapeutic alternatives lookup.
- **External Dependency**: Real-time warehouse-to-pharmacy stock reconciliation requires scheduled batch ETL integrations with state e-Aushadhi inventory servers.

---

## 3. SIH 2024 Presentation Claim Boundaries

### What Can Truthfully & Safely Be Claimed:
1. *"Jan-Aarogya is a 100% offline-first clinical workstation where ASHA workers and doctors can record visits, vitals, triage, prescriptions, and referrals with zero internet connectivity."*
2. *"All clinical encounters, vitals, symptoms, and advisory CDS assessments persist in SQLite with single-transaction atomicity and attributable provenance."*
3. *"Referral queues enforce mathematical consistency between tab counts and visible lists using a single canonical dataset."*
4. *"Emergency triage rules deterministically elevate critical patients to Rank #1 on receiving hospital queues."*
5. *"The platform features FHIR R4 compatibility and an isolated ABDM Sandbox Ready consent architecture."*
6. *"Care gaps are evidence-driven and only close upon verified clinical encounter records."*

### What Must NEVER Be Claimed:
1. **NEVER CLAIM**: *"We have live production NHA ABDM integration."* (State: *"ABDM Sandbox Ready and FHIR R4 Compliant."*)
2. **NEVER CLAIM**: *"We connect directly to laboratory blood analyzer machines via IoT."* (State: *"Structured closed-loop manual result entry with doctor sign-off."*)
3. **NEVER CLAIM**: *"We track every single tablet in real time across the state."* (State: *"Freshness-aware facility availability with alternative facility recommendations."*)
