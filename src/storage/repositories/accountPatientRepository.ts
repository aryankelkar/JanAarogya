/**
 * Repository for Account-to-Patient mappings.
 * Supports rural shared-family-phone identity where one phone account manages multiple dependents.
 * Aligned with Architecture.md §6 and PRD.md.
 */

import { getDatabase, withTransaction } from '../database';
import { patientRepository, mapRowToPatient } from './patientRepository';
import { AccountPatient, Patient } from '../../types/domain';
import { logger } from '../../core/logger';

interface AccountPatientRow {
  id: string;
  account_id: string;
  patient_id: string;
  relationship: 'self' | 'spouse' | 'child' | 'parent' | 'dependent' | 'other';
  is_primary: number;
  created_at: string;
}

export function mapRowToAccountPatient(row: AccountPatientRow): AccountPatient {
  return {
    id: row.id,
    accountId: row.account_id,
    patientId: row.patient_id,
    relationship: row.relationship,
    isPrimary: row.is_primary === 1,
    createdAt: row.created_at,
  };
}

export const accountPatientRepository = {
  /**
   * Link a patient profile to an authenticated phone account.
   */
  async linkPatient(data: {
    accountId: string;
    patientId: string;
    relationship: 'self' | 'spouse' | 'child' | 'parent' | 'dependent' | 'other';
    isPrimary?: boolean;
  }): Promise<AccountPatient> {
    const id = `acc_pat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const isPrimaryInt = data.isPrimary ? 1 : 0;

    const record: AccountPatient = {
      id,
      accountId: data.accountId,
      patientId: data.patientId,
      relationship: data.relationship,
      isPrimary: Boolean(data.isPrimary),
      createdAt: now,
    };

    await withTransaction(async (db) => {
      await db.runAsync(
        `INSERT INTO account_patients (id, account_id, patient_id, relationship, is_primary, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           account_id = excluded.account_id,
           patient_id = excluded.patient_id,
           relationship = excluded.relationship,
           is_primary = excluded.is_primary;`,
        id,
        data.accountId,
        data.patientId,
        data.relationship,
        isPrimaryInt,
        now
      );
    });

    return record;
  },

  /**
   * Get all patient profiles linked to a given account/phone or direct patient ID.
   */
  async getPatientsByAccountId(accountId: string): Promise<Patient[]> {
    if (!accountId) return [];

    const db = await getDatabase();
    const patientMap = new Map<string, Patient>();

    // 1. Direct check: Is accountId a patient ID or patient identifier?
    try {
      const directById = await patientRepository.getById(accountId);
      if (directById) {
        patientMap.set(directById.id, directById);
      } else {
        const directByIdentifier = await patientRepository.getByIdentifier(accountId);
        if (directByIdentifier) {
          patientMap.set(directByIdentifier.id, directByIdentifier);
        }
      }
    } catch (err) {
      logger.warn('AccountPatientRepo', 'Direct patient lookup by accountId failed', { accountId, error: String(err) });
    }

    // 2. Query account_patients relational mapping
    try {
      const rows = await db.getAllAsync<any>(
        `SELECT p.* FROM patients p
         INNER JOIN account_patients ap ON ap.patient_id = p.id
         WHERE (ap.account_id = ? OR ap.patient_id = ? OR ap.account_id = ?) AND p.is_deleted = 0
         ORDER BY ap.is_primary DESC, p.created_at ASC;`,
        accountId,
        accountId,
        `acc_${accountId.replace(/\D/g, '')}`
      );

      for (const row of rows) {
        const mapped = mapRowToPatient(row);
        if (!patientMap.has(mapped.id)) {
          patientMap.set(mapped.id, mapped);
        }
      }
    } catch (err) {
      logger.warn('AccountPatientRepo', 'Relational lookup failed', { accountId, error: String(err) });
    }

    // 3. If primary patient has a phone number, query any shared household family members
    const primary = patientMap.get(accountId) || Array.from(patientMap.values())[0];
    if (primary?.demographics?.contactNumber) {
      try {
        const family = await patientRepository.getByContactNumber(primary.demographics.contactNumber);
        for (const fam of family) {
          if (!patientMap.has(fam.id)) {
            patientMap.set(fam.id, fam);
          }
        }
      } catch (err) {
        logger.warn('AccountPatientRepo', 'Family phone lookup failed', { error: String(err) });
      }
    }

    const result = Array.from(patientMap.values());
    if (primary && result.length > 1 && result[0].id !== primary.id) {
      // Ensure primary patient is first
      return [primary, ...result.filter((p) => p.id !== primary.id)];
    }

    return result;
  },

  /**
   * Get all account links for a specific patient ID.
   */
  async getLinkedAccounts(patientId: string): Promise<AccountPatient[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<AccountPatientRow>(
      `SELECT * FROM account_patients WHERE patient_id = ? ORDER BY is_primary DESC, created_at ASC;`,
      patientId
    );
    return rows.map(mapRowToAccountPatient);
  },

  /**
   * Unlink a patient profile from an account.
   */
  async unlinkPatient(accountId: string, patientId: string): Promise<void> {
    await withTransaction(async (db) => {
      await db.runAsync(
        'DELETE FROM account_patients WHERE account_id = ? AND patient_id = ?;',
        accountId,
        patientId
      );
    });
  },
};
