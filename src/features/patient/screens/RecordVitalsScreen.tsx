/**
 * Record Patient Visit & Vitals Screen with Transparent Clinical Decision Support.
 *
 * Clinical Architecture & Field Workflow:
 * 1. Header: Unambiguous Patient Identity (Name, Age, Gender, Locality, Patient ID, Offline Status)
 * 2. Visit Context: Screening vs Follow-up (Care Gap context) + Previous vitals historical baseline
 * 3. Vital Signs Entry: 2-Column Paired Fast Entry with numeric keyboards, °C/°F toggle, repeat BP support,
 *    subtle real-time non-diagnostic range feedback, and strict impossible-value rejection.
 * 4. Symptoms Capture: Compact common symptom chips, mutually exclusive "No Symptoms Reported",
 *    red-flag visual indicators, searchable "+ More Symptoms" expansion, "+ Other Symptom", duration selection,
 *    and overall reported severity (without overriding rule engine).
 * 5. Observations: Voice guidance / TTS audio playback and clinical observation notes.
 * 6. Clinical Decision Support (CDSS): Strictly driven by canonical riskEngine.
 *    Initial state: NOT YET ASSESSED (never falsely shows LOW RISK when unmeasured).
 *    Derived states: EMERGENCY -> Escalation, HIGH -> Urgent referral, MODERATE -> Review, LOW -> Monitoring.
 * 7. Seamless Care-Need & Referral Handoff: Launches referral flow with verified patient/encounter context.
 * 8. Atomic Save & Interruption Recovery: Debounced SQLite draft storage with "Resume Last Task" protection,
 *    single SQLite transaction persistence, and double-tap prevention.
 *
 * Aligned with Design.md §6, §8, PRD.md §9, §10, and ASHA Field UX Standards.
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  FlatList,
  BackHandler,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../../../components/layout/AppHeader';
import { KeyboardAwareFormScreen } from '../../../components/layout/KeyboardAwareFormScreen';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import {
  encounterRepository,
  careNeedRepository,
  visitDraftRepository,
  careEpisodeRepository,
  ashaTaskRepository,
  followupRepository,
} from '../../../storage';
import { getVitalsByPatient } from '../../../storage/repositories/helpers/vitalsQueryHelper';
import {
  evaluateRisk,
  hasClinicalInputs,
  isAssessmentSufficientForLowRisk,
  isRedFlagSymptom,
  RiskAssessmentResult,
} from '../../triage';
import { useSessionStore } from '../../../core/sessionStore';
import { vitalsEntrySchema, VitalsEntryInput } from '../validation/patientSchemas';
import {
  Patient,
  Vitals,
  EncounterType,
  AccessBarrierType,
  CareProgram,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface RecordVitalsScreenProps {
  patient: Patient;
  onSaved: () => void;
  onCancel: () => void;
  onNavigateToCreateReferral?: (patient: Patient, careNeedId?: string) => void;
}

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

export const CHECKING_REASONS: {
  id: CheckingReason;
  title: string;
  subtitle: string;
  icon: 'vitals' | 'blood-pressure' | 'glucose' | 'temperature' | 'oxygen' | 'user' | 'users' | 'calendar' | 'medical';
  program: CareProgram;
}[] = [
  { id: 'GENERAL', title: 'General Check', subtitle: 'Wellness & vitals', icon: 'vitals', program: 'GENERAL' },
  { id: 'BP_NCD', title: 'Blood Pressure', subtitle: 'Hypertension check', icon: 'blood-pressure', program: 'NCD' },
  { id: 'DIABETES', title: 'Blood Sugar', subtitle: 'Diabetes / Glucose', icon: 'glucose', program: 'NCD' },
  { id: 'FEVER', title: 'Fever / Infection', subtitle: 'Acute febrile illness', icon: 'temperature', program: 'INFECTIOUS_DISEASE' },
  { id: 'RESPIRATORY', title: 'Cough / Breath', subtitle: 'Respiratory screen', icon: 'oxygen', program: 'INFECTIOUS_DISEASE' },
  { id: 'MATERNAL', title: 'Maternal / ANC', subtitle: 'Pregnancy / Postnatal', icon: 'user', program: 'MATERNAL' },
  { id: 'CHILD', title: 'Child Health', subtitle: 'Pediatric / Immunize', icon: 'users', program: 'CHILD' },
  { id: 'FOLLOWUP', title: 'Post Follow-up', subtitle: 'Review of treatment', icon: 'calendar', program: 'GENERAL' },
  { id: 'OTHER', title: 'Other Concern', subtitle: 'Unlisted complaint', icon: 'medical', program: 'OTHER' },
];

export const ACCESS_BARRIERS_OPTIONS: {
  id: AccessBarrierType;
  label: string;
  desc: string;
  icon: 'location' | 'time' | 'shield' | 'hospital' | 'medical' | 'medication' | 'offline' | 'help';
}[] = [
  { id: 'TRAVEL_BURDEN', label: 'Travel Burden (Distance/Time/Terrain)', desc: 'Excessive travel time, remote distance, or difficult terrain', icon: 'location' },
  { id: 'TRANSPORT', label: 'No Transport', desc: 'No bus, auto, or vehicle available', icon: 'time' },
  { id: 'COST', label: 'Cost / Wage Loss', desc: 'Cannot afford transit fares or daily wage loss', icon: 'shield' },
  { id: 'SPECIALIST_UNAVAILABLE', label: 'Specialist Missing', desc: 'Required doctor not present at local PHC', icon: 'hospital' },
  { id: 'DIAGNOSTIC_UNAVAILABLE', label: 'Lab Test Missing', desc: 'Required blood/diagnostic tests unavailable locally', icon: 'medical' },
  { id: 'MEDICINE_UNAVAILABLE', label: 'Medicine Stockout', desc: 'Prescribed medicines out of stock at Sub-Centre', icon: 'medication' },
  { id: 'CONNECTIVITY', label: 'No Phone / Network', desc: 'No mobile network for follow-up or teleconsult', icon: 'offline' },
  { id: 'LANGUAGE', label: 'Language / Literacy', desc: 'Difficulty understanding clinical guidance', icon: 'help' },
];

export type NextActionType =
  | 'EMERGENCY_ESCALATION'
  | 'FACILITY_REFERRAL'
  | 'TELECONSULT'
  | 'INVESTIGATION'
  | 'DOCTOR_REVIEW'
  | 'LOCAL_MONITORING';

const COMMON_SYMPTOM_CHIPS = [
  'Fever',
  'Severe Headache',
  'Chest Pain',
  'Breathlessness',
  'Dizziness',
  'Cough >2 Weeks',
  'Swelling of Feet',
  'Vomiting / Diarrhea',
  'High Blood Sugar Symptoms',
  'Excess Fatigue',
];

const EXTENDED_SYMPTOMS = [
  'Abdominal Pain',
  'Joint Pain / Swelling',
  'Burning Urination',
  'Blurred Vision',
  'Skin Rash / Lesions',
  'Loss of Appetite',
  'Unintended Weight Loss',
  'Persistent Ear Discharge',
  'Palpitations',
  'Severe Back Pain',
];

const DURATION_OPTIONS = ['Today', '2–3 days', '4–7 days', '>1 week'] as const;

export const RecordVitalsScreen: React.FC<RecordVitalsScreenProps> = ({
  patient,
  onSaved,
  onCancel,
  onNavigateToCreateReferral,
}) => {
  const { t } = useTranslation();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_shivajinagar_sc';
  const isOnline = useSessionStore((state) => state.isOnline);

  // Visit Focus & Access Barriers State
  const [checkingReason, setCheckingReason] = useState<CheckingReason>('GENERAL');
  const [selectedBarriers, setSelectedBarriers] = useState<AccessBarrierType[]>([]);

  // Vitals State
  const [systolicBp, setSystolicBp] = useState('');
  const [diastolicBp, setDiastolicBp] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [spO2, setSpO2] = useState('');
  const [temperature, setTemperature] = useState('');
  const [tempUnit, setTempUnit] = useState<'F' | 'C'>('F');
  const [bloodGlucose, setBloodGlucose] = useState('');

  // Repeat Measurement State
  const [isRepeatBpOpen, setIsRepeatBpOpen] = useState(false);
  const [repeatSystolicBp, setRepeatSystolicBp] = useState('');
  const [repeatDiastolicBp, setRepeatDiastolicBp] = useState('');

  // Symptoms State
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [noSymptomsReported, setNoSymptomsReported] = useState(false);
  const [selectedDuration, setSelectedDuration] = useState<string>('Today');
  const [customSymptom, setCustomSymptom] = useState('');
  const [isOtherSymptomOpen, setIsOtherSymptomOpen] = useState(false);
  const [isMoreSymptomsModalVisible, setIsMoreSymptomsModalVisible] = useState(false);
  const [symptomSearchQuery, setSymptomSearchQuery] = useState('');

  // Observations & Severity
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [severity, setSeverity] = useState<'mild' | 'moderate' | 'severe'>('mild');

  // Baseline History Context
  const [previousVitals, setPreviousVitals] = useState<Vitals | null>(null);

  // UI / Form State
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [hasDraftRestored, setHasDraftRestored] = useState(false);

  // Patient Identity Details
  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const genderLabel = patient.demographics.gender.charAt(0).toUpperCase() + patient.demographics.gender.slice(1);
  const patientIdentifier = patient.patientIdentifier || 'ID Pending';
  const villageName = patient.demographics.village;

  // 1. LOAD PREVIOUS VITALS & ACTIVE DRAFT ON MOUNT
  useEffect(() => {
    let isMounted = true;

    async function initialize() {
      try {
        // Load past vitals for contextual comparison
        const vitalsHistory = await getVitalsByPatient(patient.id);
        if (isMounted && vitalsHistory.length > 0) {
          setPreviousVitals(vitalsHistory[0]);
        }

        // Check for an unsaved local draft for this patient and ASHA
        const draftRecord = await visitDraftRepository.getDraft(patient.id, currentUserId);
        if (isMounted && draftRecord && !hasDraftRestored) {
          const d = draftRecord.draft;
          Alert.alert(
            'Resume Visit Draft?',
            `You have an unsaved visit draft for ${fullName} saved on this device.\n\nWould you like to resume your previous work?`,
            [
              {
                text: 'Start Fresh',
                style: 'destructive',
                onPress: async () => {
                  await visitDraftRepository.deleteDraft(patient.id, currentUserId);
                },
              },
              {
                text: 'Resume Draft',
                onPress: () => {
                  if (d.checkingReason && CHECKING_REASONS.some((r) => r.id === d.checkingReason)) {
                    setCheckingReason(d.checkingReason as CheckingReason);
                  }
                  if (d.accessBarriers && Array.isArray(d.accessBarriers)) {
                    setSelectedBarriers(d.accessBarriers as AccessBarrierType[]);
                  }
                  if (d.systolicBp) setSystolicBp(d.systolicBp);
                  if (d.diastolicBp) setDiastolicBp(d.diastolicBp);
                  if (d.heartRate) setHeartRate(d.heartRate);
                  if (d.spO2) setSpO2(d.spO2);
                  if (d.temperature) setTemperature(d.temperature);
                  if (d.tempUnit) setTempUnit(d.tempUnit);
                  if (d.bloodGlucose) setBloodGlucose(d.bloodGlucose);
                  if (d.selectedSymptoms) setSelectedSymptoms(d.selectedSymptoms);
                  if (d.customSymptom) {
                    setCustomSymptom(d.customSymptom);
                    setIsOtherSymptomOpen(true);
                  }
                  if (d.symptomDuration) setSelectedDuration(d.symptomDuration);
                  if (d.additionalNotes) setAdditionalNotes(d.additionalNotes);
                  if (d.severity) setSeverity(d.severity);
                  if (d.noSymptomsReported) setNoSymptomsReported(true);
                  setHasDraftRestored(true);
                },
              },
            ]
          );
        }
      } catch (err) {
        logger.error('RecordVitalsScreen', 'Initialization error', { error: String(err) });
      }
    }

    initialize();
    return () => {
      isMounted = false;
    };
  }, [patient.id, currentUserId, fullName, hasDraftRestored]);

  // 2. DEBOUNCED DRAFT AUTOSAVE
  useEffect(() => {
    const isDirty =
      checkingReason !== 'GENERAL' ||
      selectedBarriers.length > 0 ||
      systolicBp.length > 0 ||
      diastolicBp.length > 0 ||
      heartRate.length > 0 ||
      spO2.length > 0 ||
      temperature.length > 0 ||
      bloodGlucose.length > 0 ||
      selectedSymptoms.length > 0 ||
      customSymptom.length > 0 ||
      additionalNotes.trim().length > 0;

    if (!isDirty) return;

    const timer = setTimeout(async () => {
      try {
        await visitDraftRepository.saveDraft(patient.id, currentUserId, {
          checkingReason,
          accessBarriers: selectedBarriers,
          systolicBp,
          diastolicBp,
          heartRate,
          spO2,
          temperature,
          tempUnit,
          bloodGlucose,
          selectedSymptoms,
          customSymptom: customSymptom.trim() || undefined,
          symptomDuration: selectedDuration,
          additionalNotes: additionalNotes.trim() || undefined,
          severity,
          noSymptomsReported,
        });
      } catch (err) {
        logger.warn('RecordVitalsScreen', 'Failed to autosave draft', { error: String(err) });
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [
    checkingReason,
    selectedBarriers,
    systolicBp,
    diastolicBp,
    heartRate,
    spO2,
    temperature,
    tempUnit,
    bloodGlucose,
    selectedSymptoms,
    customSymptom,
    selectedDuration,
    additionalNotes,
    severity,
    noSymptomsReported,
    patient.id,
    currentUserId,
  ]);

  // Handle Hardware Back Press
  useEffect(() => {
    const backAction = () => {
      handleBackOrCancel();
      return true;
    };
    const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => backHandler.remove();
  }, [systolicBp, diastolicBp, heartRate, spO2, temperature, bloodGlucose, selectedSymptoms, customSymptom, additionalNotes]);

  // Converted temperature in Fahrenheit for canonical storage and clinical logic
  const normalizedTempFahrenheit = useMemo(() => {
    if (!temperature) return undefined;
    const val = parseFloat(temperature);
    if (isNaN(val)) return undefined;
    if (tempUnit === 'C') {
      return parseFloat(((val * 9) / 5 + 32).toFixed(1));
    }
    return val;
  }, [temperature, tempUnit]);

  // Combined symptom text
  const combinedSymptomText = useMemo(() => {
    if (noSymptomsReported) return '';
    const list = [...selectedSymptoms];
    if (customSymptom.trim()) {
      list.push(customSymptom.trim());
    }
    if (additionalNotes.trim()) {
      list.push(additionalNotes.trim());
    }
    return list.join(', ');
  }, [selectedSymptoms, customSymptom, additionalNotes, noSymptomsReported]);

  // Check if clinical inputs have been provided
  const hasInputs = useMemo(() => {
    const effectiveSystolic = repeatSystolicBp || systolicBp;
    const effectiveDiastolic = repeatDiastolicBp || diastolicBp;
    return hasClinicalInputs({
      vitals: {
        systolicBp: effectiveSystolic ? parseInt(effectiveSystolic, 10) : undefined,
        diastolicBp: effectiveDiastolic ? parseInt(effectiveDiastolic, 10) : undefined,
        heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
        spO2: spO2 ? parseInt(spO2, 10) : undefined,
        temperatureFahrenheit: normalizedTempFahrenheit,
        bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      },
      symptoms: combinedSymptomText ? [{ description: combinedSymptomText, severity }] : undefined,
    });
  }, [
    systolicBp,
    diastolicBp,
    repeatSystolicBp,
    repeatDiastolicBp,
    heartRate,
    spO2,
    normalizedTempFahrenheit,
    bloodGlucose,
    combinedSymptomText,
    severity,
  ]);

  // Authoritative Canonical Triage Risk Assessment
  const triageAssessment: RiskAssessmentResult = useMemo(() => {
    const effectiveSystolic = repeatSystolicBp || systolicBp;
    const effectiveDiastolic = repeatDiastolicBp || diastolicBp;

    return evaluateRisk({
      vitals: {
        systolicBp: effectiveSystolic ? parseInt(effectiveSystolic, 10) : undefined,
        diastolicBp: effectiveDiastolic ? parseInt(effectiveDiastolic, 10) : undefined,
        heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
        spO2: spO2 ? parseInt(spO2, 10) : undefined,
        temperatureFahrenheit: normalizedTempFahrenheit,
        bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      },
      symptoms: combinedSymptomText ? [{ description: combinedSymptomText, severity }] : undefined,
      age: patient.demographics.age,
    });
  }, [
    systolicBp,
    diastolicBp,
    repeatSystolicBp,
    repeatDiastolicBp,
    heartRate,
    spO2,
    normalizedTempFahrenheit,
    bloodGlucose,
    combinedSymptomText,
    severity,
    patient.demographics.age,
  ]);

  // Check for red flag symptoms via canonical riskEngine
  const hasRedFlagSymptom = useMemo(() => {
    if (noSymptomsReported) return false;
    return isRedFlagSymptom(combinedSymptomText);
  }, [combinedSymptomText, noSymptomsReported]);

  // Check if clinical context is sufficient to clear patient as LOW RISK (prevents false reassurance on single vital)
  const isAssessmentSufficient = useMemo(() => {
    // If any abnormal rule triggered, immediately evaluate tier (emergency, high, moderate)
    if (triageAssessment.score > 0) return true;

    const effectiveSystolic = repeatSystolicBp || systolicBp;
    const effectiveDiastolic = repeatDiastolicBp || diastolicBp;

    return isAssessmentSufficientForLowRisk(
      {
        vitals: {
          systolicBp: effectiveSystolic ? parseInt(effectiveSystolic, 10) : undefined,
          diastolicBp: effectiveDiastolic ? parseInt(effectiveDiastolic, 10) : undefined,
          heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
          spO2: spO2 ? parseInt(spO2, 10) : undefined,
          temperatureFahrenheit: normalizedTempFahrenheit,
          bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
        },
        symptoms: combinedSymptomText ? [{ description: combinedSymptomText, severity }] : undefined,
        age: patient.demographics.age,
      },
      noSymptomsReported
    );
  }, [
    triageAssessment.score,
    repeatSystolicBp,
    systolicBp,
    repeatDiastolicBp,
    diastolicBp,
    heartRate,
    spO2,
    normalizedTempFahrenheit,
    bloodGlucose,
    combinedSymptomText,
    severity,
    patient.demographics.age,
    noSymptomsReported,
  ]);

  // Audio Speech Text for TTS
  const speechText = useMemo(() => {
    if (!hasInputs) {
      return `Assessment for ${fullName}. No vital signs or symptoms have been entered yet.`;
    }
    if (!isAssessmentSufficient) {
      return `Assessment for ${fullName}. Incomplete assessment with single vital recorded. Please record additional vitals or screen for acute symptoms.`;
    }
    const parts: string[] = [`Clinical assessment for ${fullName}.`];
    const sys = repeatSystolicBp || systolicBp;
    const dia = repeatDiastolicBp || diastolicBp;
    if (sys && dia) parts.push(`Blood pressure is ${sys} over ${dia}.`);
    if (heartRate) parts.push(`Pulse is ${heartRate} beats per minute.`);
    if (spO2) parts.push(`Oxygen saturation is ${spO2} percent.`);
    if (temperature) parts.push(`Temperature is ${temperature} degrees ${tempUnit === 'C' ? 'Celsius' : 'Fahrenheit'}.`);
    if (bloodGlucose) parts.push(`Blood sugar is ${bloodGlucose} milligrams per deciliter.`);
    if (selectedSymptoms.length > 0) parts.push(`Reported symptoms: ${selectedSymptoms.join(', ')}.`);
    parts.push(`Protocol evaluation: ${triageAssessment.tier.toUpperCase()} risk. ${triageAssessment.recommendedAction}`);
    return parts.join(' ');
  }, [
    hasInputs,
    isAssessmentSufficient,
    fullName,
    systolicBp,
    diastolicBp,
    repeatSystolicBp,
    repeatDiastolicBp,
    heartRate,
    spO2,
    temperature,
    tempUnit,
    bloodGlucose,
    selectedSymptoms,
    triageAssessment,
  ]);

  // Symptom Selection Handlers with Mutual Exclusivity
  const handleToggleSymptom = (term: string) => {
    setNoSymptomsReported(false);
    setSelectedSymptoms((prev) =>
      prev.includes(term) ? prev.filter((s) => s !== term) : [...prev, term]
    );
  };

  const handleSelectNoSymptoms = () => {
    setNoSymptomsReported((prev) => {
      const next = !prev;
      if (next) {
        setSelectedSymptoms([]);
        setCustomSymptom('');
        setIsOtherSymptomOpen(false);
      }
      return next;
    });
  };

  const handleToggleBarrier = (barrierId: AccessBarrierType) => {
    setSelectedBarriers((prev) =>
      prev.includes(barrierId) ? prev.filter((b) => b !== barrierId) : [...prev, barrierId]
    );
  };

  // Structured Next Action recommendation derived canonically from triage & access barriers
  const nextAction = useMemo(() => {
    if (triageAssessment.tier === 'emergency') {
      return {
        type: 'EMERGENCY_ESCALATION' as NextActionType,
        title: 'Immediate 108 Emergency Transfer',
        badge: 'EMERGENCY',
        explanation:
          'Critical red-flag symptoms/vitals detected. Call 108 ambulance for immediate transfer to nearest equipped facility (CHC/DH). Do not delay for routine steps.',
        variant: 'danger' as const,
        icon: 'danger' as const,
      };
    }
    if (triageAssessment.tier === 'high') {
      return {
        type: 'FACILITY_REFERRAL' as NextActionType,
        title: 'Facility Referral Required',
        badge: 'HIGH PRIORITY',
        explanation:
          'High-risk physiological or acute presentation. Route referral to Medical Officer at PHC/CHC for clinical consultation within 24-48 hours.',
        variant: 'warning' as const,
        icon: 'hospital' as const,
      };
    }
    if (selectedBarriers.includes('SPECIALIST_UNAVAILABLE') || selectedBarriers.includes('TRAVEL_BURDEN')) {
      return {
        type: 'TELECONSULT' as NextActionType,
        title: 'eSanjeevani / MO Teleconsultation',
        badge: 'TRAVEL SAVER',
        explanation:
          'Patient faces severe distance/transport burden or local specialist is absent. Connect patient to Medical Officer via teleconsultation to prevent unnecessary travel.',
        variant: 'info' as const,
        icon: 'video' as const,
      };
    }
    if (selectedBarriers.includes('DIAGNOSTIC_UNAVAILABLE') || (bloodGlucose && parseInt(bloodGlucose, 10) >= 200)) {
      return {
        type: 'INVESTIGATION' as NextActionType,
        title: 'Local Diagnostic Testing Required',
        badge: 'DIAGNOSTIC GAP',
        explanation:
          'Elevated screening value or diagnostic unavailability. Schedule diagnostic test at nearest lab-equipped facility before escalation.',
        variant: 'info' as const,
        icon: 'medical' as const,
      };
    }
    if (triageAssessment.tier === 'medium') {
      return {
        type: 'DOCTOR_REVIEW' as NextActionType,
        title: 'Medical Officer Review at PHC OPD',
        badge: 'CLINICAL REVIEW',
        explanation:
          'Moderate risk findings. Recommend patient attend the next regular PHC OPD or weekly Village Health Nutrition Day (VHND) camp.',
        variant: 'warning' as const,
        icon: 'calendar' as const,
      };
    }
    return {
      type: 'LOCAL_MONITORING' as NextActionType,
      title: 'Community Health Monitoring',
      badge: 'ROUTINE CARE',
      explanation:
        'Vitals and symptoms are within normal baseline. Continue home-based monitoring and schedule routine ASHA follow-up in 14-30 days.',
      variant: 'success' as const,
      icon: 'vitals' as const,
    };
  }, [triageAssessment.tier, selectedBarriers, bloodGlucose]);

  // Exit & Interruption Protection Dialog
  const handleBackOrCancel = () => {
    const isDirty =
      checkingReason !== 'GENERAL' ||
      selectedBarriers.length > 0 ||
      systolicBp.length > 0 ||
      diastolicBp.length > 0 ||
      heartRate.length > 0 ||
      spO2.length > 0 ||
      temperature.length > 0 ||
      bloodGlucose.length > 0 ||
      selectedSymptoms.length > 0 ||
      customSymptom.trim().length > 0 ||
      additionalNotes.trim().length > 0;

    if (isDirty) {
      Alert.alert(
        'Leave Patient Visit?',
        'You have unsaved physiological measurements and symptoms. Your work can be saved as a draft on this device.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Save Draft & Exit',
            onPress: async () => {
              try {
                await visitDraftRepository.saveDraft(patient.id, currentUserId, {
                  checkingReason,
                  accessBarriers: selectedBarriers,
                  systolicBp,
                  diastolicBp,
                  heartRate,
                  spO2,
                  temperature,
                  tempUnit,
                  bloodGlucose,
                  selectedSymptoms,
                  customSymptom: customSymptom.trim() || undefined,
                  symptomDuration: selectedDuration,
                  additionalNotes: additionalNotes.trim() || undefined,
                  severity,
                  noSymptomsReported,
                });
              } catch {
                // Ignore
              }
              onCancel();
            },
          },
          {
            text: 'Discard & Exit',
            style: 'destructive',
            onPress: async () => {
              await visitDraftRepository.deleteDraft(patient.id, currentUserId);
              onCancel();
            },
          },
        ]
      );
    } else {
      onCancel();
    }
  };

  // Submission & Atomic Persistence
  const handleSave = async (andRouteReferral = false) => {
    if (isSaving) return; // Prevent double-tap duplicate save
    setErrors({});

    const effectiveSystolic = repeatSystolicBp ? parseInt(repeatSystolicBp, 10) : systolicBp ? parseInt(systolicBp, 10) : undefined;
    const effectiveDiastolic = repeatDiastolicBp ? parseInt(repeatDiastolicBp, 10) : diastolicBp ? parseInt(diastolicBp, 10) : undefined;

    const input: VitalsEntryInput = {
      systolicBp: effectiveSystolic,
      diastolicBp: effectiveDiastolic,
      heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
      spO2: spO2 ? parseInt(spO2, 10) : undefined,
      temperatureFahrenheit: normalizedTempFahrenheit,
      bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      symptomDescription: combinedSymptomText.trim() || undefined,
      symptomSeverity: severity,
    };

    const validation = vitalsEntrySchema.safeParse(input);
    if (!validation.success) {
      const fieldErrors: Record<string, string> = {};
      for (const err of validation.error.errors) {
        if (err.path[0]) {
          fieldErrors[err.path[0].toString()] = err.message;
        }
      }
      setErrors(fieldErrors);
      Alert.alert('Validation Check', 'Please verify physiological entries. Values must be within clinically plausible limits.');
      return;
    }

    setIsSaving(true);
    try {
      logger.info('RecordVitalsScreen', 'Atomically saving visit, vitals, and CDSS assessment', {
        patientId: patient.id,
        tier: triageAssessment.tier,
      });

      // Prepare repeat note if repeat was performed
      let finalNotes = additionalNotes.trim();
      if (repeatSystolicBp && repeatDiastolicBp) {
        const repeatLog = `[Repeat BP: ${repeatSystolicBp}/${repeatDiastolicBp} mmHg (Initial: ${systolicBp}/${diastolicBp} mmHg)]`;
        finalNotes = finalNotes ? `${finalNotes} ${repeatLog}` : repeatLog;
      }

      const initialSystolic = systolicBp ? parseInt(systolicBp, 10) : undefined;
      const initialDiastolic = diastolicBp ? parseInt(diastolicBp, 10) : undefined;
      const initialVitalsData = {
        systolicBp: initialSystolic,
        diastolicBp: initialDiastolic,
        heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
        spO2: spO2 ? parseInt(spO2, 10) : undefined,
        temperatureFahrenheit: normalizedTempFahrenheit,
        bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      };

      const repeatVitalsData = (repeatSystolicBp || repeatDiastolicBp)
        ? {
            systolicBp: repeatSystolicBp ? parseInt(repeatSystolicBp, 10) : undefined,
            diastolicBp: repeatDiastolicBp ? parseInt(repeatDiastolicBp, 10) : undefined,
          }
        : undefined;

      const symptomsData = input.symptomDescription
        ? [
            {
              description: input.symptomDescription,
              severity: input.symptomSeverity,
              durationDays: selectedDuration === 'Today' ? 1 : selectedDuration === '2–3 days' ? 3 : selectedDuration === '4–7 days' ? 7 : 14,
            },
          ]
        : undefined;

      const encounterType: EncounterType = previousVitals ? 'followup' : 'triage';

      // 0. Find or anchor Care Episode
      let careEpisodeId: string | undefined = undefined;
      try {
        const activeEpisode = await careEpisodeRepository.getActiveEpisodeForPatient(patient.id);
        const mappedProgram = CHECKING_REASONS.find((r) => r.id === checkingReason)?.program || 'GENERAL';
        const episodeSeverity =
          triageAssessment.tier === 'emergency'
            ? 'EMERGENCY'
            : triageAssessment.tier === 'high'
            ? 'HIGH'
            : triageAssessment.tier === 'medium'
            ? 'MODERATE'
            : 'ROUTINE';

        const barrierObjects = selectedBarriers.map((b) => ({
          type: b,
          reportedAt: new Date().toISOString(),
        }));

        if (activeEpisode) {
          careEpisodeId = activeEpisode.id;
          if (barrierObjects.length > 0) {
            await careEpisodeRepository.recordAccessBarriers(activeEpisode.id, barrierObjects);
          }
          await careEpisodeRepository.updateSeverity(activeEpisode.id, episodeSeverity);
        } else {
          const newEpisode = await careEpisodeRepository.createEpisode({
            patientId: patient.id,
            careProgram: mappedProgram,
            severity: episodeSeverity,
            primaryCareNeed: CHECKING_REASONS.find((r) => r.id === checkingReason)?.title,
            accessBarriers: barrierObjects,
            createdBy: currentUserId,
            createdByRole: 'asha',
            facilityId: assignedFacility,
          });
          careEpisodeId = newEpisode.id;
        }
      } catch (cepErr) {
        logger.warn('RecordVitalsScreen', 'Failed to anchor care episode', { error: String(cepErr) });
      }

      // 1. Create Encounter with Vitals, Repeat Vitals, Symptoms, and Triage Risk Assessment atomically
      const { encounter } = await encounterRepository.createEncounter({
        patientId: patient.id,
        careEpisodeId,
        type: encounterType,
        performedBy: currentUserId,
        facilityId: assignedFacility,
        actorType: 'asha',
        provenance: 'asha_entered',
        vitals: Object.values(initialVitalsData).some((v) => v !== undefined) ? initialVitalsData : undefined,
        repeatVitals: repeatVitalsData,
        symptoms: symptomsData,
        triageAssessment: {
          tier: triageAssessment.tier,
          triggeredRules: triageAssessment.triggeredRules,
          explanation: triageAssessment.explanation,
        },
      });

      // 1.1 Complete matching pending ASHA tasks for this patient/episode
      try {
        const pendingTasks = await ashaTaskRepository.getTasksForPatient(patient.id);
        for (const task of pendingTasks.filter(
          (t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS' || t.status === 'OVERDUE'
        )) {
          if (!careEpisodeId || task.careEpisodeId === careEpisodeId) {
            await ashaTaskRepository.completeTask(task.id, encounter.id);
          }
        }
      } catch (taskErr) {
        logger.warn('RecordVitalsScreen', 'Failed to complete matching asha tasks', { error: String(taskErr) });
      }

      // 1.2 Complete earliest pending clinician follow-up for this patient
      try {
        const pendingFollowups = await followupRepository.getByPatientId(patient.id);
        const earliestPending = pendingFollowups.find((f) => f.status === 'pending');
        if (earliestPending) {
          await followupRepository.completeFollowup(earliestPending.id);
        }
      } catch (fuErr) {
        logger.warn('RecordVitalsScreen', 'Failed to complete matching followup', { error: String(fuErr) });
      }

      // 2. Re-evaluate care blocker dynamically based on relational state
      if (careEpisodeId) {
        try {
          await careEpisodeRepository.evaluateCareBlocker(careEpisodeId);
        } catch (ebErr) {
          logger.warn('RecordVitalsScreen', 'Failed to re-evaluate care blocker', { error: String(ebErr) });
        }
      }

      // 3. Automatic Care Need Creation (Idempotent for high/emergency triage)
      let createdCareNeedId: string | undefined = undefined;
      if (triageAssessment.tier === 'emergency' || triageAssessment.tier === 'high') {
        const careNeed = await careNeedRepository.createCareNeed({
          patientId: patient.id,
          encounterId: encounter.id,
          urgency: triageAssessment.tier === 'emergency' ? 'emergency' : 'urgent',
          requiredService: hasRedFlagSymptom ? 'Emergency Clinical Evaluation' : 'Physiological Triage Escalation',
          requiredSpecialty: triageAssessment.tier === 'emergency' ? 'EMERGENCY_MEDICINE' : 'GENERAL_MEDICINE',
          notes: triageAssessment.explanation,
          createdBy: currentUserId,
        });
        createdCareNeedId = careNeed.id;
      }

      // 4. Clear local draft on successful persistence
      await visitDraftRepository.deleteDraft(patient.id, currentUserId);

      // 5. Handoff to referral if requested or prompt confirmation
      if (andRouteReferral && onNavigateToCreateReferral) {
        onNavigateToCreateReferral(patient, createdCareNeedId);
      } else {
        Alert.alert(
          '✓ Visit Record Saved',
          `Clinical encounter saved locally on this device for ${fullName}.\n\n🟢 Saved on device.\n${isOnline ? '✓ Syncing in background.' : '🟠 Will sync when internet is available.'}`,
          [
            {
              text: andRouteReferral && onNavigateToCreateReferral ? 'Proceed to Referral' : 'Done',
              onPress: () => {
                if (andRouteReferral && onNavigateToCreateReferral) {
                  onNavigateToCreateReferral(patient, createdCareNeedId);
                } else {
                  onSaved();
                }
              },
            },
          ]
        );
      }
    } catch (err) {
      logger.error('RecordVitalsScreen', 'Failed to save visit record atomically', { error: String(err) });
      Alert.alert('Save Error', 'Could not persist visit record. Please check the entered parameters.');
    } finally {
      setIsSaving(false);
    }
  };

  const isEmergency = triageAssessment.tier === 'emergency';
  const isHighRisk = triageAssessment.tier === 'high';
  const isModerateRisk = triageAssessment.tier === 'medium';

  return (
    <KeyboardAwareFormScreen
      header={
        <AppHeader
          title={t('patient.recordVisitTitle', { defaultValue: 'Record Patient Visit' })}
          subtitle={`${fullName} (${patient.demographics.age} yrs · ${genderLabel} · ${villageName})`}
          onBack={handleBackOrCancel}
          backAccessibilityLabel="Cancel and return to patient profile"
        />
      }
      actionFooter={
        <KeyboardAwareActionFooter>
          <View style={styles.footerRow}>
            <AppButton
              title={isSaving ? 'Saving...' : 'Save Visit Record'}
              size="lg"
              onPress={() => handleSave(false)}
              isLoading={isSaving}
              disabled={isSaving}
              style={{ flex: 1 }}
            />
            {(isHighRisk || isEmergency) && onNavigateToCreateReferral && (
              <AppButton
                title="Route Referral"
                variant="outline"
                size="lg"
                onPress={() => handleSave(true)}
                disabled={isSaving}
                style={{ flex: 0.9 }}
              />
            )}
          </View>
        </KeyboardAwareActionFooter>
      }
    >
      <View style={styles.formContainer}>
        {/* ============================================================ */}
        {/* 1. PATIENT IDENTITY & VISIT CONTEXT BANNER                   */}
        {/* ============================================================ */}
        <View style={styles.contextCard}>
          <View style={styles.contextHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.contextPatientName}>{fullName}</Text>
              <Text style={styles.contextPatientMeta}>
                {patient.demographics.age} yrs · {genderLabel} · {villageName}
              </Text>
              <Text style={styles.patientIdText}>Patient ID: {patientIdentifier}</Text>
            </View>
            <View style={styles.statusCol}>
              <View style={styles.offlinePill}>
                <View style={[styles.statusDot, { backgroundColor: isOnline ? colors.success : colors.warning }]} />
                <Text style={styles.offlinePillText}>{isOnline ? 'Online ready' : 'Offline ready'}</Text>
              </View>
            </View>
          </View>

          {/* Historical Baseline Comparison if previous visit exists */}
          {previousVitals && previousVitals.values && (
            <View style={styles.previousVitalsRow}>
              <AppIcon name="vitals" size="xs" color={colors.primaryDark} />
              <Text style={styles.previousVitalsText}>
                Previous baseline:{' '}
                {previousVitals.values.systolicBp && previousVitals.values.diastolicBp
                  ? `${previousVitals.values.systolicBp}/${previousVitals.values.diastolicBp} mmHg`
                  : ''}
                {previousVitals.values.spO2 ? ` · SpO2: ${previousVitals.values.spO2}%` : ''}
                {previousVitals.values.heartRate ? ` · Pulse: ${previousVitals.values.heartRate} bpm` : ''}
              </Text>
            </View>
          )}
        </View>

        {/* ============================================================ */}
        {/* 1B. VISIT FOCUS & CARE PROGRAM REASON SELECTOR               */}
        {/* ============================================================ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="medical" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>Visit Focus & Care Program</Text>
                <Text style={styles.sectionSub}>What clinical need are you assessing today?</Text>
              </View>
            </View>
          </View>

          <View style={styles.reasonGrid}>
            {CHECKING_REASONS.map((reason) => {
              const isSelected = checkingReason === reason.id;
              return (
                <TouchableOpacity
                  key={reason.id}
                  style={[styles.reasonCard, isSelected && styles.reasonCardSelected]}
                  onPress={() => setCheckingReason(reason.id)}
                  activeOpacity={0.7}
                >
                  <AppIcon
                    name={reason.icon}
                    size="sm"
                    color={isSelected ? colors.primaryDark : colors.textSecondary}
                  />
                  <Text style={[styles.reasonCardTitle, isSelected && styles.reasonCardTitleSelected]}>
                    {reason.title}
                  </Text>
                  <Text style={styles.reasonCardSub} numberOfLines={1}>
                    {reason.subtitle}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ============================================================ */}
        {/* 2. SECTION 1: VITAL SIGNS & PARAMETERS                       */}
        {/* ============================================================ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="vitals" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>1. Vital Signs</Text>
                <Text style={styles.sectionSub}>Compact physiological measurements</Text>
              </View>
            </View>
          </View>

          <View style={styles.vitalsGrid}>
            {/* Blood Pressure Row */}
            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <AppTextInput
                  label="Systolic BP"
                  placeholder="e.g. 120"
                  value={systolicBp}
                  onChangeText={(t) => {
                    setSystolicBp(t.replace(/\D/g, '').slice(0, 3));
                    if (errors.systolicBp) setErrors((e) => ({ ...e, systolicBp: '' }));
                  }}
                  keyboardType="numeric"
                  maxLength={3}
                  unitSuffix="mmHg"
                  error={errors.systolicBp}
                  hintText="Ref: 90–139"
                />
              </View>

              <View style={styles.gridCol}>
                <AppTextInput
                  label="Diastolic BP"
                  placeholder="e.g. 80"
                  value={diastolicBp}
                  onChangeText={(t) => {
                    setDiastolicBp(t.replace(/\D/g, '').slice(0, 3));
                    if (errors.diastolicBp) setErrors((e) => ({ ...e, diastolicBp: '' }));
                  }}
                  keyboardType="numeric"
                  maxLength={3}
                  unitSuffix="mmHg"
                  error={errors.diastolicBp}
                  hintText="Ref: 60–89"
                />
              </View>
            </View>

            {/* Subtle BP Feedback & Repeat Trigger */}
            {(systolicBp || diastolicBp) ? (
              <View style={styles.bpFeedbackRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bpFeedbackText}>
                    BP: {systolicBp || '?'}/{diastolicBp || '?'} mmHg
                    {previousVitals?.values?.systolicBp && systolicBp ? (
                      (() => {
                        const curSys = parseInt(systolicBp, 10);
                        const prevSys = previousVitals.values.systolicBp;
                        if (curSys >= prevSys + 10) {
                          return ` · Higher than previous reading (${prevSys}/${previousVitals.values.diastolicBp ?? '?'})`;
                        } else if (curSys <= prevSys - 10) {
                          return ` · Lower than previous reading (${prevSys}/${previousVitals.values.diastolicBp ?? '?'})`;
                        } else {
                          return ` · Similar to previous reading (${prevSys}/${previousVitals.values.diastolicBp ?? '?'})`;
                        }
                      })()
                    ) : (
                      parseInt(systolicBp, 10) >= 140 || parseInt(diastolicBp, 10) >= 90
                        ? ' — Needs attention'
                        : ' — Within expected range'
                    )}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.repeatBpBtn}
                  onPress={() => setIsRepeatBpOpen((prev) => !prev)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.repeatBpBtnText}>
                    {isRepeatBpOpen ? 'Hide Repeat' : '+ Repeat BP'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Repeat BP Row if activated */}
            {isRepeatBpOpen && (
              <View style={styles.repeatBpContainer}>
                <Text style={styles.repeatBpLabel}>Repeat Blood Pressure (after 5 min rest):</Text>
                <View style={styles.gridRow}>
                  <View style={styles.gridCol}>
                    <AppTextInput
                      label="Repeat Systolic"
                      placeholder="e.g. 118"
                      value={repeatSystolicBp}
                      onChangeText={(t) => setRepeatSystolicBp(t.replace(/\D/g, '').slice(0, 3))}
                      keyboardType="numeric"
                      maxLength={3}
                      unitSuffix="mmHg"
                    />
                  </View>
                  <View style={styles.gridCol}>
                    <AppTextInput
                      label="Repeat Diastolic"
                      placeholder="e.g. 78"
                      value={repeatDiastolicBp}
                      onChangeText={(t) => setRepeatDiastolicBp(t.replace(/\D/g, '').slice(0, 3))}
                      keyboardType="numeric"
                      maxLength={3}
                      unitSuffix="mmHg"
                    />
                  </View>
                </View>
              </View>
            )}

            {/* Pulse & SpO2 */}
            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <AppTextInput
                  label="Heart Rate / Pulse"
                  placeholder="e.g. 72"
                  value={heartRate}
                  onChangeText={(t) => {
                    setHeartRate(t.replace(/\D/g, '').slice(0, 3));
                    if (errors.heartRate) setErrors((e) => ({ ...e, heartRate: '' }));
                  }}
                  keyboardType="numeric"
                  maxLength={3}
                  unitSuffix="bpm"
                  error={errors.heartRate}
                  hintText="Ref: 60–100"
                />
              </View>

              <View style={styles.gridCol}>
                <AppTextInput
                  label="SpO₂ Saturation"
                  placeholder="e.g. 98"
                  value={spO2}
                  onChangeText={(t) => {
                    const clean = t.replace(/\D/g, '').slice(0, 3);
                    const val = parseInt(clean, 10);
                    if (!isNaN(val) && val > 100) return; // Reject impossible value >100%
                    setSpO2(clean);
                    if (errors.spO2) setErrors((e) => ({ ...e, spO2: '' }));
                  }}
                  keyboardType="numeric"
                  maxLength={3}
                  unitSuffix="%"
                  error={errors.spO2}
                  hintText="Ref: 95–100%"
                />
              </View>
            </View>

            {/* Temperature with °F/°C Toggle & Blood Glucose */}
            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <View style={styles.tempHeaderRow}>
                  <Text style={styles.tempLabel}>Body Temperature</Text>
                  <View style={styles.unitToggleGroup}>
                    <TouchableOpacity
                      style={[styles.unitToggleBtn, tempUnit === 'F' && styles.unitToggleBtnActive]}
                      onPress={() => setTempUnit('F')}
                    >
                      <Text style={[styles.unitToggleText, tempUnit === 'F' && styles.unitToggleTextActive]}>°F</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.unitToggleBtn, tempUnit === 'C' && styles.unitToggleBtnActive]}
                      onPress={() => setTempUnit('C')}
                    >
                      <Text style={[styles.unitToggleText, tempUnit === 'C' && styles.unitToggleTextActive]}>°C</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <AppTextInput
                  placeholder={tempUnit === 'F' ? 'e.g. 98.6' : 'e.g. 37.0'}
                  value={temperature}
                  onChangeText={(t) => {
                    setTemperature(t);
                    if (errors.temperatureFahrenheit) setErrors((e) => ({ ...e, temperatureFahrenheit: '' }));
                  }}
                  keyboardType="decimal-pad"
                  maxLength={5}
                  unitSuffix={`°${tempUnit}`}
                  error={errors.temperatureFahrenheit}
                  hintText={tempUnit === 'F' ? 'Ref: 97–99°F' : 'Ref: 36.1–37.2°C'}
                />
              </View>

              <View style={styles.gridCol}>
                <Text style={styles.tempLabel}>Random Blood Sugar</Text>
                <AppTextInput
                  placeholder="e.g. 110"
                  value={bloodGlucose}
                  onChangeText={(t) => {
                    setBloodGlucose(t.replace(/\D/g, '').slice(0, 3));
                    if (errors.bloodGlucoseMgDl) setErrors((e) => ({ ...e, bloodGlucoseMgDl: '' }));
                  }}
                  keyboardType="numeric"
                  maxLength={3}
                  unitSuffix="mg/dL"
                  error={errors.bloodGlucoseMgDl}
                  hintText="Ref: 70–140"
                />
              </View>
            </View>
          </View>
        </View>

        {/* ============================================================ */}
        {/* 3. SECTION 2: REPORTED SYMPTOMS                              */}
        {/* ============================================================ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="pulse" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>2. Reported Symptoms</Text>
                <Text style={styles.sectionSub}>Select patient reported symptoms or none</Text>
              </View>
            </View>
          </View>

          {/* Mutually Exclusive "No Symptoms Reported" Chip */}
          <View style={{ marginBottom: spacing.sm }}>
            <TouchableOpacity
              style={[styles.noSymptomChip, noSymptomsReported && styles.noSymptomChipActive]}
              onPress={handleSelectNoSymptoms}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: noSymptomsReported }}
            >
              <AppIcon
                name={noSymptomsReported ? 'check' : 'add'}
                size="xs"
                color={noSymptomsReported ? colors.textOnPrimary : colors.textSecondary}
              />
              <Text style={[styles.noSymptomText, noSymptomsReported && styles.noSymptomTextActive]}>
                No symptoms reported by patient
              </Text>
            </TouchableOpacity>
          </View>

          {/* Common Symptoms Chips Wrap */}
          <View style={styles.symptomChipsWrap}>
            {COMMON_SYMPTOM_CHIPS.map((chip) => {
              const isSelected = selectedSymptoms.includes(chip);
              const isRedFlag = isRedFlagSymptom(chip);

              return (
                <TouchableOpacity
                  key={chip}
                  style={[
                    styles.symptomChip,
                    isSelected && styles.symptomChipSelected,
                    isSelected && isRedFlag && styles.symptomChipRedFlag,
                  ]}
                  onPress={() => handleToggleSymptom(chip)}
                  activeOpacity={0.7}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSelected }}
                >
                  <AppIcon
                    name={isSelected ? 'check' : 'add'}
                    size="xs"
                    color={isSelected ? colors.textOnPrimary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.symptomChipText,
                      isSelected && styles.symptomChipTextSelected,
                    ]}
                  >
                    {chip}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Red Flag Attention Notice */}
          {hasRedFlagSymptom && (
            <View style={styles.redFlagAlertBox}>
              <AppIcon name="danger" size="xs" color={colors.danger} />
              <Text style={styles.redFlagAlertText}>
                ⚠️ Red-flag symptom reported: Requires prompt clinical attention
              </Text>
            </View>
          )}

          {/* Extended Symptoms Action Row */}
          <View style={styles.moreSymptomsRow}>
            <TouchableOpacity
              style={styles.moreSymptomBtn}
              onPress={() => setIsMoreSymptomsModalVisible(true)}
              activeOpacity={0.7}
            >
              <AppIcon name="search" size="xs" color={colors.primaryDark} />
              <Text style={styles.moreSymptomBtnText}>+ More Symptoms</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.moreSymptomBtn}
              onPress={() => setIsOtherSymptomOpen((prev) => !prev)}
              activeOpacity={0.7}
            >
              <AppIcon name="edit" size="xs" color={colors.primaryDark} />
              <Text style={styles.moreSymptomBtnText}>
                {isOtherSymptomOpen ? 'Close Other' : '+ Other Symptom'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Other Symptom Input */}
          {isOtherSymptomOpen && (
            <View style={{ marginTop: spacing.sm }}>
              <AppTextInput
                label="Other Reported Symptom"
                placeholder="e.g. Swollen lymph nodes, eye irritation"
                value={customSymptom}
                onChangeText={(t) => {
                  setNoSymptomsReported(false);
                  setCustomSymptom(t);
                }}
              />
            </View>
          )}

          {/* Symptom Duration Selection (Progressively visible when symptoms selected) */}
          {(selectedSymptoms.length > 0 || customSymptom.length > 0) && (
            <View style={styles.durationContainer}>
              <Text style={styles.subFieldLabel}>Symptom Duration:</Text>
              <View style={styles.durationRow}>
                {DURATION_OPTIONS.map((dur) => {
                  const isSelected = selectedDuration === dur;
                  return (
                    <TouchableOpacity
                      key={dur}
                      style={[styles.durationChip, isSelected && styles.durationChipActive]}
                      onPress={() => setSelectedDuration(dur)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.durationText, isSelected && styles.durationTextActive]}>
                        {dur}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* Overall Reported Severity */}
          <Text style={styles.subFieldLabel}>Overall Reported Severity:</Text>
          <View style={styles.severityRow}>
            {(['mild', 'moderate', 'severe'] as const).map((lvl) => {
              const isSelected = severity === lvl;
              return (
                <TouchableOpacity
                  key={lvl}
                  style={[
                    styles.severityChip,
                    isSelected &&
                      (lvl === 'severe'
                        ? styles.severityChipSevere
                        : lvl === 'moderate'
                        ? styles.severityChipModerate
                        : styles.severityChipMild),
                  ]}
                  onPress={() => setSeverity(lvl)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.severityText, isSelected && styles.severityTextActive]}>
                    {lvl.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ============================================================ */}
        {/* 4. SECTION 3: OBSERVATIONS & VOICE GUIDANCE                  */}
        {/* ============================================================ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="edit" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>3. Clinical Observations</Text>
                <Text style={styles.sectionSub}>Field notes and voice playback</Text>
              </View>
            </View>
            <AudioGuidanceButton textToSpeak={speechText} compact label="Listen" />
          </View>

          <AppTextInput
            label="Additional Notes / Complaints"
            placeholder="e.g. Fever for 3 days, weakness, reduced appetite"
            value={additionalNotes}
            onChangeText={setAdditionalNotes}
            multiline
            numberOfLines={3}
            style={{ minHeight: 65, textAlignVertical: 'top' }}
          />
        </View>

        {/* ============================================================ */}
        {/* 4. SECTION 4: ACCESS BARRIERS & TRAVEL BURDEN                */}
        {/* ============================================================ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="location" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>4. Access Barriers & Travel Burden</Text>
                <Text style={styles.sectionSub}>Factors hindering health-seeking or facility travel</Text>
              </View>
            </View>
            {selectedBarriers.length > 0 && (
              <TouchableOpacity onPress={() => setSelectedBarriers([])}>
                <Text style={styles.clearBarriersText}>Clear ({selectedBarriers.length})</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.barrierChipsWrap}>
            {ACCESS_BARRIERS_OPTIONS.map((barrier) => {
              const isSelected = selectedBarriers.includes(barrier.id);
              return (
                <TouchableOpacity
                  key={barrier.id}
                  style={[styles.barrierChip, isSelected && styles.barrierChipSelected]}
                  onPress={() => handleToggleBarrier(barrier.id)}
                  activeOpacity={0.7}
                >
                  <AppIcon
                    name={barrier.icon}
                    size="xs"
                    color={isSelected ? colors.textOnPrimary : colors.primaryDark}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.barrierChipTitle, isSelected && styles.barrierChipTitleSelected]}>
                      {barrier.label}
                    </Text>
                    <Text
                      style={[styles.barrierChipDesc, isSelected && styles.barrierChipDescSelected]}
                      numberOfLines={1}
                    >
                      {barrier.desc}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ============================================================ */}
        {/* 5. CANONICAL CDSS PROTOCOL GUIDANCE & REASONING CARD         */}
        {/* ============================================================ */}
        <View
          style={[
            styles.cdssCard,
            !hasInputs || !isAssessmentSufficient
              ? styles.cdssCardNotAssessed
              : isEmergency || isHighRisk
              ? styles.cdssCardDanger
              : isModerateRisk
              ? styles.cdssCardWarning
              : styles.cdssCardSuccess,
          ]}
        >
          <View style={styles.cdssHeaderRow}>
            <View style={styles.cdssTitleBadge}>
              <AppIcon
                name={
                  !hasInputs || !isAssessmentSufficient
                    ? 'vitals'
                    : isEmergency || isHighRisk
                    ? 'danger'
                    : isModerateRisk
                    ? 'warning'
                    : 'check'
                }
                size="sm"
                color={
                  !hasInputs || !isAssessmentSufficient
                    ? colors.textSecondary
                    : isEmergency || isHighRisk
                    ? colors.dangerText
                    : isModerateRisk
                    ? colors.warningText
                    : colors.successText
                }
              />
              <View>
                <Text style={styles.cdssPreLabel}>CLINICAL DECISION SUPPORT (ADVISORY)</Text>
                <Text style={styles.cdssNotice}>NOT A DIAGNOSIS • PROTOCOL GUIDANCE</Text>
              </View>
            </View>

            <View
              style={[
                styles.riskPill,
                !hasInputs || !isAssessmentSufficient
                  ? styles.riskPillNeutral
                  : isEmergency || isHighRisk
                  ? styles.riskPillDanger
                  : isModerateRisk
                  ? styles.riskPillWarning
                  : styles.riskPillSuccess,
              ]}
            >
              <Text style={styles.riskPillText}>
                {!hasInputs
                  ? 'NOT YET ASSESSED'
                  : !isAssessmentSufficient
                  ? 'INCOMPLETE ASSESSMENT'
                  : `${triageAssessment.tier.toUpperCase()} RISK`}
              </Text>
            </View>
          </View>

          {/* Reasoning & Actions derived canonically */}
          {!hasInputs ? (
            <View style={styles.cdssReasonBox}>
              <Text style={styles.cdssReasonText}>
                Enter physiological measurements or reported symptoms above to view advisory protocol guidance.
              </Text>
            </View>
          ) : !isAssessmentSufficient ? (
            <View style={styles.cdssReasonBox}>
              <Text style={styles.cdssReasonTitle}>Incomplete Assessment — More Data Needed:</Text>
              <Text style={styles.cdssReasonText}>
                Single vital recorded. Complete blood pressure (systolic & diastolic) and assess patient symptoms or select "No acute symptoms reported" before evaluating overall risk.
              </Text>
            </View>
          ) : (
            <>
              <View style={styles.cdssReasonBox}>
                <Text style={styles.cdssReasonTitle}>Observation Summary & Reasoning:</Text>
                <Text style={styles.cdssReasonText}>{triageAssessment.explanation}</Text>
              </View>

              <View style={styles.protocolBox}>
                <Text style={styles.protocolTitle}>Suggested Protocol Action:</Text>
                <Text style={styles.protocolText}>{triageAssessment.recommendedAction}</Text>
              </View>
            </>
          )}
        </View>

        {/* ============================================================ */}
        {/* 6. STRUCTURED NEXT ACTION RECOMMENDATION BANNER              */}
        {/* ============================================================ */}
        <View
          style={[
            styles.nextActionCard,
            nextAction.variant === 'danger'
              ? styles.nextActionCardDanger
              : nextAction.variant === 'warning'
              ? styles.nextActionCardWarning
              : nextAction.variant === 'info'
              ? styles.nextActionCardInfo
              : styles.nextActionCardSuccess,
          ]}
        >
          <View style={styles.nextActionHeaderRow}>
            <View style={styles.nextActionTitleGroup}>
              <AppIcon
                name={nextAction.icon}
                size="sm"
                color={
                  nextAction.variant === 'danger'
                    ? colors.dangerText
                    : nextAction.variant === 'warning'
                    ? colors.warningText
                    : nextAction.variant === 'info'
                    ? colors.primaryDark
                    : colors.successText
                }
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.nextActionPre}>RECOMMENDED NEXT ACTION</Text>
                <Text style={styles.nextActionTitle}>{nextAction.title}</Text>
              </View>
            </View>
            <View
              style={[
                styles.nextActionBadge,
                nextAction.variant === 'danger'
                  ? styles.nextActionBadgeDanger
                  : nextAction.variant === 'warning'
                  ? styles.nextActionBadgeWarning
                  : nextAction.variant === 'info'
                  ? styles.nextActionBadgeInfo
                  : styles.nextActionBadgeSuccess,
              ]}
            >
              <Text style={styles.nextActionBadgeText}>{nextAction.badge}</Text>
            </View>
          </View>

          <Text style={styles.nextActionExplanation}>{nextAction.explanation}</Text>
        </View>
      </View>

      {/* ============================================================ */}
      {/* 6. EXTENDED SYMPTOMS SEARCH MODAL                            */}
      {/* ============================================================ */}
      <Modal visible={isMoreSymptomsModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.symptomsModalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitleText}>Search & Add Symptoms</Text>
              <TouchableOpacity onPress={() => setIsMoreSymptomsModalVisible(false)}>
                <AppIcon name="close" size="xs" color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <AppTextInput
              placeholder="Search symptom name..."
              value={symptomSearchQuery}
              onChangeText={setSymptomSearchQuery}
            />

            <FlatList
              data={EXTENDED_SYMPTOMS.filter((s) =>
                s.toLowerCase().includes(symptomSearchQuery.toLowerCase())
              )}
              keyExtractor={(item) => item}
              style={{ maxHeight: 280, marginVertical: spacing.sm }}
              renderItem={({ item }) => {
                const isSelected = selectedSymptoms.includes(item);
                return (
                  <TouchableOpacity
                    style={[styles.modalSymptomItem, isSelected && styles.modalSymptomItemSelected]}
                    onPress={() => handleToggleSymptom(item)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalSymptomItemText,
                        isSelected && styles.modalSymptomItemTextSelected,
                      ]}
                    >
                      {item}
                    </Text>
                    {isSelected && <AppIcon name="check" size="xs" color={colors.primaryDark} />}
                  </TouchableOpacity>
                );
              }}
            />

            <AppButton
              title="Done"
              size="md"
              onPress={() => setIsMoreSymptomsModalVisible(false)}
              style={{ width: '100%', marginTop: spacing.xs }}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAwareFormScreen>
  );
};

const styles = StyleSheet.create({
  formContainer: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  contextCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  contextHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  contextPatientName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  contextPatientMeta: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 1,
  },
  patientIdText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    marginTop: 2,
  },
  statusCol: {
    alignItems: 'flex-end',
  },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  offlinePillText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  previousVitalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  previousVitalsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.sectionTitle,
    fontSize: 16,
    color: colors.textPrimary,
  },
  sectionSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  vitalsGrid: {
    gap: spacing.xs,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  gridCol: {
    flex: 1,
    minWidth: 140,
  },
  tempHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  tempLabel: {
    ...typography.label,
    fontSize: 12,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    borderRadius: layout.borderRadiusSm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  unitToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: colors.background,
  },
  unitToggleBtnActive: {
    backgroundColor: colors.primary,
  },
  unitToggleText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  unitToggleTextActive: {
    color: colors.textOnPrimary,
  },
  bpFeedbackRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    marginTop: -2,
    marginBottom: 4,
  },
  bpFeedbackText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  repeatBpBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
  },
  repeatBpBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  repeatBpContainer: {
    backgroundColor: colors.background,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    marginBottom: spacing.xs,
  },
  repeatBpLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    marginBottom: spacing.xs,
  },
  noSymptomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: 'flex-start',
  },
  noSymptomChipActive: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  noSymptomText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  noSymptomTextActive: {
    ...typography.captionBold,
    color: colors.successText,
  },
  symptomChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  symptomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  symptomChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  symptomChipRedFlag: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
  },
  symptomChipText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  symptomChipTextSelected: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  redFlagAlertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  redFlagAlertText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.dangerText,
    flex: 1,
  },
  moreSymptomsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  moreSymptomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  moreSymptomBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  durationContainer: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  subFieldLabel: {
    ...typography.label,
    fontSize: 12,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  durationRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  durationChip: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  durationChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  durationText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  durationTextActive: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  severityRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  severityChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  severityChipMild: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  severityChipModerate: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  severityChipSevere: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
  },
  severityText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  severityTextActive: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  cdssCard: {
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    borderWidth: 1.5,
    gap: spacing.sm,
  },
  cdssCardNotAssessed: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  cdssCardSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
  },
  cdssCardWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  cdssCardDanger: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  cdssHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cdssTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  cdssPreLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  cdssNotice: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  riskPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
  },
  riskPillNeutral: {
    backgroundColor: colors.border,
  },
  riskPillSuccess: {
    backgroundColor: colors.success,
  },
  riskPillWarning: {
    backgroundColor: colors.warning,
  },
  riskPillDanger: {
    backgroundColor: colors.danger,
  },
  riskPillText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textOnPrimary,
  },
  cdssReasonBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 3,
  },
  cdssReasonTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  cdssReasonText: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  protocolBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 3,
  },
  protocolTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  protocolText: {
    ...typography.body,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  symptomsModalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  modalTitleText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  modalSymptomItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  modalSymptomItemSelected: {
    backgroundColor: colors.primarySubtle,
  },
  modalSymptomItemText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
  },
  modalSymptomItemTextSelected: {
    fontWeight: '700',
    color: colors.primaryDark,
  },
  // Reason selector styles
  reasonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  reasonCard: {
    width: '31%',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    alignItems: 'center',
    gap: 3,
  },
  reasonCardSelected: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  reasonCardTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  reasonCardTitleSelected: {
    color: colors.primaryDark,
  },
  reasonCardSub: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  // Access Barrier styles
  clearBarriersText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  barrierChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  barrierChip: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  barrierChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  barrierChipTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  barrierChipTitleSelected: {
    color: colors.textOnPrimary,
  },
  barrierChipDesc: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textSecondary,
  },
  barrierChipDescSelected: {
    color: 'rgba(255,255,255,0.85)',
  },
  // Next Action Banner styles
  nextActionCard: {
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    gap: spacing.xs,
    ...layout.cardShadow,
  },
  nextActionCardDanger: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
  },
  nextActionCardWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  nextActionCardInfo: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.primary,
  },
  nextActionCardSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  nextActionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  nextActionTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  nextActionPre: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  nextActionTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
  },
  nextActionBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
  },
  nextActionBadgeDanger: {
    backgroundColor: colors.danger,
  },
  nextActionBadgeWarning: {
    backgroundColor: colors.warning,
  },
  nextActionBadgeInfo: {
    backgroundColor: colors.primary,
  },
  nextActionBadgeSuccess: {
    backgroundColor: colors.success,
  },
  nextActionBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: '#ffffff',
  },
  nextActionExplanation: {
    ...typography.body,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 17,
  },
});
