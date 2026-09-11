/**
 * SQLite table definitions and DDL for offline domain models.
 * Aligned with Architecture.md §4, §7, and supabase/schema.sql.
 * Supports typed relational columns, master facilities, normalized referral status history,
 * shared family accounts, and lightweight clinical audit events.
 */

export interface FacilitySeed {
  id: string;
  name: string;
  type: 'sub_centre' | 'phc' | 'chc' | 'sub_district_hospital' | 'district_hospital';
  block: string;
  district: string;
}

export const DEFAULT_FACILITIES: FacilitySeed[] = [
  // Konkan
  { id: 'fac_alibag_dh', name: 'Alibag District Civil Hospital', type: 'district_hospital', block: 'Alibag', district: 'Raigad' },
  { id: 'fac_karjat_sdh', name: 'Karjat Sub-District Hospital', type: 'sub_district_hospital', block: 'Karjat', district: 'Raigad' },
  { id: 'fac_kashele_chc', name: 'Kashele Community Health Centre', type: 'chc', block: 'Karjat', district: 'Raigad' },
  { id: 'fac_khandas_phc', name: 'Khandas Primary Health Centre', type: 'phc', block: 'Karjat', district: 'Raigad' },
  { id: 'fac_shivajinagar_sc', name: 'Shivajinagar Sub-Centre', type: 'sub_centre', block: 'Karjat', district: 'Raigad' },
  { id: 'fac_ratnagiri_dh', name: 'Ratnagiri District Civil Hospital', type: 'district_hospital', block: 'Ratnagiri', district: 'Ratnagiri' },
  { id: 'fac_chiplun_sdh', name: 'Chiplun Sub-District Hospital', type: 'sub_district_hospital', block: 'Chiplun', district: 'Ratnagiri' },
  { id: 'fac_palghar_dh', name: 'Palghar District Hospital', type: 'district_hospital', block: 'Palghar', district: 'Palghar' },
  // Western Maharashtra
  { id: 'fac_pune_sassoon_dh', name: 'Sassoon General Hospital & Medical College', type: 'district_hospital', block: 'Pune City', district: 'Pune' },
  { id: 'fac_baramati_sdh', name: 'Baramati Sub-District Hospital', type: 'sub_district_hospital', block: 'Baramati', district: 'Pune' },
  { id: 'fac_junnar_chc', name: 'Junnar Rural Hospital (CHC)', type: 'chc', block: 'Junnar', district: 'Pune' },
  { id: 'fac_satara_dh', name: 'Satara District Civil Hospital', type: 'district_hospital', block: 'Satara', district: 'Satara' },
  { id: 'fac_kolhapur_cpr_dh', name: 'Chhatrapati Pramila Raje Civil Hospital', type: 'district_hospital', block: 'Karvir', district: 'Kolhapur' },
  // North Maharashtra
  { id: 'fac_nashik_dh', name: 'Nashik District Civil Hospital', type: 'district_hospital', block: 'Nashik', district: 'Nashik' },
  { id: 'fac_ahilyanagar_dh', name: 'Ahilyanagar District Civil Hospital', type: 'district_hospital', block: 'Nagar', district: 'Ahilyanagar' },
  // Marathwada
  { id: 'fac_csn_gh_dh', name: 'Government Medical College Hospital (GMCH)', type: 'district_hospital', block: 'Aurangabad', district: 'Chhatrapati Sambhajinagar' },
  { id: 'fac_nanded_dh', name: 'Dr. Shankarrao Chavan Government Hospital', type: 'district_hospital', block: 'Nanded', district: 'Nanded' },
  // Vidarbha
  { id: 'fac_nagpur_gmch_dh', name: 'Nagpur Government Medical College Hospital', type: 'district_hospital', block: 'Nagpur', district: 'Nagpur' },
  { id: 'fac_amravati_irwin_dh', name: 'Irwin District General Hospital', type: 'district_hospital', block: 'Amravati', district: 'Amravati' },
  { id: 'fac_gadchiroli_dh', name: 'Gadchiroli District Civil Hospital', type: 'district_hospital', block: 'Gadchiroli', district: 'Gadchiroli' },
];

