/**
 * Repository for Normalized Referral Status History.
 * Append-only state transition audit trail for closed-loop referral tracking.
 * Aligned with Architecture.md §4, §10 and PRD.md.
 */

import { getDatabase } from '../database';
import { ReferralStatus, ReferralStatusHistoryRecord } from '../../types/domain';

interface ReferralStatusHistoryRow {
  id: string;
  referral_id: string;
  from_status: ReferralStatus;
  to_status: ReferralStatus;
  changed_by_id: string;
  facility_id: string | null;
  notes: string | null;
  created_at: string;
}

function mapRowToHistory(row: ReferralStatusHistoryRow): ReferralStatusHistoryRecord {
  return {
    id: row.id,
    referralId: row.referral_id,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    changedById: row.changed_by_id,
    facilityId: row.facility_id ?? undefined,
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
  };
}

export const referralStatusHistoryRepository = {
  /**
   * Retrieve complete chronological status transition history for a referral.
   */
  async getByReferralId(referralId: string): Promise<ReferralStatusHistoryRecord[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<ReferralStatusHistoryRow>(
      `SELECT * FROM referral_status_history WHERE referral_id = ? ORDER BY created_at ASC;`,
      referralId
    );
    return rows.map(mapRowToHistory);
  },

  /**
   * Record a new status transition entry (called within atomic referral transitions).
   */
  async createEntry(
    data: {
      referralId: string;
      fromStatus: ReferralStatus;
      toStatus: ReferralStatus;
      changedById: string;
      facilityId?: string;
      notes?: string;
    },
    dbInstance?: Awaited<ReturnType<typeof getDatabase>>
  ): Promise<ReferralStatusHistoryRecord> {
    const db = dbInstance || (await getDatabase());
    const id = `rsh_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    const record: ReferralStatusHistoryRecord = {
      id,
      referralId: data.referralId,
      fromStatus: data.fromStatus,
      toStatus: data.toStatus,
      changedById: data.changedById,
      facilityId: data.facilityId,
      notes: data.notes,
      createdAt: now,
    };

    await db.runAsync(
      `INSERT INTO referral_status_history (id, referral_id, from_status, to_status, changed_by_id, facility_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      id,
      data.referralId,
      data.fromStatus,
      data.toStatus,
      data.changedById,
      data.facilityId ?? null,
      data.notes ?? null,
      now
    );

    return record;
  },
};
