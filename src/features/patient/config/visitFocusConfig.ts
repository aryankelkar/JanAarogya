/**
 * Canonical Typed Visit Focus Configuration for Jan-Aarogya.
 * Governs UI presentation and progressive assessment disclosure ONLY.
 * 
 * CRITICAL ARCHITECTURAL INVARIANTS:
 * 1. Controls presentation only (which fields are highlighted vs collapsed).
 * 2. MUST NOT contain independent clinical thresholds or emergency cutoff values.
 * 3. MUST NOT contain independent clinical evaluation rules or red-flag score calculations.
 * 4. All clinical decision-support and red-flag evaluations remain strictly inside triageEngine.
 * 5. Uses canonical typed domain identifiers (VitalFieldId, SymptomCode) matching domain schema.
 */

import { CareProgram, Patient } from '../../../types/domain';

export type VitalFieldId =
  | 'systolic_bp'
  | 'diastolic_bp'
  | 'heart_rate'
  | 'sp_o2'
  | 'temperature_f'
  | 'blood_glucose_mg_dl'
  | 'respiratory_rate';

export type SymptomCode =
  | 'fever'
  | 'severe_headache'
  | 'chest_pain'
  | 'breathlessness'
  | 'dizziness'
  | 'cough_gt_2w'
  | 'swelling_feet'
  | 'vomiting_diarrhea'
  | 'hyperglycemia_symptoms'
  | 'fatigue'
  | 'abdominal_pain'
  | 'joint_pain'
  | 'burning_urination'
  | 'blurred_vision'
  | 'rash'
  | 'loss_of_appetite'
  | 'weight_loss'
  | 'ear_discharge'
  | 'palpitations'
  | 'back_pain';

export interface SymptomDefinition {
  code: SymptomCode;
  displayLabel: string;
  category: 'general' | 'cardiovascular' | 'respiratory' | 'ncd' | 'gastrointestinal' | 'pediatric';
}

export const CANONICAL_SYMPTOMS: Record<SymptomCode, SymptomDefinition> = {
  fever: { code: 'fever', displayLabel: 'Fever', category: 'general' },
  severe_headache: { code: 'severe_headache', displayLabel: 'Severe Headache', category: 'cardiovascular' },
  chest_pain: { code: 'chest_pain', displayLabel: 'Chest Pain', category: 'cardiovascular' },
  breathlessness: { code: 'breathlessness', displayLabel: 'Breathlessness', category: 'respiratory' },
  dizziness: { code: 'dizziness', displayLabel: 'Dizziness', category: 'cardiovascular' },
  cough_gt_2w: { code: 'cough_gt_2w', displayLabel: 'Cough >2 Weeks', category: 'respiratory' },
  swelling_feet: { code: 'swelling_feet', displayLabel: 'Swelling of Feet', category: 'cardiovascular' },
  vomiting_diarrhea: { code: 'vomiting_diarrhea', displayLabel: 'Vomiting / Diarrhea', category: 'gastrointestinal' },
  hyperglycemia_symptoms: { code: 'hyperglycemia_symptoms', displayLabel: 'High Blood Sugar Symptoms', category: 'ncd' },
  fatigue: { code: 'fatigue', displayLabel: 'Excess Fatigue', category: 'general' },
  abdominal_pain: { code: 'abdominal_pain', displayLabel: 'Abdominal Pain', category: 'gastrointestinal' },
  joint_pain: { code: 'joint_pain', displayLabel: 'Joint Pain / Swelling', category: 'general' },
  burning_urination: { code: 'burning_urination', displayLabel: 'Burning Urination', category: 'ncd' },
  blurred_vision: { code: 'blurred_vision', displayLabel: 'Blurred Vision', category: 'cardiovascular' },
  rash: { code: 'rash', displayLabel: 'Skin Rash / Lesions', category: 'general' },
  loss_of_appetite: { code: 'loss_of_appetite', displayLabel: 'Loss of Appetite', category: 'pediatric' },
  weight_loss: { code: 'weight_loss', displayLabel: 'Unintended Weight Loss', category: 'ncd' },
  ear_discharge: { code: 'ear_discharge', displayLabel: 'Persistent Ear Discharge', category: 'general' },
  palpitations: { code: 'palpitations', displayLabel: 'Palpitations', category: 'cardiovascular' },
  back_pain: { code: 'back_pain', displayLabel: 'Severe Back Pain', category: 'general' },
};

export type CheckingReason =
  | 'GENERAL'
  | 'BP_NCD'
  | 'DIABETES'
  | 'FEVER'
  | 'RESPIRATORY'
  | 'MATERNAL'
  | 'CHILD'
  | 'FOLLOWUP'
  | 'OTHER';

export interface VisitFocusConfig {
  id: CheckingReason;
  title: string;
  subtitle: string;
  icon: 'vitals' | 'blood-pressure' | 'glucose' | 'temperature' | 'oxygen' | 'user' | 'users' | 'calendar' | 'medical';
  program: CareProgram;
  primaryVitals: VitalFieldId[];
  secondaryVitals: VitalFieldId[];
  prioritySymptoms: SymptomCode[];
  isCoordinationFocus?: boolean;
  isEligible?: (patient: Patient) => boolean;
}

