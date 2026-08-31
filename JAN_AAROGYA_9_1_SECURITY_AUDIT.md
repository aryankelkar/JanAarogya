# JAN-AAROGYA 9.1: SECURITY, PRIVACY & ACCESS CONTROL AUDIT
## RBAC, Patient Isolation, Wrong-Patient Defense, Private Cloud Vault & Audit Trail

**Execution Date**: August 30, 2026  
**Auditor**: Lead Systems Architect & Clinical Safety Officer (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md §10, HIPAA / ABDM Privacy Guidelines, OWASP Mobile Security  

---

## 1. Access Control Matrix for Clinical Documents

| Actor Role | Context / Scope | Document Access Policy |
| :--- | :--- | :--- |
| **Medical Officer (Doctor)** | Facility Consultation / Queue | Full access to active patient records within referral scope |
| **Patient** | Authenticated via Patient ID + PIN | Strictly limited to **own** clinical prescriptions and documents (`patient_id == user_id`) |
| **Patient (Unauthorized)** | Attempting access to other patient | **STRICTLY BLOCKED** (`403 Forbidden`) |
| **ASHA Worker** | Assigned Village Catchment | Access permitted only for patients residing in assigned village |
| **ASHA Worker (Unauthorized)** | Out-of-catchment village | **STRICTLY BLOCKED** |
| **Unauthenticated / Logged Out** | Any request | **STRICTLY BLOCKED** (`401 Unauthorized`) |

---

## 2. Cloud Storage Privacy Architecture

- **Private Storage Bucket**: Medical documents are stored in private, non-public cloud buckets (`vault/prescriptions/{patient_id}/{doc_id}.jpg`).
- **No Direct Public URLs**: Images are never exposed via static public URLs. Access is granted exclusively via short-lived, cryptographically signed tokens issued after role authorization.
- **UI Shielding**: The application frontend strips internal UUIDs, storage paths, and bucket names from user-facing views, displaying only clinical metadata (Patient Name, Date, Facility).

---

## 3. Tamper-Evident Audit Logging

Significant clinical document lifecycle events are permanently recorded in `audit_events`:

| Event Type | Trigger | Recorded Metadata |
| :--- | :--- | :--- |
| `DOCUMENT_SAVED` | Doctor attaches and saves document in consultation | `patient_id`, `encounter_id`, `prescription_id`, `file_size`, `checksum` |
| `DOCUMENT_VIEWED` | Patient, Doctor, or ASHA opens viewer modal | `patient_id`, `document_id`, `actor_id`, `actor_role` |
| `DOCUMENT_DELETED` | Authorized clinician soft-deletes document | `patient_id`, `document_id`, `version`, `reason` |

*Security Invariant*: Raw document binary payloads and cryptographic credentials are **NEVER** written into audit logs.
