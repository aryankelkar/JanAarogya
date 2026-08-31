/**
 * Phase 0 Acceptance Test: Verification of SQLite Migration Runner,
 * Schema DDL, and Master Facility Reference Data Seeding.
 */

import { getDatabase } from './database';
import { runMigrations } from './migrations';
import { DEFAULT_FACILITIES } from './schema';

export async function testPhase0Migrations(): Promise<{
  success: boolean;
  appliedVersion: number;
  facilitiesCount: number;
  tablesVerified: string[];
  error?: string;
}> {
  try {
    // 1. Run migrations
    await runMigrations();

    const db = await getDatabase();

    // 2. Verify _migrations table has version 2
    const migrationRows = await db.getAllAsync<{ version: number }>(
      'SELECT version FROM _migrations ORDER BY version DESC;'
    );
    const latestVersion = migrationRows[0]?.version || 0;

    // 3. Verify facilities table contains seeded master records
    const facilityRows = await db.getAllAsync<{ id: string; name: string }>(
      'SELECT id, name FROM facilities;'
    );

    // 4. Verify core new tables exist and can be queried
    const verifiedTables = ['facilities', 'profiles', 'account_patients', 'referral_status_history', 'audit_events', 'notifications_reminders'];
    for (const table of verifiedTables) {
      await db.getAllAsync(`SELECT * FROM ${table} LIMIT 1;`);
    }

    const isSuccess = latestVersion >= 2 && facilityRows.length >= DEFAULT_FACILITIES.length;

    return {
      success: isSuccess,
      appliedVersion: latestVersion,
      facilitiesCount: facilityRows.length,
      tablesVerified: verifiedTables,
    };
  } catch (err) {
    return {
      success: false,
      appliedVersion: 0,
      facilitiesCount: 0,
      tablesVerified: [],
      error: String(err),
    };
  }
}
