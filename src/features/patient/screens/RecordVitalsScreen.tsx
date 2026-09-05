/**
 * Record Patient Visit & Vitals Screen with Canonical Clinical Decision Support.
 * 
 * V2 ARCHITECTURE INVARIANTS:
 * 1. Visit Focus controls presentation and progressive disclosure ONLY.
 * 2. triageEngine remains the SINGLE clinical decision-support authority (ZERO hardcoded thresholds).
 * 3. nextActionResolver derives canonical Next Action from RiskAssessmentResult + context.
 * 4. Data Preservation: Entering vitals under one focus retains them across focus switches.
 * 5. FOLLOWUP mode: Displays "What are you following up?" before generic assessment.
 * 6. NO BLIND AUTO-COMPLETION: Saving a generic visit completes NOTHING.
 *    Only targeted selectedTaskId or selectedFollowupId is completed.
 * 7. Exact source encounter linkage forwarded to referral workflow.
 * 8. Offline-first atomic persistence in SQLite WAL.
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
  riskAssessmentRepository,
} from '../../../storage';
import { getVitalsByPatient } from '../../../storage/repositories/helpers/vitalsQueryHelper';
import {
  evaluateRisk,
  hasClinicalInputs,
  isAssessmentSufficientForLowRisk,
  isRedFlagSymptom,
  RiskAssessmentResult,
} from '../../triage';
import {
  resolveNextAction,
} from '../../triage/nextActionResolver';
import {
  VISIT_FOCUS_CONFIGS,
  ORDERED_VISIT_FOCUS_LIST,
  CheckingReason,
  VitalFieldId,
  CANONICAL_SYMPTOMS,
} from '../config/visitFocusConfig';
import { useSessionStore } from '../../../core/sessionStore';
import { vitalsEntrySchema, VitalsEntryInput } from '../validation/patientSchemas';
import {
  Patient,
  Vitals,
  EncounterType,
  AccessBarrierType,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export { CheckingReason } from '../config/visitFocusConfig';
export const CHECKING_REASONS = ORDERED_VISIT_FOCUS_LIST;

export interface RecordVitalsScreenProps {
  patient: Patient;
  onSaved: () => void;
  onCancel: () => void;
  onNavigateToResult?: (
    encounterId: string,
    careEpisodeId?: string,
    createdCareNeedId?: string,
    visitFocus?: CheckingReason
  ) => void;
  onNavigateToCreateReferral?: (
    patient: Patient,
    careNeedId?: string,
    encounterId?: string,
    careEpisodeId?: string,
    visitFocus?: CheckingReason
  ) => void;
  initialFocus?: CheckingReason;
  targetTaskId?: string;
  targetFollowupId?: string;
}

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
  onNavigateToResult,
  onNavigateToCreateReferral: _onNavigateToCreateReferral,
  initialFocus,
  targetTaskId,
  targetFollowupId,
}) => {
  const { t } = useTranslation();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_shivajinagar_sc';
  const isOnline = useSessionStore((state) => state.isOnline);

  // Visit Focus & Access Barriers State
  const [checkingReason, setCheckingReason] = useState<CheckingReason>(initialFocus || 'GENERAL');
  const [selectedBarriers, setSelectedBarriers] = useState<AccessBarrierType[]>([]);

  // Care coordination & Targeted Follow-up State
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(targetTaskId || null);
  const [selectedFollowupId, setSelectedFollowupId] = useState<string | null>(targetFollowupId || null);
  const [patientTasks, setPatientTasks] = useState<any[]>([]);
  const [patientFollowups, setPatientFollowups] = useState<any[]>([]);

  // Vitals State (preserved across focus changes)
  const [systolicBp, setSystolicBp] = useState('');
  const [diastolicBp, setDiastolicBp] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [spO2, setSpO2] = useState('');
  const [temperature, setTemperature] = useState('');
  const [tempUnit, setTempUnit] = useState<'F' | 'C'>('C');
  const [bloodGlucose, setBloodGlucose] = useState('');
  const [respiratoryRate, setRespiratoryRate] = useState('');
  const [isAdditionalMeasurementsOpen, setIsAdditionalMeasurementsOpen] = useState(false);

  // Repeat Measurement State
  const [isRepeatBpOpen, setIsRepeatBpOpen] = useState(false);
  const [repeatSystolicBp, setRepeatSystolicBp] = useState('');
  const [repeatDiastolicBp, setRepeatDiastolicBp] = useState('');

  // Context-specific observations
  const [childFeedingStatus, setChildFeedingStatus] = useState<'normal' | 'poor' | 'unable'>('normal');
  const [childAlertness, setChildAlertness] = useState<'alert' | 'lethargic' | 'irritable'>('alert');
  const [gestationalWeeks, setGestationalWeeks] = useState('');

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

  // Active Focus Configuration
  const focusConfig = VISIT_FOCUS_CONFIGS[checkingReason] || VISIT_FOCUS_CONFIGS.GENERAL;
  const primaryFields = focusConfig.primaryVitals;
  const secondaryFields = focusConfig.secondaryVitals;

  // 1. LOAD PREVIOUS VITALS, TASKS, FOLLOWUPS & DRAFT ON MOUNT
  useEffect(() => {
    let isMounted = true;

    async function initialize() {
      try {
        const [vitalsHistory, tasks, followups] = await Promise.all([
          getVitalsByPatient(patient.id),
          ashaTaskRepository.getTasksForPatient(patient.id).catch(() => []),
          followupRepository.getByPatientId(patient.id).catch(() => []),
        ]);

        if (isMounted) {
          if (vitalsHistory.length > 0) {
            setPreviousVitals(vitalsHistory[0]);
          }

          const activeTasks = tasks.filter(
            (t: any) => t.status === 'PENDING' || t.status === 'IN_PROGRESS' || t.status === 'OVERDUE'
          );
          setPatientTasks(activeTasks);

          const activeFollowups = followups.filter((f: any) => f.status === 'pending');
          setPatientFollowups(activeFollowups);

          if (targetTaskId) {
            setSelectedTaskId(targetTaskId);
            setCheckingReason('FOLLOWUP');
          } else if (targetFollowupId) {
            setSelectedFollowupId(targetFollowupId);
            setCheckingReason('FOLLOWUP');
          } else if (initialFocus) {
            setCheckingReason(initialFocus);
          }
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
                  if (d.checkingReason && VISIT_FOCUS_CONFIGS[d.checkingReason as CheckingReason]) {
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
  }, [patient.id, currentUserId, fullName, hasDraftRestored, initialFocus, targetTaskId, targetFollowupId]);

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
      respiratoryRate.length > 0 ||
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
    respiratoryRate,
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
  }, [systolicBp, diastolicBp, heartRate, spO2, temperature, bloodGlucose, respiratoryRate, selectedSymptoms, customSymptom, additionalNotes]);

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

  // Switch temperature unit with automatic value conversion and error reset
  const handleToggleTempUnit = (newUnit: 'F' | 'C') => {
    if (newUnit === tempUnit) return;
    if (temperature) {
      const val = parseFloat(temperature);
      if (!isNaN(val)) {
        if (newUnit === 'F') {
          // °C to °F: (C * 9/5) + 32
          setTemperature(((val * 9) / 5 + 32).toFixed(1));
        } else {
          // °F to °C: (F - 32) * 5/9
          setTemperature((((val - 32) * 5) / 9).toFixed(1));
        }
      }
    }
    setTempUnit(newUnit);
    if (errors.temperatureFahrenheit) {
      setErrors((prev) => ({ ...prev, temperatureFahrenheit: '' }));
    }
  };

  // Combined symptom text
  const combinedSymptomText = useMemo(() => {
    if (noSymptomsReported) return '';
    const list = [...selectedSymptoms];
    if (customSymptom.trim()) {
      list.push(customSymptom.trim());
    }
    if (checkingReason === 'CHILD') {
      if (childFeedingStatus !== 'normal') {
        list.push(`Child feeding: ${childFeedingStatus === 'poor' ? 'Poor feeding' : 'Unable to feed'}`);
      }
      if (childAlertness !== 'alert') {
        list.push(`Child activity: ${childAlertness}`);
      }
    }
    if (checkingReason === 'MATERNAL' && gestationalWeeks) {
      list.push(`Gestational age: ${gestationalWeeks} weeks`);
    }
    if (additionalNotes.trim()) {
      list.push(additionalNotes.trim());
    }
    return list.join(', ');
  }, [
    selectedSymptoms,
    customSymptom,
    additionalNotes,
    noSymptomsReported,
    checkingReason,
    childFeedingStatus,
    childAlertness,
    gestationalWeeks,
  ]);

  // Secondary vitals recorded count (for data preservation display)
  const secondaryRecordedCount = useMemo(() => {
    let count = 0;
    if (secondaryFields.includes('systolic_bp') && (systolicBp || repeatSystolicBp)) count++;
    if (secondaryFields.includes('diastolic_bp') && (diastolicBp || repeatDiastolicBp)) count++;
    if (secondaryFields.includes('heart_rate') && heartRate) count++;
    if (secondaryFields.includes('sp_o2') && spO2) count++;
    if (secondaryFields.includes('temperature_f') && temperature) count++;
    if (secondaryFields.includes('blood_glucose_mg_dl') && bloodGlucose) count++;
    if (secondaryFields.includes('respiratory_rate') && respiratoryRate) count++;
    return count;
  }, [
    secondaryFields,
    systolicBp,
    repeatSystolicBp,
    diastolicBp,
    repeatDiastolicBp,
    heartRate,
    spO2,
    temperature,
    bloodGlucose,
    respiratoryRate,
  ]);

  // Priority Symptoms for active focus
  const prioritySymptomLabels = useMemo(() => {
    return focusConfig.prioritySymptoms.map((code) => CANONICAL_SYMPTOMS[code]?.displayLabel || code);
  }, [focusConfig]);

  // Audio Speech Text for TTS (Field observation narration without premature risk evaluation)
  const speechText = useMemo(() => {
    const sys = repeatSystolicBp || systolicBp;
    const dia = repeatDiastolicBp || diastolicBp;
    const hasAnyInputs = Boolean(
      sys || dia || heartRate || spO2 || temperature || bloodGlucose || respiratoryRate || selectedSymptoms.length > 0 || additionalNotes.trim()
    );
    if (!hasAnyInputs) {
      return `Assessment for ${fullName}. No vital signs or symptoms have been entered yet.`;
    }
    const parts: string[] = [`Clinical observations for ${fullName}.`];
    if (sys && dia) parts.push(`Blood pressure is ${sys} over ${dia}.`);
    if (heartRate) parts.push(`Pulse is ${heartRate} beats per minute.`);
    if (spO2) parts.push(`Oxygen saturation is ${spO2} percent.`);
    if (temperature) parts.push(`Temperature is ${temperature} degrees ${tempUnit === 'C' ? 'Celsius' : 'Fahrenheit'}.`);
    if (bloodGlucose) parts.push(`Blood sugar is ${bloodGlucose} milligrams per deciliter.`);
    if (respiratoryRate) parts.push(`Respiratory rate is ${respiratoryRate} breaths per minute.`);
    if (selectedSymptoms.length > 0) parts.push(`Reported symptoms: ${selectedSymptoms.join(', ')}.`);
    if (additionalNotes.trim()) parts.push(`Notes: ${additionalNotes.trim()}.`);
    return parts.join(' ');
  }, [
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
    respiratoryRate,
    selectedSymptoms,
    additionalNotes,
  ]);

  // Symptom Selection Handlers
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
      respiratoryRate.length > 0 ||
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
              } catch {}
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

  // Submission & Atomic Persistence (ZERO Blind Auto-Completion)
  const handleSave = async () => {
    if (isSaving) return;
    setErrors({});

    const effectiveSystolic = repeatSystolicBp ? parseInt(repeatSystolicBp, 10) : systolicBp ? parseInt(systolicBp, 10) : undefined;
    const effectiveDiastolic = repeatDiastolicBp ? parseInt(repeatDiastolicBp, 10) : diastolicBp ? parseInt(diastolicBp, 10) : undefined;

    const input: VitalsEntryInput = {
      systolicBp: effectiveSystolic,
      diastolicBp: effectiveDiastolic,
      heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
      spO2: spO2 ? parseInt(spO2, 10) : undefined,
      temperatureFahrenheit: normalizedTempFahrenheit,
      respiratoryRate: respiratoryRate ? parseInt(respiratoryRate, 10) : undefined,
      bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      symptomDescription: combinedSymptomText.trim() || undefined,
      symptomSeverity: severity,
    };

    const validation = vitalsEntrySchema.safeParse(input);
    if (!validation.success) {
      const fieldErrors: Record<string, string> = {};
      for (const err of validation.error.errors) {
        if (err.path[0]) {
          const field = err.path[0].toString();
          if (field === 'temperatureFahrenheit' && tempUnit === 'C') {
            if (err.message.includes('too low') || err.message.includes('min')) {
              fieldErrors[field] = 'Temperature too low (min 32.2°C)';
            } else if (err.message.includes('too high') || err.message.includes('max')) {
              fieldErrors[field] = 'Temperature too high (max 43.3°C)';
            } else {
              fieldErrors[field] = err.message;
            }
          } else {
            fieldErrors[field] = err.message;
          }
        }
      }
      setErrors(fieldErrors);
      Alert.alert('Validation Check', 'Please verify physiological entries. Values must be within clinically plausible limits.');
      return;
    }

    setIsSaving(true);
    try {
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
        temperatureCelsius: tempUnit === 'C' && temperature ? parseFloat(temperature) : (normalizedTempFahrenheit !== undefined ? parseFloat((((normalizedTempFahrenheit - 32) * 5) / 9).toFixed(1)) : undefined),
        temperatureUnit: tempUnit,
        respiratoryRate: respiratoryRate ? parseInt(respiratoryRate, 10) : undefined,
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
        const mappedProgram = focusConfig.program || 'GENERAL';

        const barrierObjects = selectedBarriers.map((b) => ({
          type: b,
          reportedAt: new Date().toISOString(),
        }));

        if (activeEpisode) {
          careEpisodeId = activeEpisode.id;
          if (barrierObjects.length > 0) {
            await careEpisodeRepository.recordAccessBarriers(activeEpisode.id, barrierObjects);
          }
        } else {
          const newEpisode = await careEpisodeRepository.createEpisode({
            patientId: patient.id,
            careProgram: mappedProgram,
            severity: 'ROUTINE',
            primaryCareNeed: focusConfig.title,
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

      // 1. Commit authoritative local transaction: Create Encounter with Vitals, Repeat Vitals, Symptoms atomically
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
      });

      // 1.1 Targeted ASHA Task completion - STRICTLY targets selectedTaskId only
      if (selectedTaskId) {
        try {
          await ashaTaskRepository.completeTask(selectedTaskId, encounter.id);
          logger.info('RecordVitalsScreen', 'Completed targeted ASHA task', {
            taskId: selectedTaskId,
            encounterId: encounter.id,
          });
        } catch (taskErr) {
          logger.warn('RecordVitalsScreen', 'Failed to complete targeted asha task', { error: String(taskErr) });
        }
      }

      // 1.2 Targeted Clinician Followup completion - STRICTLY targets selectedFollowupId only
      if (selectedFollowupId) {
        try {
          await followupRepository.completeFollowup(selectedFollowupId);
          logger.info('RecordVitalsScreen', 'Completed targeted clinician follow-up', {
            followupId: selectedFollowupId,
          });
        } catch (fuErr) {
          logger.warn('RecordVitalsScreen', 'Failed to complete targeted followup', { error: String(fuErr) });
        }
      }

      // 2. ONLY AFTER SUCCESSFUL PERSISTENCE: Evaluate Risk using Authoritative riskEngine (SINGLE EXECUTION)
      const persistedVitals = {
        systolicBp: effectiveSystolic,
        diastolicBp: effectiveDiastolic,
        heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
        spO2: spO2 ? parseInt(spO2, 10) : undefined,
        temperatureFahrenheit: normalizedTempFahrenheit,
        temperatureCelsius: tempUnit === 'C' && temperature ? parseFloat(temperature) : (normalizedTempFahrenheit !== undefined ? parseFloat((((normalizedTempFahrenheit - 32) * 5) / 9).toFixed(1)) : undefined),
        temperatureUnit: tempUnit,
        bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
        respiratoryRate: respiratoryRate ? parseInt(respiratoryRate, 10) : undefined,
      };

      const clinicalInputsProvided = hasClinicalInputs({
        vitals: persistedVitals,
        symptoms: symptomsData ? symptomsData.map((s) => ({ description: s.description, severity: s.severity })) : undefined,
      });

      const triageAssessment: RiskAssessmentResult = evaluateRisk({
        vitals: persistedVitals,
        symptoms: symptomsData ? symptomsData.map((s) => ({ description: s.description, severity: s.severity })) : undefined,
        age: patient.demographics.age,
      });

      const isSufficientForLow = isAssessmentSufficientForLowRisk(
        {
          vitals: persistedVitals,
          symptoms: symptomsData ? symptomsData.map((s) => ({ description: s.description, severity: s.severity })) : undefined,
          age: patient.demographics.age,
        },
        noSymptomsReported
      );

      // 3. Resolve Next Action using Authoritative resolver (SINGLE EXECUTION)
      const derivedAction = resolveNextAction(triageAssessment, {
        hasInputs: clinicalInputsProvided,
        isSufficientForLowRisk: isSufficientForLow,
        visitFocus: checkingReason,
        hasTargetedTask: Boolean(selectedTaskId),
        hasTargetedFollowup: Boolean(selectedFollowupId),
        accessBarriers: selectedBarriers,
      });

      // 4. Persist RiskAssessment + attached derived next action
      try {
        await riskAssessmentRepository.create({
          encounterId: encounter.id,
          patientId: patient.id,
          tier: triageAssessment.tier,
          triggeredRules: triageAssessment.triggeredRules,
          explanation: triageAssessment.explanation,
          recommendedAction: triageAssessment.recommendedAction,
          nextAction: derivedAction,
        });
      } catch (riskErr) {
        logger.warn('RecordVitalsScreen', 'Failed to persist risk assessment record', { error: String(riskErr) });
      }

      // 5. Update Care Episode severity based on persisted triage tier
      if (careEpisodeId) {
        try {
          const episodeSeverity =
            triageAssessment.tier === 'emergency'
              ? 'EMERGENCY'
              : triageAssessment.tier === 'high'
              ? 'HIGH'
              : triageAssessment.tier === 'medium'
              ? 'MODERATE'
              : 'ROUTINE';
          await careEpisodeRepository.updateSeverity(careEpisodeId, episodeSeverity);
          await careEpisodeRepository.evaluateCareBlocker(careEpisodeId);
        } catch (ebErr) {
          logger.warn('RecordVitalsScreen', 'Failed to update care episode severity/blocker', { error: String(ebErr) });
        }
      }

      // 6. Automatic Care Need Creation (for high/emergency triage)
      let createdCareNeedId: string | undefined = undefined;
      if (triageAssessment.tier === 'emergency' || triageAssessment.tier === 'high') {
        try {
          const redFlagPresent = !noSymptomsReported && isRedFlagSymptom(combinedSymptomText);
          const careNeed = await careNeedRepository.createCareNeed({
            patientId: patient.id,
            encounterId: encounter.id,
            urgency: triageAssessment.tier === 'emergency' ? 'emergency' : 'urgent',
            requiredService: redFlagPresent ? 'Emergency Clinical Evaluation' : 'Physiological Triage Escalation',
            requiredSpecialty: triageAssessment.tier === 'emergency' ? 'EMERGENCY_MEDICINE' : 'GENERAL_MEDICINE',
            notes: triageAssessment.explanation,
            createdBy: currentUserId,
          });
          createdCareNeedId = careNeed.id;
        } catch (cnErr) {
          logger.warn('RecordVitalsScreen', 'Failed to create care need', { error: String(cnErr) });
        }
      }

      // 7. Clear local draft on successful persistence
      await visitDraftRepository.deleteDraft(patient.id, currentUserId);

      // 8. Navigate to Post-Save Result Screen with exact encounterId
      if (onNavigateToResult) {
        onNavigateToResult(encounter.id, careEpisodeId, createdCareNeedId, checkingReason);
      } else {
        onSaved();
      }
    } catch (err) {
      logger.error('RecordVitalsScreen', 'Failed to save visit record atomically', { error: String(err) });
      Alert.alert('Save Error', 'Could not persist visit record. Please check the entered parameters.');
    } finally {
      setIsSaving(false);
    }
  };

  // Helper renderer for each vital field
  const renderVitalField = (field: VitalFieldId) => {
    switch (field) {
      case 'systolic_bp':
      case 'diastolic_bp':
        // Blood pressure is paired
        if (field === 'diastolic_bp') return null; // rendered alongside systolic
        return (
          <View key="bp_pair" style={{ marginBottom: spacing.xs }}>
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
          </View>
        );

      case 'heart_rate':
        return (
          <View key="heart_rate" style={styles.singleFieldWrapper}>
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
        );

      case 'sp_o2':
        return (
          <View key="sp_o2" style={styles.singleFieldWrapper}>
            <AppTextInput
              label="SpO₂ Saturation"
              placeholder="e.g. 98"
              value={spO2}
              onChangeText={(t) => {
                const clean = t.replace(/\D/g, '').slice(0, 3);
                const val = parseInt(clean, 10);
                if (!isNaN(val) && val > 100) return;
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
        );

      case 'temperature_f':
        return (
          <View key="temperature_f" style={styles.singleFieldWrapper}>
            <View style={styles.tempHeaderRow}>
              <Text style={styles.tempLabel}>Body Temperature</Text>
              <View style={styles.unitToggleGroup}>
                <TouchableOpacity
                  style={[styles.unitToggleBtn, tempUnit === 'F' && styles.unitToggleBtnActive]}
                  onPress={() => handleToggleTempUnit('F')}
                >
                  <Text style={[styles.unitToggleText, tempUnit === 'F' && styles.unitToggleTextActive]}>°F</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.unitToggleBtn, tempUnit === 'C' && styles.unitToggleBtnActive]}
                  onPress={() => handleToggleTempUnit('C')}
                >
                  <Text style={[styles.unitToggleText, tempUnit === 'C' && styles.unitToggleTextActive]}>°C</Text>
                </TouchableOpacity>
              </View>
            </View>
            <AppTextInput
              placeholder={tempUnit === 'C' ? 'e.g. 37.0' : 'e.g. 98.6'}
              value={temperature}
              onChangeText={(t) => {
                setTemperature(t);
                if (errors.temperatureFahrenheit) setErrors((e) => ({ ...e, temperatureFahrenheit: '' }));
              }}
              keyboardType="decimal-pad"
              maxLength={5}
              unitSuffix={`°${tempUnit}`}
              error={errors.temperatureFahrenheit}
              hintText={tempUnit === 'C' ? 'Ref: 36.1–37.2°C' : 'Ref: 97–99°F'}
            />
          </View>
        );

      case 'blood_glucose_mg_dl':
        return (
          <View key="blood_glucose" style={styles.singleFieldWrapper}>
            <Text style={styles.tempLabel}>Blood Sugar (Random)</Text>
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
        );

      case 'respiratory_rate':
        return (
          <View key="respiratory_rate" style={styles.singleFieldWrapper}>
            <AppTextInput
              label="Respiratory Rate"
              placeholder="e.g. 18"
              value={respiratoryRate}
              onChangeText={(t) => {
                setRespiratoryRate(t.replace(/\D/g, '').slice(0, 2));
                if (errors.respiratoryRate) setErrors((e) => ({ ...e, respiratoryRate: '' }));
              }}
              keyboardType="numeric"
              maxLength={2}
              unitSuffix="/min"
              error={errors.respiratoryRate}
              hintText="Ref: 12–20 /min"
            />
          </View>
        );

      default:
        return null;
    }
  };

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
              onPress={handleSave}
              isLoading={isSaving}
              disabled={isSaving}
              style={{ flex: 1 }}
            />
          </View>
        </KeyboardAwareActionFooter>
      }
    >
      <View style={styles.formContainer}>
        {/* 1. PATIENT IDENTITY & VISIT CONTEXT BANNER */}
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

        {/* 1B. VISIT FOCUS SELECTOR */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="medical" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>Visit Focus & Care Program</Text>
                <Text style={styles.sectionSub}>Select primary clinical reason for today's visit</Text>
              </View>
            </View>
          </View>

          <View style={styles.reasonGrid}>
            {ORDERED_VISIT_FOCUS_LIST.map((reason) => {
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

        {/* 1C. FOLLOWUP COORDINATION WORKFLOW (Shown when FOLLOWUP focus is active) */}
        {checkingReason === 'FOLLOWUP' && (
          <View style={styles.followupTasksCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <AppIcon name="calendar" size="sm" color={colors.primary} />
                <View>
                  <Text style={styles.sectionTitle}>What are you following up?</Text>
                  <Text style={styles.sectionSub}>Select an active care task or clinician follow-up</Text>
                </View>
              </View>
            </View>

            {patientTasks.length === 0 && patientFollowups.length === 0 ? (
              <View style={styles.noTasksBox}>
                <Text style={styles.noTasksText}>
                  No pending doctor tasks or scheduled follow-ups found for this patient.
                </Text>
              </View>
            ) : (
              <View style={styles.followupListContainer}>
                {patientTasks.map((task) => {
                  const isSelected = selectedTaskId === task.id;
                  return (
                    <TouchableOpacity
                      key={task.id}
                      style={[styles.taskCardItem, isSelected && styles.taskCardItemSelected]}
                      onPress={() => {
                        setSelectedTaskId(isSelected ? null : task.id);
                        if (!isSelected) setSelectedFollowupId(null);
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.taskCardHeader}>
                        <View style={styles.taskTypeBadge}>
                          <Text style={styles.taskTypeBadgeText}>DOCTOR TASK</Text>
                        </View>
                        {isSelected && (
                          <View style={styles.selectedCheckBadge}>
                            <AppIcon name="check" size="xs" color={colors.surface} />
                          </View>
                        )}
                      </View>
                      <Text style={styles.taskItemTitle}>{task.title || task.taskType}</Text>
                      {task.description ? (
                        <Text style={styles.taskItemDesc}>{task.description}</Text>
                      ) : null}
                      {task.dueDate ? (
                        <Text style={styles.taskItemDate}>Due: {new Date(task.dueDate).toLocaleDateString()}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}

                {patientFollowups.map((fu) => {
                  const isSelected = selectedFollowupId === fu.id;
                  return (
                    <TouchableOpacity
                      key={fu.id}
                      style={[styles.taskCardItem, isSelected && styles.taskCardItemSelected]}
                      onPress={() => {
                        setSelectedFollowupId(isSelected ? null : fu.id);
                        if (!isSelected) setSelectedTaskId(null);
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.taskCardHeader}>
                        <View style={[styles.taskTypeBadge, { backgroundColor: colors.infoBg }]}>
                          <Text style={[styles.taskTypeBadgeText, { color: colors.infoText }]}>CLINICIAN FOLLOW-UP</Text>
                        </View>
                        {isSelected && (
                          <View style={styles.selectedCheckBadge}>
                            <AppIcon name="check" size="xs" color={colors.surface} />
                          </View>
                        )}
                      </View>
                      <Text style={styles.taskItemTitle}>{fu.reason || 'Care Plan Review'}</Text>
                      {fu.instructions ? (
                        <Text style={styles.taskItemDesc}>{fu.instructions}</Text>
                      ) : null}
                      {fu.dueDate ? (
                        <Text style={styles.taskItemDate}>Due: {new Date(fu.dueDate).toLocaleDateString()}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* 1D. PEDIATRIC CONTEXT (Shown when CHILD focus is active) */}
        {checkingReason === 'CHILD' && (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <AppIcon name="users" size="sm" color={colors.primary} />
                <View>
                  <Text style={styles.sectionTitle}>Child Health Context</Text>
                  <Text style={styles.sectionSub}>Age: {patient.demographics.age} yrs · Feeding and alertness</Text>
                </View>
              </View>
            </View>

            <View style={{ marginTop: spacing.xs }}>
              <Text style={styles.subFieldLabel}>Feeding Status:</Text>
              <View style={styles.durationRow}>
                {(['normal', 'poor', 'unable'] as const).map((status) => (
                  <TouchableOpacity
                    key={status}
                    style={[styles.durationChip, childFeedingStatus === status && styles.durationChipActive]}
                    onPress={() => setChildFeedingStatus(status)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.durationText, childFeedingStatus === status && styles.durationTextActive]}>
                      {status === 'normal' ? 'Normal Feeding' : status === 'poor' ? 'Reduced / Poor' : 'Unable to Feed'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[styles.subFieldLabel, { marginTop: spacing.sm }]}>Activity / Alertness:</Text>
              <View style={styles.durationRow}>
                {(['alert', 'lethargic', 'irritable'] as const).map((alertness) => (
                  <TouchableOpacity
                    key={alertness}
                    style={[styles.durationChip, childAlertness === alertness && styles.durationChipActive]}
                    onPress={() => setChildAlertness(alertness)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.durationText, childAlertness === alertness && styles.durationTextActive]}>
                      {alertness === 'alert' ? 'Active & Alert' : alertness === 'lethargic' ? 'Lethargic / Floppy' : 'Irritable / Crying'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        )}

        {/* 1E. MATERNAL CONTEXT (Shown when MATERNAL focus is active) */}
        {checkingReason === 'MATERNAL' && (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <AppIcon name="user" size="sm" color={colors.primary} />
                <View>
                  <Text style={styles.sectionTitle}>Maternal & ANC Context</Text>
                  <Text style={styles.sectionSub}>Pregnancy screening & gestational progress</Text>
                </View>
              </View>
            </View>

            <View style={{ marginTop: spacing.xs }}>
              <AppTextInput
                label="Gestational Age (Weeks)"
                placeholder="e.g. 26"
                value={gestationalWeeks}
                onChangeText={(t) => setGestationalWeeks(t.replace(/\D/g, '').slice(0, 2))}
                keyboardType="numeric"
                maxLength={2}
                unitSuffix="weeks"
                hintText="Ref: 1–42 weeks"
              />
            </View>
          </View>
        )}

        {/* 2. VITAL SIGNS & MEASUREMENTS (Organized by Visit Focus) */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="vitals" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>
                  {focusConfig.isCoordinationFocus ? 'Care Plan Measurements' : `${focusConfig.title} Measurements`}
                </Text>
                <Text style={styles.sectionSub}>
                  {focusConfig.isCoordinationFocus
                    ? 'Record vital observations relevant to care plan'
                    : 'Primary vital signs for this visit focus'}
                </Text>
              </View>
            </View>
          </View>

          {/* Primary Vitals */}
          <View style={styles.vitalsGrid}>
            {primaryFields.map((field) => renderVitalField(field))}
          </View>

          {/* Secondary Vitals inside Collapsible "Additional Measurements" */}
          {secondaryFields.length > 0 && (
            <View style={styles.additionalMeasurementsSection}>
              <TouchableOpacity
                style={styles.additionalMeasurementsHeader}
                onPress={() => setIsAdditionalMeasurementsOpen((prev) => !prev)}
                activeOpacity={0.7}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon
                    name={isAdditionalMeasurementsOpen ? 'chevron-up' : 'chevron-down'}
                    size="xs"
                    color={colors.primary}
                  />
                  <Text style={styles.additionalMeasurementsTitle}>
                    Additional Measurements {secondaryRecordedCount > 0 ? `(${secondaryRecordedCount} recorded)` : ''}
                  </Text>
                </View>
                <Text style={styles.additionalMeasurementsToggleText}>
                  {isAdditionalMeasurementsOpen ? 'Hide' : 'Show'}
                </Text>
              </TouchableOpacity>

              {isAdditionalMeasurementsOpen && (
                <View style={styles.additionalMeasurementsBody}>
                  {secondaryFields.map((field) => renderVitalField(field))}
                </View>
              )}
            </View>
          )}
        </View>

        {/* 3. REPORTED SYMPTOMS */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="pulse" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>Reported Symptoms</Text>
                <Text style={styles.sectionSub}>Patient-reported acute symptoms or complaints</Text>
              </View>
            </View>
          </View>

          <View style={{ marginBottom: spacing.sm }}>
            <TouchableOpacity
              style={[styles.noSymptomChip, noSymptomsReported && styles.noSymptomChipActive]}
              onPress={handleSelectNoSymptoms}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: noSymptomsReported }}
            >
              <AppIcon
                name={noSymptomsReported ? 'check' : 'close'}
                size="xs"
                color={noSymptomsReported ? colors.textOnPrimary : colors.textMuted}
              />
              <Text style={[styles.noSymptomText, noSymptomsReported && styles.noSymptomTextActive]}>
                No acute symptoms reported today
              </Text>
            </TouchableOpacity>
          </View>

          {!noSymptomsReported && (
            <View style={styles.symptomsWrap}>
              {prioritySymptomLabels.map((symptomName) => {
                const isSelected = selectedSymptoms.includes(symptomName);
                return (
                  <TouchableOpacity
                    key={symptomName}
                    style={[styles.symptomChip, isSelected && styles.symptomChipSelected]}
                    onPress={() => handleToggleSymptom(symptomName)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.symptomChipText, isSelected && styles.symptomChipTextSelected]}>
                      {symptomName}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                style={styles.moreSymptomsBtn}
                onPress={() => setIsMoreSymptomsModalVisible(true)}
                activeOpacity={0.7}
              >
                <Text style={styles.moreSymptomsBtnText}>+ All Symptoms</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.otherSymptomBtn}
                onPress={() => setIsOtherSymptomOpen((prev) => !prev)}
                activeOpacity={0.7}
              >
                <Text style={styles.otherSymptomBtnText}>
                  {isOtherSymptomOpen ? 'Hide Other' : '+ Other'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isOtherSymptomOpen && !noSymptomsReported && (
            <View style={{ marginTop: spacing.sm }}>
              <AppTextInput
                label="Other Symptom Description"
                placeholder="Describe unlisted symptom..."
                value={customSymptom}
                onChangeText={setCustomSymptom}
                maxLength={100}
              />
            </View>
          )}

          {!noSymptomsReported && (selectedSymptoms.length > 0 || customSymptom.trim().length > 0) && (
            <View style={{ marginTop: spacing.sm }}>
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

          <Text style={[styles.subFieldLabel, { marginTop: spacing.sm }]}>Overall Reported Severity:</Text>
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

        {/* 4. CLINICAL OBSERVATIONS & TTS */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="edit" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>Clinical Observations</Text>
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

        {/* 5. ACCESS BARRIERS & TRAVEL BURDEN */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleGroup}>
              <AppIcon name="location" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>Access Barriers & Travel Burden</Text>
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
      </View>

      {/* EXTENDED SYMPTOMS SEARCH MODAL */}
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
              style={{ maxHeight: 300, marginTop: spacing.sm }}
              renderItem={({ item }) => {
                const isSelected = selectedSymptoms.includes(item);
                return (
                  <TouchableOpacity
                    style={[styles.modalSymptomItem, isSelected && styles.modalSymptomItemSelected]}
                    onPress={() => handleToggleSymptom(item)}
                  >
                    <Text style={[styles.modalSymptomText, isSelected && styles.modalSymptomTextSelected]}>
                      {item}
                    </Text>
                    {isSelected && <AppIcon name="check" size="xs" color={colors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />

            <AppButton
              title="Done"
              variant="primary"
              size="md"
              onPress={() => setIsMoreSymptomsModalVisible(false)}
              style={{ marginTop: spacing.md }}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAwareFormScreen>
  );
};

const styles = StyleSheet.create({
  formContainer: {
    padding: spacing.md,
    gap: spacing.md,
  },
  contextCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  contextHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  contextPatientName: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  contextPatientMeta: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: 2,
  },
  patientIdText: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 2,
    fontWeight: '600',
  },
  statusCol: {
    alignItems: 'flex-end',
  },
  offlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadius.pill,
    gap: spacing.xxs,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  offlinePillText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  previousVitalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  previousVitalsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '500',
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  sectionTitle: {
    ...typography.h3,
    fontSize: 15,
    color: colors.textPrimary,
  },
  sectionSub: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  reasonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  reasonCard: {
    width: '31%',
    minWidth: 96,
    flexGrow: 1,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 4,
  },
  reasonCardSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  reasonCardTitle: {
    ...typography.body,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  reasonCardTitleSelected: {
    color: colors.primaryDark,
  },
  reasonCardSub: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    textAlign: 'center',
  },
  followupTasksCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  followupListContainer: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  taskCardItem: {
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  taskCardItemSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  taskCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xxs,
  },
  taskTypeBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: 4,
  },
  taskTypeBadgeText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  selectedCheckBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  taskItemTitle: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  taskItemDesc: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  taskItemDate: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 4,
  },
  noTasksBox: {
    padding: spacing.md,
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.sm,
    marginTop: spacing.xs,
  },
  noTasksText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  vitalsGrid: {
    gap: spacing.xs,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  gridCol: {
    flex: 1,
  },
  singleFieldWrapper: {
    marginBottom: spacing.xs,
  },
  bpFeedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xxs,
    marginBottom: spacing.xs,
  },
  bpFeedbackText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  repeatBpBtn: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  repeatBpBtnText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.primary,
    fontWeight: '600',
  },
  repeatBpContainer: {
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.sm,
    marginBottom: spacing.xs,
  },
  repeatBpLabel: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  tempHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  tempLabel: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
    fontSize: 12,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: 4,
    overflow: 'hidden',
  },
  unitToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: colors.surface,
  },
  unitToggleBtnActive: {
    backgroundColor: colors.primary,
  },
  unitToggleText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  unitToggleTextActive: {
    color: colors.textOnPrimary,
  },
  additionalMeasurementsSection: {
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.sm,
  },
  additionalMeasurementsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  additionalMeasurementsTitle: {
    ...typography.body,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  additionalMeasurementsToggleText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  additionalMeasurementsBody: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  noSymptomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  noSymptomChipActive: {
    borderColor: colors.success,
    backgroundColor: colors.successLight,
  },
  noSymptomText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
  },
  noSymptomTextActive: {
    color: colors.successText,
    fontWeight: '600',
  },
  symptomsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  symptomChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  symptomChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  symptomChipText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
  },
  symptomChipTextSelected: {
    color: colors.primaryDark,
    fontWeight: '600',
  },
  moreSymptomsBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    backgroundColor: colors.surface,
  },
  moreSymptomsBtnText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
  },
  otherSymptomBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadius.pill,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surfaceSubtle,
  },
  otherSymptomBtnText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  subFieldLabel: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: spacing.xxs,
  },
  durationRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  durationChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  durationChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  durationText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  durationTextActive: {
    color: colors.primaryDark,
    fontWeight: '600',
  },
  severityRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  severityChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  severityChipMild: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },
  severityChipModerate: {
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  severityChipSevere: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  severityText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  severityTextActive: {
    color: colors.textPrimary,
  },
  clearBarriersText: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '600',
  },
  barrierChipsWrap: {
    gap: spacing.xs,
  },
  barrierChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  barrierChipSelected: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primaryDark,
  },
  barrierChipTitle: {
    ...typography.body,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  barrierChipTitleSelected: {
    color: colors.textOnPrimary,
  },
  barrierChipDesc: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  barrierChipDescSelected: {
    color: 'rgba(255, 255, 255, 0.85)',
  },
  cdssCard: {
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
  },
  cdssCardNotAssessed: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderLight,
  },
  cdssCardDanger: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
  },
  cdssCardWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  cdssCardSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  cdssHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  cdssTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  cdssPreLabel: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  cdssNotice: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textMuted,
  },
  riskPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadius.pill,
  },
  riskPillNeutral: {
    backgroundColor: colors.borderLight,
  },
  riskPillDanger: {
    backgroundColor: colors.danger,
  },
  riskPillWarning: {
    backgroundColor: colors.warning,
  },
  riskPillSuccess: {
    backgroundColor: colors.success,
  },
  riskPillText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '800',
    color: colors.surface,
  },
  cdssReasonBox: {
    marginTop: spacing.xs,
  },
  cdssReasonTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    fontSize: 11,
  },
  cdssReasonText: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  protocolBox: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0, 0, 0, 0.06)',
  },
  protocolTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    fontSize: 11,
  },
  protocolText: {
    ...typography.body,
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
    marginTop: 2,
  },
  nextActionCard: {
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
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
    backgroundColor: colors.infoBg,
    borderColor: colors.info,
  },
  nextActionCardSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  nextActionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  nextActionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  nextActionPre: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
  },
  nextActionTitle: {
    ...typography.h3,
    fontSize: 14,
    color: colors.textPrimary,
  },
  nextActionBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadius.pill,
  },
  nextActionBadgeDanger: {
    backgroundColor: colors.danger,
  },
  nextActionBadgeWarning: {
    backgroundColor: colors.warning,
  },
  nextActionBadgeInfo: {
    backgroundColor: colors.info,
  },
  nextActionBadgeSuccess: {
    backgroundColor: colors.success,
  },
  nextActionBadgeText: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '800',
    color: colors.surface,
  },
  nextActionExplanation: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  footerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  symptomsModalCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  modalTitleText: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  modalSymptomItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  modalSymptomItemSelected: {
    backgroundColor: colors.primaryLight,
  },
  modalSymptomText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
  },
  modalSymptomTextSelected: {
    color: colors.primaryDark,
    fontWeight: '600',
  },
});
