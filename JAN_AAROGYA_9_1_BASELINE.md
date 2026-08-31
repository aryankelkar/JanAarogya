# JAN-AAROGYA 9.1: BASELINE AUDIT & IMPLEMENTATION BLUEPRINT
## Prescription Documents, Patient Help Desk & Care Continuity Architecture

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, SIH 2024 Problem Statement  

---

## 1. Non-Negotiable Canonical Hierarchy

$$\begin{aligned}
\text{PATIENT} &\longrightarrow \text{ENCOUNTER} \longrightarrow \text{STRUCTURED PRESCRIPTION} \\
&\longrightarrow \text{OPTIONAL PRESCRIPTION DOCUMENT} \longrightarrow \text{FOLLOW-UP} \longrightarrow \text{LONGITUDINAL RECORD}
\end{aligned}$$

- **Core Principle**: The structured digital prescription (medicines, dosage, frequency, duration, instructions) remains the **authoritative clinical source of truth**.
- **Supporting Documentation**: The prescription photograph is an optional clinical attachment supporting continuity and verification, not a detached image artifact.
- **Authoritative Pipeline**: $\text{Local SQLite} \rightarrow \text{Sync Outbox} \rightarrow \text{Supabase} \rightarrow \text{Remote SQLite} \rightarrow \text{Remote UI}$.

---

## 2. Existing Infrastructure & Reusability Audit

| Component / Subsystem | Current State | How It Will Be Extended in 9.1 |
| :--- | :--- | :--- |
| **`prescriptions` Table** | Stores structured JSON items, notes, doctor ID, encounter ID | Maintained as authoritative clinical order; linked to `clinical_documents` via `prescription_id` |
| **`facilities` Table** | Stores `phone`, `emergency_available`, `ambulance_available`, `name`, `address` | Directly drives the **Patient Help Desk** contact; zero hardcoded/fake numbers |
| **`consultationService.ts`** | Executes single unified `withTransaction` for consultation completion | Extended to optionally commit `clinical_documents` inside the **SAME single transaction** |
| **`syncEngine.ts` & `syncQueueRepository.ts`** | FIFO topological dependency ordering (Parents $\rightarrow$ Children) | Extended with `clinical_documents` at priority 45 (after `encounters` 20 and `prescriptions` 40) |
| **`CareJourneyScreen.tsx`** | 10-Entity reverse-chronological longitudinal care timeline | Enriched with `Prescription document attached [ View ]` opening `ClinicalDocumentViewerModal` |
| **`PatientRemindersScreen.tsx`** | Patient medication schedule & active prescriptions | Enriched with **"Your next step"** and **"Need help after your visit? (Facility Help Desk [ Call ])"** |

---

## 3. Files Impacted & File Modification Plan

### Files That Must Change:
1. `src/types/domain.ts`: Add `ClinicalDocumentType` and `ClinicalDocument` interfaces.
2. `src/storage/schema.ts`: Add `clinical_documents` table DDL & relational indexes.
3. `src/storage/repositories/clinicalDocumentRepository.ts` (NEW): Full CRUD, linkage validation, and sync queries.
4. `src/storage/repositories/prescriptionRepository.ts`: Support optional document attachment.
5. `src/storage/repositories/facilityRepository.ts`: Add `getFacilityContact()` helper.
6. `src/storage/index.ts`: Export `clinicalDocumentRepository`.
7. `src/services/consultationService.ts`: Include optional `prescriptionDocument` in atomic `completeConsultation()`.
8. `src/features/sync/syncEngine.ts`: Register `clinical_documents` with priority 45.
9. `src/services/documentCaptureService.ts` (NEW): Native camera/picker capture, MIME/size validation, SHA-256 checksum.
10. `src/components/PrescriptionDocumentCapture.tsx` (NEW): Doctor document capture & thumbnail preview UI.
11. `src/components/ClinicalDocumentViewerModal.tsx` (NEW): Accessible clinical document viewer with zoom & pan.
12. `src/components/PatientHelpCard.tsx` (NEW): "Your next step" & "Need help? Facility Help Desk" component.
13. `src/features/doctor/screens/DoctorConsultationWorkspaceScreen.tsx`: Integrate document capture.
14. `src/features/patient/screens/PatientRemindersScreen.tsx`: Integrate help card & document view.
15. `src/features/patient/screens/CareJourneyScreen.tsx`: Integrate document view modal.
16. `scripts/test_prescription_document_e2e.mjs` (NEW): 26-scenario end-to-end test suite.
17. `scripts/run_6_7_tests.mjs`: Add new test suite (21 total suites).

### Files That Must NOT Change:
- `src/features/triage/services/riskCalculator.ts` (Deterministic CDS logic remains untouched).
- `src/features/referral/services/referralStateMachine.ts` (7-stage FSM remains untouched).
- `src/storage/database.ts` (SQLite WAL engine remains untouched).