export const SCHEMA_SQL = `
-- Schema migration metadata
CREATE TABLE IF NOT EXISTS _migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

-- Master Facility Network (Static Reference Data)
CREATE TABLE IF NOT EXISTS facilities (
  id TEXT PRIMARY KEY,
  facility_code TEXT,
  name TEXT NOT NULL,
  official_name TEXT,
  normalized_name TEXT,
  type TEXT NOT NULL,
  department_authority TEXT,
  ownership TEXT NOT NULL DEFAULT 'government',
  status TEXT NOT NULL DEFAULT 'active',
  state TEXT NOT NULL DEFAULT 'Maharashtra',
  district TEXT NOT NULL,
  district_code TEXT,
  taluka TEXT,
  block TEXT NOT NULL,
  village TEXT,
  locality TEXT,
  address TEXT,
  pincode TEXT,
  latitude REAL,
  longitude REAL,
  coordinate_source TEXT,
  coordinate_method TEXT,
  coordinate_confidence TEXT DEFAULT 'HIGH',
  coordinate_verified_at TEXT,
  phone TEXT,
  emergency_phone TEXT,
  email TEXT,
  parent_facility_id TEXT,
  referral_level INTEGER DEFAULT 1,
  bed_capacity INTEGER,
  emergency_available INTEGER,
  telemedicine_available INTEGER,
  diagnostics_available TEXT,
  pharmacy_available INTEGER,
  ambulance_available INTEGER,
  women_services INTEGER,
  maternal_services INTEGER,
  child_services INTEGER,
  specialist_services TEXT,
  source_name TEXT,
  source_authority TEXT,
  source_record_id TEXT,
  source_url TEXT,
  source_reference TEXT,
  source_date TEXT,
  source_last_updated TEXT,
  imported_at TEXT,
  retrieved_at TEXT,
  verified_at TEXT,
  coverage_status TEXT DEFAULT 'VERIFIED_INCLUDED',
  area_type TEXT DEFAULT 'RURAL',
  version INTEGER NOT NULL DEFAULT 1,
  synced_at TEXT,
  last_seen_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Facility Source Record Mapping (Idempotent Provenance & Deduplication)
CREATE TABLE IF NOT EXISTS facility_source_records (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  source_authority TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  source_name TEXT,
  source_url TEXT,
  source_date TEXT,
  last_seen_at TEXT,
  record_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE
);

-- User Profiles (Staff & Patients)
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  staff_identifier TEXT,
  specialization TEXT,
  facility_id TEXT,
  assigned_catchment TEXT,
  assigned_block TEXT,
  administrative_scope TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Households
CREATE TABLE IF NOT EXISTS households (
  id TEXT PRIMARY KEY,
  village TEXT NOT NULL,
  created_at TEXT NOT NULL,
  synced_at TEXT
);

-- Patients (with typed relational fields + JSON backward compatibility + Patient ID / PIN Auth)
CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  patient_identifier TEXT UNIQUE,
  first_name TEXT,
  last_name TEXT,
  age INTEGER,
  gender TEXT,
  village TEXT,
  district TEXT,
  taluka TEXT,
  address TEXT,
  contact_number TEXT,
  abha_id TEXT,
  demographics TEXT NOT NULL,
  household_id TEXT,
  registered_by_asha_id TEXT NOT NULL,
  primary_facility_id TEXT,
  assigned_asha_id TEXT,
  pin_hash TEXT,
  pin_salt TEXT,
  failed_auth_attempts INTEGER NOT NULL DEFAULT 0,
  lockout_until TEXT,
  credential_version INTEGER NOT NULL DEFAULT 1,
  pin_updated_at TEXT,
  pin_updated_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (household_id) REFERENCES households(id) ON DELETE SET NULL,
  FOREIGN KEY (primary_facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Shared Family Phone / Account Mapping
CREATE TABLE IF NOT EXISTS account_patients (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  relationship TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);

-- Care Episodes (Canonical Longitudinal Care Coordinator - SIH 26133)
CREATE TABLE IF NOT EXISTS care_episodes (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  severity TEXT NOT NULL DEFAULT 'ROUTINE',
  care_program TEXT NOT NULL DEFAULT 'GENERAL',
  primary_care_need TEXT,
  access_barriers TEXT,
  current_blocker TEXT NOT NULL DEFAULT 'WAITING_FOR_PATIENT',
  started_at TEXT NOT NULL,
  closed_at TEXT,
  created_by TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  facility_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Encounters (Care Event Abstraction)
CREATE TABLE IF NOT EXISTS encounters (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  care_episode_id TEXT,
  facility_id TEXT,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  performed_by TEXT NOT NULL,
  actor_type TEXT NOT NULL DEFAULT 'asha',
  chief_complaint TEXT,
  clinical_notes TEXT,
  clinical_impression TEXT,
  impression_certainty TEXT,
  treatment_plan TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- Vitals (with typed relational columns + provenance)
CREATE TABLE IF NOT EXISTS vitals (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  provenance TEXT NOT NULL DEFAULT 'asha_entered',
  systolic_bp INTEGER,
  diastolic_bp INTEGER,
  heart_rate INTEGER,
  sp_o2 INTEGER,
  temperature_f REAL,
  respiratory_rate INTEGER,
  blood_glucose_mg_dl INTEGER,
  values_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  recorded_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE
);

-- Symptoms (with provenance)
CREATE TABLE IF NOT EXISTS symptoms (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL,
  duration_days INTEGER,
  provenance TEXT NOT NULL DEFAULT 'asha_entered',
  recorded_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE
);

-- Risk Assessments (Triage Rule Engine Output)
CREATE TABLE IF NOT EXISTS risk_assessments (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  triggered_rules TEXT NOT NULL,
  explanation TEXT NOT NULL,
  recommended_action TEXT,
  next_action_json TEXT,
  provenance TEXT NOT NULL DEFAULT 'rule_engine',
  created_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE
);

-- Prescriptions (Immutable Doctor Orders)
CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  care_episode_id TEXT,
  doctor_id TEXT NOT NULL,
  facility_id TEXT,
  items TEXT NOT NULL,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- Clinical Documents & Attachments (Supporting Clinical Documentation)
CREATE TABLE IF NOT EXISTS clinical_documents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT,
  prescription_id TEXT,
  diagnostic_order_id TEXT,
  care_episode_id TEXT,
  document_type TEXT NOT NULL DEFAULT 'PRESCRIPTION',
  local_path TEXT NOT NULL,
  remote_storage_key TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size INTEGER NOT NULL DEFAULT 0,
  checksum TEXT NOT NULL,
  captured_by TEXT NOT NULL,
  uploaded_role TEXT NOT NULL DEFAULT 'PATIENT',
  report_date TEXT,
  source_facility_id TEXT,
  source_facility_name TEXT,
  verification_status TEXT NOT NULL DEFAULT 'NOT_VERIFIED',
  attachment_group_id TEXT,
  notes TEXT,
  facility_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE CASCADE,
  FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE SET NULL,
  FOREIGN KEY (diagnostic_order_id) REFERENCES diagnostic_orders(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL,
  FOREIGN KEY (source_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Referrals (Active State)
CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT,
  care_episode_id TEXT,
  created_by TEXT NOT NULL,
  from_facility TEXT NOT NULL,
  to_facility TEXT NOT NULL,
  from_facility_id TEXT,
  to_facility_id TEXT,
  urgency TEXT NOT NULL DEFAULT 'routine',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Created',
  status_history TEXT NOT NULL DEFAULT '[]',
  care_need_id TEXT,
  accepted_by TEXT,
  accepted_at TEXT,
  redirected_by TEXT,
  redirected_at TEXT,
  redirect_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE SET NULL,
  FOREIGN KEY (from_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (to_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- Normalized Referral Status History (Append-Only Audit)
CREATE TABLE IF NOT EXISTS referral_status_history (
  id TEXT PRIMARY KEY,
  referral_id TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  changed_by_id TEXT NOT NULL,
  facility_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Follow-ups
CREATE TABLE IF NOT EXISTS followups (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  care_episode_id TEXT,
  referral_id TEXT,
  assigned_asha_id TEXT,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  instructions TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- Care Gaps
CREATE TABLE IF NOT EXISTS care_gaps (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  facility_id TEXT,
  assigned_asha_id TEXT,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  detected_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by_id TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Lightweight Clinical Audit Events
CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  facility_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Notifications and Reminders
CREATE TABLE IF NOT EXISTS notifications_reminders (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL,
  patient_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unread',
  scheduled_for TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);

-- Sync Queue (FIFO sync staging for offline writes with per-user ownership and explicit sync states)
CREATE TABLE IF NOT EXISTS sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  device_id TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  last_attempt_at TEXT,
  next_retry_at TEXT,
  error_category TEXT,
  error_code TEXT,
  http_status INTEGER,
  postgres_code TEXT,
  error_details TEXT,
  last_error_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Sync Metadata (Persistent high-watermarks and synchronization change tokens)
CREATE TABLE IF NOT EXISTS sync_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sync Reconciliation Audit (Auditable ledger of reconciled, obsolete, or resolved sync mutations)
CREATE TABLE IF NOT EXISTS sync_reconciliation_audit (
  id TEXT PRIMARY KEY,
  queue_item_id INTEGER,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_hash TEXT,
  reconciliation_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  server_ref_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sync Log (Audit trail of sync attempts and outcomes)
CREATE TABLE IF NOT EXISTS sync_log (
  id TEXT PRIMARY KEY,
  device_id TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  status TEXT NOT NULL
);

-- Consultation Drafts (Local offline draft storage for consultation recovery)
CREATE TABLE IF NOT EXISTS consultation_drafts (
  referral_id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  doctor_id TEXT NOT NULL,
  draft_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ASHA Visit Drafts (Local offline draft storage for field visit interruption recovery)
CREATE TABLE IF NOT EXISTS visit_drafts (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  asha_id TEXT NOT NULL,
  draft_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(patient_id, asha_id)
);


-- ============================================================================
-- MEDICINE MASTER CATALOG & FACILITY AVAILABILITY
-- ============================================================================
CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  generic_name TEXT NOT NULL,
  brand_name TEXT,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  category TEXT NOT NULL,
  therapeutic_class TEXT,
  is_essential INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS facility_medicines (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  quantity_on_hand INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 20,
  available_quantity INTEGER,
  availability_status TEXT NOT NULL DEFAULT 'AVAILABLE', -- 'AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK', 'UNKNOWN', 'STALE'
  minimum_stock_level INTEGER DEFAULT 50,
  last_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL DEFAULT 'pharmacy_portal',
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS medicine_stock_transactions (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  transaction_type TEXT NOT NULL, -- 'RECEIPT', 'DISPENSE', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED', 'TRANSFER_IN', 'TRANSFER_OUT'
  quantity INTEGER NOT NULL,
  quantity_before INTEGER NOT NULL,
  quantity_after INTEGER NOT NULL,
  reference_id TEXT,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  device_id TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dispensing_records (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL,
  item_index INTEGER NOT NULL DEFAULT 0,
  patient_id TEXT NOT NULL,
  facility_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  quantity_prescribed INTEGER NOT NULL,
  quantity_dispensed INTEGER NOT NULL,
  quantity_remaining INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'PARTIALLY_DISPENSED', 'DISPENSED', 'UNAVAILABLE', 'CANCELLED'
  dispensed_by_id TEXT NOT NULL,
  dispensed_by_name TEXT,
  idempotency_key TEXT UNIQUE,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE CASCADE,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
);

-- ============================================================================
-- DIAGNOSTIC CATALOG & FACILITY SERVICES
-- ============================================================================
CREATE TABLE IF NOT EXISTS diagnostic_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT,
  category TEXT NOT NULL, -- 'laboratory', 'radiology', 'cardiology', 'point_of_care'
  sample_type TEXT,
  standard_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  is_common INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS facility_diagnostics (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  test_id TEXT NOT NULL,
  is_available INTEGER NOT NULL DEFAULT 1,
  estimated_turnaround_hours INTEGER NOT NULL DEFAULT 24,
  booking_required INTEGER NOT NULL DEFAULT 0,
  price_inr REAL NOT NULL DEFAULT 0,
  last_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (test_id) REFERENCES diagnostic_tests(id) ON DELETE CASCADE
);

-- ============================================================================
-- DIAGNOSTIC ORDERS & CLOSED-LOOP LAB RESULTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS diagnostic_orders (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT,
  care_episode_id TEXT,
  referral_id TEXT,
  test_id TEXT NOT NULL,
  test_name TEXT NOT NULL,
  ordered_by TEXT NOT NULL,
  ordering_facility_id TEXT NOT NULL,
  destination_facility_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ORDERED', -- 'ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING', 'RESULT_AVAILABLE', 'VERIFIED', 'REVIEWED', 'ACTIONED', 'CANCELLED', 'FAILED', 'UNABLE_TO_COMPLETE'
  clinical_indication TEXT NOT NULL,
  urgency TEXT NOT NULL DEFAULT 'routine',
  scheduled_at TEXT,
  sample_collected_at TEXT,
  sample_collected_by TEXT,
  results_json TEXT,
  result_summary TEXT,
  reported_at TEXT,
  reported_by TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  verified_by TEXT,
  verified_at TEXT,
  result_source TEXT,
  doctor_notes TEXT,
  cancellation_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (test_id) REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
  FOREIGN KEY (ordering_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (destination_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- ============================================================================
-- ABDM-ALIGNED PATIENT CONSENT ARTIFACTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS patient_consents (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  requester_id TEXT NOT NULL,
  requester_role TEXT NOT NULL,
  requester_facility_id TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'CARE', -- 'CARE', 'EMERGENCY', 'REFERRAL', 'PUBLIC_HEALTH'
  resource_types TEXT NOT NULL DEFAULT '["all"]',
  status TEXT NOT NULL DEFAULT 'GRANTED', -- 'REQUESTED', 'GRANTED', 'DENIED', 'EXPIRED', 'REVOKED'
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  granted_at TEXT,
  granted_by TEXT,
  revoked_at TEXT,
  revoked_by TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (requester_facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- ============================================================================
-- APPOINTMENTS & REAL-TIME FACILITY QUEUE (JAN-AAROGYA 10.0)
-- ============================================================================
CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  care_episode_id TEXT,
  facility_id TEXT NOT NULL,
  doctor_id TEXT,
  encounter_id TEXT,
  referral_id TEXT,
  department TEXT NOT NULL DEFAULT 'General Medicine',
  appointment_type TEXT NOT NULL DEFAULT 'ROUTINE', -- 'ROUTINE', 'FOLLOW_UP', 'REFERRAL', 'DIAGNOSTIC', 'EMERGENCY'
  status TEXT NOT NULL DEFAULT 'SCHEDULED', -- 'REQUESTED', 'SCHEDULED', 'CHECKED_IN', 'WAITING', 'CALLED', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'
  scheduled_at TEXT NOT NULL,
  checked_in_at TEXT,
  called_at TEXT,
  consultation_started_at TEXT,
  completed_at TEXT,
  notes TEXT,
  queue_number INTEGER,
  estimated_wait_minutes INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  FOREIGN KEY (doctor_id) REFERENCES profiles(id) ON DELETE SET NULL,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE SET NULL,
  FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE SET NULL,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE SET NULL
);

-- ============================================================================
-- ASHA TASKS (DOCTOR -> ASHA CLOSED-LOOP CARE DELEGATION)
-- ============================================================================
CREATE TABLE IF NOT EXISTS asha_tasks (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  care_episode_id TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  assigned_to TEXT NOT NULL,
  task_type TEXT NOT NULL,
  title TEXT NOT NULL,
  instructions TEXT,
  priority TEXT NOT NULL DEFAULT 'ROUTINE',
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  completed_at TEXT,
  source_encounter_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (care_episode_id) REFERENCES care_episodes(id) ON DELETE CASCADE,
  FOREIGN KEY (source_encounter_id) REFERENCES encounters(id) ON DELETE SET NULL
);

-- ============================================================================
-- CARE OBLIGATIONS (CANONICAL NEXT-ACTION PRIMITIVE)
-- ============================================================================
CREATE TABLE IF NOT EXISTS care_obligations (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  type TEXT NOT NULL, -- 'FOLLOW_UP', 'APPOINTMENT', 'DIAGNOSTIC', 'DIAGNOSTIC_REVIEW', 'REFERRAL', 'MEDICATION_REVIEW', 'MEDICATION_ADHERENCE', 'MATERNAL_CARE', 'CHILD_CARE', 'CHRONIC_CARE', 'TRIAGE_REVIEW'
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'OVERDUE', 'CANCELLED'
  clinical_urgency TEXT NOT NULL DEFAULT 'routine', -- 'emergency', 'urgent', 'high', 'routine'
  priority INTEGER NOT NULL DEFAULT 25,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  due_at TEXT NOT NULL,
  overdue_days INTEGER DEFAULT 0,
  facility_id TEXT,
  assigned_role TEXT NOT NULL DEFAULT 'patient', -- 'patient', 'asha', 'doctor', 'admin'
  source_entity TEXT NOT NULL,
  source_entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  action_route TEXT,
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- ============================================================================
-- REFERRAL COMMUNICATION & BLOCKER LOG
-- ============================================================================
CREATE TABLE IF NOT EXISTS referral_communications (
  id TEXT PRIMARY KEY,
  referral_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  facility_id TEXT,
  event_type TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE SET NULL
);

-- Performance Indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_identifier ON patients(patient_identifier);
CREATE INDEX IF NOT EXISTS idx_patients_asha ON patients(registered_by_asha_id);
CREATE INDEX IF NOT EXISTS idx_patients_household ON patients(household_id);
CREATE INDEX IF NOT EXISTS idx_patients_assigned ON patients(assigned_asha_id);
CREATE INDEX IF NOT EXISTS idx_account_patients_acc ON account_patients(account_id);
CREATE INDEX IF NOT EXISTS idx_account_patients_pat ON account_patients(patient_id);
CREATE INDEX IF NOT EXISTS idx_encounters_patient ON encounters(patient_id);
CREATE INDEX IF NOT EXISTS idx_vitals_patient ON vitals(patient_id);
CREATE INDEX IF NOT EXISTS idx_vitals_encounter ON vitals(encounter_id);
CREATE INDEX IF NOT EXISTS idx_symptoms_encounter ON symptoms(encounter_id);
CREATE INDEX IF NOT EXISTS idx_risk_encounter ON risk_assessments(encounter_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON prescriptions(patient_id);
CREATE INDEX IF NOT EXISTS idx_referrals_patient ON referrals(patient_id);
CREATE INDEX IF NOT EXISTS idx_referrals_status ON referrals(status);
CREATE INDEX IF NOT EXISTS idx_referral_history_ref ON referral_status_history(referral_id);
CREATE INDEX IF NOT EXISTS idx_followups_patient ON followups(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_gaps_patient ON care_gaps(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications_reminders(recipient_id);
CREATE INDEX IF NOT EXISTS idx_sync_queue_created ON sync_queue(created_at);
CREATE INDEX IF NOT EXISTS idx_facilities_district_taluka ON facilities(district, taluka);
CREATE INDEX IF NOT EXISTS idx_facilities_type ON facilities(type);
CREATE INDEX IF NOT EXISTS idx_facilities_lat_lon ON facilities(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_facilities_source_rec ON facilities(source_record_id);
CREATE INDEX IF NOT EXISTS idx_facilities_ownership_status ON facilities(ownership, status);
CREATE INDEX IF NOT EXISTS idx_facilities_code ON facilities(facility_code);
CREATE INDEX IF NOT EXISTS idx_facility_source_lookup ON facility_source_records(source_authority, source_record_id);
CREATE INDEX IF NOT EXISTS idx_facility_medicines_fac ON facility_medicines(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_medicines_med ON facility_medicines(medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_tx_facility ON medicine_stock_transactions(facility_id, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_tx_medicine ON medicine_stock_transactions(medicine_id);
CREATE INDEX IF NOT EXISTS idx_stock_tx_idempotency ON medicine_stock_transactions(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_dispensing_rx ON dispensing_records(prescription_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_patient ON dispensing_records(patient_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_facility ON dispensing_records(facility_id);
CREATE INDEX IF NOT EXISTS idx_dispensing_idempotency ON dispensing_records(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_facility_diagnostics_fac ON facility_diagnostics(facility_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_pat ON diagnostic_orders(patient_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_orders_dest ON diagnostic_orders(destination_facility_id, status);
CREATE INDEX IF NOT EXISTS idx_patient_consents_pat ON patient_consents(patient_id, requester_facility_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_pat ON clinical_documents(patient_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_enc ON clinical_documents(encounter_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_rx ON clinical_documents(prescription_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_diag ON clinical_documents(diagnostic_order_id);
CREATE INDEX IF NOT EXISTS idx_clinical_documents_ep ON clinical_documents(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_appointments_pat ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_fac_status ON appointments(facility_id, status);
CREATE INDEX IF NOT EXISTS idx_appointments_sched ON appointments(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_care_episodes_pat ON care_episodes(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_episodes_status ON care_episodes(status);
CREATE INDEX IF NOT EXISTS idx_care_episodes_program ON care_episodes(care_program);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_assigned ON asha_tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_pat ON asha_tasks(patient_id);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_episode ON asha_tasks(care_episode_id);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_status ON asha_tasks(status);
CREATE INDEX IF NOT EXISTS idx_asha_tasks_due ON asha_tasks(due_at);
CREATE INDEX IF NOT EXISTS idx_care_obligations_pat ON care_obligations(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_obligations_urgency ON care_obligations(clinical_urgency, priority);
CREATE INDEX IF NOT EXISTS idx_referral_comm_ref ON referral_communications(referral_id);

-- Capacity-Aware Closed-Loop Referral & Facility Navigation Tables
CREATE TABLE IF NOT EXISTS facility_capabilities (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  capability_type TEXT NOT NULL,
  capability_code TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  source_url TEXT,
  source_date TEXT,
  verified_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  UNIQUE(facility_id, capability_code)
);

CREATE TABLE IF NOT EXISTS facility_capacity (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  capacity_type TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  occupied INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  reported_available INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'UNKNOWN',
  receiving_status TEXT NOT NULL DEFAULT 'UNKNOWN',
  reported_at TEXT NOT NULL,
  reported_by TEXT,
  source TEXT NOT NULL DEFAULT 'facility_staff',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
  UNIQUE(facility_id, capacity_type)
);

CREATE TABLE IF NOT EXISTS facility_capacity_updates (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL,
  capacity_type TEXT NOT NULL,
  previous_value INTEGER NOT NULL,
  new_value INTEGER NOT NULL,
  reported_by TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS care_needs (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  encounter_id TEXT,
  referral_id TEXT,
  urgency TEXT NOT NULL DEFAULT 'routine',
  care_level TEXT NOT NULL DEFAULT 'SECONDARY',
  required_service TEXT NOT NULL,
  required_specialty TEXT NOT NULL,
  inpatient_required INTEGER NOT NULL DEFAULT 0,
  required_bed_type TEXT NOT NULL DEFAULT 'NONE',
  oxygen_required INTEGER NOT NULL DEFAULT 0,
  ventilator_required INTEGER NOT NULL DEFAULT 0,
  dialysis_required INTEGER NOT NULL DEFAULT 0,
  emergency_required INTEGER NOT NULL DEFAULT 0,
  diagnostic_requirements TEXT DEFAULT '[]',
  notes TEXT,
  created_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id) REFERENCES encounters(id) ON DELETE SET NULL,
  FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_facility_cap_facility ON facility_capabilities(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_cap_code ON facility_capabilities(capability_code);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_fac ON facility_capacity(facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_type ON facility_capacity(capacity_type);
CREATE INDEX IF NOT EXISTS idx_facility_capacity_rep ON facility_capacity(reported_at);
CREATE INDEX IF NOT EXISTS idx_care_needs_patient ON care_needs(patient_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_encounter ON care_needs(encounter_id);
CREATE INDEX IF NOT EXISTS idx_care_needs_urgency ON care_needs(urgency);

CREATE TABLE IF NOT EXISTS consultation_messages (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT DEFAULT 'DELIVERED',
  created_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_consult_messages_patient ON consultation_messages(patient_id);

CREATE TABLE IF NOT EXISTS teleconsultation_sessions (
  id TEXT PRIMARY KEY,
  patient_id TEXT NOT NULL,
  clinician_id TEXT NOT NULL,
  referral_id TEXT,
  facility_id TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL,
  media_status TEXT NOT NULL,
  mode TEXT NOT NULL,
  scheduled_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_teleconsult_patient ON teleconsultation_sessions(patient_id);

-- Durable Local Workflow Drafts
CREATE TABLE IF NOT EXISTS workflow_drafts (
  id TEXT PRIMARY KEY,
  workflow_type TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  account_id TEXT,
  facility_id TEXT,
  draft_data TEXT NOT NULL,
  checkpoint_step INTEGER NOT NULL DEFAULT 1,
  step_name TEXT,
  entity_id TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_workflow_drafts_user_role ON workflow_drafts(user_id, role, workflow_type);
CREATE INDEX IF NOT EXISTS idx_workflow_drafts_status ON workflow_drafts(status);

-- Persistent Application Session State & Recovery Tracking
CREATE TABLE IF NOT EXISTS app_session_state (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_id TEXT,
  role TEXT,
  current_route TEXT,
  workflow_type TEXT,
  active_draft_id TEXT,
  checkpoint TEXT,
  last_heartbeat TEXT NOT NULL,
  clean_shutdown INTEGER NOT NULL DEFAULT 0,
  last_error_category TEXT,
  last_error_message TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

`;


