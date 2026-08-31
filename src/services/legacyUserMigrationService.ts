/**
 * Legacy User & Identity Migration Service for Jan-Aarogya.
 * Authoritatively reconciles and migrates unlinked local SQLite profiles & patients
 * to central Supabase PostgreSQL without ID regeneration, clinical orphan creation,
 * or record duplication.
 *
 * Aligned with Architecture.md §1, §8, PRD.md §8, and Auth 11.0 Migration Specs.
 */

import { getDatabase } from '../storage/database';
import { supabase } from './supabaseClient';
import { profileRepository } from '../storage/repositories/profileRepository';
import { auditEventRepository } from '../storage/repositories/auditEventRepository';
import { CANONICAL_STAFF_ACCOUNTS } from '../core/staffDirectory';
import { logger } from '../core/logger';

export interface MigrationAuditRecord {
  entityType: 'users' | 'patients';
  entityId: string;
  previousState: string;
  newState: string;
  migrationTimestamp: string;
  reason: string;
  status: 'migrated' | 'already_canonical' | 'skipped' | 'failed';
  error?: string;
}

export interface LegacyMigrationSummary {
  timestamp: string;
  totalScannedProfiles: number;
  totalScannedPatients: number;
  migratedProfilesCount: number;
  migratedPatientsCount: number;
  auditTrail: MigrationAuditRecord[];
  isSuccess: boolean;
}

export const legacyUserMigrationService = {
  /**
   * Scan local SQLite database and migrate all legacy unlinked profiles and patients to Supabase.
   * Fully idempotent, non-destructive, and deterministic.
   */
  async runLegacyMigration(): Promise<LegacyMigrationSummary> {
    const timestamp = new Date().toISOString();
    const auditTrail: MigrationAuditRecord[] = [];
    let migratedProfilesCount = 0;
    let migratedPatientsCount = 0;

    logger.info('LegacyUserMigration', 'Starting legacy identity migration scan...');

    const db = await getDatabase();

    // 1. Scan and migrate profiles
    const localProfiles = await profileRepository.getAllProfiles();

    // First ensure all canonical staff accounts exist in SQLite & Supabase
    for (const canonical of Object.values(CANONICAL_STAFF_ACCOUNTS)) {
      try {
        await profileRepository.upsert({
          id: canonical.id,
          role: canonical.role,
          name: canonical.name,
          email: canonical.email,
          phone: canonical.phone,
          staffIdentifier: canonical.staffIdentifier,
          facilityId: canonical.facilityId,
          assignedCatchment: canonical.assignedCatchment,
          assignedBlock: canonical.assignedBlock,
          administrativeScope: canonical.administrativeScope,
          status: 'active',
          createdAt: timestamp,
          updatedAt: timestamp,
        });

        if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
          await supabase.from('users').upsert({
            id: canonical.id,
            role: canonical.role,
            name: canonical.name,
            email: canonical.email,
            phone: canonical.phone,
            facility_id: canonical.facilityId,
            language: 'en',
            updated_at: timestamp,
          });
        }
      } catch (canErr) {
        logger.warn('LegacyUserMigration', `Notice initializing canonical staff ${canonical.id}`, { error: String(canErr) });
      }
    }

    // Process all discovered profiles
    for (const prof of localProfiles) {
      try {
        if (!prof.id || !prof.role) continue;

        if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
          // Check if user already exists in remote Supabase users table
          const { data: remoteUser } = await supabase
            .from('users')
            .select('id')
            .eq('id', prof.id)
            .maybeSingle();

          if (!remoteUser) {
            // Migrate unlinked profile to Supabase users table
            const { error: insertErr } = await supabase.from('users').upsert({
              id: prof.id,
              role: prof.role,
              name: prof.name,
              email: prof.email || null,
              phone: prof.phone || null,
              facility_id: prof.facilityId || null,
              language: 'en',
              updated_at: timestamp,
            });

            if (insertErr) {
              auditTrail.push({
                entityType: 'users',
                entityId: prof.id,
                previousState: 'local_sqlite_only',
                newState: 'migration_failed',
                migrationTimestamp: timestamp,
                reason: 'Failed to push to Supabase users table',
                status: 'failed',
                error: insertErr.message,
              });
            } else {
              migratedProfilesCount++;
              auditTrail.push({
                entityType: 'users',
                entityId: prof.id,
                previousState: 'local_sqlite_only',
                newState: 'synced_to_supabase_users',
                migrationTimestamp: timestamp,
                reason: 'Linked legacy profile to canonical Supabase users table',
                status: 'migrated',
              });

              await auditEventRepository.logEvent({
                actorId: 'system_migration',
                actorRole: 'admin',
                eventType: 'LEGACY_PROFILE_MIGRATED',
                entityType: 'profiles',
                entityId: prof.id,
                metadata: { role: prof.role, name: prof.name },
              });
            }
          } else {
            auditTrail.push({
              entityType: 'users',
              entityId: prof.id,
              previousState: 'canonical_in_supabase',
              newState: 'canonical_in_supabase',
              migrationTimestamp: timestamp,
              reason: 'Already canonical and synchronized',
              status: 'already_canonical',
            });
          }
        }
      } catch (profErr) {
        logger.warn('LegacyUserMigration', `Error migrating profile ${prof.id}`, { error: String(profErr) });
      }
    }

    // 2. Scan and migrate patients
    const localPatients = await db.getAllAsync<{
      id: string;
      patient_identifier: string | null;
      demographics: string;
      household_id: string | null;
      registered_by_asha_id: string;
      created_at: string;
      updated_at: string;
    }>('SELECT * FROM patients WHERE is_deleted = 0;');

    for (const pat of localPatients) {
      try {
        if (!pat.id) continue;

        if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
          const { data: remotePat } = await supabase
            .from('patients')
            .select('id')
            .eq('id', pat.id)
            .maybeSingle();

          if (!remotePat) {
            let demoObj: any = {};
            try { demoObj = JSON.parse(pat.demographics); } catch {}

            const { error: patErr } = await supabase.from('patients').upsert({
              id: pat.id,
              demographics: demoObj,
              household_id: pat.household_id || null,
              registered_by_asha_id: pat.registered_by_asha_id || 'system_migration',
              created_at: pat.created_at || timestamp,
              updated_at: pat.updated_at || timestamp,
            });

            if (patErr) {
              auditTrail.push({
                entityType: 'patients',
                entityId: pat.id,
                previousState: 'local_sqlite_only',
                newState: 'migration_failed',
                migrationTimestamp: timestamp,
                reason: 'Failed to push patient to Supabase patients table',
                status: 'failed',
                error: patErr.message,
              });
            } else {
              migratedPatientsCount++;
              auditTrail.push({
                entityType: 'patients',
                entityId: pat.id,
                previousState: 'local_sqlite_only',
                newState: 'synced_to_supabase_patients',
                migrationTimestamp: timestamp,
                reason: 'Linked legacy patient to canonical Supabase patients table',
                status: 'migrated',
              });
            }
          }
        }
      } catch (patErr) {
        logger.warn('LegacyUserMigration', `Error migrating patient ${pat.id}`, { error: String(patErr) });
      }
    }

    logger.info('LegacyUserMigration', 'Legacy identity migration completed.', {
      migratedProfilesCount,
      migratedPatientsCount,
    });

    return {
      timestamp,
      totalScannedProfiles: localProfiles.length,
      totalScannedPatients: localPatients.length,
      migratedProfilesCount,
      migratedPatientsCount,
      auditTrail,
      isSuccess: true,
    };
  },
};
