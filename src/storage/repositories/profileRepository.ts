/**
 * Repository for User Profiles (Staff & System Accounts).
 * Provides local-first querying, caching, and reactive subscriptions for Doctors, ASHA Workers, and Admins.
 * Aligned with Architecture.md §4, §10, PRD.md, and Admin Provisioning Specs.
 */

import { getDatabase } from '../database';
import { Profile, UserRole } from '../../types/domain';
import { logger } from '../../core/logger';

interface ProfileRow {
  id: string;
  role: UserRole;
  name: string;
  email: string | null;
  phone: string | null;
  staff_identifier: string | null;
  specialization: string | null;
  facility_id: string | null;
  assigned_catchment: string | null;
  assigned_block: string | null;
  administrative_scope: string | null;
  status: 'active' | 'suspended' | 'deactivated';
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapRowToProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    role: row.role,
    name: row.name,
    email: row.email ?? undefined,
    phone: row.phone ?? undefined,
    staffIdentifier: row.staff_identifier ?? undefined,
    specialization: row.specialization ?? undefined,
    facilityId: row.facility_id ?? undefined,
    assignedCatchment: row.assigned_catchment ?? undefined,
    assignedBlock: row.assigned_block ?? undefined,
    administrativeScope: row.administrative_scope ?? undefined,
    status: row.status || 'active',
    lastLoginAt: row.last_login_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type ProfileChangeEvent =
  | { type: 'upserted'; profile: Profile }
  | { type: 'status_changed'; profileId: string; status: 'active' | 'suspended' | 'deactivated' }
  | { type: 'deleted'; profileId: string };

type ProfileChangeListener = (event: ProfileChangeEvent) => void;
const globalProfileListeners: Set<ProfileChangeListener> = new Set();

function emitProfileEvent(event: ProfileChangeEvent) {
  globalProfileListeners.forEach((listener) => {
    try {
      listener(event);
    } catch (err) {
      logger.error('ProfileRepository', 'Error in profile listener', { error: String(err) });
    }
  });
}

export const profileRepository = {
  /**
   * Subscribe to profile changes.
   */
  subscribe(listener: ProfileChangeListener): () => void {
    globalProfileListeners.add(listener);
    return () => {
      globalProfileListeners.delete(listener);
    };
  },

  /**
   * Retrieve all user profiles from local SQLite cache.
   */
  async getAllProfiles(): Promise<Profile[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ProfileRow>(
      'SELECT * FROM profiles ORDER BY role ASC, name ASC;'
    );
    return rows.map(mapRowToProfile);
  },

  /**
   * Retrieve profiles filtered by role (e.g. 'doctor', 'asha', 'admin').
   */
  async getByRole(role: UserRole): Promise<Profile[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ProfileRow>(
      'SELECT * FROM profiles WHERE role = ? ORDER BY name ASC;',
      role
    );
    return rows.map(mapRowToProfile);
  },

  /**
   * Retrieve a specific profile by unique UUID.
   */
  async getById(id: string): Promise<Profile | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<ProfileRow>(
      'SELECT * FROM profiles WHERE id = ?;',
      id
    );
    return row ? mapRowToProfile(row) : null;
  },

  /**
   * Retrieve a profile by human-readable Staff ID (e.g. JA-DOC-482917).
   */
  async getByIdentifier(staffIdentifier: string): Promise<Profile | null> {
    const db = await getDatabase();
    const cleanId = staffIdentifier.trim().toUpperCase();
    const row = await db.getFirstAsync<ProfileRow>(
      'SELECT * FROM profiles WHERE UPPER(staff_identifier) = ?;',
      cleanId
    );
    return row ? mapRowToProfile(row) : null;
  },

  /**
   * Retrieve a profile by email address (case-insensitive).
   */
  async getByEmail(email: string): Promise<Profile | null> {
    const db = await getDatabase();
    const cleanEmail = email.trim().toLowerCase();
    const row = await db.getFirstAsync<ProfileRow>(
      'SELECT * FROM profiles WHERE LOWER(email) = ?;',
      cleanEmail
    );
    return row ? mapRowToProfile(row) : null;
  },

  /**
   * Retrieve a profile by mobile contact number.
   */
  async getByPhone(phone: string): Promise<Profile | null> {
    const db = await getDatabase();
    const digits = phone.replace(/\D/g, '');
    const row = await db.getFirstAsync<ProfileRow>(
      'SELECT * FROM profiles WHERE phone LIKE ? OR phone LIKE ?;',
      `%${digits}%`,
      phone.trim()
    );
    return row ? mapRowToProfile(row) : null;
  },

  /**
   * Search profiles across name, staff ID, email, phone, or catchment.
   */
  async search(query: string, role?: UserRole): Promise<Profile[]> {
    const db = await getDatabase();
    const q = `%${query.trim().toLowerCase()}%`;
    let sql = `
      SELECT * FROM profiles
      WHERE (
        LOWER(name) LIKE ? OR
        LOWER(COALESCE(email, '')) LIKE ? OR
        LOWER(COALESCE(phone, '')) LIKE ? OR
        LOWER(COALESCE(staff_identifier, '')) LIKE ? OR
        LOWER(COALESCE(assigned_catchment, '')) LIKE ?
      )
    `;
    const params: any[] = [q, q, q, q, q];

    if (role) {
      sql += ' AND role = ?';
      params.push(role);
    }
    sql += ' ORDER BY name ASC;';

    const rows = await db.getAllAsync<ProfileRow>(sql, ...params);
    return rows.map(mapRowToProfile);
  },

