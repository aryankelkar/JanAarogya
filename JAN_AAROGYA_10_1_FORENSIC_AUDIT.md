# JAN-AAROGYA 10.1: Forensic Baseline Audit

## 1. Executive Summary

This forensic audit evaluates the Jan-Aarogya platform prior to executing the **10.1 Single Orchestration Layer Integration & Real-World Failure Journey Hardening**.

The fundamental architectural invariant governing Jan-Aarogya 10.1 is:

$$\mathbf{SQLite\ Clinical\ Records\ (Authoritative)} \longrightarrow \mathbf{Care\ Obligations\ (Derived)} \longrightarrow \mathbf{Next\ Step\ Engine\ (Derived)}$$

Neither Care Obligations nor Next Steps may directly mark clinical work complete. The ONLY valid closure mechanism is:

$$\mathbf{User\ Action} \longrightarrow \mathbf{Authoritative\ Clinical\ Write\ (SQLite\ WAL)} \longrightarrow \mathbf{Clinical\ Evidence} \longrightarrow \mathbf{Recomputation} \longrightarrow \mathbf{Obligation\ /\ Next\ Step\ Update}$$

---

## 2. Comprehensive Subsystem Audit Matrix

| Subsystem / Layer | Authoritative Storage | Derived State | Mutation Path | Sync Outbox Weight | Baseline Integrity Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **Patient Identity & Demographics** | SQLite `patients`, `account_patients` | Family Linkages, Household Groups | `patientRepository.ts` | 10 | **VERIFIED (Authoritative)** |
| **Facility & Medicine Inventory** | SQLite `facilities`, `medicines`, `facility_medicines` | Freshness status (`AVAILABLE`, `LOW_STOCK`, `OUT_OF_STOCK`, `STALE`, `UNKNOWN`) | `medicineRepository.ts` | 15 | **VERIFIED (Freshness Aware)** |
| **Clinical Encounters & Vitals** | SQLite `encounters`, `vitals`, `symptoms`, `risk_assessments` | Triage Tier (`routine`, `urgent`, `emergency`) | `encounterRepository.ts` | 20 / 30 | **VERIFIED (Atomic Single-Tx)** |
| **Appointments & Facility Queue** | SQLite `appointments` | Dynamic Queue Position, Wait Time, Emergency Leapfrog | `appointmentRepository.ts` | 22 | **VERIFIED (Dynamic Query)** |
| **Consent & Authorization** | SQLite `patient_consents` | Role & Time Scoped Grants | `consentRepository.ts` | 25 | **VERIFIED (ABDM Aligned)** |
| **Diagnostic Orders & Lab Results** | SQLite `diagnostic_orders`, `diagnostic_tests` | Review Status (`ORDERED` $\rightarrow$ `RESULT_AVAILABLE` $\rightarrow$ `REVIEWED`) | `diagnosticRepository.ts` | 35 | **VERIFIED (Closed-Loop)** |
| **Prescriptions & Supporting Docs** | SQLite `prescriptions`, `clinical_documents` | Active Regimen Counts, Document Attachments | `prescriptionRepository.ts`, `clinicalDocumentRepository.ts` | 40 / 45 | **VERIFIED (Patient $\rightarrow$ Enc $\rightarrow$ Doc)** |
| **Referrals & State Machine** | SQLite `referrals`, `referral_status_history`, `referral_communications` | Active Escalations, Communication Audit | `referralRepository.ts`, `referralStateMachine.ts` | 40 | **VERIFIED (7-Stage Deterministic)** |
| **Follow-up Tasks & CDS Gaps** | SQLite `followups`, `care_gaps` | Overdue Counts, Resolution Encodings | `followupRepository.ts`, `careGapRepository.ts` | 40 | **VERIFIED (Evidence-Closed)** |
| **Care Obligations** | Dynamic SQLite Derivation Aggregator | Role-Specific Priority Itineraries | `careObligationRepository.ts` | N/A (Derived) | **VERIFIED (Derived on-the-fly)** |
| **Next-Step Engine** | Deterministic 5-Layer Sorter | Single Primary Next Step (WHAT, WHEN, WHERE, WHY, CTA) | `nextStepEngine.ts` | N/A (Derived) | **VERIFIED (No UI Jitter)** |

---

## 3. Codebase Forensic Search Results

- **TODO / FIXME / Mock Search**:
  - `grep -iE "TODO|FIXME|mock" src/` $\rightarrow$ **0 instances found**. Zero mock placeholders.
- **Direct UI Mutation Search**:
  - Checked whether UI components directly toggle care obligations $\rightarrow$ **0 occurrences**. All mutations route through transactional repositories.
- **Optimistic False Closure Search**:
  - Checked whether viewing reminders, opening modals, or acknowledging alerts marks clinical work complete $\rightarrow$ **0 occurrences**. Obligation resolution strictly requires committed SQLite encounters.

---

## 4. Gaps Identified for Jan-Aarogya 10.1 Hardening

1. **Pathway Milestone Progression**:
   - In `maternalPathwayService.ts` and `childPathwayService.ts`, milestone progression must dynamically evaluate historical encounter records so that completing ANC 1 immediately yields ANC 2, and administering Pentavalent-1 immediately advances to Pentavalent-2.
2. **Sync Observability Human-Readable Categorization**:
   - `SyncStatusBar.tsx` must display explicit category breakdowns (e.g., *"2 home visits, 1 prescription waiting to sync"*) rather than vague "Syncing" or raw numeric counts.
3. **Patient Identity Verification Gate**:
   - Ensure a dedicated identity confirmation banner is presented prior to sensitive clinical writes (prescriptions, diagnostic orders, referrals, document access).
4. **Complete Visit Traversal & Failure Journeys**:
   - Construct end-to-end automated suites covering the 11-step visit lifecycle and all 18 real-world failure journeys.

---

## 5. Architectural Baseline Freeze Sign-Off

The forensic baseline is verified and certified. Proceeding with Jan-Aarogya 10.1 integration and hardening across Phases 1 through 15.
