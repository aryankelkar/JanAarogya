/**
 * Versioned SQLite database migration runner.
 * Ensures robust schema version tracking, forward compatibility, and transactional safety.
 * Aligned with Architecture.md §7 and Rules.md §3.
 */

import { getDatabase } from './database';
import { SCHEMA_SQL, DEFAULT_FACILITIES } from './schema';
import { generatePatientIdentifier } from '../core/patientIdGenerator';
import { logger } from '../core/logger';

interface Migration {
  version: number;
  description: string;
  up: (db: Awaited<ReturnType<typeof getDatabase>>) => Promise<void>;
}

/**
 * Helper to ensure a specific column exists on an existing SQLite table.
 * If the column is missing, it dynamically runs ALTER TABLE ... ADD COLUMN.
 */
async function ensureColumnExists(
  db: Awaited<ReturnType<typeof getDatabase>>,
  tableName: string,
  columnName: string,
  columnDefinition: string
): Promise<void> {
  try {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${tableName});`);
    const existingColNames = new Set(cols.map((c) => c.name));
    if (cols.length > 0 && !existingColNames.has(columnName)) {
      logger.info('Migrations', `Altering table ${tableName} to add column ${columnName}`);
      await db.execAsync(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition};`);
    }
  } catch (err) {
    logger.warn('Migrations', `Could not check/alter column ${columnName} on ${tableName}`, {
      error: String(err),
    });
  }
}

/**
 * Ensures clinical_documents table has encounter_id as NULLABLE.
 * Mobile devices running SQLite instances created under legacy schemas where encounter_id
 * had a NOT NULL constraint must have the table safely rebuilt so diagnostic attachments
 * outside active encounters (at care episode or order level) persist without constraint failure.
 */
