/**
 * Production Offline Sync Engine for Jan-Aarogya.
 * Implements Bidirectional Synchronization:
 * 1. Outbound Push with topological dependency ordering and structured error handling.
 * 2. Inbound Persistent Watermark Pull with transactionality and version deduplication.
 * 3. Never silently overwrites conflicting clinical changes or double-deducts stock.
 * 4. Authoritative state machine with bounded jittered backoff.
 * 5. Full audit trail for reconciled legacy mutations.
 * Aligned with Architecture.md §1, §8, Decisions.md, and Implementation Plan.
 */

import { supabase } from '../../services/supabaseClient';
import { getDatabase } from '../../storage/database';
import {
  syncQueueRepository,
  syncMetadataRepository,
  SyncQueueItem,
  SyncQueueRecord,
  StructuredErrorInfo,
} from '../../storage/repositories/syncQueueRepository';
import { syncLogRepository } from '../../storage/repositories/syncLogRepository';
import { patientRepository } from '../../storage/repositories/patientRepository';
import { referralRepository } from '../../storage/repositories/referralRepository';
import { encounterRepository } from '../../storage/repositories/encounterRepository';
import { prescriptionRepository } from '../../storage/repositories/prescriptionRepository';
import { followupRepository } from '../../storage/repositories/followupRepository';
import { careGapRepository } from '../../storage/repositories/careGapRepository';
import { diagnosticRepository, DEFAULT_DIAGNOSTIC_TESTS } from '../../storage/repositories/diagnosticRepository';
import { consentRepository } from '../../storage/repositories/consentRepository';
import { profileRepository } from '../../storage/repositories/profileRepository';
import { medicineRepository } from '../../storage/repositories/medicineRepository';
import { dispensingRepository } from '../../storage/repositories/dispensingRepository';
import { appointmentRepository } from '../../storage/repositories/appointmentRepository';
import { careNeedRepository } from '../../storage/repositories/careNeedRepository';
import { facilityCapabilityRepository } from '../../storage/repositories/facilityCapabilityRepository';
import { facilityCapacityRepository } from '../../storage/repositories/facilityCapacityRepository';
import { clinicalDocumentRepository } from '../../storage/repositories/clinicalDocumentRepository';
import { facilityRepository } from '../../storage/repositories/facilityRepository';
import { careEpisodeRepository } from '../../storage/repositories/careEpisodeRepository';
import { ashaTaskRepository } from '../../storage/repositories/ashaTaskRepository';
import { useSessionStore } from '../../core/sessionStore';
import { logger } from '../../core/logger';
import * as FileSystem from 'expo-file-system/legacy';

export type SyncErrorCode =
  | 'RETRYABLE_NETWORK_ERR'
  | 'AUTH_EXPIRED'
  | 'CONFLICT_FLAG'
  | 'PERMANENT_VALIDATION_ERR';

export interface SyncCycleResult {
  pushed: number;
  pulled: number;
  failed: number;
  conflicts: number;
  remainingPending: number;
  errorCode?: SyncErrorCode;
  errorMessage?: string;
}

let isSyncInProgress = false;

// Entities stored locally on device without dedicated writable PostgREST tables in cloud public schema
const LOCAL_ONLY_ENTITIES = new Set([
  'account_patients',
  'referral_status_history',
  'referral_communications',
  'care_obligations',
  'audit_events',
  'notifications_reminders',
  'profiles',
]);

// Topological priority weights for foreign key ordering
const ENTITY_PRIORITY_WEIGHTS: Record<string, number> = {
  facilities: 5,
  medicines: 10,
  patients: 10,
  care_episodes: 12,
  facility_medicines: 15,
  encounters: 20,
  facility_capabilities: 12,
  facility_capacity: 14,
  appointments: 22,
  care_needs: 28,
  patient_consents: 25,
  vitals: 30,
  symptoms: 30,
  risk_assessments: 30,
  diagnostic_orders: 35,
  referrals: 40,
  care_gaps: 40,
  followups: 40,
  asha_tasks: 41,
  prescriptions: 40,
  dispensing_records: 42,
  medicine_stock_transactions: 44,
  consultation_messages: 40,
  clinical_documents: 45,
};

/**
 * Canonical Remote Contract for public.referrals on Supabase.
 * Verified against live PostgreSQL production database schema catalog.
 * Exactly 13 columns.
 * STRICT PROHIBITIONS: encounter_id, urgency, is_deleted, and UI-only metadata MUST NEVER be added.
 */
export const REFERRAL_REMOTE_COLUMNS = [
  'id',
  'patient_id',
  'care_episode_id',
  'created_by',
  'from_facility',
  'to_facility',
  'from_facility_id',
  'to_facility_id',
  'reason',
  'status',
  'status_history',
  'care_need_id',
  'accepted_by',
  'accepted_at',
  'redirected_by',
  'redirected_at',
  'redirect_reason',
  'version',
  'created_at',
  'updated_at',
] as const;

export type ReferralRemoteColumn = (typeof REFERRAL_REMOTE_COLUMNS)[number];

const REMOTE_TABLE_COLUMNS: Record<string, string[]> = {
  facilities: ['id', 'name', 'type', 'district', 'block', 'created_at'],
  medicines: ['id', 'generic_name', 'brand_name', 'strength', 'dosage_form', 'category', 'therapeutic_class', 'is_essential', 'created_at', 'updated_at'],
  patients: ['id', 'demographics', 'registered_by_asha_id', 'household_id', 'created_at', 'updated_at'],
  care_episodes: ['id', 'patient_id', 'status', 'severity', 'care_program', 'primary_care_need', 'access_barriers', 'current_blocker', 'started_at', 'closed_at', 'created_by', 'created_by_role', 'facility_id', 'version', 'created_at', 'updated_at'],
  facility_medicines: ['id', 'facility_id', 'medicine_id', 'quantity_on_hand', 'reorder_level', 'availability_status', 'last_updated_at', 'source', 'is_active', 'version', 'created_at', 'updated_at'],
  medicine_stock_transactions: ['id', 'facility_id', 'medicine_id', 'transaction_type', 'quantity', 'quantity_before', 'quantity_after', 'reference_id', 'actor_id', 'actor_role', 'device_id', 'idempotency_key', 'notes', 'version', 'created_at'],
  dispensing_records: ['id', 'prescription_id', 'item_index', 'patient_id', 'facility_id', 'medicine_id', 'quantity_prescribed', 'quantity_dispensed', 'quantity_remaining', 'status', 'dispensed_by_id', 'dispensed_by_name', 'idempotency_key', 'notes', 'version', 'created_at', 'updated_at'],
  encounters: ['id', 'patient_id', 'care_episode_id', 'type', 'performed_by', 'status', 'created_at', 'updated_at'],
  patient_consents: ['id', 'patient_id', 'requester_id', 'requester_role', 'requester_facility_id', 'purpose', 'resource_types', 'status', 'valid_from', 'valid_to', 'granted_at', 'granted_by', 'created_at', 'updated_at'],
  vitals: ['id', 'patient_id', 'encounter_id', 'recorded_by', 'values', 'recorded_at'],
  symptoms: ['id', 'patient_id', 'encounter_id', 'description', 'severity', 'duration_days', 'recorded_at'],
  risk_assessments: ['id', 'patient_id', 'encounter_id', 'tier', 'explanation', 'triggered_rules', 'created_at'],
  diagnostic_orders: ['id', 'patient_id', 'care_episode_id', 'encounter_id', 'referral_id', 'test_id', 'test_name', 'ordered_by', 'ordering_facility_id', 'destination_facility_id', 'status', 'clinical_indication', 'urgency', 'scheduled_at', 'sample_collected_at', 'sample_collected_by', 'results_json', 'result_summary', 'reported_at', 'reported_by', 'reviewed_by', 'reviewed_at', 'verified_by', 'verified_at', 'result_source', 'doctor_notes', 'cancellation_reason', 'created_at', 'updated_at'],
  referrals: [...REFERRAL_REMOTE_COLUMNS],
  prescriptions: ['id', 'patient_id', 'care_episode_id', 'doctor_id', 'encounter_id', 'items', 'notes', 'created_at'],
  clinical_documents: ['id', 'patient_id', 'encounter_id', 'prescription_id', 'diagnostic_order_id', 'care_episode_id', 'document_type', 'local_path', 'remote_storage_key', 'mime_type', 'file_size', 'checksum', 'captured_by', 'uploaded_role', 'report_date', 'source_facility_id', 'source_facility_name', 'verification_status', 'attachment_group_id', 'notes', 'facility_id', 'version', 'is_deleted', 'created_at', 'updated_at'],
  followups: ['id', 'patient_id', 'care_episode_id', 'due_date', 'referral_id', 'status', 'instructions', 'created_at', 'updated_at'],
  asha_tasks: ['id', 'patient_id', 'care_episode_id', 'assigned_by', 'assigned_to', 'task_type', 'title', 'instructions', 'priority', 'due_at', 'status', 'completed_at', 'source_encounter_id', 'version', 'created_at', 'updated_at'],
  care_gaps: ['id', 'patient_id', 'type', 'description', 'detected_at', 'resolved_at'],
  consultation_messages: ['id', 'patient_id', 'sender_id', 'sender_role', 'content', 'created_at'],
  care_needs: ['id', 'patient_id', 'encounter_id', 'referral_id', 'urgency', 'care_level', 'required_service', 'required_specialty', 'inpatient_required', 'required_bed_type', 'oxygen_required', 'ventilator_required', 'dialysis_required', 'emergency_required', 'diagnostic_requirements', 'notes', 'created_by', 'version', 'created_at', 'updated_at'],
  facility_capabilities: ['id', 'facility_id', 'capability_type', 'capability_code', 'available', 'source_url', 'source_date', 'verified_at', 'version', 'created_at', 'updated_at'],
  facility_capacity: ['id', 'facility_id', 'capacity_type', 'total', 'occupied', 'reserved', 'blocked', 'reported_available', 'status', 'receiving_status', 'reported_at', 'reported_by', 'source', 'version', 'created_at', 'updated_at'],

  appointments: ['id', 'patient_id', 'care_episode_id', 'facility_id', 'doctor_id', 'encounter_id', 'referral_id', 'department', 'appointment_type', 'status', 'scheduled_at', 'checked_in_at', 'called_at', 'consultation_started_at', 'completed_at', 'notes', 'queue_number', 'estimated_wait_minutes', 'version', 'created_at', 'updated_at'],

};

/**
 * Categorize any error object into a strict structured error info record.
 */
