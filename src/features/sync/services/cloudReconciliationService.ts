/**
 * Cloud Reconciliation Diagnostic Service for Jan-Aarogya.
 * Compares authoritative SQLite WAL data vs Supabase Cloud records for any authenticated user.
 * Identifies exact record differences, missing IDs, and synchronicity metrics.
 * Aligned with Architecture.md §8, Phase 28.5 Requirements, and Production Verification Plan.
 */

import { getDatabase } from '../../../storage/database';
import { supabase } from '../../../services/supabaseClient';
import { logger } from '../../../core/logger';
import { UserRole } from '../../../types/domain';

export interface EntityReconciliationDetail {
  localCount: number;
  remoteCount: number;
  isMatch: boolean;
  missingRemotely: string[];
  missingLocally: string[];
}

export interface CloudReconciliationResult {
  userId: string;
  role: UserRole;
  timestamp: string;
  isOverallMatch: boolean;
  totalLocalRecords: number;
  totalRemoteRecords: number;
  entities: Record<string, EntityReconciliationDetail>;
  summaryText: string;
}

export const cloudReconciliationService = {
  /**
   * Reconcile local SQLite database vs remote Supabase database for an authenticated user.
   */
  async reconcileUserData(
    userId: string,
    role: UserRole,
    patientId?: string
  ): Promise<CloudReconciliationResult> {
    const timestamp = new Date().toISOString();
    const db = await getDatabase();

    const monitoredTables = [
      'patients',
      'encounters',
      'vitals',
      'symptoms',
      'prescriptions',
      'referrals',
      'followups',
      'care_gaps',
    ];

    const entities: Record<string, EntityReconciliationDetail> = {};
    let totalLocal = 0;
    let totalRemote = 0;
    let isOverallMatch = true;

    for (const table of monitoredTables) {
      try {
        // 1. Fetch Local IDs from SQLite
        let localSql = `SELECT id FROM ${table};`;
        if (patientId && ['encounters', 'vitals', 'symptoms', 'prescriptions', 'referrals', 'followups', 'care_gaps'].includes(table)) {
          localSql = `SELECT id FROM ${table} WHERE patient_id = '${patientId}';`;
        }

        const localRows = await db.getAllAsync<{ id: string }>(localSql);
        const localIds = new Set(localRows.map((r) => r.id));

        // 2. Fetch Remote IDs from Supabase
        let remoteQuery = supabase.from(table).select('id');
        if (patientId && ['encounters', 'vitals', 'symptoms', 'prescriptions', 'referrals', 'followups', 'care_gaps'].includes(table)) {
          remoteQuery = remoteQuery.eq('patient_id', patientId);
        }

        const { data: remoteRows } = await remoteQuery;
        const remoteIds = new Set(remoteRows ? remoteRows.map((r: any) => r.id) : []);

        const missingRemotely: string[] = [];
        const missingLocally: string[] = [];

        localIds.forEach((id) => {
          if (!remoteIds.has(id)) missingRemotely.push(id);
        });

        remoteIds.forEach((id) => {
          if (!localIds.has(id)) missingLocally.push(id);
        });

        const isMatch = missingRemotely.length === 0 && missingLocally.length === 0;
        if (!isMatch) isOverallMatch = false;

        totalLocal += localIds.size;
        totalRemote += remoteIds.size;

        entities[table] = {
          localCount: localIds.size,
          remoteCount: remoteIds.size,
          isMatch,
          missingRemotely,
          missingLocally,
        };
      } catch (err) {
        logger.warn('CloudReconciliation', `Error auditing table ${table}`, { error: String(err) });
        entities[table] = {
          localCount: 0,
          remoteCount: 0,
          isMatch: false,
          missingRemotely: [],
          missingLocally: [],
        };
        isOverallMatch = false;
      }
    }

    // Build human-readable diagnostic summary
    let summaryText = `--- JAN-AAROGYA CLOUD RECONCILIATION REPORT ---\n`;
    summaryText += `User: ${userId} (${role.toUpperCase()})\n`;
    summaryText += `Timestamp: ${timestamp}\n`;
    summaryText += `Overall Status: ${isOverallMatch ? '✓ 100% IN FULL HARMONY' : '⚠ DISCREPANCY DETECTED'}\n\n`;

    for (const [table, detail] of Object.entries(entities)) {
      summaryText += `${table.toUpperCase()}: Local = ${detail.localCount} | Server = ${detail.remoteCount} -> ${detail.isMatch ? 'MATCH' : 'DIFFERENCE'}\n`;
      if (detail.missingRemotely.length > 0) {
        summaryText += `   Missing on Server: [${detail.missingRemotely.slice(0, 3).join(', ')}${detail.missingRemotely.length > 3 ? ` ... +${detail.missingRemotely.length - 3} more` : ''}]\n`;
      }
      if (detail.missingLocally.length > 0) {
        summaryText += `   Missing on Local Device: [${detail.missingLocally.slice(0, 3).join(', ')}${detail.missingLocally.length > 3 ? ` ... +${detail.missingLocally.length - 3} more` : ''}]\n`;
      }
    }

    logger.info('CloudReconciliation', summaryText);

    return {
      userId,
      role,
      timestamp,
      isOverallMatch,
      totalLocalRecords: totalLocal,
      totalRemoteRecords: totalRemote,
      entities,
      summaryText,
    };
  },
};
