/**
 * Deterministic Rule-Based Triage & Risk Prioritization Engine.
 * Pure TypeScript functions with no I/O or network dependencies.
 * Aligned with Architecture.md §9, Decisions.md §Triage Engine, and Design.md §6.
 */

import { RiskTier, VitalValues } from '../../types/domain';

export interface SymptomInput {
  description?: string;
  severity?: 'mild' | 'moderate' | 'severe';
  durationDays?: number;
}

export interface TriageInput {
  vitals?: VitalValues;
  symptoms?: SymptomInput[];
  age?: number;
}

export interface RiskAssessmentResult {
  tier: RiskTier;
  score: number;
  triggeredRules: string[];
  explanation: string;
  recommendedAction: string;
}

export const RED_FLAG_KEYWORDS = [
  'chest pain',
  'breathless',
  'difficulty breathing',
  'unconscious',
  'convulsion',
  'seizure',
  'heavy bleeding',
  'severe bleeding',
  'cyanosis',
] as const;

export function isRedFlagSymptom(description: string): boolean {
  if (!description) return false;
  const desc = description.toLowerCase();
  return RED_FLAG_KEYWORDS.some((k) => desc.includes(k));
}

/**
 * Pure evaluation function calculating clinical risk tier and rule triggers.
 */
export function evaluateRisk(input: TriageInput): RiskAssessmentResult {
  const triggeredRules: string[] = [];
  let score = 0;

  const vitals = input.vitals || {};
  const symptoms = input.symptoms || [];

  // --- 1. Emergency Thresholds (Score +100 per trigger) ---

  // Oxygen Saturation (SpO2)
  if (vitals.spO2 !== undefined) {
    if (vitals.spO2 < 90) {
      triggeredRules.push(`Critical hypoxemia: SpO2 is ${vitals.spO2}% (<90%)`);
      score += 100;
    } else if (vitals.spO2 <= 93) {
      triggeredRules.push(`Moderate hypoxemia: SpO2 is ${vitals.spO2}% (90–93%)`);
      score += 35;
    } else if (vitals.spO2 <= 95) {
      triggeredRules.push(`Borderline low oxygen: SpO2 is ${vitals.spO2}% (94–95%)`);
      score += 15;
    }
  }

  // Blood Pressure (Systolic & Diastolic)
  if (vitals.systolicBp !== undefined || vitals.diastolicBp !== undefined) {
    const sys = vitals.systolicBp;
    const dia = vitals.diastolicBp;

    if ((sys !== undefined && sys >= 180) || (dia !== undefined && dia >= 120)) {
      triggeredRules.push(
        `Hypertensive Crisis: BP is ${sys ?? '?'}/${dia ?? '?'} mmHg (Systolic ≥180 or Diastolic ≥120)`
      );
      score += 100;
    } else if (sys !== undefined && sys <= 70) {
      triggeredRules.push(`Critical Hypotension / Shock risk: Systolic BP is ${sys} mmHg (≤70)`);
      score += 100;
    } else if ((sys !== undefined && sys >= 160) || (dia !== undefined && dia >= 100)) {
      triggeredRules.push(
        `Severe Stage 2 Hypertension: BP is ${sys ?? '?'}/${dia ?? '?'} mmHg (≥160/100)`
      );
      score += 35;
    } else if ((sys !== undefined && sys >= 140) || (dia !== undefined && dia >= 90)) {
      triggeredRules.push(
        `Stage 1 Hypertension: BP is ${sys ?? '?'}/${dia ?? '?'} mmHg (≥140/90)`
      );
      score += 15;
    }
  }

  // Heart Rate (Pulse)
  if (vitals.heartRate !== undefined) {
    if (vitals.heartRate >= 140 || vitals.heartRate <= 40) {
      triggeredRules.push(
        `Critical Cardiac Rate: Pulse is ${vitals.heartRate} bpm (≥140 or ≤40)`
      );
      score += 100;
    } else if (vitals.heartRate >= 110) {
      triggeredRules.push(`Marked Tachycardia: Pulse is ${vitals.heartRate} bpm (≥110)`);
      score += 30;
    } else if (vitals.heartRate >= 95) {
      triggeredRules.push(`Elevated Heart Rate: Pulse is ${vitals.heartRate} bpm (95–109)`);
      score += 10;
    }
  }

  // Body Temperature (°F)
  if (vitals.temperatureFahrenheit !== undefined) {
    if (vitals.temperatureFahrenheit >= 104) {
      triggeredRules.push(
        `Hyperpyrexia: Temperature is ${vitals.temperatureFahrenheit}°F (≥104°F)`
      );
      score += 100;
    } else if (vitals.temperatureFahrenheit >= 102) {
      triggeredRules.push(
        `High Grade Fever: Temperature is ${vitals.temperatureFahrenheit}°F (102–103.9°F)`
      );
      score += 30;
    } else if (vitals.temperatureFahrenheit >= 100.4) {
      triggeredRules.push(
        `Low/Moderate Fever: Temperature is ${vitals.temperatureFahrenheit}°F (100.4–101.9°F)`
      );
      score += 10;
    }
  }

  // Blood Glucose (mg/dL)
  if (vitals.bloodGlucoseMgDl !== undefined) {
    if (vitals.bloodGlucoseMgDl >= 350 || vitals.bloodGlucoseMgDl <= 50) {
      triggeredRules.push(
        `Critical Glucose: Blood sugar is ${vitals.bloodGlucoseMgDl} mg/dL (≥350 or ≤50)`
      );
      score += 45;
    } else if (vitals.bloodGlucoseMgDl >= 200) {
      triggeredRules.push(
        `Elevated Glucose: Blood sugar is ${vitals.bloodGlucoseMgDl} mg/dL (≥200)`
      );
      score += 15;
    }
  }

  // Respiratory Rate
  if (vitals.respiratoryRate !== undefined) {
    if (vitals.respiratoryRate >= 35 || vitals.respiratoryRate <= 8) {
      triggeredRules.push(
        `Critical Respiratory Rate: ${vitals.respiratoryRate} breaths/min (≥35 or ≤8)`
      );
      score += 100;
    } else if (vitals.respiratoryRate >= 26) {
      triggeredRules.push(`Tachypnea: ${vitals.respiratoryRate} breaths/min (≥26)`);
      score += 25;
    }
  }

  // Symptoms Analysis
  for (const s of symptoms) {
    const desc = (s.description || '').toLowerCase();
    const severity = s.severity || 'mild';

    const hasRedFlagKeywords = isRedFlagSymptom(desc);

    if (hasRedFlagKeywords || severity === 'severe') {
      triggeredRules.push(
        `Severe/Red-flag Symptom reported: "${s.description || 'Severe condition'}"`
      );
      score += 40;
    } else if (severity === 'moderate') {
      triggeredRules.push(`Moderate Symptom reported: "${s.description || 'Moderate symptom'}"`);
      score += 15;
    }
  }

  // Determine Tier and Recommended Actions
  let tier: RiskTier = 'low';
  let recommendedAction = 'Routine community monitoring. No immediate escalation needed.';

  if (score >= 100) {
    tier = 'emergency';
    recommendedAction =
      'IMMEDIATE ESCALATION: Immediate emergency escalation required. Consult emergency protocol and route to appropriate facility.';
  } else if (score >= 35) {
    tier = 'high';
    recommendedAction =
      'HIGH PRIORITY: Urgent referral to Primary Health Centre (PHC) doctor within 24 hours.';
  } else if (score >= 15) {
    tier = 'medium';
    recommendedAction =
      'MODERATE RISK: Schedule follow-up check with ASHA worker or teleconsultation within 3 days.';
  }

  const explanation =
    triggeredRules.length > 0
      ? `Flagged due to: ${triggeredRules.join('; ')}`
      : 'All recorded vital signs and symptoms are within standard normal limits.';

  return {
    tier,
    score,
    triggeredRules,
    explanation,
    recommendedAction,
  };
}