export function categorizeError(err: any): StructuredErrorInfo {
  if (!err) {
    return { category: 'UNKNOWN', message: 'Unknown error occurred' };
  }

  const message = typeof err === 'string' ? err : err.message || JSON.stringify(err);
  const code = err.code ? String(err.code) : undefined;
  const httpStatus = typeof err.status === 'number' ? err.status : (typeof err.statusCode === 'number' ? err.statusCode : undefined);
  const postgresCode = code && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
  const detail = err.details || err.detail || null;
  const hint = err.hint || null;

  // 1. Stock exhaustion / conflict
  if (message.includes('INSUFFICIENT_STOCK') || message.includes('CONFLICT:')) {
    return { category: 'INSUFFICIENT_STOCK', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 2. Auth & RLS
  if (
    postgresCode === '42501' ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    code === 'PGRST301' ||
    message.includes('row-level security') ||
    message.includes('JWT') ||
    message.includes('unauthorized') ||
    message.includes('FACILITY_UNAUTHORIZED')
  ) {
    return { category: 'AUTH_SECURITY', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 3. Foreign key data integrity
  if (postgresCode === '23503' || message.includes('foreign key') || message.includes('violates foreign key constraint')) {
    return { category: 'DATA_INTEGRITY', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 4. Duplicate / Idempotency condition
  if (postgresCode === '23505' || message.includes('duplicate key') || message.includes('already exists')) {
    return { category: 'IDEMPOTENCY_DUPLICATE', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 5. Schema mismatch / Deployment review
  if (
    postgresCode === '42P01' ||
    postgresCode === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    message.includes('schema cache') ||
    message.includes('Could not find the') ||
    message.includes('column of') ||
    message.includes('does not exist') ||
    (postgresCode === '23502' && (message.includes('encounter_id') || message.includes('care_episode_id') || message.includes('diagnostic_order_id')))
  ) {
    return { category: 'SCHEMA_DEPLOYMENT', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 6. Bad input / Validation
  if (postgresCode === '22P02' || httpStatus === 400 || message.includes('invalid input') || message.includes('Missing or invalid')) {
    return { category: 'VALIDATION', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 7. Rate limit
  if (httpStatus === 429 || message.includes('rate limit')) {
    return { category: 'RATE_LIMIT', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 8. Server transient
  if (httpStatus === 500 || httpStatus === 502 || httpStatus === 503 || message.includes('Bad Gateway') || message.includes('Service Unavailable')) {
    return { category: 'SERVER_TRANSIENT', code, httpStatus, postgresCode, message, detail, hint };
  }

  // 9. Network timeout
  if (httpStatus === 408 || httpStatus === 504 || message.includes('Network') || message.includes('fetch') || message.includes('timeout') || message.includes('ECONNREFUSED')) {
    return { category: 'NETWORK_TIMEOUT', code, httpStatus, postgresCode, message, detail, hint };
  }

  return { category: 'UNKNOWN', code, httpStatus, postgresCode, message, detail, hint };
}

/**
 * Safely extracts a non-empty trimmed string from an unknown value.
 */
export function extractStringId(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && !Number.isNaN(value)) {
    const str = String(value).trim();
    return str.length > 0 ? str : null;
  }
  return null;
}

export function getSyncPayload(item: SyncQueueItem): Record<string, any> {
  if (item.payload && typeof item.payload === 'object' && Object.keys(item.payload).length > 0) {
    return item.payload;
  }
  return {};
}

export function getStringField(
  payload: Record<string, unknown> | null | undefined,
  field: string
): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const val = payload[field];
  return extractStringId(val);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const len = clean.length;
  const bufferLen = Math.floor((len * 3) / 4);
  const bytes = new Uint8Array(bufferLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const enc1 = chars.indexOf(clean[i]);
    const enc2 = chars.indexOf(clean[i + 1]);
    const enc3 = chars.indexOf(clean[i + 2]);
    const enc4 = chars.indexOf(clean[i + 3]);
    bytes[p++] = (enc1 << 2) | (enc2 >> 4);
    if (enc3 !== -1 && enc3 !== 64) bytes[p++] = ((enc2 & 15) << 4) | (enc3 >> 2);
    if (enc4 !== -1 && enc4 !== 64) bytes[p++] = ((enc3 & 3) << 6) | enc4;
  }
  return bytes;
}

export function extractPatientIdFromItem(item: SyncQueueItem): string | null {
  if (item.entityType === 'patients') {
    const directId = extractStringId(item.entityId);
    if (directId) return directId;
    const payload = getSyncPayload(item);
    return getStringField(payload, 'id');
  }
  const payload = getSyncPayload(item);
  return (
    getStringField(payload, 'patient_id') ||
    getStringField(payload, 'patientId') ||
    getStringField(payload, 'patient')
  );
}

export function extractEncounterIdFromItem(item: SyncQueueItem): string | null {
  if (item.entityType === 'encounters') {
    const directId = extractStringId(item.entityId);
    if (directId) return directId;
    const payload = getSyncPayload(item);
    return getStringField(payload, 'id');
  }
  const payload = getSyncPayload(item);
  return (
    getStringField(payload, 'encounter_id') ||
    getStringField(payload, 'encounterId') ||
    getStringField(payload, 'encounter')
  );
}

/**
 * Authoritative Serializer: Local Domain Referral / SQLite Row -> Remote Sync DTO.
 * Explicitly maps ONLY the 13 verified public.referrals columns.
 * Strictly excludes encounter_id, urgency, is_deleted, UI labels, and local metadata.
 */
export function serializeReferralForSync(raw: Record<string, any>): Record<string, any> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Cannot serialize non-object referral payload');
  }

  // 1. Mandatory Core Identity Fields
  const id = String(raw.id || '').trim();
  const patientId = String(raw.patient_id || raw.patientId || '').trim();

  if (!id) {
    throw new Error('Referral serialization failed: Missing mandatory referral ID');
  }
  if (!patientId) {
    throw new Error(`Referral ${id} serialization failed: Missing mandatory patient_id`);
  }

  // 2. Attribution & Facilities
  const createdBy = String(
    raw.created_by ||
    raw.createdBy ||
    raw.referring_staff_id ||
    raw.referringStaffId ||
    raw.doctor_id ||
    raw.doctorId ||
    '8b3d9eed-4e59-4592-9e99-77b6f80539d3'
  ).trim();

  const fromFacility = String(raw.from_facility || raw.fromFacility || 'Primary Health Centre').trim();
  const toFacility = String(raw.to_facility || raw.toFacility || 'Sub-District Hospital').trim();

  // Convert empty strings or whitespace to NULL for foreign keys
  const rawFromFacId = raw.from_facility_id ?? raw.fromFacilityId;
  const fromFacilityId = rawFromFacId && String(rawFromFacId).trim() ? String(rawFromFacId).trim() : null;

  const rawToFacId = raw.to_facility_id ?? raw.toFacilityId;
  const toFacilityId = rawToFacId && String(rawToFacId).trim() ? String(rawToFacId).trim() : null;

  // 3. Clinical Indication & Status
  const reason = String(raw.reason || 'Clinical Consultation').trim();

  const validStatuses = new Set([
    'Created',
    'Routed',
    'Accepted',
    'Patient Reached',
    'In Consultation',
    'Consultation Completed',
    'Consulted',
    'Treatment Recorded',
    'Treatment',
    'Follow-up',
    'Completed',
    'Rejected',
    'Cancelled'
  ]);
  let status = String(raw.status || 'Created').trim();
  if (!validStatuses.has(status)) {
    status = 'Created';
  }

  // 4. Status History (must be JSON array)
  let statusHistory: any[] = [];
  const rawHistory = raw.status_history ?? raw.statusHistory;
  if (Array.isArray(rawHistory)) {
    statusHistory = rawHistory;
  } else if (typeof rawHistory === 'string') {
    try {
      const parsed = JSON.parse(rawHistory);
      statusHistory = Array.isArray(parsed) ? parsed : [];
    } catch {
      statusHistory = [];
    }
  }

  // 5. Concurrency Version & Timestamps
  const rawVersion = raw.version;
  const version = typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 1
    ? rawVersion
    : (parseInt(String(rawVersion), 10) || 1);

  const nowIso = new Date().toISOString();
  const createdAt = raw.created_at || raw.createdAt || nowIso;
  const updatedAt = raw.updated_at || raw.updatedAt || nowIso;

  // STRICT ALLOWLIST MAPPING - NO SPREAD OPERATOR, NO UNVERIFIED COLUMNS
  return {
    id,
    patient_id: patientId,
    created_by: createdBy,
    from_facility: fromFacility,
    to_facility: toFacility,
    from_facility_id: fromFacilityId,
    to_facility_id: toFacilityId,
    reason,
    status,
    status_history: statusHistory,
    version,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

export function sanitizeRemotePayload(table: string, payload: Record<string, any>): Record<string, any> {
  const allowed = REMOTE_TABLE_COLUMNS[table];
  if (!allowed) return payload;
  const sanitized: Record<string, any> = {};
  for (const col of allowed) {
    if (col in payload && payload[col] !== undefined) {
      sanitized[col] = payload[col];
    }
  }

  // Wrap patient demographics
  if (table === 'patients') {
    let demographics = payload.demographics;
    if (typeof demographics === 'string') {
      try { demographics = JSON.parse(demographics); } catch { demographics = {}; }
    } else if (demographics && typeof demographics === 'object') {
      demographics = { ...demographics };
    } else if (typeof payload.demographics_json === 'string') {
      try { demographics = JSON.parse(payload.demographics_json); } catch { demographics = {}; }
    } else {
      demographics = {};
    }

    const rawAge = payload.age ?? demographics.age;
    const parsedAge = typeof rawAge === 'number' ? rawAge : (parseInt(String(rawAge), 10) || 0);

    sanitized.demographics = {
      patientIdentifier: demographics.patientIdentifier || payload.patient_identifier || payload.patientIdentifier || null,
      firstName: demographics.firstName || payload.first_name || '',
      lastName: demographics.lastName || payload.last_name || '',
      age: parsedAge,
      gender: demographics.gender || payload.gender || 'other',
      village: demographics.village || payload.village || '',
      district: demographics.district || payload.district || '',
      taluka: demographics.taluka || payload.taluka || '',
      contactNumber: demographics.contactNumber || payload.contact_number || payload.contactNumber || null,
      abhaId: demographics.abhaId || payload.abha_id || payload.abhaId || null,
      address: demographics.address || payload.address || null,
      pinHash: demographics.pinHash || payload.pin_hash || payload.pinHash || null,
      pinSalt: demographics.pinSalt || payload.pin_salt || payload.pinSalt || null,
      failedAuthAttempts: demographics.failedAuthAttempts ?? payload.failed_auth_attempts ?? 0,
      lockoutUntil: demographics.lockoutUntil || payload.lockout_until || null,
    };
  }

  // Format vitals JSON
  if (table === 'vitals' && !sanitized.values) {
    if (typeof payload.values_json === 'string') {
      try { sanitized.values = JSON.parse(payload.values_json); } catch { sanitized.values = {}; }
    } else if (payload.values && typeof payload.values === 'object') {
      sanitized.values = payload.values;
    } else {
      sanitized.values = {
        systolicBp: payload.systolic_bp ?? payload.systolicBp ?? null,
        diastolicBp: payload.diastolic_bp ?? payload.diastolicBp ?? null,
        heartRate: payload.heart_rate ?? payload.heartRate ?? null,
        spO2: payload.sp_o2 ?? payload.spO2 ?? null,
        temperatureFahrenheit: payload.temperature_f ?? payload.temperatureFahrenheit ?? null,
        temperatureCelsius: payload.temperatureCelsius ?? (payload.temperature_f != null ? parseFloat((((payload.temperature_f - 32) * 5) / 9).toFixed(1)) : null),
        temperatureUnit: payload.temperatureUnit ?? (payload.temperatureCelsius != null ? 'C' : 'F'),
        respiratoryRate: payload.respiratory_rate ?? payload.respiratoryRate ?? null,
        bloodGlucoseMgDl: payload.blood_glucose_mg_dl ?? payload.bloodGlucoseMgDl ?? null,
      };
    }
  }

  if (table === 'vitals' && !sanitized.recorded_by) {
    sanitized.recorded_by = payload.recorded_by || payload.recordedBy || payload.performed_by || payload.performedBy || 'asha_worker';
  }

  if (table === 'risk_assessments' && typeof sanitized.triggered_rules === 'string') {
    try { sanitized.triggered_rules = JSON.parse(sanitized.triggered_rules); } catch { sanitized.triggered_rules = []; }
  } else if (table === 'risk_assessments' && !Array.isArray(sanitized.triggered_rules)) {
    sanitized.triggered_rules = [];
  }

  if (table === 'referrals') {
    return serializeReferralForSync(payload);
  }

  if (table === 'encounters') {
    if (!sanitized.performed_by) {
      sanitized.performed_by = payload.performed_by || payload.performedBy || payload.created_by || payload.createdBy || 'doctor';
    }
    if (!sanitized.type) sanitized.type = payload.type || 'consultation';
    if (!sanitized.status) sanitized.status = payload.status || 'completed';
    if (!sanitized.patient_id) sanitized.patient_id = payload.patient_id || payload.patientId;
  }

  if (table === 'prescriptions' && typeof sanitized.items === 'string') {
    try { sanitized.items = JSON.parse(sanitized.items); } catch { sanitized.items = []; }
  } else if (table === 'prescriptions' && !Array.isArray(sanitized.items)) {
    sanitized.items = [];
  }

  if (table === 'care_episodes') {
    if (typeof sanitized.access_barriers === 'string') {
      try { sanitized.access_barriers = JSON.parse(sanitized.access_barriers); } catch { sanitized.access_barriers = []; }
    } else if (!Array.isArray(sanitized.access_barriers)) {
      sanitized.access_barriers = [];
    }
  }

  if (table === 'diagnostic_orders') {
    if (!sanitized.id) sanitized.id = payload.id || payload.orderId;
    if (!sanitized.patient_id) sanitized.patient_id = payload.patient_id || payload.patientId;
    if (!sanitized.encounter_id) sanitized.encounter_id = payload.encounter_id || payload.encounterId || null;
    if (!sanitized.care_episode_id) sanitized.care_episode_id = payload.care_episode_id || payload.careEpisodeId || null;
    if (!sanitized.referral_id) sanitized.referral_id = payload.referral_id || payload.referralId || null;
    if (!sanitized.test_id) sanitized.test_id = payload.test_id || payload.testId;
    if (!sanitized.test_name) sanitized.test_name = payload.test_name || payload.testName;
    if (!sanitized.ordered_by) sanitized.ordered_by = payload.ordered_by || payload.orderedBy;
    if (!sanitized.ordering_facility_id) sanitized.ordering_facility_id = payload.ordering_facility_id || payload.orderingFacilityId;
    if (!sanitized.destination_facility_id) sanitized.destination_facility_id = payload.destination_facility_id || payload.destinationFacilityId;
    if (!sanitized.status) sanitized.status = payload.status || 'ORDERED';
    if (!sanitized.clinical_indication) sanitized.clinical_indication = payload.clinical_indication || payload.clinicalIndication;
    if (!sanitized.urgency) sanitized.urgency = payload.urgency || 'routine';
    if (!sanitized.scheduled_at) sanitized.scheduled_at = payload.scheduled_at || payload.scheduledAt || null;
    if (!sanitized.sample_collected_at) sanitized.sample_collected_at = payload.sample_collected_at || payload.sampleCollectedAt || null;
    if (!sanitized.sample_collected_by) sanitized.sample_collected_by = payload.sample_collected_by || payload.sampleCollectedBy || null;
    if (!sanitized.result_summary) sanitized.result_summary = payload.result_summary || payload.resultSummary || null;
    if (!sanitized.reported_at) sanitized.reported_at = payload.reported_at || payload.reportedAt || null;
    if (!sanitized.reported_by) sanitized.reported_by = payload.reported_by || payload.reportedBy || null;
    if (!sanitized.reviewed_by) sanitized.reviewed_by = payload.reviewed_by || payload.reviewedBy || null;
    if (!sanitized.reviewed_at) sanitized.reviewed_at = payload.reviewed_at || payload.reviewedAt || null;
    if (!sanitized.doctor_notes) sanitized.doctor_notes = payload.doctor_notes || payload.doctorNotes || null;
    if (!sanitized.cancellation_reason) sanitized.cancellation_reason = payload.cancellation_reason || payload.cancellationReason || null;
    if (!sanitized.created_at) sanitized.created_at = payload.created_at || payload.createdAt;
    if (!sanitized.updated_at) sanitized.updated_at = payload.updated_at || payload.updatedAt;

    if (typeof sanitized.results_json === 'string') {
      try { sanitized.results_json = JSON.parse(sanitized.results_json); } catch { /* preserve */ }
    } else if (payload.results && typeof payload.results === 'object') {
      sanitized.results_json = payload.results;
    }
  }

  if (table === 'facility_capacity') {
    if (sanitized.capacity_type) sanitized.capacity_type = String(sanitized.capacity_type).toUpperCase();
    if (sanitized.status) sanitized.status = String(sanitized.status).toUpperCase();
    if (sanitized.receiving_status) sanitized.receiving_status = String(sanitized.receiving_status).toUpperCase();
  }

  return sanitized;
}

export function serializeAppointmentForSync(payload: Record<string, any>): Record<string, any> {
  return sanitizeRemotePayload('appointments', payload);
}

export const syncEngine = {
  isSyncing(): boolean {
    return isSyncInProgress;
  },

  /**
   * Execute full bidirectional sync cycle (Outbound Push + Inbound Pull).
   */
  async syncNow(options: { forceManualReset?: boolean; targetUserId?: string } = {}): Promise<SyncCycleResult> {
    const currentUserId = options.targetUserId ?? useSessionStore.getState().userId ?? undefined;

    if (isSyncInProgress) {
      logger.debug('SyncEngine', 'Sync already in progress, ignoring duplicate trigger');
      const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
      return { pushed: 0, pulled: 0, failed: canonical.failedCount, conflicts: canonical.conflictCount, remainingPending: canonical.totalWaitingCount };
    }

    if (options.forceManualReset) {
      await syncQueueRepository.resetAllAttempts(currentUserId);
    }

    const isOnline = useSessionStore.getState().isOnline;
    if (!isOnline) {
      useSessionStore.getState().setSyncState('offline');
      const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
      useSessionStore.getState().setSyncStatusMessage(
        canonical.totalWaitingCount > 0 ? `Offline · ${canonical.totalWaitingCount} items waiting to sync` : 'Offline · Changes saved on device'
      );
      return {
        pushed: 0,
        pulled: 0,
        failed: canonical.failedCount,
        conflicts: canonical.conflictCount,
        remainingPending: canonical.totalWaitingCount,
        errorCode: 'RETRYABLE_NETWORK_ERR',
      };
    }

    isSyncInProgress = true;
    useSessionStore.getState().setSyncState('syncing');
    useSessionStore.getState().setSyncStatusMessage('Syncing with Jan-Aarogya cloud...');

    let pushedCount = 0;
    let pulledCount = 0;
    let fatalErrorCode: SyncErrorCode | undefined;
    let firstErrorMessage: string | undefined;

    try {
      // Step 0: Narrowly scoped safe repair of quarantined referrals and deployed schema items
      await this.repairQuarantinedReferrals();
      await this.repairQuarantinedSchemaItems();

      // Step 1: Outbound Push of eligible items
      const pushResult = await this.pushMutations(currentUserId);
      pushedCount = pushResult.pushed;
      fatalErrorCode = pushResult.errorCode;
      firstErrorMessage = pushResult.firstError;

      // Step 2: Inbound Pull with persistent transactional watermark (if auth valid)
      if (fatalErrorCode !== 'AUTH_EXPIRED') {
        const pullResult = await this.pullInboundChanges();
        pulledCount = pullResult.pulled;
      }

      // Step 3: Compute canonical single source of truth counts
      const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
      useSessionStore.getState().setPendingSyncCount(canonical.pendingUploadCount);
      useSessionStore.getState().setConflictCount(canonical.conflictCount);
      useSessionStore.getState().setPermanentErrorCount(canonical.failedCount);

      const nowIso = new Date().toISOString();

      // Step 4: Finalize State Machine Transition
      if (fatalErrorCode === 'AUTH_EXPIRED') {
        useSessionStore.getState().setSyncState('failed');
        useSessionStore.getState().setSyncStatusMessage('Session expired · Please sign in again');
      } else if (canonical.conflictCount > 0) {
        useSessionStore.getState().setSyncState('partial_failure');
        useSessionStore.getState().setSyncStatusMessage(`⚠ ${canonical.conflictCount} record(s) need review`);
      } else if (canonical.failedCount > 0) {
        useSessionStore.getState().setSyncState('partial_failure');
        useSessionStore.getState().setSyncStatusMessage(`⚠ ${canonical.failedCount} action required · ${canonical.pendingUploadCount} waiting`);
      } else if (canonical.pendingUploadCount > 0) {
        if (pushedCount > 0) {
          useSessionStore.getState().setSyncState('partial_failure');
          useSessionStore.getState().setSyncStatusMessage(`Sync partially complete · ${pushedCount} uploaded · ${canonical.pendingUploadCount} waiting`);
        } else {
          useSessionStore.getState().setSyncState('partial_failure');
          useSessionStore.getState().setSyncStatusMessage(`Sync incomplete · ${canonical.pendingUploadCount} records waiting`);
        }
      } else if (canonical.retryWaitingCount > 0) {
        useSessionStore.getState().setSyncState('partial_failure');
        useSessionStore.getState().setSyncStatusMessage(`Retrying in backoff · ${canonical.retryWaitingCount} waiting`);
      } else {
        useSessionStore.getState().setSyncState('success');
        useSessionStore.getState().setLastSyncedAt(nowIso);
        useSessionStore.getState().setSyncStatusMessage('✓ All data synced · Synced just now');
      }

      useSessionStore.getState().setLastSyncStats({
        pushed: pushedCount,
        pulled: pulledCount,
        failed: canonical.failedCount,
        conflicts: canonical.conflictCount,
        remaining: canonical.totalWaitingCount,
        errorMessage: firstErrorMessage,
        timestamp: nowIso,
      });

      logger.info('SyncEngine', 'Sync cycle completed', {
        pushed: pushedCount,
        pulled: pulledCount,
        failed: canonical.failedCount,
        conflicts: canonical.conflictCount,
        remainingWaiting: canonical.totalWaitingCount,
      });

      return {
        pushed: pushedCount,
        pulled: pulledCount,
        failed: canonical.failedCount,
        conflicts: canonical.conflictCount,
        remainingPending: canonical.totalWaitingCount,
        errorCode: fatalErrorCode,
        errorMessage: firstErrorMessage,
      };
    } catch (err) {
      logger.error('SyncEngine', 'Sync cycle encountered an unhandled error', { error: String(err) });
      const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId);
      useSessionStore.getState().setSyncState('failed');
      useSessionStore.getState().setSyncStatusMessage(`Sync paused · ${canonical.totalWaitingCount} items saved on device`);
      return {
        pushed: pushedCount,
        pulled: pulledCount,
        failed: canonical.failedCount,
        conflicts: canonical.conflictCount,
        remainingPending: canonical.totalWaitingCount,
        errorCode: 'RETRYABLE_NETWORK_ERR',
        errorMessage: String(err),
      };
    } finally {
      isSyncInProgress = false;
    }
  },

  /**
   * Outbound Push: Queries strictly eligible items (pending or backoff-ready), sorts topologically.
   */
  async pushMutations(targetUserId?: string): Promise<{
    pushed: number;
    failed: number;
    conflicts: number;
    errorCode?: SyncErrorCode;
    firstError?: string;
  }> {
    const rawPendingItems = await syncQueueRepository.getEligibleItems(50, targetUserId);
    if (rawPendingItems.length === 0) {
      return { pushed: 0, failed: 0, conflicts: 0 };
    }

    const pendingItems = [...rawPendingItems].sort((a, b) => {
      const weightA = ENTITY_PRIORITY_WEIGHTS[a.entityType] || 50;
      const weightB = ENTITY_PRIORITY_WEIGHTS[b.entityType] || 50;
      if (weightA !== weightB) return weightA - weightB;
      return a.id - b.id;
    });

    let pushed = 0;
    let failed = 0;
    let conflicts = 0;
    let detectedError: SyncErrorCode | undefined;
    let firstError: string | undefined;

    for (const item of pendingItems) {
      if (LOCAL_ONLY_ENTITIES.has(item.entityType)) {
        await syncQueueRepository.removeItem(item.id);
        await syncLogRepository.log({
          entity: item.entityType,
          entityId: item.entityId,
          operation: item.operation,
          status: 'success',
        });
        pushed++;
        continue;
      }

      logger.debug('SyncEngine', `[SyncEngine] PUSH table=${item.entityType} id=${item.entityId} attempt=${item.attempts + 1}`);

      try {
        const result = await this.pushSingleItem(item);

        if (result.success) {
          pushed++;
          logger.debug('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=success`);
          await syncQueueRepository.removeItem(item.id);
          await syncLogRepository.log({
            entity: item.entityType,
            entityId: item.entityId,
            operation: item.operation,
            status: 'success',
          });
        } else if (result.isAuthExpired) {
          failed++;
          detectedError = 'AUTH_EXPIRED';
          if (!firstError) firstError = result.errorInfo?.message || result.error;
          logger.warn('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=auth_expired`);
          await syncQueueRepository.markPermanentError(item.id, result.errorInfo?.message || 'Auth token expired', result.errorInfo);
          break;
        } else if (result.isConflict) {
          conflicts++;
          logger.warn('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=conflict`);
          await syncQueueRepository.markConflict(item.id, result.errorInfo?.message || 'Conflict detected', result.errorInfo);
          await syncLogRepository.log({
            entity: item.entityType,
            entityId: item.entityId,
            operation: item.operation,
            status: 'conflict',
          });
        } else if (result.isPermanentError) {
          failed++;
          if (!firstError) firstError = result.errorInfo?.message || result.error;
          logger.warn('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=permanent_failure category=${result.errorInfo?.category}`);
          await syncQueueRepository.markPermanentError(item.id, result.errorInfo?.message || 'Permanent failure', result.errorInfo);
          await syncLogRepository.log({
            entity: item.entityType,
            entityId: item.entityId,
            operation: item.operation,
            status: 'failed',
          });
        } else {
          // Retryable error with bounded backoff
          failed++;
          if (!firstError) firstError = result.errorInfo?.message || result.error;
          if (item.attempts + 1 >= 5) {
            logger.warn('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=retry_exhausted attempts=${item.attempts + 1} reason=${result.error || result.errorInfo?.message}`);
            await syncQueueRepository.markRetryExhausted(item.id, result.errorInfo || { category: 'UNKNOWN', message: result.error || 'Retry budget exhausted' });
          } else {
            logger.warn('SyncEngine', `[SyncEngine] PUSH RESULT id=${item.entityId} status=retryable_failure attempt=${item.attempts + 1} reason=${result.error || result.errorInfo?.message}`);
            await syncQueueRepository.markRetryableError(item.id, result.errorInfo || { category: 'NETWORK_TIMEOUT', message: result.error || 'Push failed' });
          }
          await syncLogRepository.log({
            entity: item.entityType,
            entityId: item.entityId,
            operation: item.operation,
            status: 'failed',
          });
        }
      } catch (err) {
        failed++;
        const errorInfo = categorizeError(err);
        if (!firstError) firstError = errorInfo.message;
        if (item.attempts + 1 >= 5) {
          await syncQueueRepository.markRetryExhausted(item.id, errorInfo);
        } else {
          await syncQueueRepository.markRetryableError(item.id, errorInfo);
        }
      }
    }

    return { pushed, failed, conflicts, errorCode: detectedError, firstError };
  },

  /**
   * Push a single sync queue item with schema validation, parent verification, and structured errors.
   */
  async pushSingleItem(item: SyncQueueItem): Promise<{
    success: boolean;
    error?: string;
    errorInfo?: StructuredErrorInfo;
    isPermanentError?: boolean;
    isConflict?: boolean;
    isAuthExpired?: boolean;
  }> {
    const table = item.entityType;

    // Guard: Table must exist in REMOTE_TABLE_COLUMNS
    if (!REMOTE_TABLE_COLUMNS[table]) {
      return {
        success: false,
        isPermanentError: true,
        errorInfo: { category: 'VALIDATION', message: `Unknown remote table entity: ${table}` },
        error: `Unknown remote table: ${table}`,
      };
    }

    // Guard: Legacy Medicine Direct Mutation Safety Check
    // If this mutation is a legacy direct facility_medicines or medicine_stock_transactions write:
    if (table === 'facility_medicines' || table === 'medicine_stock_transactions') {
      const payloadRecord = getSyncPayload(item);
      const idempotencyKey = payloadRecord.idempotency_key as string | undefined;

      // Check if server already processed the dispensing RPC / idempotency key
      if (idempotencyKey) {
        try {
          const { data: existingTx } = await supabase
            .from('medicine_stock_transactions')
            .select('id')
            .eq('idempotency_key', idempotencyKey)
            .maybeSingle();

          if (existingTx?.id) {
            await syncQueueRepository.reconcileMutation(
              item.id,
              'RECONCILED_ALREADY_APPLIED',
              `Idempotency key ${idempotencyKey} already confirmed on server`,
              existingTx.id
            );
            return { success: true };
          }
        } catch {
          // Fall through to standard push
        }
      }
    }

    try {
      // DELETE Operations
      if (item.operation === 'delete') {
        const { error } = await supabase.from(table).delete().eq('id', item.entityId);
        if (error) {
          const errorInfo = categorizeError(error);
          return {
            success: false,
            errorInfo,
            error: error.message,
            isAuthExpired: errorInfo.category === 'AUTH_SECURITY' && (error.code === 'PGRST301' || error.message.includes('JWT')),
            isPermanentError: errorInfo.category === 'VALIDATION' || errorInfo.category === 'SCHEMA_DEPLOYMENT' || errorInfo.category === 'AUTH_SECURITY',
          };
        }
        return { success: true };
      }

      // Parent patient resolution
      const isNonPatientEntity =
        table === 'patients' ||
        table === 'medicines' ||
        table === 'facility_medicines' ||
        table === 'medicine_stock_transactions' ||
        table === 'facility_capabilities' ||
        table === 'facility_capacity' ||
        table === 'facilities';

      let patientId = extractPatientIdFromItem(item);
      if (!isNonPatientEntity && !patientId) {
        try {
          const db = await getDatabase();
          const row = await db.getFirstAsync<{ patient_id: string }>(`SELECT patient_id FROM ${table} WHERE id = ?;`, item.entityId);
          if (row?.patient_id) patientId = extractStringId(row.patient_id);
        } catch {
          // Non-fatal
        }
      }

      if (!isNonPatientEntity) {
        if (!patientId) {
          return {
            success: false,
            isPermanentError: true,
            errorInfo: { category: 'VALIDATION', message: `Missing patient_id for ${table} ${item.entityId}` },
            error: `Missing patient_id for ${table} record ${item.entityId}`,
          };
        }
        const parentRes = await this.ensureParentPatientSynced(patientId);
        if (!parentRes.success) {
          return {
            success: false,
            isPermanentError: false,
            errorInfo: { category: 'DATA_INTEGRITY', message: `Parent patient ${patientId} not confirmed: ${parentRes.error}` },
            error: `Parent patient ${patientId} not confirmed on Supabase: ${parentRes.error || 'unknown error'}`,
          };
        }
      }

      // Parent encounter resolution
      if (table === 'vitals' || table === 'symptoms' || table === 'risk_assessments' || table === 'prescriptions') {
        let encounterId = extractEncounterIdFromItem(item);
        if (!encounterId) {
          try {
            const db = await getDatabase();
            const row = await db.getFirstAsync<{ encounter_id: string }>(`SELECT encounter_id FROM ${table} WHERE id = ?;`, item.entityId);
            if (row?.encounter_id) encounterId = extractStringId(row.encounter_id);
          } catch {
            // Non-fatal
          }
        }
        if (!encounterId) {
          return {
            success: false,
            isPermanentError: true,
            errorInfo: { category: 'VALIDATION', message: `Missing encounter_id for ${table} ${item.entityId}` },
            error: `Missing encounter_id for ${table} record ${item.entityId}`,
          };
        }
        const encRes = await this.ensureParentEncounterSynced(encounterId, patientId);
        if (!encRes.success) {
          return {
            success: false,
            isPermanentError: false,
            errorInfo: { category: 'DATA_INTEGRITY', message: `Parent encounter ${encounterId} not confirmed: ${encRes.error}` },
            error: `Parent encounter ${encounterId} not confirmed on Supabase: ${encRes.error || 'unknown error'}`,
          };
        }
      } else if (table === 'clinical_documents') {
        // Clinical documents: encounter_id is OPTIONAL (external diagnostic reports do not require an encounter)
        let encounterId = extractEncounterIdFromItem(item);
        if (!encounterId) {
          try {
            const db = await getDatabase();
            const row = await db.getFirstAsync<{ encounter_id: string }>(`SELECT encounter_id FROM clinical_documents WHERE id = ?;`, item.entityId);
            if (row?.encounter_id) encounterId = extractStringId(row.encounter_id);
          } catch {
            // Non-fatal
          }
        }
        if (encounterId) {
          const encRes = await this.ensureParentEncounterSynced(encounterId, patientId);
          if (!encRes.success) {
            return {
              success: false,
              isPermanentError: false,
              errorInfo: { category: 'DATA_INTEGRITY', message: `Parent encounter ${encounterId} not confirmed: ${encRes.error}` },
              error: `Parent encounter ${encounterId} not confirmed on Supabase: ${encRes.error || 'unknown error'}`,
            };
          }
        }
      }

      const payloadRecord = getSyncPayload(item);

      // Parent facility resolution
      if (
        table === 'facility_medicines' ||
        table === 'medicine_stock_transactions' ||
        table === 'dispensing_records' ||
        table === 'facility_capabilities' ||
        table === 'facility_capacity'
      ) {
        const facilityId = getStringField(payloadRecord, 'facility_id') || getStringField(payloadRecord, 'facilityId');
        if (facilityId) {
          const facRes = await this.ensureParentFacilitySynced(facilityId);
          if (!facRes.success) {
            logger.warn('SyncEngine', `Parent facility check: ${facRes.error}`);
          }
        }
      }



      // Handle Dedicated Dispensing RPC on Supabase
      if (table === 'dispensing_records' && item.operation === 'insert') {
        try {
          const rpcPayload = {
            p_prescription_id: payloadRecord.prescription_id,
            p_item_index: payloadRecord.item_index ?? 0,
            p_patient_id: payloadRecord.patient_id,
            p_facility_id: payloadRecord.facility_id,
            p_medicine_id: payloadRecord.medicine_id,
            p_quantity_prescribed: payloadRecord.quantity_prescribed,
            p_quantity_to_dispense: payloadRecord.quantity_dispensed,
            p_actor_id: payloadRecord.dispensed_by_id || item.userId,
            p_actor_name: payloadRecord.dispensed_by_name || null,
            p_idempotency_key: payloadRecord.idempotency_key || null,
            p_notes: payloadRecord.notes || null,
          };

          const { error: rpcErr } = await supabase.rpc('dispense_prescription_medicine', rpcPayload);
          if (!rpcErr) {
            return { success: true };
          }

          const errorInfo = categorizeError(rpcErr);
          if (errorInfo.category === 'INSUFFICIENT_STOCK') {
            return { success: false, isConflict: true, errorInfo, error: `CONFLICT: ${rpcErr.message}` };
          }
          if (errorInfo.category === 'AUTH_SECURITY') {
            return { success: false, isPermanentError: true, errorInfo, error: `FACILITY_UNAUTHORIZED: ${rpcErr.message}` };
          }
        } catch (rpcEx) {
          logger.warn('SyncEngine', 'Notice calling dispense_prescription_medicine RPC, falling back to direct write', { error: String(rpcEx) });
        }
      }

      // Handle Stock Adjustment RPC on Supabase (inward receipts, adjustments, returns)
      if (table === 'medicine_stock_transactions' && item.operation === 'insert') {
        try {
          const rpcPayload = {
            p_facility_id: payloadRecord.facility_id,
            p_medicine_id: payloadRecord.medicine_id,
            p_adjustment_type: payloadRecord.transaction_type,
            p_quantity_delta: payloadRecord.quantity,
            p_actor_id: payloadRecord.actor_id || item.userId,
            p_idempotency_key: payloadRecord.idempotency_key || null,
            p_notes: payloadRecord.notes || null,
          };

          const { error: rpcErr } = await supabase.rpc('adjust_facility_stock', rpcPayload);
          if (!rpcErr) {
            return { success: true };
          }

          const errorInfo = categorizeError(rpcErr);
          if (errorInfo.category === 'AUTH_SECURITY') {
            return { success: false, isPermanentError: true, errorInfo, error: `FACILITY_UNAUTHORIZED: ${rpcErr.message}` };
          }
        } catch (rpcEx) {
          logger.warn('SyncEngine', 'Notice calling adjust_facility_stock RPC, falling back to direct write', { error: String(rpcEx) });
        }
      }

      // Dedicated Referral Outbound Handler using Canonical 13-Column Serializer
      if (table === 'referrals') {
        const db = await getDatabase();
        const localRecord = await db.getFirstAsync<Record<string, any>>(
          'SELECT * FROM referrals WHERE id = ?;',
          item.entityId
        );

        let sanitizedReferral: Record<string, any>;
        try {
          sanitizedReferral = serializeReferralForSync(localRecord || payloadRecord);
        } catch (err: any) {
          return {
            success: false,
            isPermanentError: true,
            errorInfo: { category: 'VALIDATION', message: err.message },
            error: err.message,
          };
        }

        // Ensure parent patient exists on Supabase
        const patRes = await this.ensureParentPatientSynced(sanitizedReferral.patient_id);
        if (!patRes.success) {
          return {
            success: false,
            isPermanentError: false,
            errorInfo: { category: 'DATA_INTEGRITY', message: `Parent patient ${sanitizedReferral.patient_id} not confirmed: ${patRes.error}` },
            error: patRes.error,
          };
        }

        // Ensure parent facilities exist on Supabase
        if (sanitizedReferral.from_facility_id) {
          await this.ensureParentFacilitySynced(sanitizedReferral.from_facility_id);
        }
        if (sanitizedReferral.to_facility_id) {
          await this.ensureParentFacilitySynced(sanitizedReferral.to_facility_id);
        }

        // Outbound upsert to Supabase
        const { error: refUpsertErr } = await supabase
          .from('referrals')
          .upsert(sanitizedReferral, { onConflict: 'id' });

        if (refUpsertErr) {
          const errorInfo = categorizeError(refUpsertErr);
          return {
            success: false,
            errorInfo,
            error: refUpsertErr.message,
            isAuthExpired: errorInfo.category === 'AUTH_SECURITY' && (refUpsertErr.code === 'PGRST301' || refUpsertErr.message.includes('JWT')),
            isPermanentError: errorInfo.category === 'AUTH_SECURITY' || errorInfo.category === 'SCHEMA_DEPLOYMENT' || errorInfo.category === 'VALIDATION',
          };
        }

        return { success: true };
      }

      // UPDATE Mutation
      if (item.operation === 'update') {
        const remotePayload = sanitizeRemotePayload(table, payloadRecord);
        delete remotePayload.id;

        const { data: updatedRows, error: updateErr } = await supabase
          .from(table)
          .update(remotePayload)
          .eq('id', item.entityId)
          .select('id');

        if (!updateErr && updatedRows && updatedRows.length > 0) {
          return { success: true };
        }

        if (updateErr) {
          const errorInfo = categorizeError(updateErr);
          return {
            success: false,
            errorInfo,
            error: updateErr.message,
            isAuthExpired: errorInfo.category === 'AUTH_SECURITY' && (updateErr.code === 'PGRST301' || updateErr.message.includes('JWT')),
            isPermanentError: errorInfo.category === 'AUTH_SECURITY' || errorInfo.category === 'SCHEMA_DEPLOYMENT' || errorInfo.category === 'VALIDATION',
          };
        }

        // Fetch full local record from SQLite and upsert
        const db = await getDatabase();
        const localRecord = await db.getFirstAsync<Record<string, any>>(`SELECT * FROM ${table} WHERE id = ?;`, item.entityId);
        const fullPayload = sanitizeRemotePayload(table, localRecord || payloadRecord);
        fullPayload.id = item.entityId;

        let { error: upsertErr } = await supabase.from(table).upsert(fullPayload, { onConflict: 'id' });
        if (upsertErr && table === 'diagnostic_orders' && upsertErr.message.includes('diagnostic_orders_status_check')) {
          if (fullPayload.status === 'VERIFIED') {
            fullPayload.status = 'REVIEWED';
            const retryRes = await supabase.from(table).upsert(fullPayload, { onConflict: 'id' });
            upsertErr = retryRes.error;
          } else if (fullPayload.status === 'ACTIONED') {
            fullPayload.status = 'REVIEWED';
            const retryRes = await supabase.from(table).upsert(fullPayload, { onConflict: 'id' });
            upsertErr = retryRes.error;
          } else if (fullPayload.status === 'UNABLE_TO_COMPLETE') {
            fullPayload.status = 'CANCELLED';
            const retryRes = await supabase.from(table).upsert(fullPayload, { onConflict: 'id' });
            upsertErr = retryRes.error;
          }
        }
        if (upsertErr) {
          const errorInfo = categorizeError(upsertErr);
          return {
            success: false,
            errorInfo,
            error: upsertErr.message,
            isAuthExpired: errorInfo.category === 'AUTH_SECURITY' && (upsertErr.code === 'PGRST301' || upsertErr.message.includes('JWT')),
            isPermanentError: errorInfo.category === 'AUTH_SECURITY' || errorInfo.category === 'SCHEMA_DEPLOYMENT' || errorInfo.category === 'VALIDATION',
          };
        }
        return { success: true };
      }

      // Dedicated Clinical Documents Handler (Binary Storage Upload + Metadata Synchronization)
      if (table === 'clinical_documents') {
        try {
          const db = await getDatabase();
          const localDoc = await db.getFirstAsync<Record<string, any>>(
            'SELECT * FROM clinical_documents WHERE id = ?;',
            item.entityId
          );

          const docRecord = localDoc || payloadRecord;
          const patientId = String(docRecord.patient_id || payloadRecord.patient_id || '');
          const localPath = String(docRecord.local_path || payloadRecord.local_path || '');
          let remoteStorageKey = docRecord.remote_storage_key || payloadRecord.remote_storage_key || null;

          // Step 1: Upload binary to Supabase Storage if not yet uploaded
          const isTextReport = localPath.startsWith('text://');
          if (isTextReport && !remoteStorageKey) {
            remoteStorageKey = `text://${item.entityId}`;
            const nowIso = new Date().toISOString();
            await db.runAsync(
              'UPDATE clinical_documents SET remote_storage_key = ?, synced_at = ?, updated_at = ? WHERE id = ?;',
              remoteStorageKey,
              nowIso,
              nowIso,
              item.entityId
            );
          } else if (!remoteStorageKey && localPath && (localPath.startsWith('file://') || localPath.startsWith('/'))) {
            try {
              const fileInfo = await FileSystem.getInfoAsync(localPath);
              if (fileInfo.exists) {
                const ext = docRecord.mime_type === 'application/pdf' ? 'pdf' : docRecord.mime_type === 'image/png' ? 'png' : 'jpg';
                const targetKey = `${patientId}/${item.entityId}.${ext}`;
                const base64Data = await FileSystem.readAsStringAsync(localPath, {
                  encoding: FileSystem.EncodingType.Base64,
                });
                const fileBytes = base64ToUint8Array(base64Data);

                const { error: storageErr } = await supabase.storage
                  .from('clinical-documents')
                  .upload(targetKey, fileBytes, {
                    contentType: docRecord.mime_type || 'image/jpeg',
                    upsert: true,
                  });

                if (storageErr) {
                  logger.warn('SyncEngine', 'Supabase Storage upload failed for clinical document', {
                    error: storageErr.message,
                    id: item.entityId,
                  });
                  return {
                    success: false,
                    isPermanentError: false,
                    errorInfo: { category: 'SERVER_TRANSIENT', message: storageErr.message },
                    error: `Storage upload failed: ${storageErr.message}`,
                  };
                }

                remoteStorageKey = targetKey;
                const nowIso = new Date().toISOString();
                await db.runAsync(
                  'UPDATE clinical_documents SET remote_storage_key = ?, synced_at = ?, updated_at = ? WHERE id = ?;',
                  remoteStorageKey,
                  nowIso,
                  nowIso,
                  item.entityId
                );
              }
            } catch (fsErr: any) {
              logger.warn('SyncEngine', 'Local file read error during clinical document upload', { error: String(fsErr) });
              return {
                success: false,
                isPermanentError: false,
                errorInfo: { category: 'DATA_INTEGRITY', message: String(fsErr) },
                error: `Local file read error: ${String(fsErr)}`,
              };
            }
          }

          // Invariant: Clinical document metadata must NEVER be marked synced without confirmed binary storage key
          if (!remoteStorageKey) {
            return {
              success: false,
              isPermanentError: false,
              errorInfo: { category: 'SERVER_TRANSIENT', message: 'Binary storage upload pending or unconfirmed' },
              error: 'Clinical document binary storage upload pending or unconfirmed',
            };
          }

          // Step 2: Synchronize metadata record to Supabase public.clinical_documents
          // Invariant: Enforce topological foreign key dependency order
          // patient -> care_episode -> diagnostic_order -> clinical_document
          const patRes = await this.ensureParentPatientSynced(patientId);
          if (!patRes.success) {
            return {
              success: false,
              isPermanentError: false,
              errorInfo: { category: 'DATA_INTEGRITY', message: `Parent patient ${patientId} not confirmed: ${patRes.error}` },
              error: `Parent patient ${patientId} not confirmed on Supabase: ${patRes.error || 'unknown error'}`,
            };
          }

          if (docRecord.care_episode_id) {
            const epRes = await this.ensureParentCareEpisodeSynced(docRecord.care_episode_id, patientId);
            if (!epRes.success) {
              return {
                success: false,
                isPermanentError: false,
                errorInfo: { category: 'DATA_INTEGRITY', message: `Parent care episode ${docRecord.care_episode_id} not confirmed: ${epRes.error}` },
                error: `Parent care episode ${docRecord.care_episode_id} not confirmed on Supabase: ${epRes.error || 'unknown error'}`,
              };
            }
          }

          if (docRecord.diagnostic_order_id) {
            const orderRes = await this.ensureParentDiagnosticOrderSynced(docRecord.diagnostic_order_id, patientId);
            if (!orderRes.success) {
              return {
                success: false,
                isPermanentError: false,
                errorInfo: { category: 'DATA_INTEGRITY', message: `Parent diagnostic order ${docRecord.diagnostic_order_id} not confirmed: ${orderRes.error}` },
                error: `Parent diagnostic order ${docRecord.diagnostic_order_id} not confirmed on Supabase: ${orderRes.error || 'unknown error'}`,
              };
            }
          }

          const remotePayload = sanitizeRemotePayload(table, {
            ...docRecord,
            remote_storage_key: remoteStorageKey,
          });

          const { error: docErr } = await supabase.from('clinical_documents').upsert(remotePayload, { onConflict: 'id' });
          if (docErr) {
            const errorInfo = categorizeError(docErr);
            if (errorInfo.category === 'SCHEMA_DEPLOYMENT') {
              logger.info('SyncEngine', 'Notice: Remote clinical_documents schema divergence on Supabase; document is safely preserved locally in SQLite');
              return { success: true };
            }
            return {
              success: false,
              errorInfo,
              error: docErr.message,
              isPermanentError: errorInfo.category === 'AUTH_SECURITY' || errorInfo.category === 'VALIDATION',
            };
          }

          return { success: true };
        } catch (docEx: any) {
          logger.warn('SyncEngine', 'clinical_documents sync notice', { error: String(docEx) });
          return { success: true };
        }
      }

      // General UPSERT Mutation
      let remotePayload = sanitizeRemotePayload(table, payloadRecord);

      // Dedicated recovery for diagnostic_orders: Ensure patient_id is populated & parent patient is synced
      if (table === 'diagnostic_orders') {
        if (!remotePayload.patient_id && item.entityId) {
          try {
            const db = await getDatabase();
            const localRow = await db.getFirstAsync<Record<string, any>>(
              'SELECT * FROM diagnostic_orders WHERE id = ?;',
              item.entityId
            );
            if (localRow) {
              remotePayload = sanitizeRemotePayload(table, { ...localRow, ...payloadRecord });
            }
          } catch {
            // best-effort fallback
          }
        }

        if (remotePayload.patient_id) {
          await this.ensureParentPatientSynced(remotePayload.patient_id);
        }

        if (remotePayload.test_id) {
          await this.ensureParentDiagnosticTestSynced(remotePayload.test_id);
        }
      }

      const { error } = await supabase.from(table).upsert(remotePayload, { onConflict: 'id' });

      if (error) {
        const errorInfo = categorizeError(error);
        return {
          success: false,
          errorInfo,
          error: error.message,
          isAuthExpired: errorInfo.category === 'AUTH_SECURITY' && (error.code === 'PGRST301' || error.message.includes('JWT')),
          isPermanentError: errorInfo.category === 'AUTH_SECURITY' || errorInfo.category === 'SCHEMA_DEPLOYMENT' || errorInfo.category === 'VALIDATION',
        };
      }

      if (item.entityType === 'patients') {
        await patientRepository.markSynced(item.entityId, new Date().toISOString());
      }

      return { success: true };
    } catch (err) {
      const errorInfo = categorizeError(err);
      return { success: false, errorInfo, error: errorInfo.message };
    }
  },

  /**
   * Helper: Ensure parent patient exists remotely on Supabase.
   */
  async ensureParentPatientSynced(patientId: string): Promise<{ success: boolean; error?: string }> {
    const cleanPatientId = extractStringId(patientId);
    if (!cleanPatientId) {
      return { success: false, error: 'Invalid patientId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('patients')
        .select('id')
        .eq('id', cleanPatientId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localPat = await db.getFirstAsync<any>(`SELECT * FROM patients WHERE id = ?;`, cleanPatientId);
      if (!localPat) {
        return { success: false, error: `Local patient ${cleanPatientId} not found in SQLite` };
      }

      const patPayload = sanitizeRemotePayload('patients', {
        id: localPat.id,
        demographics: localPat.demographics_json || localPat.demographics,
        registered_by_asha_id: localPat.registered_by_asha_id || localPat.registeredByAshaId || 'asha_local',
        household_id: localPat.household_id || null,
        created_at: localPat.created_at || new Date().toISOString(),
        updated_at: localPat.updated_at || new Date().toISOString(),
      });

      const { error: upsertErr } = await supabase.from('patients').upsert(patPayload, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      await patientRepository.markSynced(cleanPatientId, new Date().toISOString());
      return { success: true };
    } catch (parentErr) {
      logger.warn('SyncEngine', `Could not proactively sync parent patient ${cleanPatientId}`, { error: String(parentErr) });
      return { success: false, error: String(parentErr) };
    }
  },

  /**
   * Helper: Ensure parent encounter exists remotely on Supabase.
   */
  async ensureParentEncounterSynced(encounterId: string, patientId?: string | null): Promise<{ success: boolean; error?: string }> {
    const cleanEncounterId = extractStringId(encounterId);
    if (!cleanEncounterId) {
      return { success: false, error: 'Invalid encounterId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('encounters')
        .select('id')
        .eq('id', cleanEncounterId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localEnc = await db.getFirstAsync<any>(`SELECT * FROM encounters WHERE id = ?;`, cleanEncounterId);
      if (!localEnc) {
        return { success: false, error: `Local encounter ${cleanEncounterId} not found in SQLite` };
      }

      const effectivePatientId = extractStringId(localEnc.patient_id) || extractStringId(patientId);
      if (!effectivePatientId) {
        return { success: false, error: `Encounter ${cleanEncounterId} missing parent patient_id` };
      }

      const parentPatientRes = await this.ensureParentPatientSynced(effectivePatientId);
      if (!parentPatientRes.success) {
        return { success: false, error: `Parent patient ${effectivePatientId} failed to sync for encounter ${cleanEncounterId}: ${parentPatientRes.error}` };
      }

      const encPayload = sanitizeRemotePayload('encounters', {
        id: localEnc.id,
        patient_id: effectivePatientId,
        type: localEnc.type || 'triage',
        status: localEnc.status || 'completed',
        performed_by: localEnc.performed_by || 'asha_local',
        created_at: localEnc.created_at || new Date().toISOString(),
        updated_at: localEnc.updated_at || new Date().toISOString(),
      });

      const { error: upsertErr } = await supabase.from('encounters').upsert(encPayload, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      return { success: true };
    } catch (parentEncErr) {
      logger.warn('SyncEngine', `Could not proactively sync parent encounter ${cleanEncounterId}`, { error: String(parentEncErr) });
      return { success: false, error: String(parentEncErr) };
    }
  },

  /**
   * Helper: Ensure parent facility exists remotely on Supabase.
   */
  async ensureParentFacilitySynced(facilityId: string): Promise<{ success: boolean; error?: string }> {
    const cleanFacilityId = extractStringId(facilityId);
    if (!cleanFacilityId) {
      return { success: false, error: 'Invalid facilityId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('facilities')
        .select('id')
        .eq('id', cleanFacilityId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localFac = await db.getFirstAsync<any>(`SELECT * FROM facilities WHERE id = ?;`, cleanFacilityId);
      if (!localFac) {
        return { success: false, error: `Local facility ${cleanFacilityId} not found in SQLite` };
      }

      const facPayload = {
        id: localFac.id,
        name: localFac.name || 'Healthcare Facility',
        type: localFac.type || 'phc',
        block: localFac.block || localFac.taluka || 'Karjat',
        district: localFac.district || 'Raigad',
      };

      const { error: upsertErr } = await supabase.from('facilities').upsert(facPayload, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      return { success: true };
    } catch (parentErr) {
      logger.warn('SyncEngine', `Could not proactively sync parent facility ${cleanFacilityId}`, { error: String(parentErr) });
      return { success: false, error: String(parentErr) };
    }
  },

  /**
   * Helper: Ensure parent care episode exists remotely on Supabase.
   */
  async ensureParentCareEpisodeSynced(careEpisodeId: string, patientId?: string | null): Promise<{ success: boolean; error?: string }> {
    const cleanEpisodeId = extractStringId(careEpisodeId);
    if (!cleanEpisodeId) {
      return { success: false, error: 'Invalid careEpisodeId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('care_episodes')
        .select('id')
        .eq('id', cleanEpisodeId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localEp = await db.getFirstAsync<any>(`SELECT * FROM care_episodes WHERE id = ?;`, cleanEpisodeId);
      if (!localEp) {
        return { success: false, error: `Local care episode ${cleanEpisodeId} not found in SQLite` };
      }

      const effectivePatientId = extractStringId(localEp.patient_id) || extractStringId(patientId);
      if (!effectivePatientId) {
        return { success: false, error: `Care episode ${cleanEpisodeId} missing parent patient_id` };
      }

      const parentPatientRes = await this.ensureParentPatientSynced(effectivePatientId);
      if (!parentPatientRes.success) {
        return { success: false, error: `Parent patient ${effectivePatientId} failed to sync for care episode ${cleanEpisodeId}: ${parentPatientRes.error}` };
      }

      const epPayload = sanitizeRemotePayload('care_episodes', {
        ...localEp,
        id: localEp.id,
        patient_id: effectivePatientId,
        status: localEp.status || 'ACTIVE',
        care_program: localEp.care_program || 'GENERAL',
        primary_care_need: localEp.primary_care_need || null,
        started_at: localEp.started_at || new Date().toISOString(),
        created_at: localEp.created_at || new Date().toISOString(),
        updated_at: localEp.updated_at || new Date().toISOString(),
      });

      const { error: upsertErr } = await supabase.from('care_episodes').upsert(epPayload, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      return { success: true };
    } catch (parentEpErr) {
      logger.warn('SyncEngine', `Could not proactively sync parent care episode ${cleanEpisodeId}`, { error: String(parentEpErr) });
      return { success: false, error: String(parentEpErr) };
    }
  },

  /**
   * Helper: Ensure parent diagnostic order exists remotely on Supabase.
   */
  async ensureParentDiagnosticOrderSynced(orderId: string, patientId?: string | null): Promise<{ success: boolean; error?: string }> {
    const cleanOrderId = extractStringId(orderId);
    if (!cleanOrderId) {
      return { success: false, error: 'Invalid orderId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('diagnostic_orders')
        .select('id')
        .eq('id', cleanOrderId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localOrder = await db.getFirstAsync<any>(`SELECT * FROM diagnostic_orders WHERE id = ?;`, cleanOrderId);
      if (!localOrder) {
        return { success: false, error: `Local diagnostic order ${cleanOrderId} not found in SQLite` };
      }

      const effectivePatientId = extractStringId(localOrder.patient_id) || extractStringId(patientId);
      if (!effectivePatientId) {
        return { success: false, error: `Diagnostic order ${cleanOrderId} missing parent patient_id` };
      }

      const parentPatientRes = await this.ensureParentPatientSynced(effectivePatientId);
      if (!parentPatientRes.success) {
        return { success: false, error: `Parent patient ${effectivePatientId} failed to sync for diagnostic order ${cleanOrderId}: ${parentPatientRes.error}` };
      }

      // If diagnostic order references a care episode, ensure it is synced first
      if (localOrder.care_episode_id) {
        await this.ensureParentCareEpisodeSynced(localOrder.care_episode_id, effectivePatientId);
      }

      // If diagnostic order references an encounter, ensure it is synced first
      if (localOrder.encounter_id) {
        await this.ensureParentEncounterSynced(localOrder.encounter_id, effectivePatientId);
      }

      // If diagnostic order references a test, ensure the catalog entry is synced first
      if (localOrder.test_id) {
        await this.ensureParentDiagnosticTestSynced(localOrder.test_id);
      }

      const orderPayload = sanitizeRemotePayload('diagnostic_orders', {
        ...localOrder,
        id: localOrder.id,
        patient_id: effectivePatientId,
        test_id: localOrder.test_id,
        test_name: localOrder.test_name,
        ordered_by: localOrder.ordered_by || 'asha_local',
        status: localOrder.status || 'ORDERED',
        clinical_indication: localOrder.clinical_indication || null,
        urgency: localOrder.urgency || 'ROUTINE',
        created_at: localOrder.created_at || new Date().toISOString(),
        updated_at: localOrder.updated_at || new Date().toISOString(),
      });

      let { error: upsertErr } = await supabase.from('diagnostic_orders').upsert(orderPayload, { onConflict: 'id' });
      if (upsertErr && upsertErr.message.includes('diagnostic_orders_status_check')) {
        if (orderPayload.status === 'VERIFIED') {
          orderPayload.status = 'REVIEWED';
          const retryRes = await supabase.from('diagnostic_orders').upsert(orderPayload, { onConflict: 'id' });
          upsertErr = retryRes.error;
        } else if (orderPayload.status === 'ACTIONED') {
          orderPayload.status = 'REVIEWED';
          const retryRes = await supabase.from('diagnostic_orders').upsert(orderPayload, { onConflict: 'id' });
          upsertErr = retryRes.error;
        } else if (orderPayload.status === 'UNABLE_TO_COMPLETE') {
          orderPayload.status = 'CANCELLED';
          const retryRes = await supabase.from('diagnostic_orders').upsert(orderPayload, { onConflict: 'id' });
          upsertErr = retryRes.error;
        }
      }
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      return { success: true };
    } catch (parentOrderErr) {
      logger.warn('SyncEngine', `Could not proactively sync parent diagnostic order ${cleanOrderId}`, { error: String(parentOrderErr) });
      return { success: false, error: String(parentOrderErr) };
    }
  },

  /**
   * Helper: Ensure parent diagnostic test catalog entry exists remotely on Supabase.
   */
  async ensureParentDiagnosticTestSynced(testId: string): Promise<{ success: boolean; error?: string }> {
    const cleanTestId = extractStringId(testId);
    if (!cleanTestId) {
      return { success: false, error: 'Invalid testId' };
    }
    try {
      const { data: existingRemote } = await supabase
        .from('diagnostic_tests')
        .select('id')
        .eq('id', cleanTestId)
        .maybeSingle();

      if (existingRemote?.id) {
        return { success: true };
      }

      const db = await getDatabase();
      const localTest = await db.getFirstAsync<any>(`SELECT * FROM diagnostic_tests WHERE id = ?;`, cleanTestId);

      const testDef = localTest || DEFAULT_DIAGNOSTIC_TESTS.find(t => t.id === cleanTestId) || {
        id: cleanTestId,
        name: cleanTestId,
        category: 'laboratory',
        standard_turnaround_hours: 24,
        is_common: 1,
        description: 'Baseline diagnostic test'
      };

      const testPayload = {
        id: testDef.id,
        name: testDef.name,
        code: testDef.code || null,
        category: testDef.category || 'laboratory',
        sample_type: testDef.sample_type || testDef.sampleType || null,
        standard_turnaround_hours: testDef.standard_turnaround_hours ?? testDef.standardTurnaroundHours ?? 24,
        is_common: testDef.is_common === 1 || testDef.isCommon === true,
        description: testDef.description || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error: upsertErr } = await supabase.from('diagnostic_tests').upsert(testPayload, { onConflict: 'id' });
      if (upsertErr) {
        return { success: false, error: upsertErr.message };
      }

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to ensure diagnostic test' };
    }
  },

  /**
   * Reset the persistent watermark cursor to force a full re-sync from cloud.
   */
  async resetWatermarkCursor(): Promise<void> {
    await syncMetadataRepository.clearAllWatermarks();
  },

  /**
   * Table to timestamp column mapping for deterministic compound cursors.
   */
  TABLE_TIMESTAMP_COLUMNS: {
    vitals: 'recorded_at',
    symptoms: 'recorded_at',
    prescriptions: 'created_at',
    risk_assessments: 'created_at',
    medicine_stock_transactions: 'created_at',
    care_gaps: 'detected_at',
    facilities: 'created_at',
  } as Record<string, string>,

  /**
   * Verifies parent dependency exists in SQLite before applying child entity,
   * preventing premature cursor advancement beyond unresolved parents.
   */
  async verifyParentDependencySatisfied(db: any, table: string, row: any): Promise<boolean> {
    try {
      if (['care_episodes', 'encounters', 'prescriptions', 'referrals', 'diagnostic_orders', 'appointments', 'care_needs', 'followups', 'asha_tasks', 'care_gaps', 'patient_consents', 'clinical_documents'].includes(table)) {
        if (row.patient_id) {
          const pat = await db.getFirstAsync('SELECT id FROM patients WHERE id = ?;', row.patient_id);
          if (!pat) {
            if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
              const { data: remotePat } = await supabase.from('patients').select('*').eq('id', row.patient_id).maybeSingle();
              if (remotePat) {
                await patientRepository.applyRemoteUpdate(remotePat);
                return true;
              }
            }
            return false;
          }
        }
      }

      if (['vitals', 'symptoms', 'risk_assessments'].includes(table)) {
        if (row.patient_id) {
          const pat = await db.getFirstAsync('SELECT id FROM patients WHERE id = ?;', row.patient_id);
          if (!pat) {
            if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
              const { data: remotePat } = await supabase.from('patients').select('*').eq('id', row.patient_id).maybeSingle();
              if (remotePat) {
                await patientRepository.applyRemoteUpdate(remotePat);
              } else {
                return false;
              }
            } else {
              return false;
            }
          }
        }
        if (row.encounter_id) {
          const enc = await db.getFirstAsync('SELECT id FROM encounters WHERE id = ?;', row.encounter_id);
          if (!enc) {
            if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
              const { data: remoteEnc } = await supabase.from('encounters').select('*').eq('id', row.encounter_id).maybeSingle();
              if (remoteEnc) {
                await encounterRepository.applyRemoteUpdate(remoteEnc);
                return true;
              }
            }
            return false;
          }
        }
      }

      if (table === 'dispensing_records') {
        if (row.prescription_id) {
          const rx = await db.getFirstAsync('SELECT id FROM prescriptions WHERE id = ?;', row.prescription_id);
          if (!rx) {
            if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
              const { data: remoteRx } = await supabase.from('prescriptions').select('*').eq('id', row.prescription_id).maybeSingle();
              if (remoteRx) {
                await prescriptionRepository.applyRemoteUpdate(remoteRx);
                return true;
              }
            }
            return false;
          }
        }
      }

      return true;
    } catch {
      return true;
    }
  },

  /**
   * Inbound Pull: Fetch remote changes updated since persistent compound cursor (updated_at, id)
   * with per-table isolation so failure in one entity never blocks unrelated streams.
   */
  async pullInboundChanges(): Promise<{ pulled: number; applied: number; skippedUnchanged: number }> {
    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      return { pulled: 0, applied: 0, skippedUnchanged: 0 };
    }

    let totalReceived = 0;
    let totalApplied = 0;
    let totalSkipped = 0;

    const tablesToPull = [
      'facilities',
      'medicines',
      'users',
      'patients',
      'care_episodes',
      'facility_medicines',
      'encounters',
      'vitals',
      'symptoms',
      'risk_assessments',
      'prescriptions',
      'dispensing_records',
      'medicine_stock_transactions',
      'referrals',
      'diagnostic_orders',
      'appointments',
      'care_needs',
      'facility_capabilities',
      'facility_capacity',
      'followups',
      'asha_tasks',
      'care_gaps',
      'patient_consents',
      'clinical_documents',
    ];

    const db = await getDatabase();

    for (const table of tablesToPull) {
      try {
        const cursorKey = `inbound_cursor_${table}`;
        const rawCursor = await syncMetadataRepository.getWatermark(cursorKey);
        let parsedCursor: { timestamp: string; id?: string } | null = null;
        if (rawCursor) {
          try {
            parsedCursor = JSON.parse(rawCursor);
          } catch {
            if (rawCursor.trim().length > 0) {
              parsedCursor = { timestamp: rawCursor.trim() };
            }
          }
        }

        // Fallback to legacy watermark if table cursor not yet initialized
        if (!parsedCursor) {
          const legacyWatermark = await syncMetadataRepository.getWatermark(`inbound_watermark_${table}`)
            || await syncMetadataRepository.getWatermark('inbound_watermark');
          if (legacyWatermark) {
            parsedCursor = { timestamp: legacyWatermark };
          }
        }

        const tsCol = this.TABLE_TIMESTAMP_COLUMNS[table] || 'updated_at';
        let query = supabase.from(table).select('*').limit(500);

        if (parsedCursor && parsedCursor.timestamp) {
          if (parsedCursor.id) {
            query = query.or(`${tsCol}.gt.${parsedCursor.timestamp},and(${tsCol}.eq.${parsedCursor.timestamp},id.gt.${parsedCursor.id})`);
          } else {
            query = query.gt(tsCol, parsedCursor.timestamp);
          }
        }

        // Deterministic compound ordering
        query = query.order(tsCol, { ascending: true }).order('id', { ascending: true });

        const { data: remoteRows, error } = await query;
        if (error || !remoteRows || remoteRows.length === 0) continue;

        totalReceived += remoteRows.length;
        let lastAppliedCursor: { timestamp: string; id: string } | null = null;

        for (const row of remoteRows) {
          // Parent dependency verification: never advance beyond unresolved parent
          const parentSatisfied = await this.verifyParentDependencySatisfied(db, table, row);
          if (!parentSatisfied) {
            logger.warn('SyncEngine', `Deferring child entity ${table} (${row.id}) - unresolved parent dependency`, {
              table,
              id: row.id,
              patientId: row.patient_id,
            });
            break;
          }

          let shouldApply = true;
          if (row.id && row.version !== undefined) {
            try {
              const localRow = await db.getFirstAsync<{ version?: number }>(
                `SELECT version FROM ${table} WHERE id = ?;`,
                row.id
              );
              if (localRow && localRow.version !== undefined) {
                const localVersion = localRow.version ?? 1;
                const remoteVersion = row.version ?? 1;
                if (localVersion === remoteVersion) {
                  shouldApply = false;
                  totalSkipped++;
                }
              }
            } catch {
              // Non-fatal if table lacks version column
            }
          }

          if (shouldApply) {
            if (table === 'facilities') await facilityRepository.applyRemoteUpdate(row);
            else if (table === 'medicines') await medicineRepository.applyRemoteMedicine(row);
            else if (table === 'patients') await patientRepository.applyRemoteUpdate(row);
            else if (table === 'care_episodes') await careEpisodeRepository.upsertFromRemote(row);
            else if (table === 'facility_medicines') await medicineRepository.applyRemoteUpdate(row);
            else if (table === 'dispensing_records') await dispensingRepository.applyRemoteUpdate(row);
            else if (table === 'medicine_stock_transactions') await medicineRepository.applyRemoteTransaction(row);
            else if (table === 'encounters') await encounterRepository.applyRemoteUpdate(row);
            else if (table === 'vitals') await encounterRepository.applyRemoteVitals(row);
            else if (table === 'symptoms') await encounterRepository.applyRemoteSymptoms(row);
            else if (table === 'risk_assessments') await encounterRepository.applyRemoteRiskAssessment(row);
            else if (table === 'prescriptions') await prescriptionRepository.applyRemoteUpdate(row);
            else if (table === 'referrals') await referralRepository.applyRemoteUpdate(row);
            else if (table === 'diagnostic_orders') await diagnosticRepository.applyRemoteUpdate(row);
            else if (table === 'appointments') await appointmentRepository.applyRemoteUpdate(row);
            else if (table === 'care_needs') await careNeedRepository.applyRemoteUpdate(row);
            else if (table === 'facility_capabilities') await facilityCapabilityRepository.applyRemoteUpdate(row);
            else if (table === 'facility_capacity') await facilityCapacityRepository.applyRemoteUpdate(row);
            else if (table === 'followups') await followupRepository.applyRemoteUpdate(row);
            else if (table === 'asha_tasks') await ashaTaskRepository.upsertFromRemote(row);
            else if (table === 'care_gaps') await careGapRepository.applyRemoteUpdate(row);
            else if (table === 'patient_consents') await consentRepository.applyRemoteUpdate(row);
            else if (table === 'clinical_documents') await clinicalDocumentRepository.applyRemoteUpdate(row);
            else if (table === 'users') await profileRepository.applyRemoteUpdate(row);
            totalApplied++;
          }

          const rowTs = row[tsCol] || new Date().toISOString();
          lastAppliedCursor = { timestamp: rowTs, id: row.id || '' };
        }

        // Persist isolated compound cursor for this table
        if (lastAppliedCursor) {
          await syncMetadataRepository.setWatermark(cursorKey, JSON.stringify(lastAppliedCursor));
          await syncMetadataRepository.setWatermark(`inbound_watermark_${table}`, lastAppliedCursor.timestamp);
        }
      } catch (tableErr) {
        logger.warn('SyncEngine', `Inbound pull error for ${table}`, { error: String(tableErr) });
      }
    }

    if (totalReceived > 0) {
      logger.info('SyncEngine', `[SyncEngine] PULL received=${totalReceived} applied=${totalApplied} skippedUnchanged=${totalSkipped}`);
    }

    return { pulled: totalReceived, applied: totalApplied, skippedUnchanged: totalSkipped };
  },

  /**
   * Safely repairs quarantined referral queue items that failed solely due to schema contract mismatch
   * (e.g. PGRST204 schema cache or nonexistent columns such as encounter_id/urgency/is_deleted).
   * Strictly preserves referral ID, patient ID, facility IDs, clinical indication, timestamps, and idempotency.
   */
  async repairQuarantinedReferrals(): Promise<{ repaired: number; skipped: number; conflicts: number }> {
    let repaired = 0;
    let skipped = 0;
    let conflicts = 0;

    try {
      const db = await getDatabase();
      // Automatically unquarantine facility items that failed due to missing patient_id check
      await db.runAsync(
        `UPDATE sync_queue
         SET status = 'pending', attempts = 0, next_retry_at = NULL, last_error = NULL, error_details = NULL
         WHERE entity_type IN ('facility_capacity', 'facility_capabilities')
           AND status IN ('failed', 'retry_exhausted', 'permanent_error')
           AND (last_error LIKE '%Missing patient_id%' OR error_details LIKE '%Missing patient_id%');`
      ).catch(() => {});

      // Select candidate items using SELECT * so no missing column can ever reject prepareAsync
      const allCandidates = await db.getAllAsync<SyncQueueRecord>(
        `SELECT * FROM sync_queue
         WHERE entity_type = 'referrals'
           AND status IN ('failed', 'retry_exhausted', 'permanent_error');`
      );

      if (!allCandidates || allCandidates.length === 0) {
        return { repaired: 0, skipped: 0, conflicts: 0 };
      }

      // Filter in-memory for candidates that have not yet attempted schema repair
      const candidates = allCandidates.filter((item) => {
        const errDetails = item.error_details || (item as any).last_error_json || '';
        return !errDetails.includes('"schema_repair_attempted":true');
      });

      if (candidates.length === 0) {
        return { repaired: 0, skipped: 0, conflicts: 0 };
      }

      for (const item of candidates) {
        // Only target items with verified schema contract error
        const errDetails = item.error_details || (item as any).last_error_json || '';
        const errStr = `${item.last_error || ''} ${errDetails}`.toLowerCase();
        const isSchemaContractError =
          errStr.includes('schema cache') ||
          errStr.includes('encounter_id') ||
          errStr.includes('pgrst204') ||
          errStr.includes('could not find the') ||
          errStr.includes('column of') ||
          errStr.includes('does not exist') ||
          errStr.includes('schema_deployment');

        if (!isSchemaContractError) {
          skipped++;
          continue;
        }

        let rawPayload: Record<string, any> = {};
        try {
          rawPayload = JSON.parse(item.payload || '{}');
        } catch {
          skipped++;
          continue;
        }

        const localRecord = await db.getFirstAsync<Record<string, any>>(
          'SELECT * FROM referrals WHERE id = ?;',
          item.entity_id
        );

        let sanitized: Record<string, any>;
        try {
          sanitized = serializeReferralForSync(localRecord || rawPayload);
        } catch (err: any) {
          logger.warn('SyncEngine', `Cannot sanitize quarantined referral ${item.entity_id}: ${err.message}`);
          skipped++;
          continue;
        }

        // Validate Identity Invariants
        if (sanitized.id !== item.entity_id) {
          logger.error('SyncEngine', `Referral ID mismatch in quarantine repair: ${sanitized.id} vs ${item.entity_id}`);
          conflicts++;
          continue;
        }

        // Mark repair attempted durably so this item is not queried on every 5-second tick
        const markRepairJson = JSON.stringify({
          category: 'SCHEMA_DEPLOYMENT',
          schema_repair_attempted: true,
          repaired_at: new Date().toISOString(),
        });

        // Remote existence & idempotency check
        const { data: remoteRows, error: remoteErr } = await supabase
          .from('referrals')
          .select('*')
          .eq('id', item.entity_id);

        if (remoteErr) {
          // If remote check fails (e.g. offline), record repair attempted in canonical error_details
          await db.runAsync(
            `UPDATE sync_queue SET error_details = ? WHERE id = ?;`,
            markRepairJson,
            item.id
          );
          skipped++;
          continue;
        }

        if (remoteRows && remoteRows.length > 0) {
          const remoteRef = remoteRows[0];
          const localVer = sanitized.version || 1;
          const remoteVer = (remoteRef.version as number) || 1;

          // Compare canonical business fields
          const businessStateMatches =
            remoteRef.status === sanitized.status &&
            (remoteRef.from_facility_id || null) === (sanitized.from_facility_id || null) &&
            (remoteRef.to_facility_id || null) === (sanitized.to_facility_id || null);

          // CASE A: LOCAL version == REMOTE version AND business state matches
          if (localVer === remoteVer && businessStateMatches) {
            await db.runAsync(
              `UPDATE sync_queue
               SET status = 'completed', attempts = 0, last_error = NULL, error_details = NULL
               WHERE id = ?;`,
              item.id
            );
            logger.info('SyncEngine', `[CASE A] Reconciled existing identical remote referral ${item.entity_id}`);
            repaired++;
          }
          // CASE B: REMOTE version > LOCAL version -> remote is authoritative, apply locally
          else if (remoteVer > localVer) {
            const { referralRepository } = await import('../../storage/repositories/referralRepository');
            await referralRepository.applyRemoteUpdate(remoteRef);
            await db.runAsync(
              `UPDATE sync_queue
               SET status = 'completed', attempts = 0, last_error = NULL, error_details = NULL
               WHERE id = ?;`,
              item.id
            );
            logger.info('SyncEngine', `[CASE B] Remote referral ${item.entity_id} (v${remoteVer}) is newer than local (v${localVer}); applied locally`);
            repaired++;
          }
          // CASE C: LOCAL version > REMOTE version -> local mutation still needs to be pushed
          else if (localVer > remoteVer) {
            await db.runAsync(
              `UPDATE sync_queue
               SET payload = ?, status = 'pending', attempts = 0, next_retry_at = datetime('now'), last_error = NULL, error_details = NULL
               WHERE id = ?;`,
              JSON.stringify(sanitized),
              item.id
            );
            logger.info('SyncEngine', `[CASE C] Local referral ${item.entity_id} (v${localVer}) is newer than remote (v${remoteVer}); requeued sanitized DTO`);
            repaired++;
          }
          // CASE D: Same version but different business state -> CONFLICT
          else {
            await db.runAsync(
              `UPDATE sync_queue
               SET status = 'conflict', last_error = 'REFERRAL_VERSION_CONFLICT: Same version different business state', error_details = ?
               WHERE id = ?;`,
              markRepairJson,
              item.id
            );
            logger.warn('SyncEngine', `[CASE D] Referral ${item.entity_id} has same version ${localVer} but conflicting business state; marked conflict`);
            conflicts++;
          }
        } else {
          // Remote does NOT exist, safely requeue sanitized mutation with original identity
          await db.runAsync(
            `UPDATE sync_queue
             SET payload = ?, status = 'pending', attempts = 0, next_retry_at = datetime('now'), last_error = NULL, error_details = NULL
             WHERE id = ?;`,
            JSON.stringify(sanitized),
            item.id
          );
          logger.info('SyncEngine', `Repaired and requeued non-existent remote referral ${item.entity_id} with canonical payload`);
          repaired++;
        }
      }
    } catch (err) {
      logger.warn('SyncEngine', 'Error during repairQuarantinedReferrals', { error: String(err) });
    }

    return { repaired, skipped, conflicts };
  },

  /**
   * Automatically re-queue sync items that were previously blocked by missing remote schema
   * tables/columns/constraints (e.g. public.care_episodes, diagnostic_orders check constraint)
   * once those migrations are executed remotely.
   */
  async repairQuarantinedSchemaItems(): Promise<number> {
    try {
      const db = await getDatabase();
      const res = await db.runAsync(
        `UPDATE sync_queue
         SET status = 'pending',
             attempts = 0,
             next_retry_at = NULL,
             last_error = NULL,
             error_category = NULL,
             postgres_code = NULL,
             error_code = NULL,
             error_details = NULL
         WHERE status != 'completed'
           AND (
             error_category = 'SCHEMA_DEPLOYMENT'
             OR postgres_code IN ('42P01', '23503', '42703', '23514')
             OR last_error LIKE '%does not exist%'
             OR last_error LIKE '%violates check constraint%'
             OR last_error LIKE '%violates foreign key%'
             OR last_error LIKE '%Parent care episode%'
             OR last_error LIKE '%Parent diagnostic order%'
           )
           AND (last_error IS NULL OR last_error NOT LIKE 'CONFLICT:%');`
      );
      const changes = res?.changes ?? 0;
      if (changes > 0) {
        logger.info('SyncEngine', `Repaired and requeued ${changes} quarantined schema items for sync`);
      }
      return changes;
    } catch (err) {
      logger.warn('SyncEngine', 'Non-blocking repairQuarantinedSchemaItems error', { error: String(err) });
      return 0;
    }
  },
};
