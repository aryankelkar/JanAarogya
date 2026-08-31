# JAN-AAROGYA 9.1: CLINICAL DOCUMENT & ATTACHMENT ARCHITECTURE
## Preserving Canonical Clinical Hierarchy, Offline-First Persistence & Cross-Role Continuity

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md §4, §11, Decisions.md, HL7 FHIR R4  

---

## 1. Non-Negotiable Canonical Hierarchy

The Jan-Aarogya 9.1 architecture strictly maintains a single, unified clinical source of truth. Under no circumstance does a photograph or scanned image replace the structured medical record.

```
+-----------------------------------------------------------------------------------------+
|                                CANONICAL CLINICAL HIERARCHY                              |
|                                                                                         |
|                                         PATIENT                                         |
|                                            ↓                                            |
|                                        ENCOUNTER                                        |
|                                            ↓                                            |
|                                  STRUCTURED PRESCRIPTION                                |
|                           (Medicines, Dose, Frequency, Duration)                        |
|                                   [Authoritative Truth]                                 |
|                                            ↓                                            |
|                               OPTIONAL PRESCRIPTION DOCUMENT                            |
|                            (Handwritten Photo / Supporting Doc)                         |
|                                   [Secondary Evidence]                                  |
|                                            ↓                                            |
|                                   FOLLOW-UP & CARE PLAN                                 |
|                                            ↓                                            |
|                                 LONGITUDINAL CARE RECORD                                |
|                              (Care Journey Feed in SQLite)                              |
+-----------------------------------------------------------------------------------------+
```

---

## 2. 7 Relational Linkage Invariants

To guarantee that an uploaded image can **NEVER** become an orphan file or attach to the wrong patient, 7 database invariants are enforced prior to persistence:

1. **Active Patient Invariant**: `document.patient_id` must match an existing row in `patients` where `is_deleted = 0`.
2. **Attributable Encounter Invariant**: `document.encounter_id` must match an active row in `encounters` where `encounter.patient_id == document.patient_id`.
3. **Structured Prescription Invariant**: When `document.prescription_id` is supplied, it must belong to `encounter_id` and `patient_id`.
4. **Facility Boundary Invariant**: `document.facility_id` must match the clinician's authorized facility context.
5. **Deterministic Checksum Invariant**: Every file payload generates a SHA-256 checksum (`checksum`) upon local capture, preventing accidental byte corruption or duplication.
6. **Local-First File Integrity**: The binary file is stored locally at `local_path` before any network activity is initiated.
7. **Append-Only Versioning & Soft Delete**: Deleted documents increment `version` and set `is_deleted = 1`, preserving immutable clinical audit trails.

---

## 3. SQLite DDL Specification

```sql
-- Clinical Documents & Attachments (Supporting Clinical Documentation)
CREATE TABLE IF NOT EXISTS clinical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT NOT NULL,
  prescription_id TEXT,
  document_type TEXT NOT NULL DEFAULT 'PRESCRIPTION',
  local_path TEXT NOT NULL,
  remote_storage_key TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  facility_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
  FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE SET NULL,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_clinical_documents_pat ON clinical_documents(patient_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_enc ON clinical_documents(encounter_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_rx ON clinical_documents(prescription_id);
```

---

## 4. End-to-End Data Flow

$$\begin{aligned}
\text{Doctor UI (Camera / Picker)} &\longrightarrow \text{Local Cache (JPEG / WebP)} \\
&\longrightarrow \text{Validation (MIME, } \le 5\text{MB, Checksum)} \\
&\longrightarrow \text{Atomic withTransaction (Encounter + Rx + Document)} \\
&\longrightarrow \text{SQLite WAL Persistence} \\
&\longrightarrow \text{Sync Outbox (Topological Priority 45)} \\
&\longrightarrow \text{Supabase Private Bucket + PostgreSQL} \\
&\longrightarrow \text{Remote SQLite Sync} \\
&\longrightarrow \text{Patient & ASHA Authorized Viewers}
\end{aligned}$$
