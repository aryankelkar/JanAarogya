/**
 * Repository for offline-first Patient domain entity.
 * Aligned with Architecture.md §4, §7 and Rules.md §3 (Local-first writes).
 * Supports typed relational demographic columns, unique Patient IDs (JA-RG-XXXXXX),
 * duplicate detection, secure PIN credentials, and observable reactive event subscriptions.
 */

import { getDatabase, withTransaction } from '../database';
import { syncQueueRepository } from './syncQueueRepository';
import { Patient, PatientDemographics } from '../../types/domain';
import { generatePatientIdentifier, normalizePatientIdentifier } from '../../core/patientIdGenerator';
import { normalizePhoneNumber } from '../../core/phoneUtils';
import { MAX_FAILED_PIN_ATTEMPTS, PIN_LOCKOUT_MINUTES } from '../../core/pinCrypto';
import { validateMaharashtraHierarchy } from '../../core/geographicData';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../core/logger';

interface PatientRow {
  id: string;
  patient_identifier: string | null;
  first_name: string | null;
  last_name: string | null;
  age: number | null;
  gender: string | null;
  village: string | null;
  contact_number: string | null;
  abha_id: string | null;
  demographics: string;
  household_id: string | null;
  registered_by_asha_id: string;
  primary_facility_id: string | null;
  assigned_asha_id: string | null;
  pin_hash: string | null;
  pin_salt: string | null;
  failed_auth_attempts: number;
  lockout_until: string | null;
  credential_version?: number;
  pin_updated_at?: string | null;
  pin_updated_by?: string | null;
  version: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  synced_at: string | null;
}

export type PatientChangeEvent =
  | { type: 'created'; patient: Patient }
  | { type: 'updated'; patient: Patient }
  | { type: 'deleted'; patientId: string };

type PatientChangeListener = (event: PatientChangeEvent) => void;
type SinglePatientListener = (patient: Patient | null) => void;

// Reactive subscriber registries
const globalListeners: Set<PatientChangeListener> = new Set();
const patientSpecificListeners: Map<string, Set<SinglePatientListener>> = new Map();

function emitPatientEvent(event: PatientChangeEvent) {
  globalListeners.forEach((listener) => {
    try {
      listener(event);
    } catch (err) {
      logger.error('PatientRepository', 'Error in global patient listener', { error: String(err) });
    }
  });

  const patientId = event.type === 'deleted' ? event.patientId : event.patient.id;
  const specific = patientSpecificListeners.get(patientId);
  if (specific) {
    const updatedPatient = event.type === 'deleted' ? null : event.patient;
    specific.forEach((listener) => {
      try {
        listener(updatedPatient);
      } catch (err) {
        logger.error('PatientRepository', 'Error in specific patient listener', { patientId, error: String(err) });
      }
    });
  }
}

