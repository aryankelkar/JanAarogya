# JAN-AAROGYA AUTH 11.0: DATA OWNERSHIP & SYNCHRONIZATION CONTRACT
**Document Version:** 11.0-DATA-CONTRACT  
**Date:** 2026-08-30  
**Status:** Certified & Authoritative  

---

## 1. System Authority Definition

| Layer | Authoritative Role | Persistence Mechanism | Lifecycle Rule |
|---|---|---|---|
| **User Authentication** | Supabase Auth (`auth.users`) | Secure Cloud Auth Server | Source of truth for account passwords, JWTs, and email/phone verification. |
| **Operational Clinical Data (Field)** | Local SQLite WAL | Device Encrypted SQLite Storage | Authoritative master for offline operations, field visits, vitals recording, and immediate local UI presentation. |
| **Central Synchronized Healthcare Registry** | Supabase PostgreSQL (`public.*`) | Central Multi-Region Postgres DB | Authoritative cloud replica for cross-device retrieval, hospital specialist referrals, and longitudinal patient health records. |
| **Sync Outbox Mutation Staging** | Local SQLite `sync_queue` | Persistent Transactional FIFO Queue | Temporary staging for local changes awaiting upload. Items are deleted ONLY after confirmed HTTP 200 server acknowledgement. |
| **Derived UI State & Analytics** | React State / Zustand / View Engine | In-Memory volatile state | **NEVER AUTHORITATIVE**. Recomputed on-demand from local SQLite database rows. |

---

## 2. Complete 17-Entity Data Ownership & Sync Mapping Table

| Entity Name | Local SQLite Table | Remote Supabase Table | Primary Key | Owner / Actor Identity | Facility Scope | Sync Direction | Conflict Strategy | Soft-Delete Strategy |
|---|---|---|---|---|---|---|---|---|
| **Users / Staff** | `profiles` | `public.users` | `id` (UUID / Canonical) | Admin / Self | `facility_id` | Bidirectional | Server-Wins (Metadata) | `status = 'deactivated'` |
| **Patients** | `patients` | `public.patients` | `id` (`patient_...`) | Registered ASHA | `primary_facility_id` | Bidirectional | Latest Timestamp | `is_deleted = 1` |
| **Encounters** | `encounters` | `public.encounters` | `id` (`enc_...`) | Clinician (`performed_by`) | `facility_id` | Bidirectional | Local-Wins (Clinical immutable) | `is_deleted = 1` |
| **Vitals** | `vitals` | `public.vitals` | `id` (`vit_...`) | ASHA / Nurse (`recorded_by`)| `encounter.facility_id`| Bidirectional | Append-Only (Immutable observation) | N/A (Append-only) |
| **Symptoms** | `symptoms` | `public.symptoms` | `id` (`sym_...`) | ASHA / Nurse (`recorded_by`)| `encounter.facility_id`| Bidirectional | Append-Only (Immutable observation) | N/A (Append-only) |
| **Risk Assessments**| `risk_assessments`| `public.risk_assessments`| `id` (`risk_...`) | Clinical Rule Engine | `encounter.facility_id`| Bidirectional | Deterministic Tier Calculation | N/A (Immutable result) |
| **Referrals** | `referrals` | `public.referrals` | `id` (`ref_...`) | ASHA / Routing Doctor | `from_facility_id` $\rightarrow$ `to_facility_id` | Bidirectional | State Machine Monotonic Advance | `status = 'Cancelled'` |
| **Referral History**| `referral_status_history` | `referrals.status_history` (JSONB) | `id` (`rsh_...`) | Transitioning Actor | Facility pair | Bidirectional | Append-Only History Array | N/A (Append-only) |
| **Prescriptions** | `prescriptions` | `public.prescriptions` | `id` (`rx_...`) | Prescribing Doctor | `encounter.facility_id`| Bidirectional | Doctor Signature Immutable | `status = 'Discontinued'` |
| **Diagnostic Orders**| `diagnostic_orders`| `public.diagnostic_orders` | `id` (`dxo_...`) | Ordering Doctor | `facility_id` | Bidirectional | Status Progression Lifecycle | `status = 'Cancelled'` |
| **Diagnostic Results**| `diagnostic_results`| `public.diagnostic_results` | `id` (`dxr_...`) | Lab Technician | `facility_id` | Bidirectional | Lab Verification Immutable | N/A (Immutable) |
| **Appointments** | `appointments` | `public.appointments` | `id` (`apt_...`) | Patient / Facility | `facility_id` | Bidirectional | Latest Confirmed Slot | `status = 'Cancelled'` |
| **Follow-ups** | `followups` | `public.followups` | `id` (`flw_...`) | ASHA Worker | `patient.assigned_asha_id`| Bidirectional | Evidence-Based Completion | `status = 'completed'` |
| **Care Gaps** | `care_gaps` | `public.care_gaps` | `id` (`cg_...`) | CDS Engine / ASHA | `facility_id` | Bidirectional | Encounter Proof Resolution | `resolved_at IS NOT NULL` |
| **Care Obligations**| `care_obligations`| N/A (Derived locally + Synced) | `id` (`obl_...`) | Patient / Next-Step Engine | `patient_id` | Local Derived + Sync | Deterministic Priority Engine | `status = 'completed'` |
| **Clinical Documents**| `clinical_documents`| `public.clinical_documents` + Storage | `id` (`doc_...`) | Uploader (`uploaded_by`)| `facility_id` | Push Metadata + Storage | Checksum / SHA-256 Verified | `is_archived = 1` |
| **ABDM Consents** | `patient_consents` | `public.patient_consents` | `id` (`cst_...`) | Patient (`patient_id`) | Patient Jurisdiction | Bidirectional | Valid-To Expiration Policy | `status = 'REVOKED'` |
| **Audit Events** | `audit_events` | `public.audit_events` | `id` (`aud_...`) | System / Actor | Facility Scope | Outbound Push Only | Append-Only (Immutable Audit Trail) | NEVER DELETED |

---

## 3. Mandatory Multi-Device Rehydration Invariants

1. **Topological Inbound Rehydration**:
   When Device B starts empty, it pulls entities in topological parent-child order:
   $$\text{users} \longrightarrow \text{patients} \longrightarrow \text{encounters} \longrightarrow \{\text{vitals}, \text{symptoms}, \text{prescriptions}, \text{referrals}\} \longrightarrow \{\text{followups}, \text{care\_gaps}\}$$
2. **Deterministic Primary Key Preservation**:
   All entities retain their canonical primary keys across the network boundary (`id`). No client-side ID regeneration is permitted during cloud sync.
3. **No False Sync Claims**:
   The application displays "Synced" only when local `sync_queue` is empty and server ACK has been recorded for all pending mutations.
