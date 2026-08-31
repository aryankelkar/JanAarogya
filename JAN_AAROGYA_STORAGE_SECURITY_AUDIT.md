# JAN-AAROGYA 11.2: STORAGE & CLINICAL DOCUMENT SECURITY AUDIT

**Audit Date**: 2026-08-30  
**Scope**: Supabase Storage Buckets, Prescription Photos, Clinical Attachments

---

## 1. Storage Architecture

Clinical documents and prescription photos in Jan-Aarogya follow a decoupled metadata-binary model:
1. **Binary Storage**: Supabase Storage private bucket `clinical-documents`.
2. **Metadata Ledger**: SQLite and PostgreSQL `clinical_documents` table with `document_id`, `patient_id`, `encounter_id`, `storage_path`, `document_type`, and `uploaded_by`.
3. **Zero In-Database Blobs**: Large image data is never embedded directly in SQLite/PostgreSQL JSON columns.

---

## 2. Access Control Policies

- **Patient Access**: Authenticated patients may generate time-limited signed URLs (TTL: 15 minutes) for documents linked to their `patient_id`.
- **Doctor Access**: Doctors assigned to the patient's referral or treatment facility may view and upload prescription photos.
- **ASHA Access**: ASHA workers may view referral letters and prescription summaries within their assigned catchment.
- **Public URL Prevention**: Public bucket access is strictly disabled on `clinical-documents`. Direct unauthenticated requests return `403 Forbidden`.
