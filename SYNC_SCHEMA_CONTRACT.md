# JAN-AAROGYA: SYNCHRONIZATION SCHEMA CONTRACT MATRIX

| Entity | Local Table | Remote Table | Sync Direction | Key Remote Columns | Local-Only Columns | Primary Key | Timestamp Cursor | Version Field | Serializer Function |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Patients** | `patients` | `patients` | Bidirectional | `id, demographics, registered_by_asha_id, household_id, created_at, updated_at` | `pin_hash, pin_salt, failed_pin_attempts, lockout_until, synced_at` | `id` (UUID) | `updated_at` | `version` | `serializePatientForSync` |
| **Encounters** | `encounters` | `encounters` | Bidirectional | `id, patient_id, type, performed_by, status, created_at, updated_at` | `synced_at` | `id` | `updated_at` | None | Direct allowlist |
| **Vitals** | `vitals` | `vitals` | Bidirectional | `id, patient_id, encounter_id, recorded_by, values, recorded_at` | `synced_at` | `id` | `recorded_at` | None | Direct allowlist |
| **Symptoms** | `symptoms` | `symptoms` | Bidirectional | `id, patient_id, encounter_id, description, severity, duration_days, recorded_at`| `synced_at` | `id` | `recorded_at` | None | Direct allowlist |
| **Risk Assessments**| `risk_assessments`| `risk_assessments`| Bidirectional | `id, patient_id, encounter_id, tier, explanation, triggered_rules, created_at` | `synced_at` | `id` | `created_at` | None | Direct allowlist |
| **Care Needs** | `care_needs` | `care_needs` | Bidirectional | `id, patient_id, encounter_id, referral_id, urgency, care_level, required_service, required_specialty, inpatient_required, required_bed_type, oxygen_required, ventilator_required, dialysis_required, emergency_required, diagnostic_requirements, notes, created_by, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Referrals** | `referrals` | `referrals` | Bidirectional | `id, patient_id, created_by, from_facility, to_facility, from_facility_id, to_facility_id, care_need_id, accepted_by, accepted_at, redirected_by, redirected_at, redirect_reason, reason, status, status_history, version, created_at, updated_at` | `encounter_id, urgency, is_deleted, synced_at` | `id` | `updated_at` | `version` | `serializeReferralForSync` |
| **Prescriptions** | `prescriptions` | `prescriptions` | Bidirectional | `id, patient_id, doctor_id, encounter_id, items, notes, created_at` | `synced_at` | `id` | `created_at` | None | Direct allowlist |
| **Medicines** | `medicines` | `medicines` | Inbound (read-only)| `id, generic_name, brand_name, strength, dosage_form, category, therapeutic_class, is_essential, created_at, updated_at` | `synced_at` | `id` | `updated_at` | None | Inbound only |
| **Facility Medicines**| `facility_medicines`| `facility_medicines`| Bidirectional | `id, facility_id, medicine_id, quantity_on_hand, reorder_level, availability_status, last_updated_at, source, is_active, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Stock Transactions**| `medicine_stock_transactions`| `medicine_stock_transactions`| Outbound push | `id, facility_id, medicine_id, transaction_type, quantity, quantity_before, quantity_after, reference_id, actor_id, actor_role, device_id, idempotency_key, notes, version, created_at` | `synced_at` | `id` | `created_at` | `version` | Direct allowlist |
| **Dispensing Records**| `dispensing_records`| `dispensing_records`| Bidirectional | `id, prescription_id, item_index, patient_id, facility_id, medicine_id, quantity_prescribed, quantity_dispensed, quantity_remaining, status, dispensed_by_id, dispensed_by_name, idempotency_key, notes, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Clinical Documents**| `clinical_documents`| `clinical_documents`| Bidirectional | `id, patient_id, encounter_id, prescription_id, document_type, local_path, remote_storage_key, mime_type, file_size, checksum, captured_by, facility_id, version, is_deleted, created_at, updated_at` | `local_path (private)` | `id` | `updated_at` | `version` | Direct allowlist |
| **Appointments** | `appointments` | `appointments` | Bidirectional | `id, patient_id, facility_id, doctor_id, encounter_id, referral_id, department, appointment_type, status, scheduled_at, checked_in_at, called_at, consultation_started_at, completed_at, notes, queue_number, estimated_wait_minutes, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | `serializeAppointmentForSync` |
| **Diagnostic Orders** | `diagnostic_orders` | `diagnostic_orders` | Bidirectional | `id, patient_id, encounter_id, referral_id, test_id, test_name, ordered_by, ordering_facility_id, destination_facility_id, status, clinical_indication, urgency, scheduled_at, results_json, result_summary, reported_at, reported_by, reviewed_by, reviewed_at, doctor_notes, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Facility Capabilities**| `facility_capabilities`| `facility_capabilities`| Bidirectional | `id, facility_id, capability_type, capability_code, available, source_url, source_date, verified_at, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Facility Capacity**| `facility_capacity`| `facility_capacity`| Bidirectional | `id, facility_id, capacity_type, total, occupied, reserved, blocked, reported_available, status, receiving_status, reported_at, reported_by, source, version, created_at, updated_at` | `synced_at` | `id` | `updated_at` | `version` | Direct allowlist |
| **Care Gaps** | `care_gaps` | `care_gaps` | Bidirectional | `id, patient_id, type, description, detected_at, resolved_at` | `synced_at` | `id` | `detected_at` | None | Direct allowlist |
| **Follow-ups** | `followups` | `followups` | Bidirectional | `id, patient_id, due_date, referral_id, status, instructions, created_at, updated_at` | `synced_at` | `id` | `updated_at` | None | Direct allowlist |
| **Profiles / Users** | `profiles` | `profiles` / `users` | Inbound (read-only)| `id, email, phone, name, role, staff_identifier, facility_id, assigned_catchment, assigned_block, administrative_scope, status, created_at, updated_at` | None | `id` (Auth UUID)| `updated_at` | None | Inbound only |

---

## INTENTIONALLY LOCAL ENTITIES (DO NOT SYNC TO CLOUD)

1. `sync_queue`: Local device outbox queue with attempt counts and backoff timestamps.
2. `sync_metadata`: Local high-watermark cursors per table and device sync preferences.
3. `care_obligations`: Dynamically computed clinical obligation ledger derived from primary clinical evidence.
4. `consultation_drafts`: Unsigned ephemeral doctor consultation notes.
5. `notifications_reminders`: Local OS alarm triggers and patient device alert schedules.
6. `audit_events`: Local device audit log (synchronized on demand for administrative compliance only).
