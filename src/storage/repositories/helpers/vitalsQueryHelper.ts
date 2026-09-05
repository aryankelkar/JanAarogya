/**
 * Vitals Query Helper for Jan-Aarogya.
 * Extracts patient vitals retrieval and parsing logic to eliminate require cycles
 * between encounterRepository and careGapRepository.
 *
 * Aligned with Architecture.md §4 and Local-First Persistence Standards.
 */

import { getDatabase } from '../../database';
import { Vitals, VitalValues, ProvenanceType } from '../../../types/domain';

export interface VitalsDatabaseRow {
  id: string;
  patient_id: string;
  encounter_id: string;
  recorded_by: string;
  provenance: ProvenanceType;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  heart_rate: number | null;
  sp_o2: number | null;
  temperature_f: number | null;
  respiratory_rate: number | null;
  blood_glucose_mg_dl: number | null;
  values_json: string;
  recorded_at: string;
}

/**
 * Retrieve all vitals records for a patient ordered newest first.
 * Does not import encounterRepository or careGapRepository.
 */
export async function getVitalsByPatient(patientId: string): Promise<Vitals[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<VitalsDatabaseRow>(
    `SELECT * FROM vitals WHERE patient_id = ? ORDER BY recorded_at DESC;`,
    patientId
  );

  return rows.map((r: VitalsDatabaseRow) => {
    let values: VitalValues = {};
    try {
      values = JSON.parse(r.values_json);
    } catch {
      values = {
        systolicBp: r.systolic_bp ?? undefined,
        diastolicBp: r.diastolic_bp ?? undefined,
        heartRate: r.heart_rate ?? undefined,
        spO2: r.sp_o2 ?? undefined,
        temperatureFahrenheit: r.temperature_f ?? undefined,
        respiratoryRate: r.respiratory_rate ?? undefined,
        bloodGlucoseMgDl: r.blood_glucose_mg_dl ?? undefined,
      };
    }

    return {
      id: r.id,
      patientId: r.patient_id,
      encounterId: r.encounter_id,
      recordedBy: r.recorded_by,
      provenance: r.provenance || 'asha_entered',
      systolicBp: r.systolic_bp ?? values.systolicBp,
      diastolicBp: r.diastolic_bp ?? values.diastolicBp,
      heartRate: r.heart_rate ?? values.heartRate,
      spO2: r.sp_o2 ?? values.spO2 ?? (values as any).sp_o2 ?? (values as any).oxygenSaturation ?? undefined,
      temperatureFahrenheit: r.temperature_f ?? values.temperatureFahrenheit,
      temperatureCelsius: values.temperatureCelsius ?? (r.temperature_f != null ? parseFloat((((r.temperature_f - 32) * 5) / 9).toFixed(1)) : undefined),
      temperatureUnit: values.temperatureUnit ?? 'C',
      respiratoryRate: r.respiratory_rate ?? values.respiratoryRate,
      bloodGlucoseMgDl: r.blood_glucose_mg_dl ?? values.bloodGlucoseMgDl,
      values,
      recordedAt: r.recorded_at,
    };
  });
}
