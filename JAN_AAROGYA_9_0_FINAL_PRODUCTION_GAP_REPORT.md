# JAN-AAROGYA 9.0: FINAL PRODUCTION GAP & PILOT READINESS REPORT
## Pre-Pilot Action Items, External Dependencies, Clinical Safeguards & Roadmap Scope

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Reliability Engineer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Rural Healthcare Delivery Guidelines  

---

## 1. The 10 Pilot Decision Criteria: Unvarnished Analysis

### 1. What is genuinely production-ready?
The core offline-first clinical workstation:
- Offline registration, community screening encounters, physiological vitals, symptoms, deterministic CDS triage.
- Closed-loop referral state machine with OCC versioning and immutable status history.
- Atomic doctor consultation completion committing Encounter, Rx, Follow-up, and Referral in ONE database transaction.
- Evidence-based care gap auto-resolution, 10-entity longitudinal care timeline, and FIFO sync outbox engine.

### 2. What has only been verified through simulation?
- Multi-device concurrent sync conflict resolution (`test_true_two_device_clinical_convergence_e2e.mjs`) has been verified using an in-memory distributed relay rather than physical mobile handsets.

### 3. What requires a real physical device?
- Outdoor sunlight screen readability on budget TN/IPS displays (Redmi 9A).
- Android Low-Memory Killer (LMK) behavior on devices with $\le 2\text{GB}$ RAM under heavy multitasking.
- Camera barcode/QR scanning under low-light village conditions.

### 4. What requires external government infrastructure?
- Live National Health Authority (NHA) ABDM M1/M2/M3 production gateway integration (requires government digital signing certificates).
- Direct State 108 Emergency Ambulance CAD dispatch webhooks (requires state emergency management partnership).
- State Drug Warehouse (e-Aushadhi) automated batch ETL sync (requires state server API keys).

### 5. What clinical risks remain?
- Frontline data entry typo risk (e.g. entering pulse 720 instead of 72) $\rightarrow$ Mitigated by strict Zod schema validation boundaries in `RecordVitalsScreen.tsx`.
- Clinician alert fatigue $\rightarrow$ Mitigated by deterministic, transparent, non-intrusive CDS banners.

### 6. What UX problems remain?
- Complex family households sharing a single phone number $\rightarrow$ Mitigated by the dedicated Household Family Member PIN selector.

### 7. What data consistency risks remain?
- Stale concurrent edits on the same referral record across two offline devices $\rightarrow$ Mitigated by Optimistic Concurrency Control (OCC) version comparison and chronological `status_history` merging.

### 8. What MUST be completed before the field pilot?
1. Execute physical hardware validation on at least 5 field tablets/phones following `JAN_AAROGYA_9_0_REAL_DEVICE_TEST_PLAN.md`.
2. Conduct frontline ASHA onboarding orientation in Marathi/Hindi.
3. Deploy Supabase DDL for the 3 local-first tables (`facility_medicines`, `diagnostic_orders`, `patient_consents`).

### 9. What can safely wait until after the pilot?
- RS-232 / HL7 automated laboratory analyzer serial cable integration.
- Advanced predictive machine learning disease incidence heatmaps.
- State-wide e-Aushadhi warehouse automated supply chain telemetry.

### 10. What features should NOT be added?
- **DO NOT ADD**: Complex generative AI diagnostic chatbots (introduces dangerous hallucinations and diagnostic liability).
- **DO NOT ADD**: Mandatory video calls for every referral (imposes impossible bandwidth constraints in 2G villages).
- **DO NOT ADD**: Heavy blockchain ledger layers (creates unnecessary compute overhead on 2GB RAM budget devices).
