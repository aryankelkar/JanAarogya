# Jan-Aarogya Functional Completion Baseline 6.0
## Current Implementation Inventory & Gap Audit

**Date**: August 30, 2026  
**Auditor**: Antigravity Autonomous Systems  

---

## 1. Domain-by-Domain Inventory & Status

| Domain | Current Score | Implementation Source Files | SQLite Tables | Supabase Mapping | Sync Path | Known Limitations |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- |
| **1. Medicine Availability** | **3 / 5** | `FacilityDiscoveryScreen.tsx`, `facilityRepository.ts`, `WritePrescriptionScreen.tsx` | `facilities.pharmacy_available`, `prescriptions` | `facilities`, `prescriptions` | Push/Pull for prescriptions and facility capabilities | Facility-level pharmacy capability is mapped; itemized per-drug stock availability, freshness timestamps, and alternative facility stock lookup are missing. |
| **2. Diagnostic Coordination** | **3 / 5** | `FacilityDiscoveryScreen.tsx`, `facilityRepository.ts`, `CreateReferralScreen.tsx` | `facilities.diagnostics_available`, `referrals` | `facilities`, `referrals` | Reference pull and referral push | Facility lab capability search exists; patient diagnostic test ordering, scheduling, sample collection, and result attachment lifecycle are missing. |
| **3. ABDM / FHIR Interoperability** | **3 / 5** | `schema.ts`, `domain.ts`, `patientRepository.ts` | `patients.abha_id`, relational models | Postgres tables | Internal schema | ABHA ID is stored in schema and relational tables align with FHIR concepts; explicit FHIR R4 JSON serialization, consent management, and ABDM sandbox connector are missing. |
| **4. Longitudinal Record** | **4 / 5** | `CareJourneyScreen.tsx`, `encounterRepository.ts` | `encounters`, `vitals`, `symptoms`, `prescriptions`, `referrals`, `followups` | Direct table mapping | Bi-directional multi-entity sync | Excellent core timeline; needs integration of diagnostic orders/results and cross-facility consent-guarded views. |
| **5. Rural Access & Service Discovery** | **4 / 5** | `FacilityDiscoveryScreen.tsx`, `facilityRepository.ts` | `facilities` | `facilities` | Inbound pull sync | Service discovery functional; needs combined service ranking (suitability, availability, hierarchy, distance, and freshness). |
| **6. Facility Dashboards** | **4 / 5** | `AdminDashboardScreen.tsx`, `DoctorReferralQueueScreen.tsx` | Aggregations over `referrals`, `encounters`, `care_gaps` | Direct table counts | Real-time local queries | Operational metrics functional; outcome/quality indicators (waiting time, completion rate, diagnostic TAT, stock freshness) need formal metrics. |
| **7. Accountability & Audit** | **4 / 5** | `auditEventRepository.ts`, `referralStatusHistoryRepository.ts` | `audit_events`, `referral_status_history` | Audit tables | Append-only SQLite | Referral and session audit logged; diagnostic and stock update audit needs integration. |

---

## 2. Target Architecture Overview

```mermaid
graph TD
    UI[Frontend UI: ASHA / Doctor / Patient / Admin] --> LocalDB[Local SQLite Database: Authoritative Offline]
    LocalDB --> Outbox[FIFO Sync Queue]
    Outbox --> PushPull[Topological Sync Engine]
    PushPull --> RemoteDB[Supabase Postgres Backend]
    
    subgraph "Core Clinical Domain"
        LocalDB --> Patients[Patients & Demographics]
        LocalDB --> Triage[Risk Engine & Triage]
        LocalDB --> Referrals[9-Stage Referral State Machine]
        LocalDB --> Encounters[Encounters, Vitals, Rx]
        LocalDB --> Followups[Follow-ups & Care Gaps CDS]
    end

    subgraph "Phase 6.0 Extensions (Closed-Loop)"
        LocalDB --> Meds[Medicines & Facility Stock Status]
        LocalDB --> Diag[Diagnostic Orders & Lab Results]
        LocalDB --> Consent[Patient Consent Records]
    end

    subgraph "Interoperability Adapter (Non-Contaminating)"
        Consent --> InteropLayer[src/features/interoperability/]
        InteropLayer --> FHIR[FHIR R4 Serializers & Parsers]
        InteropLayer --> Sandbox[ABDM Gateway Sandbox Connector]
    end
```

---

## 3. Plan of Execution
1. Add SQLite schema extensions for `medicines`, `facility_medicines`, `diagnostic_tests`, `facility_diagnostics`, `diagnostic_orders`, `patient_consents`.
2. Implement repositories (`medicineRepository.ts`, `diagnosticRepository.ts`, `consentRepository.ts`).
3. Build closed-loop Medicine Availability workflow with freshness awareness and alternative facility recommendations.
4. Build closed-loop Diagnostic Coordination workflow (Order $\rightarrow$ Schedule $\rightarrow$ Collect $\rightarrow$ Result $\rightarrow$ Timeline).
5. Build ABDM / FHIR Interoperability Adapter & Consent Manager.
6. Enhance Facility Outcome Dashboards and Cross-Facility longitudinal access.
7. Execute full automated E2E test suite matrix (new + regression) and verify 0 TypeScript errors.