export function mapRowToPatient(row: PatientRow): Patient {
  let demographics: PatientDemographics;
  try {
    demographics = JSON.parse(row.demographics);
  } catch {
    demographics = {
      firstName: row.first_name || '',
      lastName: row.last_name || '',
      age: row.age || 0,
      gender: (row.gender as any) || 'other',
      village: row.village || '',
      contactNumber: row.contact_number || undefined,
      abhaId: row.abha_id || undefined,
    };
  }

  const dAny = (demographics || {}) as any;
  const pinHash = row.pin_hash || dAny.pinHash || undefined;
  const pinSalt = row.pin_salt || dAny.pinSalt || undefined;
  const patientIdentifier = row.patient_identifier || dAny.patientIdentifier || undefined;
  const failedAuthAttempts = row.failed_auth_attempts ?? dAny.failedAuthAttempts ?? 0;
  const lockoutUntil = row.lockout_until || dAny.lockoutUntil || undefined;

  return {
    id: row.id,
    patientIdentifier,
    demographics,
    firstName: row.first_name || demographics.firstName,
    lastName: row.last_name || demographics.lastName,
    age: row.age || demographics.age,
    gender: (row.gender as any) || demographics.gender,
    village: row.village || demographics.village,
    contactNumber: row.contact_number || demographics.contactNumber,
    abhaId: row.abha_id || demographics.abhaId,
    householdId: row.household_id ?? undefined,
    registeredByAshaId: row.registered_by_asha_id,
    primaryFacilityId: row.primary_facility_id ?? undefined,
    assignedAshaId: row.assigned_asha_id ?? undefined,
    pinHash,
    pinSalt,
    failedAuthAttempts,
    lockoutUntil,
    credentialVersion: (row as any).credential_version || dAny.credentialVersion || 1,
    pinUpdatedAt: (row as any).pin_updated_at || dAny.pinUpdatedAt || undefined,
    pinUpdatedBy: (row as any).pin_updated_by || dAny.pinUpdatedBy || undefined,
    version: row.version || 1,
    isDeleted: row.is_deleted === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRemoteRowToPatient(remote: any): Patient {
  let demographics: PatientDemographics;
  if (typeof remote.demographics === 'string') {
    try {
      demographics = JSON.parse(remote.demographics);
    } catch {
      demographics = { firstName: '', lastName: '', age: 0, gender: 'other', village: '' };
    }
  } else if (remote.demographics && typeof remote.demographics === 'object') {
    demographics = remote.demographics;
  } else {
    demographics = { firstName: '', lastName: '', age: 0, gender: 'other', village: '' };
  }

  const dAny = demographics as any;
  const pinHash = dAny.pinHash || remote.pin_hash || undefined;
  const pinSalt = dAny.pinSalt || remote.pin_salt || undefined;
  const patientIdentifier = dAny.patientIdentifier || remote.patient_identifier || undefined;
  const failedAuthAttempts = dAny.failedAuthAttempts ?? remote.failed_auth_attempts ?? 0;
  const lockoutUntil = dAny.lockoutUntil || remote.lockout_until || undefined;

  return {
    id: remote.id,
    patientIdentifier,
    demographics,
    firstName: demographics.firstName || remote.first_name || '',
    lastName: demographics.lastName || remote.last_name || '',
    age: demographics.age || remote.age || 0,
    gender: (demographics.gender as any) || remote.gender || 'other',
    village: demographics.village || remote.village || '',
    contactNumber: demographics.contactNumber || remote.contact_number || undefined,
    abhaId: demographics.abhaId || remote.abha_id || undefined,
    householdId: remote.household_id ?? undefined,
    registeredByAshaId: remote.registered_by_asha_id || 'remote',
    primaryFacilityId: remote.primary_facility_id ?? undefined,
    assignedAshaId: remote.assigned_asha_id ?? undefined,
    pinHash,
    pinSalt,
    failedAuthAttempts,
    lockoutUntil,
    credentialVersion: remote.credential_version || dAny.credentialVersion || 1,
    pinUpdatedAt: remote.pin_updated_at || dAny.pinUpdatedAt || undefined,
    pinUpdatedBy: remote.pin_updated_by || dAny.pinUpdatedBy || undefined,
    version: remote.version || 1,
    isDeleted: remote.is_deleted === 1,
    createdAt: remote.created_at || new Date().toISOString(),
    updatedAt: remote.updated_at || new Date().toISOString(),
  };
}

export const patientRepository = {
  /**
   * Subscribe to all patient repository mutations (create, update, delete).
   * Returns an unsubscribe function.
   */
  subscribe(listener: PatientChangeListener): () => void {
    globalListeners.add(listener);
    return () => {
      globalListeners.delete(listener);
    };
  },

  /**
   * Subscribe to updates for a specific patient ID.
   * Returns an unsubscribe function.
   */
  subscribeToPatient(patientId: string, listener: SinglePatientListener): () => void {
    if (!patientSpecificListeners.has(patientId)) {
      patientSpecificListeners.set(patientId, new Set());
    }
    patientSpecificListeners.get(patientId)!.add(listener);
    return () => {
      const set = patientSpecificListeners.get(patientId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          patientSpecificListeners.delete(patientId);
        }
      }
    };
  },

  /**
   * Create a new patient locally with unique Patient ID & PIN hash, atomically enqueueing for sync.
   */
  async create(data: {
    id?: string;
    patientIdentifier?: string;
    pinHash?: string;
    pinSalt?: string;
    demographics: PatientDemographics;
    householdId?: string;
    registeredByAshaId: string;
    primaryFacilityId?: string;
    assignedAshaId?: string;
  }): Promise<Patient> {
    const id = data.id || `patient_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const patientIdentifier = data.patientIdentifier || generatePatientIdentifier();
    const now = new Date().toISOString();
    const demographicsJson = JSON.stringify(data.demographics);
    const d = data.demographics;

    const newPatient: Patient = {
      id,
      patientIdentifier,
      demographics: data.demographics,
      firstName: d.firstName,
      lastName: d.lastName,
      age: d.age,
      gender: d.gender,
      village: d.village,
      contactNumber: d.contactNumber,
      abhaId: d.abhaId,
      householdId: data.householdId,
      registeredByAshaId: data.registeredByAshaId,
      primaryFacilityId: data.primaryFacilityId,
      assignedAshaId: data.assignedAshaId || data.registeredByAshaId,
      pinHash: data.pinHash,
      pinSalt: data.pinSalt,
      failedAuthAttempts: 0,
      version: 1,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    // Validate Maharashtra Geographic Hierarchy if district/taluka are specified
    if (d.district && d.taluka) {
      const geoValidation = validateMaharashtraHierarchy(d.district, d.taluka, d.village);
      if (!geoValidation.valid) {
        throw new Error(`Geographic Hierarchy Validation Error: ${geoValidation.error}`);
      }
    }

    await withTransaction(async (db) => {
      // 1. Insert locally into SQLite
      await db.runAsync(
        `INSERT INTO patients (
          id, patient_identifier, first_name, last_name, age, gender, village, contact_number, abha_id,
          demographics, household_id, registered_by_asha_id, primary_facility_id, assigned_asha_id,
          pin_hash, pin_salt, failed_auth_attempts, lockout_until,
          version, is_deleted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 1, 0, ?, ?);`,
        id,
        patientIdentifier,
        d.firstName,
        d.lastName,
        d.age,
        d.gender,
        d.village,
        d.contactNumber ?? null,
        d.abhaId ?? null,
        demographicsJson,
        data.householdId ?? null,
        data.registeredByAshaId,
        data.primaryFacilityId ?? null,
        data.assignedAshaId || data.registeredByAshaId,
        data.pinHash ?? null,
        data.pinSalt ?? null,
        now,
        now
      );

      // 2. Automatically ensure self account-patient link exists
      const linkId = `acc_pat_${id}_self`;
      await db.runAsync(
        `INSERT OR IGNORE INTO account_patients (id, account_id, patient_id, relationship, is_primary, created_at)
         VALUES (?, ?, ?, 'self', 1, ?);`,
        linkId,
        id,
        id,
        now
      );

      // 3. Atomically enqueue for backend sync
      await syncQueueRepository.enqueue(
        {
          entityType: 'patients',
          entityId: id,
          operation: 'insert',
          payload: {
            id,
            demographics: {
              patientIdentifier,
              firstName: d.firstName,
              lastName: d.lastName,
              age: d.age,
              gender: d.gender,
              village: d.village,
              district: d.district,
              taluka: d.taluka,
              contactNumber: d.contactNumber ?? null,
              abhaId: d.abhaId ?? null,
              address: d.address ?? null,
              pinHash: data.pinHash ?? null,
              pinSalt: data.pinSalt ?? null,
              failedAuthAttempts: 0,
              lockoutUntil: null,
            },
            registered_by_asha_id: data.registeredByAshaId,
            household_id: data.householdId ?? null,
            created_at: now,
            updated_at: now,
          },
          userId: data.registeredByAshaId,
        },
        db
      );
    });

    emitPatientEvent({ type: 'created', patient: newPatient });
    return newPatient;
  },

  /**
   * Look up patient by unique Patient ID (e.g. JA-RG-482917).
   */
  async getByIdentifier(patientIdentifier: string): Promise<Patient | null> {
    const cleanId = normalizePatientIdentifier(patientIdentifier);
    if (!cleanId) return null;

    const db = await getDatabase();
    const row = await db.getFirstAsync<PatientRow>(
      `SELECT * FROM patients
       WHERE is_deleted = 0
       AND (
         UPPER(patient_identifier) = UPPER(?)
         OR demographics LIKE ?
       );`,
      cleanId,
      `%"patientIdentifier":"${cleanId}"%`
    );

    return row ? mapRowToPatient(row) : null;
  },

  /**
   * Look up all active patients registered under a given contact phone number in local SQLite.
   * Supports shared-family phone scenarios where multiple household members share a mobile.
   */
  async getByContactNumber(contactNumber: string): Promise<Patient[]> {
    const normalized = normalizePhoneNumber(contactNumber);
    if (!normalized) return [];

    const rawDigits = contactNumber.replace(/\D/g, '');
    const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

    const db = await getDatabase();
    const rows = await db.getAllAsync<PatientRow>(
      `SELECT * FROM patients
       WHERE is_deleted = 0
       AND (
         contact_number = ?
         OR contact_number = ?
         OR contact_number LIKE ?
         OR demographics LIKE ?
       )
       ORDER BY created_at ASC;`,
      normalized,
      tenDigits,
      `%${tenDigits}`,
      `%"contactNumber":"%${tenDigits}%"`
    );

    return rows.map(mapRowToPatient);
  },

  /**
   * Fetch active patient(s) directly from Supabase by contact phone number.
   * Enables cross-device / Web login for newly registered patients.
   */
  async fetchRemoteByContactNumber(contactNumber: string): Promise<Patient[]> {
    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      return [];
    }

    const normalized = normalizePhoneNumber(contactNumber);
    const rawDigits = contactNumber.replace(/\D/g, '');
    const tenDigits = rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits;

    try {
      const filterConditions = [
        `demographics->>contactNumber.eq.${tenDigits}`,
        `demographics->>contactNumber.eq.+91${tenDigits}`,
        `demographics->>contactNumber.like.%${tenDigits}`,
      ];
      if (normalized) {
        filterConditions.push(`demographics->>contactNumber.eq.${normalized}`);
      }

      const { data, error } = await supabase
        .from('patients')
        .select('*')
        .or(filterConditions.join(','));

      if (error) {
        logger.warn('PatientRepository', 'Remote phone lookup error', { error: error.message });
        return [];
      }

      if (!data || data.length === 0) {
        logger.info('PatientRepository', 'Remote phone lookup returned 0 rows', {
          queryFilter: filterConditions.join(','),
        });
        return [];
      }

      logger.info('PatientRepository', 'Remote phone lookup successful', {
        rowCount: data.length,
        rows: data.map((r: any) => {
          const demo = typeof r.demographics === 'string' ? JSON.parse(r.demographics) : (r.demographics || {});
          return {
            id: r.id,
            hasDemographics: !!r.demographics,
            hasPinHash: !!(demo.pinHash || r.pin_hash),
            hasPinSalt: !!(demo.pinSalt || r.pin_salt),
            pinHashLength: (demo.pinHash || r.pin_hash)?.length || 0,
            pinSaltLength: (demo.pinSalt || r.pin_salt)?.length || 0,
          };
        }),
      });

      return data.map(mapRemoteRowToPatient);
    } catch (err) {
      logger.warn('PatientRepository', 'Exception during remote patient lookup by phone', { error: String(err) });
      return [];
    }
  },

  /**
   * Fetch a patient directly from Supabase by unique Patient Identifier (e.g. JA-RG-482917).
   */
  async fetchRemoteByIdentifier(patientIdentifier: string): Promise<Patient | null> {
    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      return null;
    }

    const cleanId = normalizePatientIdentifier(patientIdentifier);
    if (!cleanId) return null;

    try {
      const { data, error } = await supabase
        .from('patients')
        .select('*')
        .or(`demographics->>patientIdentifier.eq.${cleanId},id.eq.${cleanId}`)
        .maybeSingle();

      if (error) {
        logger.warn('PatientRepository', 'Remote identifier lookup error', { error: error.message });
        return null;
      }

      return data ? mapRemoteRowToPatient(data) : null;
    } catch (err) {
      logger.warn('PatientRepository', 'Exception during remote patient lookup by identifier', { error: String(err) });
      return null;
    }
  },

  /**
   * Upsert a remote patient into the local SQLite database for offline caching.
   */
  async upsertFromRemote(patient: Patient): Promise<void> {
    const db = await getDatabase();
    const d = patient.demographics;
    const now = new Date().toISOString();
    const demoJson = JSON.stringify(d);

    await db.runAsync(
      `INSERT INTO patients (
        id, patient_identifier, first_name, last_name, age, gender, village, contact_number, abha_id,
        demographics, household_id, registered_by_asha_id, primary_facility_id, assigned_asha_id,
        pin_hash, pin_salt, failed_auth_attempts, lockout_until,
        version, is_deleted, created_at, updated_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        patient_identifier = COALESCE(excluded.patient_identifier, patients.patient_identifier),
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        age = excluded.age,
        gender = excluded.gender,
        village = excluded.village,
        contact_number = COALESCE(excluded.contact_number, patients.contact_number),
        abha_id = COALESCE(excluded.abha_id, patients.abha_id),
        demographics = excluded.demographics,
        household_id = COALESCE(excluded.household_id, patients.household_id),
        registered_by_asha_id = COALESCE(excluded.registered_by_asha_id, patients.registered_by_asha_id),
        primary_facility_id = COALESCE(excluded.primary_facility_id, patients.primary_facility_id),
        assigned_asha_id = COALESCE(excluded.assigned_asha_id, patients.assigned_asha_id),
        pin_hash = COALESCE(excluded.pin_hash, patients.pin_hash),
        pin_salt = COALESCE(excluded.pin_salt, patients.pin_salt),
        version = excluded.version,
        updated_at = excluded.updated_at,
        synced_at = excluded.synced_at;`,
      patient.id,
      patient.patientIdentifier ?? (d as any).patientIdentifier ?? null,
      d.firstName,
      d.lastName,
      d.age,
      d.gender,
      d.village,
      d.contactNumber ?? null,
      d.abhaId ?? null,
      demoJson,
      patient.householdId ?? null,
      patient.registeredByAshaId,
      patient.primaryFacilityId ?? null,
      patient.assignedAshaId ?? null,
      patient.pinHash ?? (d as any).pinHash ?? null,
      patient.pinSalt ?? (d as any).pinSalt ?? null,
      patient.failedAuthAttempts ?? 0,
      patient.lockoutUntil ?? null,
      patient.version || 1,
      patient.createdAt || now,
      patient.updatedAt || now,
      now
    );

    // Ensure self account-patient link exists
    await db.runAsync(
      `INSERT OR IGNORE INTO account_patients (id, account_id, patient_id, relationship, is_primary, created_at)
       VALUES (?, ?, ?, 'self', 1, ?);`,
      `acc_pat_${patient.id}_self`,
      patient.id,
      patient.id,
      now
    );
  },

  /**
   * Check for potential duplicate patient records matching ABHA ID, name & village, age/gender, or shared phone.
   */
  async checkDuplicate(demographics: PatientDemographics): Promise<Patient[]> {
    const db = await getDatabase();
    const cleanFirst = (demographics.firstName || '').trim().toLowerCase();
    const cleanLast = (demographics.lastName || '').trim().toLowerCase();
    const cleanVillage = (demographics.village || '').trim().toLowerCase();
    const cleanPhone = demographics.contactNumber ? demographics.contactNumber.trim() : '';
    const cleanAbha = (demographics.abhaId || '').trim();
    const ageNum = typeof demographics.age === 'number' ? demographics.age : parseInt(String(demographics.age), 10);
    const cleanGender = demographics.gender || '';

    const matchesMap = new Map<string, PatientRow>();

    // 1. Strong Match: ABHA ID
    if (cleanAbha) {
      const abhaRows = await db.getAllAsync<PatientRow>(
        `SELECT * FROM patients WHERE is_deleted = 0 AND (abha_id = ? OR demographics LIKE ?);`,
        cleanAbha,
        `%"abhaId":"${cleanAbha}"%`
      );
      for (const r of abhaRows) matchesMap.set(r.id, r);
    }

    // 2. Demographic Match: First Name + Last Name + Village
    if (cleanFirst && cleanLast && cleanVillage) {
      const demoRows = await db.getAllAsync<PatientRow>(
        `SELECT * FROM patients
         WHERE is_deleted = 0
         AND LOWER(first_name) = ? AND LOWER(last_name) = ? AND LOWER(village) = ?;`,
        cleanFirst,
        cleanLast,
        cleanVillage
      );
      for (const r of demoRows) matchesMap.set(r.id, r);
    }

    // 3. Name + Gender + Age (±2 years) Match
    if (cleanFirst && cleanLast && cleanGender && !isNaN(ageNum) && ageNum > 0) {
      const ageRows = await db.getAllAsync<PatientRow>(
        `SELECT * FROM patients
         WHERE is_deleted = 0
         AND LOWER(first_name) = ? AND LOWER(last_name) = ? AND gender = ?
         AND ABS(age - ?) <= 2;`,
        cleanFirst,
        cleanLast,
        cleanGender,
        ageNum
      );
      for (const r of ageRows) matchesMap.set(r.id, r);
    }

    // 4. Shared Phone Match (in same village)
    if (cleanPhone && cleanVillage) {
      const phoneRows = await db.getAllAsync<PatientRow>(
        `SELECT * FROM patients
         WHERE is_deleted = 0
         AND contact_number = ? AND LOWER(village) = ?;`,
        cleanPhone,
        cleanVillage
      );
      for (const r of phoneRows) matchesMap.set(r.id, r);
    }

    return Array.from(matchesMap.values()).map(mapRowToPatient);
  },

  /**
   * Update a patient's PIN credentials (e.g. ASHA-assisted PIN reset).
   */
  async updatePin(patientId: string, pinHash: string, pinSalt: string): Promise<void> {
    const now = new Date().toISOString();
    const existing = await this.getById(patientId);
    const existingDemo = existing?.demographics ? { ...existing.demographics } : {};

    const updatedDemo = {
      ...existingDemo,
      patientIdentifier: existing?.patientIdentifier,
      pinHash,
      pinSalt,
      failedAuthAttempts: 0,
      lockoutUntil: null,
    };
    const updatedDemoJson = JSON.stringify(updatedDemo);

    await withTransaction(async (db) => {
      await db.runAsync(
        `UPDATE patients
         SET pin_hash = ?, pin_salt = ?, demographics = ?, failed_auth_attempts = 0, lockout_until = NULL, updated_at = ?
         WHERE id = ?;`,
        pinHash,
        pinSalt,
        updatedDemoJson,
        now,
        patientId
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'patients',
          entityId: patientId,
          operation: 'update',
          payload: {
            id: patientId,
            demographics: updatedDemo,
            updated_at: now,
          },
        },
        db
      );
    });

    const updated = await this.getById(patientId);
    if (updated) {
      emitPatientEvent({ type: 'updated', patient: updated });
    }
  },

  /**
   * Apply an authoritative server-confirmed credential reset to the local SQLite patient cache.
   * STRICT INVARIANT: ZERO sync_queue mutations are enqueued. The server has already confirmed the change.
   */
  async applyAuthoritativeCredentialReset(
    patientId: string,
    pinHash: string,
    pinSalt: string,
    credentialVersion: number,
    pinUpdatedAt: string,
    pinUpdatedBy: string
  ): Promise<void> {
    const existing = await this.getById(patientId);
    const existingDemo = existing?.demographics || ({} as any);
    const updatedDemo = {
      ...existingDemo,
      patientIdentifier: existing?.patientIdentifier,
      pinHash,
      pinSalt,
      credentialVersion,
      pinUpdatedAt,
      pinUpdatedBy,
      failedAuthAttempts: 0,
      lockoutUntil: null,
    };
    const updatedDemoJson = JSON.stringify(updatedDemo);
    const now = new Date().toISOString();

    await withTransaction(async (db) => {
      await db.runAsync(
        `UPDATE patients
         SET pin_hash = ?, pin_salt = ?, credential_version = ?, pin_updated_at = ?, pin_updated_by = ?,
             demographics = ?, failed_auth_attempts = 0, lockout_until = NULL, updated_at = ?
         WHERE id = ? OR demographics LIKE ?;`,
        pinHash,
        pinSalt,
        credentialVersion,
        pinUpdatedAt,
        pinUpdatedBy,
        updatedDemoJson,
        now,
        patientId,
        `%"patientIdentifier":"${patientId}"%`
      );
    });

    const updated = await this.getById(patientId);
    if (updated) {
      emitPatientEvent({ type: 'updated', patient: updated });
    }
  },

  /**
   * Record authentication attempt for rate limiting & temporary lockout.
   */
  async recordAuthAttempt(
    patientId: string,
    success: boolean
  ): Promise<{ locked: boolean; remainingMinutes?: number }> {
    const db = await getDatabase();
    const patient = await this.getById(patientId);
    if (!patient) return { locked: false };

    if (success) {
      // Reset failure counter on successful login
      await db.runAsync(
        `UPDATE patients SET failed_auth_attempts = 0, lockout_until = NULL WHERE id = ?;`,
        patientId
      );
      return { locked: false };
    }

    const currentAttempts = (patient.failedAuthAttempts || 0) + 1;
    let lockoutUntil: string | null = null;

    if (currentAttempts >= MAX_FAILED_PIN_ATTEMPTS) {
      const lockDate = new Date(Date.now() + PIN_LOCKOUT_MINUTES * 60 * 1000);
      lockoutUntil = lockDate.toISOString();
      await db.runAsync(
        `UPDATE patients SET failed_auth_attempts = ?, lockout_until = ? WHERE id = ?;`,
        currentAttempts,
        lockoutUntil,
        patientId
      );
      return { locked: true, remainingMinutes: PIN_LOCKOUT_MINUTES };
    }

    await db.runAsync(
      `UPDATE patients SET failed_auth_attempts = ? WHERE id = ?;`,
      currentAttempts,
      patientId
    );
    return { locked: false };
  },

  /**
   * Update an existing patient locally and enqueue sync mutation with version increment.
   */
  async update(
    id: string,
    updates: Partial<Pick<Patient, 'demographics' | 'householdId' | 'primaryFacilityId' | 'assignedAshaId'>>
  ): Promise<Patient | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updatedDemographics = updates.demographics || existing.demographics;
    const updatedHouseholdId =
      updates.householdId !== undefined ? updates.householdId : existing.householdId;
    const updatedPrimaryFacilityId =
      updates.primaryFacilityId !== undefined ? updates.primaryFacilityId : existing.primaryFacilityId;
    const updatedAssignedAshaId =
      updates.assignedAshaId !== undefined ? updates.assignedAshaId : existing.assignedAshaId;
    const demographicsJson = JSON.stringify(updatedDemographics);
    const newVersion = (existing.version || 1) + 1;
    const d = updatedDemographics;

    const updatedPatient: Patient = {
      ...existing,
      demographics: updatedDemographics,
      firstName: d.firstName,
      lastName: d.lastName,
      age: d.age,
      gender: d.gender,
      village: d.village,
      contactNumber: d.contactNumber,
      abhaId: d.abhaId,
      householdId: updatedHouseholdId,
      primaryFacilityId: updatedPrimaryFacilityId,
      assignedAshaId: updatedAssignedAshaId,
      version: newVersion,
      updatedAt: now,
    };

    // Validate Maharashtra Geographic Hierarchy if district/taluka are specified
    if (d.district && d.taluka) {
      const geoValidation = validateMaharashtraHierarchy(d.district, d.taluka, d.village);
      if (!geoValidation.valid) {
        throw new Error(`Geographic Hierarchy Validation Error: ${geoValidation.error}`);
      }
    }

    await withTransaction(async (db) => {
      await db.runAsync(
        `UPDATE patients
         SET first_name = ?, last_name = ?, age = ?, gender = ?, village = ?,
             contact_number = ?, abha_id = ?, demographics = ?, household_id = ?,
             primary_facility_id = ?, assigned_asha_id = ?, version = ?, updated_at = ?
         WHERE id = ?;`,
        d.firstName,
        d.lastName,
        d.age,
        d.gender,
        d.village,
        d.contactNumber ?? null,
        d.abhaId ?? null,
        demographicsJson,
        updatedHouseholdId ?? null,
        updatedPrimaryFacilityId ?? null,
        updatedAssignedAshaId ?? null,
        newVersion,
        now,
        id
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'patients',
          entityId: id,
          operation: 'update',
          payload: {
            id,
            demographics: updatedDemographics,
            household_id: updatedHouseholdId ?? null,
            updated_at: now,
          },
        },
        db
      );
    });

    emitPatientEvent({ type: 'updated', patient: updatedPatient });
    return updatedPatient;
  },

  /**
   * Apply an inbound remote update from Supabase into SQLite.
   * Compares versions, preserves local dirty changes if conflicting, and notifies subscribers.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<Patient | null> {
    if (!remoteRecord || !remoteRecord.id) return null;

    const db = await getDatabase();
    const existing = await this.getById(remoteRecord.id);

    // Check if there are unsynced local mutations in the queue
    const dirty = await db.getFirstAsync(
      `SELECT id FROM sync_queue WHERE entity_type = 'patients' AND entity_id = ?;`,
      remoteRecord.id
    );

    const remoteVersion = (remoteRecord.version as number) || 1;
    const localVersion = existing?.version || 1;
    if (existing && dirty && localVersion >= remoteVersion) {
      // Local changes take precedence until pushed or flagged as conflict
      logger.info('PatientRepository', `Preserving local dirty patient ${remoteRecord.id} (Local v${localVersion} >= Remote v${remoteVersion})`);
      return existing;
    }

    let demographics: PatientDemographics;
    if (typeof remoteRecord.demographics === 'string') {
      try {
        demographics = JSON.parse(remoteRecord.demographics);
      } catch {
        demographics = { firstName: '', lastName: '', age: 0, gender: 'other', village: '' };
      }
    } else if (remoteRecord.demographics && typeof remoteRecord.demographics === 'object') {
      demographics = remoteRecord.demographics;
    } else {
      demographics = {
        firstName: remoteRecord.first_name || '',
        lastName: remoteRecord.last_name || '',
        age: remoteRecord.age || 0,
        gender: remoteRecord.gender || 'other',
        village: remoteRecord.village || '',
        contactNumber: remoteRecord.contact_number || undefined,
        abhaId: remoteRecord.abha_id || undefined,
      };
    }

    const dAny = (demographics || {}) as any;
    const patientIdentifier: string | null =
      remoteRecord.patient_identifier ||
      dAny.patientIdentifier ||
      dAny.patient_identifier ||
      existing?.patientIdentifier ||
      null;

    const pinHash: string | null =
      remoteRecord.pin_hash ||
      dAny.pinHash ||
      dAny.pin_hash ||
      existing?.pinHash ||
      null;

    const pinSalt: string | null =
      remoteRecord.pin_salt ||
      dAny.pinSalt ||
      dAny.pin_salt ||
      existing?.pinSalt ||
      null;

    const demographicsJson = JSON.stringify(demographics);
    const now = new Date().toISOString();

    if (existing) {
      await db.runAsync(
        `UPDATE patients
         SET patient_identifier = COALESCE(?, patient_identifier),
             first_name = ?, last_name = ?, age = ?, gender = ?, village = ?,
             contact_number = ?, abha_id = ?, demographics = ?, household_id = ?,
             primary_facility_id = ?, assigned_asha_id = ?,
             pin_hash = COALESCE(?, pin_hash), pin_salt = COALESCE(?, pin_salt),
             version = ?, updated_at = ?, synced_at = ?
         WHERE id = ?;`,
        patientIdentifier,
        demographics.firstName,
        demographics.lastName,
        demographics.age,
        demographics.gender,
        demographics.village,
        demographics.contactNumber ?? null,
        demographics.abhaId ?? null,
        demographicsJson,
        remoteRecord.household_id ?? null,
        remoteRecord.primary_facility_id ?? null,
        remoteRecord.assigned_asha_id ?? null,
        pinHash,
        pinSalt,
        remoteVersion,
        remoteRecord.updated_at || now,
        now,
        remoteRecord.id
      );
    } else {
      await db.runAsync(
        `INSERT INTO patients (
          id, patient_identifier, first_name, last_name, age, gender, village, contact_number, abha_id,
          demographics, household_id, registered_by_asha_id, primary_facility_id, assigned_asha_id,
          pin_hash, pin_salt, failed_auth_attempts, lockout_until,
          version, is_deleted, created_at, updated_at, synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 0, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          patient_identifier = COALESCE(excluded.patient_identifier, patients.patient_identifier),
          first_name = excluded.first_name,
          last_name = excluded.last_name,
          age = excluded.age,
          gender = excluded.gender,
          village = excluded.village,
          contact_number = COALESCE(excluded.contact_number, patients.contact_number),
          abha_id = COALESCE(excluded.abha_id, patients.abha_id),
          demographics = excluded.demographics,
          household_id = COALESCE(excluded.household_id, patients.household_id),
          registered_by_asha_id = COALESCE(excluded.registered_by_asha_id, patients.registered_by_asha_id),
          primary_facility_id = COALESCE(excluded.primary_facility_id, patients.primary_facility_id),
          assigned_asha_id = COALESCE(excluded.assigned_asha_id, patients.assigned_asha_id),
          pin_hash = COALESCE(excluded.pin_hash, patients.pin_hash),
          pin_salt = COALESCE(excluded.pin_salt, patients.pin_salt),
          version = excluded.version,
          updated_at = excluded.updated_at,
          synced_at = excluded.synced_at;`,
        remoteRecord.id,
        patientIdentifier,
        demographics.firstName,
        demographics.lastName,
        demographics.age,
        demographics.gender,
        demographics.village,
        demographics.contactNumber ?? null,
        demographics.abhaId ?? null,
        demographicsJson,
        remoteRecord.household_id ?? null,
        remoteRecord.registered_by_asha_id || 'remote_import',
        remoteRecord.primary_facility_id ?? null,
        remoteRecord.assigned_asha_id ?? null,
        pinHash,
        pinSalt,
        remoteVersion,
        remoteRecord.created_at || now,
        remoteRecord.updated_at || now,
        now
      );

      // Automatically ensure account_patients link exists for self login
      const linkId = `acc_pat_${remoteRecord.id}_self`;
      await db.runAsync(
        `INSERT OR IGNORE INTO account_patients (id, account_id, patient_id, relationship, is_primary, created_at)
         VALUES (?, ?, ?, 'self', 1, ?);`,
        linkId,
        remoteRecord.id,
        remoteRecord.id,
        now
      );
    }

    const appliedPatient = await this.getById(remoteRecord.id);
    if (appliedPatient) {
      emitPatientEvent({ type: existing ? 'updated' : 'created', patient: appliedPatient });
    }
    return appliedPatient;
  },

  /**
   * Local-First Fetch with Background Remote Freshness Check.
   * Returns SQLite local representation immediately, and asynchronously updates from Supabase if connected.
   */
  async fetchFresh(patientId: string): Promise<Patient | null> {
    const local = await this.getById(patientId);

    // Background freshness check if Supabase is configured
    if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      (async () => {
        try {
          const { data: remote, error } = await supabase
            .from('patients')
            .select('*')
            .eq('id', patientId)
            .maybeSingle();

          if (!error && remote) {
            await patientRepository.applyRemoteUpdate(remote);
          }
        } catch (err) {
          logger.debug('PatientRepository', 'Background freshness check non-blocking', { error: String(err) });
        }
      })();
    }

    return local;
  },

  /**
   * Retrieve a single patient by ID.
   */
  async getById(id: string): Promise<Patient | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<PatientRow>(
      `SELECT * FROM patients WHERE id = ? AND is_deleted = 0;`,
      id
    );

    return row ? mapRowToPatient(row) : null;
  },

  /**
   * Retrieve all active (non-deleted) patients.
   */
  async getAll(): Promise<Patient[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PatientRow>(
      `SELECT * FROM patients WHERE is_deleted = 0 ORDER BY created_at DESC;`
    );

    return rows.map(mapRowToPatient);
  },

  /**
   * Mark a patient record as successfully synced.
   */
  async markSynced(id: string, syncedAt: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE patients SET synced_at = ? WHERE id = ?;', syncedAt, id);
  },

  /**
   * Soft-delete a patient.
   */
  async softDelete(id: string): Promise<void> {
    const now = new Date().toISOString();

    await withTransaction(async (db) => {
      await db.runAsync(
        'UPDATE patients SET is_deleted = 1, updated_at = ? WHERE id = ?;',
        now,
        id
      );

      await syncQueueRepository.enqueue(
        {
          entityType: 'patients',
          entityId: id,
          operation: 'delete',
          payload: { id, is_deleted: 1, updated_at: now },
        },
        db
      );
    });

    emitPatientEvent({ type: 'deleted', patientId: id });
  },

  /**
   * Permanently delete a patient and cascade cleanup in local SQLite.
   */
  async hardDelete(id: string): Promise<void> {
    await withTransaction(async (db) => {
      const safeDelete = async (tableName: string, col: string = 'patient_id') => {
        try {
          await db.runAsync(`DELETE FROM ${tableName} WHERE ${col} = ?;`, id);
        } catch (e: any) {
          if (!String(e).toLowerCase().includes('no such table')) {
            throw e;
          }
        }
      };

      await safeDelete('encounters');
      await safeDelete('vitals');
      await safeDelete('symptoms');
      await safeDelete('risk_assessments');
      await safeDelete('referrals');
      await safeDelete('prescriptions');
      await safeDelete('followups');
      await safeDelete('care_gaps');
      await safeDelete('care_needs');
      await safeDelete('clinical_documents');
      await safeDelete('consultation_messages');
      await safeDelete('teleconsultation_sessions');
      await safeDelete('account_patients');
      await safeDelete('sync_queue', 'entity_id');
      await db.runAsync('DELETE FROM patients WHERE id = ?;', id);
    });

    emitPatientEvent({ type: 'deleted', patientId: id });
  },
};
