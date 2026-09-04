/**
 * Care Gap Materialization Helper for Jan-Aarogya.
 * Extracts remote inbound care-gap row persistence logic to eliminate require cycles
 * between encounterRepository and careGapRepository.
 *
 * Aligned with Architecture.md §4, §11, and Local-First Persistence Standards.
 */

import { getDatabase } from '../../database';
import { patientRepository } from '../patientRepository';
import { supabase } from '../../../services/supabaseClient';
import { logger } from '../../../core/logger';

/**
 * Apply remote inbound care gap row from Supabase into local SQLite WAL.
 * Verifies parent patient existence before insertion.
 * Does not import encounterRepository or careGapRepository.
 */
export async function materializeRemoteCareGap(remoteRecord: any): Promise<boolean> {
  if (!remoteRecord || !remoteRecord.id || !remoteRecord.patient_id) return false;
  const db = await getDatabase();
  const now = new Date().toISOString();

  // Verify / resolve parent patient
  let localPatient = await db.getFirstAsync<{ id: string }>(`SELECT id FROM patients WHERE id = ?;`, remoteRecord.patient_id);
  if (!localPatient) {
    if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      try {
        const { data: remotePat } = await supabase
          .from('patients')
          .select('*')
          .eq('id', remoteRecord.patient_id)
          .maybeSingle();

        if (remotePat) {
          await patientRepository.applyRemoteUpdate(remotePat);
          localPatient = { id: remotePat.id };
        }
      } catch (patLookupErr) {
        logger.warn('CareGapMaterializer', 'Could not resolve remote parent patient for care gap', { error: String(patLookupErr) });
      }
    }
    if (!localPatient) {
      logger.warn('CareGapMaterializer', `Parent patient ${remoteRecord.patient_id} missing; deferring care gap insert.`);
      return false;
    }
  }

  await db.runAsync(
    `INSERT INTO care_gaps (
      id, patient_id, facility_id, assigned_asha_id, type, description, detected_at, resolved_at, resolved_by_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      patient_id = excluded.patient_id,
      facility_id = excluded.facility_id,
      assigned_asha_id = excluded.assigned_asha_id,
      type = excluded.type,
      description = excluded.description,
      detected_at = excluded.detected_at,
      resolved_at = excluded.resolved_at,
      resolved_by_id = excluded.resolved_by_id;`,
    remoteRecord.id,
    remoteRecord.patient_id,
    remoteRecord.facility_id || null,
    remoteRecord.assigned_asha_id || null,
    remoteRecord.type || 'stalled_referral',
    remoteRecord.description || '',
    remoteRecord.detected_at || now,
    remoteRecord.resolved_at || null,
    remoteRecord.resolved_by_id || null
  );

  return true;
}