export const VISIT_FOCUS_CONFIGS: Record<CheckingReason, VisitFocusConfig> = {
  GENERAL: {
    id: 'GENERAL',
    title: 'General Check',
    subtitle: 'General wellness & vitals',
    icon: 'vitals',
    program: 'GENERAL',
    primaryVitals: ['systolic_bp', 'diastolic_bp', 'heart_rate', 'sp_o2', 'temperature_f', 'blood_glucose_mg_dl'],
    secondaryVitals: [],
    prioritySymptoms: ['fever', 'severe_headache', 'chest_pain', 'breathlessness', 'dizziness', 'fatigue'],
  },
  BP_NCD: {
    id: 'BP_NCD',
    title: 'Blood Pressure',
    subtitle: 'BP assessment & monitoring',
    icon: 'blood-pressure',
    program: 'NCD',
    primaryVitals: ['systolic_bp', 'diastolic_bp', 'heart_rate'],
    secondaryVitals: ['sp_o2', 'temperature_f', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['severe_headache', 'dizziness', 'chest_pain', 'breathlessness', 'blurred_vision', 'fatigue'],
  },
  DIABETES: {
    id: 'DIABETES',
    title: 'Blood Sugar',
    subtitle: 'Glucose assessment',
    icon: 'glucose',
    program: 'NCD',
    primaryVitals: ['blood_glucose_mg_dl', 'heart_rate'],
    secondaryVitals: ['systolic_bp', 'diastolic_bp', 'sp_o2', 'temperature_f'],
    prioritySymptoms: ['hyperglycemia_symptoms', 'fatigue', 'blurred_vision', 'burning_urination', 'weight_loss'],
  },
  FEVER: {
    id: 'FEVER',
    title: 'Fever / Infection',
    subtitle: 'Fever & symptom assessment',
    icon: 'temperature',
    program: 'INFECTIOUS_DISEASE',
    primaryVitals: ['temperature_f', 'heart_rate'],
    secondaryVitals: ['sp_o2', 'systolic_bp', 'diastolic_bp', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['fever', 'severe_headache', 'joint_pain', 'vomiting_diarrhea', 'rash', 'fatigue'],
  },
  RESPIRATORY: {
    id: 'RESPIRATORY',
    title: 'Cough / Breath',
    subtitle: 'Respiratory assessment',
    icon: 'oxygen',
    program: 'INFECTIOUS_DISEASE',
    primaryVitals: ['sp_o2', 'heart_rate', 'temperature_f', 'respiratory_rate'],
    secondaryVitals: ['systolic_bp', 'diastolic_bp', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['cough_gt_2w', 'breathlessness', 'chest_pain', 'fever', 'fatigue'],
  },
  MATERNAL: {
    id: 'MATERNAL',
    title: 'Maternal / ANC',
    subtitle: 'Pregnancy & maternal follow-up',
    icon: 'user',
    program: 'MATERNAL',
    primaryVitals: ['systolic_bp', 'diastolic_bp', 'heart_rate', 'temperature_f'],
    secondaryVitals: ['sp_o2', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['severe_headache', 'swelling_feet', 'blurred_vision', 'abdominal_pain', 'fatigue'],
    isEligible: (patient: Patient) => patient.demographics?.gender === 'female',
  },
  CHILD: {
    id: 'CHILD',
    title: 'Child Health',
    subtitle: 'Child wellness & screening',
    icon: 'users',
    program: 'CHILD',
    primaryVitals: ['temperature_f', 'heart_rate', 'respiratory_rate'],
    secondaryVitals: ['sp_o2', 'systolic_bp', 'diastolic_bp'],
    prioritySymptoms: ['fever', 'vomiting_diarrhea', 'breathlessness', 'loss_of_appetite', 'fatigue'],
    isEligible: (patient: Patient) => (patient.demographics?.age ?? 20) <= 12,
  },
  FOLLOWUP: {
    id: 'FOLLOWUP',
    title: 'Post Follow-up',
    subtitle: 'Review an existing care plan',
    icon: 'calendar',
    program: 'GENERAL',
    primaryVitals: [],
    secondaryVitals: ['systolic_bp', 'diastolic_bp', 'heart_rate', 'sp_o2', 'temperature_f', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['fatigue', 'severe_headache', 'dizziness'],
    isCoordinationFocus: true,
  },
  OTHER: {
    id: 'OTHER',
    title: 'Other Concern',
    subtitle: 'Record another health concern',
    icon: 'medical',
    program: 'OTHER',
    primaryVitals: ['temperature_f', 'heart_rate', 'systolic_bp', 'diastolic_bp'],
    secondaryVitals: ['sp_o2', 'blood_glucose_mg_dl'],
    prioritySymptoms: ['fatigue', 'fever', 'severe_headache', 'abdominal_pain', 'joint_pain'],
  },
};

export const ORDERED_VISIT_FOCUS_LIST: VisitFocusConfig[] = [
  VISIT_FOCUS_CONFIGS.GENERAL,
  VISIT_FOCUS_CONFIGS.BP_NCD,
  VISIT_FOCUS_CONFIGS.DIABETES,
  VISIT_FOCUS_CONFIGS.FEVER,
  VISIT_FOCUS_CONFIGS.RESPIRATORY,
  VISIT_FOCUS_CONFIGS.MATERNAL,
  VISIT_FOCUS_CONFIGS.CHILD,
  VISIT_FOCUS_CONFIGS.FOLLOWUP,
  VISIT_FOCUS_CONFIGS.OTHER,
];
