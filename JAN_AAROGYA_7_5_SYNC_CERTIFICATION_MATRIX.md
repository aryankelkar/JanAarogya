# JAN-AAROGYA 7.5: CANONICAL SYNC CERTIFICATION MATRIX
## Complete Entity-by-Entity Pipeline Audit across Local SQLite, Outbox, Cloud Supabase & Remote UI

**Audit Date**: August 30, 2026  
**Auditor**: Lead Distributed Systems Architect (Google DeepMind Antigravity Adversarial Audit)  
**Standard**: PRD.md, Architecture.md, Offline-First Distributed Systems Principles  
**Cloud Endpoint**: `https://nvmmggmyzivmdyiylfip.supabase.co` (PostgreSQL)  

---

## 1. Canonical 14-Entity Synchronization Matrix

| Entity Name | Local SQLite Table | Sync Queue Enqueue | Outbox Payload Structure | Remote Supabase Table | Remote Insert/Update Method | Inbound Remote Pull | Remote SQLite Ingestion | UI Consumer Component | Synchronization Classification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **`patients`** | `patients` | `enqueue()` (Priority 10) | `{ id, demographics: { firstName, lastName, age, gender, village, contactNumber }, ... }` | `public.patients` | REST POST / Upsert on `id` | Watermark cursor on `updated_at` | JSON demographics unpacked to columns | `PatientListScreen.tsx`<br>`PatientIdentityCard.tsx` | **LIVE CLOUD SYNCED** |
| **`encounters`** | `encounters` | `enqueue()` (Priority 20) | `{ id, patient_id, facility_id, type, status, performed_by, ... }` | `public.encounters` | REST POST / Upsert on `id` | Watermark cursor on `updated_at` | Direct column mapping | `CareJourneyScreen.tsx`<br>`DoctorConsultationWorkspaceScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`vitals`** | `vitals` | `enqueue()` (Priority 30) | `{ id, patient_id, encounter_id, recorded_by, values: { systolicBp, diastolicBp, heartRate, spO2, temp, glucose }, recorded_at }` | `public.vitals` | REST POST / Upsert on `id` | Watermark cursor on `recorded_at` | JSON `values` unpacked to flat columns | `RecordVitalsScreen.tsx`<br>`10-Second Handoff Snapshot` | **LIVE CLOUD SYNCED** |
| **`symptoms`** | `symptoms` | `enqueue()` (Priority 30) | `{ id, patient_id, encounter_id, description, severity, duration_days, recorded_at }` | `public.symptoms` | REST POST / Upsert on `id` | Watermark cursor on `recorded_at` | Direct column mapping | `CareJourneyScreen.tsx`<br>`DoctorConsultationWorkspaceScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`risk_assessments`**| `risk_assessments`| `enqueue()` (Priority 30) | `{ id, encounter_id, patient_id, tier, triggered_rules, explanation, created_at }` | `public.risk_assessments` | REST POST / Upsert on `id` | Watermark cursor on `created_at` | JSON rules array unpacked | `StatusBadge.tsx`<br>`DoctorReferralQueueScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`referrals`** | `referrals` | `enqueue()` (Priority 40) | `{ id, patient_id, created_by, from_facility, to_facility, reason, status, status_history, ... }` | `public.referrals` | REST POST / Upsert on `id` (OCC version check) | Watermark cursor on `updated_at` | JSON `status_history` merged | `DoctorReferralQueueScreen.tsx`<br>`ReferralTrackingScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`prescriptions`**| `prescriptions` | `enqueue()` (Priority 40) | `{ id, patient_id, doctor_id, encounter_id, items, notes, created_at }` | `public.prescriptions` | REST POST / Upsert on `id` | Watermark cursor on `created_at` | JSON items array unpacked | `WritePrescriptionScreen.tsx`<br>`CareJourneyScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`followups`** | `followups` | `enqueue()` (Priority 40) | `{ id, patient_id, referral_id, due_date, status, instructions, ... }` | `public.followups` | REST POST / Upsert on `id` | Watermark cursor on `updated_at` | Direct column mapping | `CareJourneyScreen.tsx`<br>`PatientRemindersScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`care_gaps`** | `care_gaps` | `enqueue()` (Priority 40) | `{ id, patient_id, type, description, detected_at, resolved_at, resolved_by_id }` | `public.care_gaps` | REST POST / Upsert on `id` | Watermark cursor on `detected_at` | Direct column mapping | `CareGapsWorklistScreen.tsx`<br>`ProfileScreen.tsx` | **LIVE CLOUD SYNCED** |
| **`facility_medicines`**| `facility_medicines`| Queued locally | `{ id, facility_id, medicine_id, available_quantity, availability_status, ... }` | *Pending Supabase DDL* | Local-first quarantine | N/A (Local cache) | Local SQLite table | `PharmacyStockScreen.tsx`<br>`WritePrescriptionScreen.tsx` | **LOCAL ONLY** |
| **`diagnostic_orders`**| `diagnostic_orders`| Queued locally | `{ id, patient_id, encounter_id, test_id, test_name, status, results_json, ... }` | *Pending Supabase DDL* | Local-first quarantine | N/A (Local cache) | Local SQLite table | `DiagnosticWorklistScreen.tsx`<br>`DiagnosticOrderingScreen.tsx` | **LOCAL ONLY** |
| **`patient_consents`**| `patient_consents` | Queued locally | `{ id, patient_id, requester_id, purpose, resource_types, status, ... }` | *Pending Supabase DDL* | Local-first quarantine | N/A (Local cache) | Local SQLite table | `ConsentManagementModal.tsx` | **LOCAL ONLY** |
| **`audit_events`** | `audit_events` | Append-only local log | `{ id, actor_id, actor_role, event_type, entity_id, ... }` | `public.audit_events` | Read-only / Security audit log | N/A (Immutable local log) | Local SQLite table | `AuditLogScreen.tsx` | **LOCAL AUDIT LOG** |
| **`referral_status_history`**| `referral_status_history`| Local append-only | `{ id, referral_id, from_status, to_status, changed_by_id, ... }` | `public.referral_status_history` | Merged into `referrals.status_history` JSON | Unpacked during pull | Local SQLite table | `ReferralDetailScreen.tsx` | **EMBEDDED SYNC** |

---

## 2. Explanation of Local-Only Entities & Consequences

1. **`facility_medicines` (LOCAL ONLY)**:
   - **Local Behavior**: Fully operational in local SQLite. Calculates 5 availability states, freshness timestamps, and district therapeutic alternatives lookup.
   - **Cloud Impact**: Cannot currently sync stock updates across multiple separate hospital dispensary tablets via Supabase until the remote DDL table is created.

2. **`diagnostic_orders` (LOCAL ONLY)**:
   - **Local Behavior**: Fully operational in local SQLite. Progresses through the 6-stage lifecycle (`ORDERED` $\rightarrow$ `REVIEWED`) with structured results and physician review sign-off.
   - **Cloud Impact**: Orders authored on an ASHA tablet remain local until synced via the shared referral or until the cloud DDL table is created.

3. **`patient_consents` (LOCAL ONLY)**:
   - **Local Behavior**: Fully operational in local SQLite with granular resource scoping (`vitals`, `prescriptions`, `diagnostics`, `all`).
   - **Cloud Impact**: Consent enforcement runs locally in the offline client engine.
