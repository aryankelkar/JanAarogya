# JAN-AAROGYA 9.1: PRESCRIPTION DOCUMENT CLINICAL WORKFLOW AUDIT
## Doctor Workflow, Quality Controls, Fallback Safeguards & Patient Accessibility

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §10, Decisions.md, WCAG 2.1 AA  

---

## 1. Doctor Consultation Workflow Audit

### 1.1 Non-Blocking Optional Attachment
- The Medical Officer authors diagnosis, treatment advice, and structured medications in Section 4.
- An optional **Prescription Document** card allows capturing physical paper prescriptions.
- If the doctor chooses not to attach an image, consultation completes seamlessly without warnings or blocks.
- If an image is captured:
  - Immediate thumbnail preview is displayed.
  - File size and format are shown.
  - One-tap `[ Preview / Zoom ]`, `[ Retake ]`, and `[ Remove ]` buttons are available.

### 1.2 Single Transaction Atomicity Proof
- During `consultationService.completeConsultation()`:
  - Encounter row inserted.
  - Prescription row inserted (structured items JSON).
  - Clinical document row inserted (with foreign key pointers to patient, encounter, and prescription).
  - Follow-up row inserted (if scheduled).
  - Referral FSM advanced (`Treatment Recorded` or `Follow-up` or `Completed`).
  - Outbox mutations queued for all entities.
  - Audit event logged.
- **Fault Injection Proof**: If disk write fails during document insert (`faultInjectionPoint === 'DURING_DOCUMENT'`), 100% of rows are rolled back. No partial encounter or prescription remains.

---

## 2. Image Quality & Storage Safeguards

| Property | Rule | Enforcement Mechanism |
| :--- | :--- | :--- |
| **Supported Formats** | JPEG, PNG, WebP | `documentCaptureService.validateDocument()` MIME filter |
| **Size Ceiling** | $\le 5.0\text{ MB}$ | Hard rejection if file size $> 5,242,880\text{ bytes}$ |
| **Integrity Hash** | Deterministic SHA-256 | Generated on device upon capture; validated before DB write |
| **Payload Storage** | File path + Metadata in SQLite | Base64 strings are **never** written into relational rows |
| **Cloud Storage** | Private encrypted Supabase bucket | Access requires signed short-lived URL with patient RBAC |

---

## 3. Camera & Hardware Failure Scenarios

- **Permission Denied**: The app presents an accessible message: *"Camera permission is required to capture a document. You can continue with structured prescription."* The doctor completes the structured prescription without friction.
- **Hardware Unavailable**: Native fallback enables selecting from local file storage or completing without attachment.
- **App Interruption / Call Drop**: The autosave draft mechanism in `consultationDraftRepository` preserves authored text across backgrounding or phone calls.