/**
 * Checks whether any physiological measurement or reported symptom has been captured.
 * Ensures the UI never claims "LOW RISK" before clinical data has been collected.
 */
export function hasClinicalInputs(input: TriageInput): boolean {
  const v = input.vitals || {};
  const hasVitals =
    (v.systolicBp !== undefined && !isNaN(v.systolicBp)) ||
    (v.diastolicBp !== undefined && !isNaN(v.diastolicBp)) ||
    (v.heartRate !== undefined && !isNaN(v.heartRate)) ||
    (v.spO2 !== undefined && !isNaN(v.spO2)) ||
    (v.temperatureFahrenheit !== undefined && !isNaN(v.temperatureFahrenheit)) ||
    (v.bloodGlucoseMgDl !== undefined && !isNaN(v.bloodGlucoseMgDl)) ||
    (v.respiratoryRate !== undefined && !isNaN(v.respiratoryRate));

  const hasSymptoms =
    !!input.symptoms &&
    input.symptoms.length > 0 &&
    input.symptoms.some((s) => !!s.description && s.description.trim().length > 0);

  return hasVitals || hasSymptoms;
}

/**
 * Checks whether recorded inputs provide sufficient clinical context to establish a "LOW RISK" baseline.
 * Prevents premature / false reassurance when only a single isolated vital has been entered.
 */
export function isAssessmentSufficientForLowRisk(input: TriageInput, noSymptomsReported = false): boolean {
  const v = input.vitals || {};
  const hasCompleteBp =
    v.systolicBp !== undefined && !isNaN(v.systolicBp) &&
    v.diastolicBp !== undefined && !isNaN(v.diastolicBp);

  let vitalCount = 0;
  if (hasCompleteBp) vitalCount += 1;
  if (v.heartRate !== undefined && !isNaN(v.heartRate)) vitalCount += 1;
  if (v.spO2 !== undefined && !isNaN(v.spO2)) vitalCount += 1;
  if (v.temperatureFahrenheit !== undefined && !isNaN(v.temperatureFahrenheit)) vitalCount += 1;
  if (v.bloodGlucoseMgDl !== undefined && !isNaN(v.bloodGlucoseMgDl)) vitalCount += 1;
  if (v.respiratoryRate !== undefined && !isNaN(v.respiratoryRate)) vitalCount += 1;

  const hasReportedSymptoms =
    !!input.symptoms &&
    input.symptoms.length > 0 &&
    input.symptoms.some((s) => !!s.description && s.description.trim().length > 0);

  const symptomsScreened = hasReportedSymptoms || noSymptomsReported;

  // Multiple vitals screened OR at least 1 complete vital + symptoms screened
  return vitalCount >= 2 || (vitalCount >= 1 && symptomsScreened);
}

export const riskEngine = {
  evaluateRisk,
  hasClinicalInputs,
  isAssessmentSufficientForLowRisk,
  isRedFlagSymptom,
  RED_FLAG_KEYWORDS,
};

