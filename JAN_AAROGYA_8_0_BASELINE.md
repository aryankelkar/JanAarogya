# JAN-AAROGYA 8.0: FORENSIC CODEBASE BASELINE & AUDIT
## Starting Health, Operational Architecture, Pipeline Contracts & Verified Invariants

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Engineer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, SIH 2024 Rural Healthcare Problem Statement  

---

## 1. System Health Baseline Verification

| Diagnostic Check | Target Component | Observed Status | Verification Method |
| :--- | :--- | :---: | :--- |
| **TypeScript Compilation** | Whole Codebase (`src/`) | **0 Errors (100% Pass)** | `npm run ts:check` (`tsc --noEmit`) |
| **Automated E2E Master Suites** | 20 Test Suites (`scripts/run_6_7_tests.mjs`) | **20 / 20 Passing (100%)** | `node scripts/run_6_7_tests.mjs` |
| **Doctor Consultation Atomicity** | `consultationService.completeConsultation()` | **Single-Tx Atomic** | `scripts/test_doctor_consultation_atomicity_e2e.mjs` (73 assertions) |
| **Navigation Route Taxonomy** | Root, Doctor, ASHA, Patient, Admin | **Zero Route Errors** | `scripts/test_navigation_integrity_7_5_e2e.mjs` (39 transitions) |
| **Cloud PostgreSQL Sync** | Supabase Project `nvmmggmyzivmdyiylfip` | **8 Tables Live Synced** | Probed live Supabase REST endpoints |
| **Local SQLite DDL & Indexing** | 14 Core Tables & 9 Indexes | **Operational** | `src/storage/schema.ts` |
| **Deterministic Advisory Triage** | 18 Deterministic Clinical Rules | **Operational** | `src/features/triage/services/riskCalculator.ts` |
| **Referral State Machine** | 7-Stage FSM with OCC & Audit History | **Operational** | `src/features/referral/services/referralStateMachine.ts` |

---

## 2. Canonical Patient Journey & Architecture Boundaries

The Jan-Aarogya 8.0 architecture enforces the authoritative 5-layer offline-first data pipeline:
$$\text{Local SQLite} \longrightarrow \text{FIFO Sync Outbox} \longrightarrow \text{Cloud Supabase REST} \longrightarrow \text{Remote SQLite} \longrightarrow \text{Remote UI}$$

### Authorized Entity Flow:
1. **Patient Registration**: `patientRepository.register()` $\rightarrow$ SQLite `patients` $\rightarrow$ Outbox (Priority 10) $\rightarrow$ Cloud `public.patients`.
2. **Community Screening Visit**: `RecordVitalsScreen.tsx` $\rightarrow$ `encounterRepository.createEncounter()` in ONE transaction: `encounters`, `vitals`, `symptoms`, `risk_assessments` $\rightarrow$ Outbox (Priorities 20 & 30) $\rightarrow$ Cloud.
3. **Escalation & Referral**: `referralRepository.create()` $\rightarrow$ SQLite `referrals` (Status: `Created` / `Routed`) $\rightarrow$ Outbox (Priority 40) $\rightarrow$ Receiving Doctor Hospital Queue.
4. **Facility Doctor Handoff & Consultation**: `DoctorConsultationWorkspaceScreen.tsx` $\rightarrow$ `consultationService.completeConsultation()` in ONE transaction: `encounters`, `prescriptions`, `followups`, `referrals` (Status: `Completed` / `Follow-up`), `care_gaps`, `audit_events` $\rightarrow$ Outbox (Priority 40) $\rightarrow$ Cloud.
5. **ASHA Sync Back & Care Journey**: Watermark pull into ASHA SQLite $\rightarrow$ `CareJourneyScreen.tsx` (10-Entity Reverse Chronological Timeline) $\rightarrow$ Evidence-based Care Gap Auto-Closure.

---

## 3. Plan for 8.0 Audit Deliverables

1. Author the 7 required master 8.0 audit documents:
   - `JAN_AAROGYA_8_0_PATIENT_JOURNEY_AUDIT.md` (Phase 1 Canonical State & Transition Map)
   - `JAN_AAROGYA_8_0_CLINICAL_WORKFLOW_AUDIT.md` (Phase 2 & 3 Visit & Identity Safety)
   - `JAN_AAROGYA_8_0_CROSS_ROLE_HANDOFF_AUDIT.md` (Phase 4 & 5 Doctor Handoff & Workspace)
   - `JAN_AAROGYA_8_0_SYNC_EVIDENCE_REPORT.md` (Phase 6 through 12 Closed Loops & Parity)
   - `JAN_AAROGYA_8_0_NAVIGATION_UX_AUDIT.md` (Phase 14 through 16 Route Flows & Multilingual)
   - `JAN_AAROGYA_8_0_PRODUCTION_GAP_REPORT.md` (Phase 17 External Dependencies & Claim Boundaries)
   - `JAN_AAROGYA_8_0_IMPLEMENTATION_REPORT.md` (Phase 18 Final Master Hardening Report)
2. Update `REQUIREMENTS_TRACEABILITY.md` to establish 8.0 traceability.