  /**
   * Insert or update a profile in local SQLite cache.
   */
  async upsert(profile: Profile): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    let safeFacilityId: string | null = profile.facilityId ?? null;
    if (safeFacilityId) {
      try {
        const facCheck = await db.getFirstAsync<{ id: string }>(
          'SELECT id FROM facilities WHERE id = ?;',
          safeFacilityId
        );
        if (!facCheck) {
          safeFacilityId = null;
        }
      } catch {
        safeFacilityId = null;
      }
    }

    await db.runAsync(
      `INSERT INTO profiles (
        id, role, name, email, phone, staff_identifier, specialization,
        facility_id, assigned_catchment, assigned_block, administrative_scope,
        status, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        role = excluded.role,
        name = excluded.name,
        email = excluded.email,
        phone = excluded.phone,
        staff_identifier = excluded.staff_identifier,
        specialization = excluded.specialization,
        facility_id = excluded.facility_id,
        assigned_catchment = excluded.assigned_catchment,
        assigned_block = excluded.assigned_block,
        administrative_scope = excluded.administrative_scope,
        status = excluded.status,
        last_login_at = excluded.last_login_at,
        updated_at = excluded.updated_at;`,
      profile.id,
      profile.role,
      profile.name,
      profile.email ?? null,
      profile.phone ?? null,
      profile.staffIdentifier ?? null,
      profile.specialization ?? null,
      safeFacilityId,
      profile.assignedCatchment ?? null,
      profile.assignedBlock ?? null,
      profile.administrativeScope ?? null,
      profile.status || 'active',
      profile.lastLoginAt ?? null,
      profile.createdAt || now,
      profile.updatedAt || now
    );

    emitProfileEvent({ type: 'upserted', profile });
  },

  /**
   * Update staff account status ('active' | 'suspended' | 'deactivated').
   */
  async updateStatus(id: string, status: 'active' | 'suspended' | 'deactivated'): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      'UPDATE profiles SET status = ?, updated_at = ? WHERE id = ?;',
      status,
      now,
      id
    );

    emitProfileEvent({ type: 'status_changed', profileId: id, status });
  },

  /**
   * Reassign a staff member to a healthcare facility.
   */
  async updateFacility(id: string, facilityId: string | null): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      'UPDATE profiles SET facility_id = ?, updated_at = ? WHERE id = ?;',
      facilityId,
      now,
      id
    );

    const updated = await profileRepository.getById(id);
    if (updated) {
      emitProfileEvent({ type: 'upserted', profile: updated });
    }
  },

  /**
   * Reassign an ASHA worker to a specific operational catchment village/block.
   */
  async updateCatchment(id: string, assignedCatchment: string | null, assignedBlock?: string): Promise<void> {
    const db = await getDatabase();
    const now = new Date().toISOString();

    if (assignedBlock !== undefined) {
      await db.runAsync(
        'UPDATE profiles SET assigned_catchment = ?, assigned_block = ?, updated_at = ? WHERE id = ?;',
        assignedCatchment,
        assignedBlock,
        now,
        id
      );
    } else {
      await db.runAsync(
        'UPDATE profiles SET assigned_catchment = ?, updated_at = ? WHERE id = ?;',
        assignedCatchment,
        now,
        id
      );
    }

    const updated = await profileRepository.getById(id);
    if (updated) {
      emitProfileEvent({ type: 'upserted', profile: updated });
    }
  },

  /**
   * Apply remote inbound user profile row from Supabase into local SQLite WAL.
   */
  async applyRemoteUpdate(remoteRecord: any): Promise<void> {
    if (!remoteRecord || !remoteRecord.id || !remoteRecord.role) return;
    const db = await getDatabase();
    const now = new Date().toISOString();

    await db.runAsync(
      `INSERT INTO profiles (
        id, role, name, email, phone, staff_identifier, specialization,
        facility_id, assigned_catchment, assigned_block, administrative_scope,
        status, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        role = excluded.role,
        name = excluded.name,
        email = excluded.email,
        phone = excluded.phone,
        staff_identifier = excluded.staff_identifier,
        specialization = excluded.specialization,
        facility_id = excluded.facility_id,
        assigned_catchment = excluded.assigned_catchment,
        assigned_block = excluded.assigned_block,
        administrative_scope = excluded.administrative_scope,
        status = excluded.status,
        last_login_at = excluded.last_login_at,
        updated_at = excluded.updated_at;`,
      remoteRecord.id,
      remoteRecord.role,
      remoteRecord.name || 'Staff User',
      remoteRecord.email || null,
      remoteRecord.phone || null,
      remoteRecord.staff_identifier || null,
      remoteRecord.specialization || null,
      remoteRecord.facility_id || null,
      remoteRecord.assigned_catchment || null,
      remoteRecord.assigned_block || null,
      remoteRecord.administrative_scope || null,
      remoteRecord.status || 'active',
      remoteRecord.last_login_at || null,
      remoteRecord.created_at || now,
      remoteRecord.updated_at || now
    );

    const updated = await profileRepository.getById(remoteRecord.id);
    if (updated) {
      emitProfileEvent({ type: 'upserted', profile: updated });
    }
  },

  /**
   * Delete a profile from local SQLite cache.
   */
  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM profiles WHERE id = ?;', id);
    emitProfileEvent({ type: 'deleted', profileId: id });
  },
};