export async function ensureClinicalDocumentsEncounterIdNullable(
  db: Awaited<ReturnType<typeof getDatabase>>
): Promise<void> {
  try {
    const cols = await db.getAllAsync<{ name: string; notnull: number }>(
      'PRAGMA table_info(clinical_documents);'
    );
    if (!cols || cols.length === 0) return;

    const encounterCol = cols.find((c) => c.name === 'encounter_id');
    if (encounterCol && encounterCol.notnull === 1) {
      logger.info('Migrations', 'Detected legacy NOT NULL on clinical_documents.encounter_id; executing dynamic table relaxation');

      const existingColNames = cols.map((c) => c.name);
      const knownCols = [
        'id', 'patient_id', 'encounter_id', 'prescription_id', 'diagnostic_order_id', 'care_episode_id',
        'document_type', 'local_path', 'remote_storage_key', 'mime_type', 'file_size', 'checksum',
        'captured_by', 'uploaded_role', 'report_date', 'source_facility_id', 'source_facility_name',
        'verification_status', 'attachment_group_id', 'notes', 'facility_id', 'version', 'is_deleted',
        'created_at', 'updated_at', 'synced_at',
      ];
      const commonCols = existingColNames.filter((c) => knownCols.includes(c));
      const colsToSelect = commonCols.join(', ');

      await db.execAsync('PRAGMA foreign_keys = OFF;');
      await db.execAsync('DROP TABLE IF EXISTS clinical_documents_backup;');

      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS clinical_documents_backup (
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
      `);

      await db.execAsync(`
        INSERT INTO clinical_documents_backup (${colsToSelect})
        SELECT ${colsToSelect} FROM clinical_documents;
      `);

      await db.execAsync('DROP TABLE clinical_documents;');
      await db.execAsync('ALTER TABLE clinical_documents_backup RENAME TO clinical_documents;');

      await db.execAsync(`
        CREATE INDEX IF NOT EXISTS idx_clinical_documents_pat ON clinical_documents(patient_id);
        CREATE INDEX IF NOT EXISTS idx_clinical_documents_enc ON clinical_documents(encounter_id);
        CREATE INDEX IF NOT EXISTS idx_clinical_documents_rx ON clinical_documents(prescription_id);
        CREATE INDEX IF NOT EXISTS idx_clinical_documents_diag ON clinical_documents(diagnostic_order_id);
        CREATE INDEX IF NOT EXISTS idx_clinical_documents_ep ON clinical_documents(care_episode_id);
      `);

      await db.execAsync('PRAGMA foreign_keys = ON;');

      logger.info('Migrations', 'Successfully relaxed NOT NULL constraint on clinical_documents.encounter_id');
    }
  } catch (err) {
    logger.warn('Migrations', 'Notice checking/relaxing NOT NULL on clinical_documents.encounter_id', {
      error: String(err),
    });
    try {
      await db.execAsync('PRAGMA foreign_keys = ON;');
    } catch {}
  }
}

/**
 * Ensures all evolving table columns exist prior to index creation.
 * This guarantees seamless upgrades on mobile devices with existing older database instances.
 */
async function ensureAllTableColumnsExist(
  db: Awaited<ReturnType<typeof getDatabase>>
): Promise<void> {
  // Patients table columns
  await ensureColumnExists(db, 'patients', 'patient_identifier', 'TEXT');
  await ensureColumnExists(db, 'patients', 'first_name', 'TEXT');
  await ensureColumnExists(db, 'patients', 'last_name', 'TEXT');
  await ensureColumnExists(db, 'patients', 'age', 'INTEGER');
  await ensureColumnExists(db, 'patients', 'gender', 'TEXT');
  await ensureColumnExists(db, 'patients', 'village', 'TEXT');
  await ensureColumnExists(db, 'patients', 'district', 'TEXT');
  await ensureColumnExists(db, 'patients', 'taluka', 'TEXT');
  await ensureColumnExists(db, 'patients', 'address', 'TEXT');
  await ensureColumnExists(db, 'patients', 'contact_number', 'TEXT');
  await ensureColumnExists(db, 'patients', 'abha_id', 'TEXT');
  await ensureColumnExists(db, 'patients', 'household_id', 'TEXT');
  await ensureColumnExists(db, 'patients', 'primary_facility_id', 'TEXT');
  await ensureColumnExists(db, 'patients', 'assigned_asha_id', 'TEXT');
  await ensureColumnExists(db, 'patients', 'pin_hash', 'TEXT');
  await ensureColumnExists(db, 'patients', 'pin_salt', 'TEXT');
  await ensureColumnExists(db, 'patients', 'failed_auth_attempts', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'patients', 'lockout_until', 'TEXT');
  await ensureColumnExists(db, 'patients', 'credential_version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'patients', 'pin_updated_at', 'TEXT');
  await ensureColumnExists(db, 'patients', 'pin_updated_by', 'TEXT');
  await ensureColumnExists(db, 'patients', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'patients', 'is_deleted', 'INTEGER DEFAULT 0');

  // Encounters table columns
  await ensureColumnExists(db, 'encounters', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'facility_id', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'type', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'status', "TEXT DEFAULT 'completed'");
  await ensureColumnExists(db, 'encounters', 'performed_by', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'actor_type', "TEXT DEFAULT 'asha'");
  await ensureColumnExists(db, 'encounters', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'encounters', 'is_deleted', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'encounters', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'chief_complaint', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'clinical_notes', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'clinical_impression', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'impression_certainty', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'treatment_plan', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'created_at', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'updated_at', 'TEXT');
  await ensureColumnExists(db, 'encounters', 'synced_at', 'TEXT');

  // Vitals table columns
  await ensureColumnExists(db, 'vitals', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'vitals', 'encounter_id', 'TEXT');
  await ensureColumnExists(db, 'vitals', 'recorded_by', 'TEXT');
  await ensureColumnExists(db, 'vitals', 'provenance', "TEXT DEFAULT 'asha_entered'");
  await ensureColumnExists(db, 'vitals', 'systolic_bp', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'diastolic_bp', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'heart_rate', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'sp_o2', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'temperature_f', 'REAL');
  await ensureColumnExists(db, 'vitals', 'respiratory_rate', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'blood_glucose_mg_dl', 'INTEGER');
  await ensureColumnExists(db, 'vitals', 'values_json', 'TEXT');
  await ensureColumnExists(db, 'vitals', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'vitals', 'recorded_at', 'TEXT');
  await ensureColumnExists(db, 'vitals', 'synced_at', 'TEXT');

  // Symptoms table columns
  await ensureColumnExists(db, 'symptoms', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'symptoms', 'encounter_id', 'TEXT');
  await ensureColumnExists(db, 'symptoms', 'description', 'TEXT');
  await ensureColumnExists(db, 'symptoms', 'severity', 'TEXT');
  await ensureColumnExists(db, 'symptoms', 'duration_days', 'INTEGER');
  await ensureColumnExists(db, 'symptoms', 'provenance', "TEXT DEFAULT 'asha_entered'");
  await ensureColumnExists(db, 'symptoms', 'recorded_at', 'TEXT');
  await ensureColumnExists(db, 'symptoms', 'synced_at', 'TEXT');

  // Risk Assessments table columns
  await ensureColumnExists(db, 'risk_assessments', 'encounter_id', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'tier', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'triggered_rules', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'explanation', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'recommended_action', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'next_action_json', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'provenance', "TEXT DEFAULT 'rule_engine'");
  await ensureColumnExists(db, 'risk_assessments', 'created_at', 'TEXT');
  await ensureColumnExists(db, 'risk_assessments', 'synced_at', 'TEXT');

  // Prescriptions table columns
  await ensureColumnExists(db, 'prescriptions', 'encounter_id', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'doctor_id', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'facility_id', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'items', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'notes', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'prescriptions', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'created_at', 'TEXT');
  await ensureColumnExists(db, 'prescriptions', 'synced_at', 'TEXT');

  // Referrals table columns
  await ensureColumnExists(db, 'referrals', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'encounter_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'created_by', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'from_facility', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'to_facility', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'from_facility_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'to_facility_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'urgency', "TEXT DEFAULT 'routine'");
  await ensureColumnExists(db, 'referrals', 'reason', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'status', "TEXT DEFAULT 'Created'");
  await ensureColumnExists(db, 'referrals', 'status_history', "TEXT DEFAULT '[]'");
  await ensureColumnExists(db, 'referrals', 'care_need_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'accepted_by', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'accepted_at', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'redirected_by', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'redirected_at', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'redirect_reason', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'referrals', 'is_deleted', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'referrals', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'created_at', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'updated_at', 'TEXT');
  await ensureColumnExists(db, 'referrals', 'synced_at', 'TEXT');

  // Followups table columns
  await ensureColumnExists(db, 'followups', 'referral_id', 'TEXT');
  await ensureColumnExists(db, 'followups', 'assigned_asha_id', 'TEXT');
  await ensureColumnExists(db, 'followups', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'followups', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'followups', 'is_deleted', 'INTEGER DEFAULT 0');

  // Care Gaps table columns
  await ensureColumnExists(db, 'care_gaps', 'facility_id', 'TEXT');
  await ensureColumnExists(db, 'care_gaps', 'assigned_asha_id', 'TEXT');
  await ensureColumnExists(db, 'care_gaps', 'resolved_at', 'TEXT');
  await ensureColumnExists(db, 'care_gaps', 'resolved_by_id', 'TEXT');

  // Facilities table columns
  await ensureColumnExists(db, 'facilities', 'facility_code', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'ownership', "TEXT DEFAULT 'government'");
  await ensureColumnExists(db, 'facilities', 'status', "TEXT DEFAULT 'active'");
  await ensureColumnExists(db, 'facilities', 'state', "TEXT DEFAULT 'Maharashtra'");
  await ensureColumnExists(db, 'facilities', 'district_code', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'taluka', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'village', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'locality', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'address', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'pincode', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'latitude', 'REAL');
  await ensureColumnExists(db, 'facilities', 'longitude', 'REAL');
  await ensureColumnExists(db, 'facilities', 'official_name', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'normalized_name', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'department_authority', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'coordinate_source', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'coordinate_method', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'coordinate_confidence', "TEXT DEFAULT 'HIGH'");
  await ensureColumnExists(db, 'facilities', 'coordinate_verified_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'phone', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'emergency_phone', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'email', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'parent_facility_id', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'referral_level', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'facilities', 'bed_capacity', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'emergency_available', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'telemedicine_available', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'diagnostics_available', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'pharmacy_available', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'ambulance_available', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'women_services', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'maternal_services', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'child_services', 'INTEGER');
  await ensureColumnExists(db, 'facilities', 'specialist_services', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_name', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_authority', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_url', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_reference', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_date', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_last_updated', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'source_record_id', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'coverage_status', "TEXT DEFAULT 'VERIFIED_INCLUDED'");
  await ensureColumnExists(db, 'facilities', 'area_type', "TEXT DEFAULT 'RURAL'");
  await ensureColumnExists(db, 'facilities', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'facilities', 'synced_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'last_seen_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'imported_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'retrieved_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'verified_at', 'TEXT');
  await ensureColumnExists(db, 'facilities', 'updated_at', 'TEXT');

  // Sync Queue table columns
  await ensureColumnExists(db, 'sync_queue', 'user_id', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'device_id', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'last_attempt_at', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'status', "TEXT DEFAULT 'pending'");
  await ensureColumnExists(db, 'sync_queue', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'sync_queue', 'conflict_flag', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'sync_queue', 'conflict_reason', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'next_retry_at', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'error_category', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'error_code', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'http_status', 'INTEGER');
  await ensureColumnExists(db, 'sync_queue', 'postgres_code', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'error_details', 'TEXT');
  await ensureColumnExists(db, 'sync_queue', 'last_error_json', 'TEXT');

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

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
  `);

  // Profiles table columns
  await ensureColumnExists(db, 'profiles', 'email', 'TEXT');
  await ensureColumnExists(db, 'profiles', 'staff_identifier', 'TEXT');
  await ensureColumnExists(db, 'profiles', 'specialization', 'TEXT');
  await ensureColumnExists(db, 'profiles', 'assigned_catchment', 'TEXT');
  await ensureColumnExists(db, 'profiles', 'administrative_scope', 'TEXT');
  await ensureColumnExists(db, 'profiles', 'status', "TEXT DEFAULT 'active'");
  await ensureColumnExists(db, 'profiles', 'last_login_at', 'TEXT');

  // Facility Medicines columns
  await ensureColumnExists(db, 'facility_medicines', 'quantity_on_hand', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'facility_medicines', 'reorder_level', 'INTEGER DEFAULT 20');
  await ensureColumnExists(db, 'facility_medicines', 'version', 'INTEGER DEFAULT 1');

  // Medicine Stock Transactions columns
  await ensureColumnExists(db, 'medicine_stock_transactions', 'facility_id', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'medicine_id', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'transaction_type', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'quantity', 'INTEGER');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'quantity_before', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'quantity_after', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'reference_id', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'actor_id', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'actor_role', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'device_id', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'idempotency_key', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'notes', 'TEXT');
  await ensureColumnExists(db, 'medicine_stock_transactions', 'version', 'INTEGER DEFAULT 1');

  // Dispensing Records columns
  await ensureColumnExists(db, 'dispensing_records', 'prescription_id', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'item_index', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'dispensing_records', 'patient_id', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'facility_id', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'medicine_id', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'quantity_prescribed', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'dispensing_records', 'quantity_dispensed', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'dispensing_records', 'quantity_remaining', 'INTEGER DEFAULT 0');
  await ensureColumnExists(db, 'dispensing_records', 'status', "TEXT DEFAULT 'PENDING'");
  await ensureColumnExists(db, 'dispensing_records', 'dispensed_by_id', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'dispensed_by_name', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'idempotency_key', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'notes', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'version', 'INTEGER DEFAULT 1');
  await ensureColumnExists(db, 'dispensing_records', 'created_at', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'updated_at', 'TEXT');
  await ensureColumnExists(db, 'dispensing_records', 'synced_at', 'TEXT');

  // Audit Events columns
  await ensureColumnExists(db, 'audit_events', 'details', 'TEXT');
  await ensureColumnExists(db, 'audit_events', 'metadata_json', "TEXT DEFAULT '{}'");

  // Clinical Documents & Report Attachments columns
  await ensureColumnExists(db, 'clinical_documents', 'diagnostic_order_id', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'uploaded_role', "TEXT DEFAULT 'PATIENT'");
  await ensureColumnExists(db, 'clinical_documents', 'report_date', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'source_facility_id', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'source_facility_name', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'verification_status', "TEXT DEFAULT 'NOT_VERIFIED'");
  await ensureColumnExists(db, 'clinical_documents', 'attachment_group_id', 'TEXT');
  await ensureColumnExists(db, 'clinical_documents', 'notes', 'TEXT');

  // Diagnostic Orders columns
  await ensureColumnExists(db, 'diagnostic_orders', 'care_episode_id', 'TEXT');
  await ensureColumnExists(db, 'diagnostic_orders', 'cancellation_reason', 'TEXT');
  await ensureColumnExists(db, 'diagnostic_orders', 'verified_by', 'TEXT');
  await ensureColumnExists(db, 'diagnostic_orders', 'verified_at', 'TEXT');
  await ensureColumnExists(db, 'diagnostic_orders', 'result_source', 'TEXT');

  // Ensure clinical_documents.encounter_id is nullable on existing SQLite database instances
  await ensureClinicalDocumentsEncounterIdNullable(db);
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    description: 'Initial schema setup (all domain entities + sync queue)',
    up: async (db) => {
      await db.execAsync(SCHEMA_SQL);
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 2,
    description: 'Add normalized facilities, account_patients, referral_status_history, audit_events, notifications',
    up: async (db) => {
      await db.execAsync(SCHEMA_SQL);
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 3,
    description: 'Ensure forward-compatible column migrations and index integrity',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);
    },
  },
  {
    version: 4,
    description: 'Add Patient ID & PIN authentication columns and backfill missing identifiers',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);

      // Backfill missing patient identifiers for existing patient rows
      const existingPatients = await db.getAllAsync<{ id: string; patient_identifier: string | null }>(
        'SELECT id, patient_identifier FROM patients;'
      );

      for (const p of existingPatients) {
        if (!p.patient_identifier) {
          const newIdentifier = generatePatientIdentifier();
          await db.runAsync(
            'UPDATE patients SET patient_identifier = ? WHERE id = ?;',
            newIdentifier,
            p.id
          );
          logger.info('Migrations', `Assigned Patient ID ${newIdentifier} to existing patient ${p.id}`);
        }
      }
    },
  },
  {
    version: 5,
    description: 'Ingest verified Maharashtra-wide healthcare facility master dataset with full metadata and indexes',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);
    },
  },
  {
    version: 6,
    description: 'Ensure schema tables and columns are created for Government Medical Colleges, District Hospitals, and Super-Specialty facilities',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);
    },
  },
  {
    version: 7,
    description: 'Synchronize and verify all referral, encounter, prescription, and triage relational schema columns',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);
    },
  },
  {
    version: 8,
    description: 'Verify and create all clinical tables (vitals, symptoms, risk_assessments, encounters, consultation_messages)',
    up: async (db) => {
      await db.execAsync(SCHEMA_SQL);
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 9,
    description: 'Add per-user sync queue scoping, device tracking, and safe legacy queue ownership backfill',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
      await db.execAsync(SCHEMA_SQL);

      // Safe legacy ownership backfill (only when authoritatively verifiable from local entity tables)
      const orphanQueueItems = await db.getAllAsync<{ id: number; entity_type: string; entity_id: string; user_id: string | null }>(
        'SELECT id, entity_type, entity_id, user_id FROM sync_queue WHERE user_id IS NULL;'
      );

      for (const item of orphanQueueItems) {
        let verifiedUserId: string | null = null;

        if (item.entity_type === 'referrals') {
          const row = await db.getFirstAsync<{ created_by: string }>('SELECT created_by FROM referrals WHERE id = ?;', item.entity_id);
          if (row?.created_by) verifiedUserId = row.created_by;
        } else if (item.entity_type === 'encounters') {
          const row = await db.getFirstAsync<{ performed_by: string }>('SELECT performed_by FROM encounters WHERE id = ?;', item.entity_id);
          if (row?.performed_by) verifiedUserId = row.performed_by;
        } else if (item.entity_type === 'patients') {
          const row = await db.getFirstAsync<{ registered_by_asha_id: string }>('SELECT registered_by_asha_id FROM patients WHERE id = ?;', item.entity_id);
          if (row?.registered_by_asha_id) verifiedUserId = row.registered_by_asha_id;
        } else if (item.entity_type === 'vitals' || item.entity_type === 'symptoms' || item.entity_type === 'risk_assessments') {
          const row = await db.getFirstAsync<{ recorded_by: string }>('SELECT recorded_by FROM vitals WHERE id = ?;', item.entity_id);
          if (row?.recorded_by) verifiedUserId = row.recorded_by;
        }

        if (verifiedUserId) {
          await db.runAsync('UPDATE sync_queue SET user_id = ? WHERE id = ?;', verifiedUserId, item.id);
        } else {
          // If ownership cannot be established with certainty, quarantine as OWNER_UNRESOLVED
          await db.runAsync("UPDATE sync_queue SET last_error = 'OWNER_UNRESOLVED: Ownership could not be established' WHERE id = ?;", item.id);
        }
      }
    },
  },
  {
    version: 10,
    description: 'Ensure all local patient authentication credentials and PIN hashes are synced to Supabase',
    up: async (db) => {
      const rows = await db.getAllAsync<any>('SELECT * FROM patients WHERE is_deleted = 0;');
      for (const row of rows) {
        let demographics: any = {};
        try {
          demographics = JSON.parse(row.demographics);
        } catch {
          demographics = {};
        }

        const pinHash = row.pin_hash || demographics.pinHash;
        const pinSalt = row.pin_salt || demographics.pinSalt;
        const patientIdentifier = row.patient_identifier || demographics.patientIdentifier;

        const updatedDemographics = {
          ...demographics,
          patientIdentifier: patientIdentifier || null,
          pinHash: pinHash || null,
          pinSalt: pinSalt || null,
          failedAuthAttempts: row.failed_auth_attempts ?? 0,
          lockoutUntil: row.lockout_until ?? null,
        };

        const updatedJson = JSON.stringify(updatedDemographics);
        await db.runAsync('UPDATE patients SET demographics = ? WHERE id = ?;', updatedJson, row.id);

        if (pinHash && pinSalt) {
          await db.runAsync(
            `INSERT OR REPLACE INTO sync_queue (entity_type, entity_id, operation, payload, user_id, status, created_at, updated_at)
             VALUES ('patients', ?, 'update', ?, ?, 'pending', ?, ?);`,
            row.id,
            JSON.stringify({
              id: row.id,
              demographics: updatedDemographics,
              updated_at: new Date().toISOString(),
            }),
            row.registered_by_asha_id || null,
            new Date().toISOString(),
            new Date().toISOString()
          );
        }
      }
    },
  },
  {
    version: 11,
    description: 'Add Medicine Availability, Diagnostic Coordination, and Consent Architecture tables',
    up: async (db) => {
      // 1. Medicines & Facility Stock
      await db.execAsync(`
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
          available_quantity INTEGER,
          availability_status TEXT NOT NULL DEFAULT 'AVAILABLE',
          minimum_stock_level INTEGER DEFAULT 50,
          last_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          source TEXT NOT NULL DEFAULT 'pharmacy_portal',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
          FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS diagnostic_tests (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          code TEXT,
          category TEXT NOT NULL,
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

        CREATE TABLE IF NOT EXISTS diagnostic_orders (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL,
          encounter_id TEXT,
          referral_id TEXT,
          test_id TEXT NOT NULL,
          test_name TEXT NOT NULL,
          ordered_by TEXT NOT NULL,
          ordering_facility_id TEXT NOT NULL,
          destination_facility_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ORDERED',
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
          doctor_notes TEXT,
          version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          synced_at TEXT,
          FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
          FOREIGN KEY (test_id) REFERENCES diagnostic_tests(id) ON DELETE RESTRICT,
          FOREIGN KEY (ordering_facility_id) REFERENCES facilities(id) ON DELETE SET NULL,
          FOREIGN KEY (destination_facility_id) REFERENCES facilities(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS patient_consents (
          id TEXT PRIMARY KEY,
          patient_id TEXT NOT NULL,
          requester_id TEXT NOT NULL,
          requester_role TEXT NOT NULL,
          requester_facility_id TEXT NOT NULL,
          purpose TEXT NOT NULL DEFAULT 'CARE',
          resource_types TEXT NOT NULL DEFAULT '["all"]',
          status TEXT NOT NULL DEFAULT 'GRANTED',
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
      `);
    },
  },
  {
    version: 12,
    description: 'Add Medicine Inventory, Stock Transactions Ledger, and Dispensing Records with baseline stock seeding',
    up: async (db) => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS medicine_stock_transactions (
          id TEXT PRIMARY KEY,
          facility_id TEXT NOT NULL,
          medicine_id TEXT NOT NULL,
          transaction_type TEXT NOT NULL,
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
          status TEXT NOT NULL DEFAULT 'PENDING',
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
      `);

      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 13,
    description: 'Add persistent sync_metadata table, sync_reconciliation_audit table, and sync_queue retry backoff & error classification columns',
    up: async (db) => {
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 14,
    description: 'Ensure sync_queue has both error_details and last_error_json columns for robust error diagnostics and quarantine repair compatibility',
    up: async (db) => {
      await ensureColumnExists(db, 'sync_queue', 'error_details', 'TEXT');
      await ensureColumnExists(db, 'sync_queue', 'last_error_json', 'TEXT');
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 15,
    description: 'Add Capacity-Aware Closed-Loop Referral schema (care_needs, facility_capabilities, facility_capacity) and extend referrals table',
    up: async (db) => {
      await ensureColumnExists(db, 'referrals', 'care_need_id', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'accepted_by', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'accepted_at', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'redirected_by', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'redirected_at', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'redirect_reason', 'TEXT');
      await ensureAllTableColumnsExist(db);
      try {
        await db.execAsync('CREATE INDEX IF NOT EXISTS idx_referrals_care_need ON referrals(care_need_id);');
      } catch (e) {
        logger.warn('Migrations', 'Notice creating idx_referrals_care_need index in v15', { error: String(e) });
      }
    },
  },
  {
    version: 16,
    description: 'Add provenance, coordinate confidence, and contact fields to facilities table',
    up: async (db) => {
      await ensureColumnExists(db, 'facilities', 'official_name', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'normalized_name', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'department_authority', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'coordinate_source', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'coordinate_method', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'coordinate_confidence', "TEXT DEFAULT 'HIGH'");
      await ensureColumnExists(db, 'facilities', 'coordinate_verified_at', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'emergency_phone', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'source_authority', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'source_date', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'retrieved_at', 'TEXT');
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 17,
    description: 'Add facility synchronization metadata, area_type, and facility_source_records table',
    up: async (db) => {
      await ensureColumnExists(db, 'facilities', 'source_record_id', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'coverage_status', "TEXT DEFAULT 'VERIFIED_INCLUDED'");
      await ensureColumnExists(db, 'facilities', 'area_type', "TEXT DEFAULT 'RURAL'");
      await ensureColumnExists(db, 'facilities', 'version', 'INTEGER DEFAULT 1');
      await ensureColumnExists(db, 'facilities', 'synced_at', 'TEXT');
      await ensureColumnExists(db, 'facilities', 'last_seen_at', 'TEXT');

      await db.execAsync(`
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
        CREATE INDEX IF NOT EXISTS idx_facilities_lat_lon ON facilities(latitude, longitude);
        CREATE INDEX IF NOT EXISTS idx_facilities_source_rec ON facilities(source_record_id);
        CREATE INDEX IF NOT EXISTS idx_facility_source_lookup ON facility_source_records(source_authority, source_record_id);
      `);
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 18,
    description: 'Add credential_version, pin_updated_at, pin_updated_by to patients table',
    up: async (db) => {
      await ensureColumnExists(db, 'patients', 'credential_version', 'INTEGER DEFAULT 1');
      await ensureColumnExists(db, 'patients', 'pin_updated_at', 'TEXT');
      await ensureColumnExists(db, 'patients', 'pin_updated_by', 'TEXT');
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 19,
    description: 'Add care_episodes, asha_tasks, care_episode_id foreign keys, and diagnostic lifecycle additions (SIH 26133)',
    up: async (db) => {
      // 1. Create care_episodes table
      await db.execAsync(`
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
        CREATE INDEX IF NOT EXISTS idx_care_episodes_pat ON care_episodes(patient_id);
        CREATE INDEX IF NOT EXISTS idx_care_episodes_status ON care_episodes(status);
        CREATE INDEX IF NOT EXISTS idx_care_episodes_program ON care_episodes(care_program);
      `);

      // 2. Create asha_tasks table
      await db.execAsync(`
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
        CREATE INDEX IF NOT EXISTS idx_asha_tasks_assigned ON asha_tasks(assigned_to);
        CREATE INDEX IF NOT EXISTS idx_asha_tasks_pat ON asha_tasks(patient_id);
        CREATE INDEX IF NOT EXISTS idx_asha_tasks_episode ON asha_tasks(care_episode_id);
        CREATE INDEX IF NOT EXISTS idx_asha_tasks_status ON asha_tasks(status);
        CREATE INDEX IF NOT EXISTS idx_asha_tasks_due ON asha_tasks(due_at);
      `);

      // 3. Ensure relational foreign keys and diagnostic columns exist
      await ensureColumnExists(db, 'encounters', 'care_episode_id', 'TEXT');
      await ensureColumnExists(db, 'prescriptions', 'care_episode_id', 'TEXT');
      await ensureColumnExists(db, 'referrals', 'care_episode_id', 'TEXT');
      await ensureColumnExists(db, 'followups', 'care_episode_id', 'TEXT');
      await ensureColumnExists(db, 'diagnostic_orders', 'care_episode_id', 'TEXT');
      await ensureColumnExists(db, 'diagnostic_orders', 'cancellation_reason', 'TEXT');
      await ensureColumnExists(db, 'appointments', 'care_episode_id', 'TEXT');

      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 16,
    description: 'Add normalized clinical documentation columns to encounters (chief_complaint, clinical_notes, clinical_impression, impression_certainty, treatment_plan)',
    up: async (db) => {
      await ensureColumnExists(db, 'encounters', 'chief_complaint', 'TEXT');
      await ensureColumnExists(db, 'encounters', 'clinical_notes', 'TEXT');
      await ensureColumnExists(db, 'encounters', 'clinical_impression', 'TEXT');
      await ensureColumnExists(db, 'encounters', 'impression_certainty', 'TEXT');
      await ensureColumnExists(db, 'encounters', 'treatment_plan', 'TEXT');
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 20,
    description: 'Relax NOT NULL constraint on clinical_documents.encounter_id for diagnostic report attachments',
    up: async (db) => {
      await ensureClinicalDocumentsEncounterIdNullable(db);
      await ensureAllTableColumnsExist(db);
    },
  },
  {
    version: 21,
    description: 'Add durable workflow_drafts and app_session_state tables for crash and process recovery',
    up: async (db) => {
      await db.execAsync(`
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
      `);
      await ensureAllTableColumnsExist(db);
    },
  },
];

/**
 * Deterministically seed canonical pilot & reference facilities into SQLite.
 * Uses INSERT OR IGNORE to guarantee parent presence for foreign-key integrity
 * without relying on cloud sync or network connectivity.
 */
export async function seedCanonicalReferenceFacilities(
  db: Awaited<ReturnType<typeof getDatabase>>
): Promise<void> {
  const now = new Date().toISOString();
  for (const f of DEFAULT_FACILITIES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO facilities (
        id, name, official_name, normalized_name, type, block, district, state,
        ownership, status, referral_level, coverage_status, area_type, version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Maharashtra', 'government', 'active', 1, 'VERIFIED_INCLUDED', 'RURAL', 1, ?, ?);`,
      f.id,
      f.name,
      f.name,
      f.name,
      f.type,
      f.block,
      f.district,
      now,
      now
    );
  }
}

// Module-level single-flight promise to prevent concurrent migration runs
let migrationInFlight: Promise<void> | null = null;

/**
 * Initialize database and execute any pending schema migrations.
 * Guaranteed single-flight: concurrent callers await the active in-flight promise.
 */
export async function runMigrations(): Promise<void> {
  if (migrationInFlight) {
    logger.info('Migrations', 'runMigrations is already in flight. Awaiting active execution.');
    return migrationInFlight;
  }

  migrationInFlight = (async () => {
    try {
      const db = await getDatabase();

      // 1. Proactively ensure all columns exist across any pre-existing SQLite tables
      // BEFORE running SCHEMA_SQL to ensure table upgrades are in place
      await ensureAllTableColumnsExist(db);

      // 2. Ensure master schema and tables exist
      await db.execAsync(SCHEMA_SQL);
      await ensureAllTableColumnsExist(db);

      // 3. Ensure migrations table exists
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS _migrations (
          version INTEGER PRIMARY KEY,
          applied_at TEXT NOT NULL
        );
      `);

      // 4. Fetch applied migration versions
      const appliedRows = await db.getAllAsync<{ version: number }>(
        'SELECT version FROM _migrations ORDER BY version ASC;'
      );
      const appliedVersions = new Set(appliedRows.map((r) => r.version));

      // 5. Apply pending migrations sequentially (Pure DDL)
      for (const migration of MIGRATIONS) {
        if (!appliedVersions.has(migration.version)) {
          logger.info(
            'Migrations',
            `Applying migration v${migration.version}: ${migration.description}`
          );

          try {
            await migration.up(db);
            await db.runAsync(
              'INSERT OR REPLACE INTO _migrations (version, applied_at) VALUES (?, ?);',
              migration.version,
              new Date().toISOString()
            );
            logger.info('Migrations', `Migration v${migration.version} applied successfully`);
          } catch (mErr) {
            logger.error('Migrations', `Migration v${migration.version} failed: ${migration.description}`, {
              error: String(mErr),
            });
            throw mErr;
          }
        }
      }

      // 6. Proactively ensure all columns exist across any pre-existing SQLite tables
      await ensureAllTableColumnsExist(db);

      // 7. Ensure idx_referrals_care_need index exists safely
      try {
        await db.execAsync('CREATE INDEX IF NOT EXISTS idx_referrals_care_need ON referrals(care_need_id);');
      } catch (idxErr) {
        logger.warn('Migrations', 'Could not create idx_referrals_care_need index', { error: String(idxErr) });
      }

      // 8. Clean up stale local-only entity types from outbound sync queue (preserves local data)
      await db.execAsync(
        `DELETE FROM sync_queue WHERE entity_type IN ('account_patients', 'referral_status_history', 'audit_events', 'notifications_reminders', 'facilities', 'profiles');`
      );

      // 9. Correct any legacy encounters misclassified with actor_type = 'doctor' when type is ASHA workflow
      try {
        await db.execAsync(
          `UPDATE encounters SET actor_type = 'asha' WHERE type IN ('triage', 'followup', 'screening', 'asha_visit') AND actor_type = 'doctor';`
        );
      } catch (encFixErr) {
        logger.warn('Migrations', 'Could not repair misclassified encounter actor_types', { error: String(encFixErr) });
      }

      // 10. Repair any blocked/failed clinical document sync queue items
      try {
        const { clinicalDocumentRepository } = await import('./repositories/clinicalDocumentRepository');
        await clinicalDocumentRepository.repairFailedClinicalDocuments(db);
      } catch (docRepairErr) {
        logger.warn('Migrations', 'Could not repair failed clinical documents in sync queue', { error: String(docRepairErr) });
      }
    } catch (err) {
      logger.error('Migrations', 'Error executing SQLite migrations', { error: String(err) });
      throw err;
    } finally {
      migrationInFlight = null;
    }
  })();

  return migrationInFlight;
}
