/**
 * Doctor Clinical Consultation Workspace — Experience 4.0.
 *
 * Implements the 6-Stage Doctor Clinical Cognition Sequence:
 *   Stage 1: ASHA Handoff / Case Brief (or Patient Intake for Direct Walk-in)
 *   Stage 2: Doctor Clinical Assessment (Independent Doctor Exam, Recheck Vitals, Visual Provenance)
 *   Stage 3: Clinical Impression (Authoritative Impression, Certainty, Clinical Reasoning, Protocol Decision Support Advisory)
 *   Stage 4: Treatment & Management Plan (Management Plan, Medicines, Diagnostic Hub with Decoupled Tests Workspace)
 *   Stage 5: Follow-up & Closed-Loop Handoff (Patient Interval, Delegated ASHA Tasks, Targeted Follow-up Resolution)
 *   Stage 6: Final Review & Sign (Completeness Summary, Non-Blocking Pending Orders, Role Outputs Preview, Atomic Sign-off)
 *
 * Master Remediation Clinical & Safety Invariants:
 *   - Referral lands on Stage 1 Case Brief; Direct Walk-In lands on Stage 1 Direct Intake.
 *   - Stage 2 opens ONLY after doctor explicitly chooses "START CLINICAL ASSESSMENT".
 *   - Current ASHA handoff strictly links to currentReferral.encounterId; historical data never masquerades as today's handoff.
 *   - Full ASHA assessment accessible via progressive disclosure (read-only, zero mutations).
 *   - Tests & Reports workspace is separated from the core treatment form.
 *   - Patient preference (Agrees / Declines) is distinct from doctor ordering decision.
 *   - Duplicate global Continue footer removed; compact accessible progress indicator (STEP X OF 6).
 *   - Pure projection of canonical state in Stage 6 (no false Missing contradictions).
 *   - Zero emojis, clean AppIcon role isolation, human clinical terminology ("Doctor-recorded", "Recorded by ASHA").
 *
 * Aligned with Architecture.md §4, §10, §11, PRD.md §10, §11, and Master Task Spec.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  BackHandler,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { KeyboardAwareModal } from '../../../components/layout/KeyboardAwareModal';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { PrescriptionDocumentCapture } from '../../../components/PrescriptionDocumentCapture';
import { DocumentCaptureResult } from '../../../services/documentCaptureService';
import {
  referralRepository,
  encounterRepository,
  consultationDraftRepository,
} from '../../../storage';
import { consultationService, DelegatedAshaTaskInput } from '../../../services/consultationService';
import { careEpisodeRepository } from '../../../storage/repositories/careEpisodeRepository';
import { followupRepository } from '../../../storage/repositories/followupRepository';
import { riskAssessmentRepository } from '../../../storage/repositories/riskAssessmentRepository';
import { diagnosticService } from '../../diagnostics/services/diagnosticService';
import { referralStateMachine } from '../../referral/services/referralStateMachine';
import { DoctorReferralRoutingModal } from '../../referral/components/DoctorReferralRoutingModal';
import { DoctorTestsAndReportsWorkspaceModal } from '../../diagnostics/components/DoctorTestsAndReportsWorkspaceModal';
// Note: DiagnosticReportAttachmentModal, DiagnosticReportViewerModal, and DoctorResultVerificationModal
// are housed inside the decoupled DoctorTestsAndReportsWorkspaceModal to preserve clean consultation form architecture.
import { useSessionStore } from '../../../core/sessionStore';
import {
  Referral,
  Patient,
  PrescriptionItem,
  Vitals,
  ConsultationDraft,
  CareEpisode,
  AccessBarrier,
  DiagnosticOrder,
  VitalValues,
  Followup,
  Encounter,
  SymptomRecord,
} from '../../../types/domain';
import { ashaTaskRepository, AshaTask, AshaTaskType } from '../../../storage/repositories/ashaTaskRepository';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface DoctorConsultationWorkspaceScreenProps {
  referral?: Referral;
  patient: Patient;
  careEpisodeId?: string;
  onNavigateToTeleconsultation?: (patient: Patient, referral?: Referral) => void;
  onBack: () => void;
  onConsultationCompleted: () => void;
}

export const ESSENTIAL_MED_PRESETS: PrescriptionItem[] = [
  { medicineName: 'Paracetamol', dosage: '500 mg', frequency: '1-0-1', durationDays: 5, instructions: 'After food' },
  { medicineName: 'Amlodipine', dosage: '5 mg', frequency: '1-0-0', durationDays: 30, instructions: 'Morning empty stomach' },
  { medicineName: 'Metformin', dosage: '500 mg', frequency: '1-0-1', durationDays: 30, instructions: 'With meals' },
  { medicineName: 'Amoxicillin', dosage: '500 mg', frequency: '1-0-1', durationDays: 5, instructions: 'Complete full course' },
  { medicineName: 'ORS Sachet', dosage: '1 pkt in 1L water', frequency: 'SOS', durationDays: 3, instructions: 'Frequent sips' },
  { medicineName: 'Iron & Folic Acid', dosage: '1 tab', frequency: '0-0-1', durationDays: 30, instructions: 'After dinner' },
  { medicineName: 'Cetirizine', dosage: '10 mg', frequency: '0-0-1', durationDays: 5, instructions: 'At bedtime' },
];

export const COMMON_ASHA_TASKS: Array<{
  type: AshaTaskType;
  title: string;
  defaultDays: number;
  instructions: string;
}> = [
  {
    type: 'BP_MONITORING',
    title: 'Home Blood Pressure Monitoring',
    defaultDays: 3,
    instructions: 'Measure resting BP in seated position. Escalate immediately if SBP >= 160 or DBP >= 100.',
  },
  {
    type: 'BLOOD_GLUCOSE_CHECK',
    title: 'Blood Glucose Check',
    defaultDays: 7,
    instructions: 'Check morning fasting blood sugar. Note dietary intake before test.',
  },
  {
    type: 'MEDICINE_COMPLIANCE',
    title: 'Medication Adherence Check',
    defaultDays: 5,
    instructions: 'Verify blister pack count and ensure patient is taking prescribed doses correctly.',
  },
  {
    type: 'SYMPTOM_ASSESSMENT',
    title: 'High-Risk Symptom Monitoring',
    defaultDays: 2,
    instructions: 'Observe for shortness of breath, chest pain, bilateral leg swelling, or dizziness.',
  },
];

export type ClinicalFocus =
  | 'general'
  | 'blood_pressure'
  | 'diabetes'
  | 'fever'
  | 'respiratory'
  | 'maternal'
  | 'child'
  | 'followup'
  | 'other';

export type TeleconsultationConnectionState =
  | 'NOT_STARTED'
  | 'CONNECTING'
  | 'ACTIVE'
  | 'ENDED'
  | 'FAILED';

export interface ClinicalFocusConfig {
  id: ClinicalFocus;
  label: string;
  primaryVitals: Array<'sbp_dbp' | 'hr' | 'spo2' | 'temp' | 'glucose'>;
  primaryFindings: string[];
  historyType: 'bp' | 'glucose' | 'spo2' | 'general';
}

export const CLINICAL_FOCUS_CONFIGS: Record<ClinicalFocus, ClinicalFocusConfig> = {
  general: {
    id: 'general',
    label: 'General Consultation',
    primaryVitals: ['sbp_dbp', 'hr', 'temp', 'spo2'],
    primaryFindings: ['Pallor', 'Bilateral pedal edema', 'Tachypnea', 'Wheeze', 'Crepitations', 'Abdominal tenderness', 'Febrile'],
    historyType: 'general',
  },
  blood_pressure: {
    id: 'blood_pressure',
    label: 'Blood Pressure',
    primaryVitals: ['sbp_dbp', 'hr'],
    primaryFindings: ['Headache', 'Dizziness', 'Bilateral pedal edema', 'Chest discomfort', 'Palpitations'],
    historyType: 'bp',
  },
  diabetes: {
    id: 'diabetes',
    label: 'Glucose / Diabetes',
    primaryVitals: ['glucose', 'sbp_dbp', 'hr'],
    primaryFindings: ['Polyuria', 'Polydipsia', 'Fatigue', 'Weight loss', 'Foot ulceration'],
    historyType: 'glucose',
  },
  fever: {
    id: 'fever',
    label: 'Fever / Infection',
    primaryVitals: ['temp', 'hr', 'sbp_dbp'],
    primaryFindings: ['Febrile', 'Chills', 'Pallor', 'Body ache', 'Rash'],
    historyType: 'general',
  },
  respiratory: {
    id: 'respiratory',
    label: 'Respiratory',
    primaryVitals: ['spo2', 'hr', 'temp'],
    primaryFindings: ['Cough', 'Breathlessness', 'Wheeze', 'Crepitations', 'Reduced air entry', 'Tachypnea'],
    historyType: 'spo2',
  },
  maternal: {
    id: 'maternal',
    label: 'Maternal Care',
    primaryVitals: ['sbp_dbp', 'hr', 'temp'],
    primaryFindings: ['Pallor', 'Bilateral pedal edema', 'Abdominal pain', 'Per vaginal bleeding'],
    historyType: 'bp',
  },
  child: {
    id: 'child',
    label: 'Child Health',
    primaryVitals: ['temp', 'hr', 'spo2'],
    primaryFindings: ['Poor feeding', 'Lethargy', 'Tachypnea', 'Chest indrawing', 'Dehydration'],
    historyType: 'general',
  },
  followup: {
    id: 'followup',
    label: 'Follow-up',
    primaryVitals: ['sbp_dbp', 'hr', 'glucose'],
    primaryFindings: ['Symptom improved', 'Symptom unchanged', 'Treatment well tolerated', 'Side effects reported'],
    historyType: 'general',
  },
  other: {
    id: 'other',
    label: 'Other Concern',
    primaryVitals: ['sbp_dbp', 'hr', 'temp'],
    primaryFindings: ['Pallor', 'Pedal edema', 'Tachypnea', 'Abdominal tenderness'],
    historyType: 'general',
  },
};

export function deriveInitialFocus(reason?: string): ClinicalFocus {
  if (!reason) return 'general';
  const r = reason.toLowerCase();
  if (r.includes('bp') || r.includes('hypertens') || r.includes('pressure')) return 'blood_pressure';
  if (r.includes('sugar') || r.includes('diabet') || r.includes('glucose')) return 'diabetes';
  if (r.includes('fever') || r.includes('pyrexia') || r.includes('infect') || r.includes('chill') || r.includes('malaria') || r.includes('dengue')) return 'fever';
  if (r.includes('cough') || r.includes('breath') || r.includes('respirat') || r.includes('wheez') || r.includes('chest') || r.includes('asthma') || r.includes('tb')) return 'respiratory';
  if (r.includes('anc') || r.includes('matern') || r.includes('pregnan') || r.includes('trimester') || r.includes('fetal')) return 'maternal';
  if (r.includes('child') || r.includes('pediatr') || r.includes('infant') || r.includes('baby')) return 'child';
  if (r.includes('follow') || r.includes('review') || r.includes('routine')) return 'followup';
  return 'general';
}

export const COMMON_SYMPTOM_TAGS = [
  'Pallor',
  'Bilateral pedal edema',
  'Tachypnea',
  'Wheeze',
  'Crepitations',
  'Abdominal tenderness',
  'Neck stiffness',
  'Febrile',
];

export const DoctorConsultationWorkspaceScreen: React.FC<DoctorConsultationWorkspaceScreenProps> = ({
  referral: initialReferral,
  patient,
  careEpisodeId,
  onNavigateToTeleconsultation,
  onBack,
  onConsultationCompleted,
}) => {
  const doctorId = useSessionStore((state) => state.userId) || 'doctor_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_hospital_queue';

  const defaultDirectReferral: Referral = useMemo(
    () => ({
      id: `walkin_${patient.id}_${Date.now()}`,
      patientId: patient.id,
      createdBy: doctorId,
      fromFacility: assignedFacility,
      toFacility: assignedFacility,
      fromFacilityId: assignedFacility,
      toFacilityId: assignedFacility,
      urgency: 'routine',
      reason: 'Direct Walk-In Intake',
      status: 'In Consultation',
      statusHistory: [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    [patient.id, doctorId, assignedFacility]
  );

  const [currentReferral, setCurrentReferral] = useState<Referral>(initialReferral || defaultDirectReferral);

  // Exact linked ASHA source encounter state
  const hasAshaEncounter = Boolean((currentReferral as any)?.encounterId);
  const [ashaEncounter, setAshaEncounter] = useState<Encounter | null>(null);
  const [latestAshaVitals, setLatestAshaVitals] = useState<Vitals | null>(null);
  const [ashaSymptoms, setAshaSymptoms] = useState<SymptomRecord[]>([]);
  const [ashaRiskAssessment, setAshaRiskAssessment] = useState<any>(null);
  const [historicalVitals, setHistoricalVitals] = useState<Vitals[]>([]);

  const [activeCareEpisode, setActiveCareEpisode] = useState<CareEpisode | null>(null);
  const [accessBarriers, setAccessBarriers] = useState<AccessBarrier[]>([]);
  const [orderedInvestigations, setOrderedInvestigations] = useState<DiagnosticOrder[]>([]);
  const [existingPendingFollowups, setExistingPendingFollowups] = useState<Followup[]>([]);
  const [patientAshaTasks, setPatientAshaTasks] = useState<AshaTask[]>([]);

  // Stage Navigation: 1 to 6
  // Mandate: Both ASHA referral and Direct Walk-In MUST start at Stage 1.
  // Stage 2 opens ONLY after doctor explicitly taps "START CLINICAL ASSESSMENT" or "BEGIN CLINICAL ASSESSMENT".
  const { t } = useTranslation();
  const [activeStage, setActiveStage] = useState<number>(1);
  const [consultationMode, setConsultationMode] = useState<'in_person' | 'telemedicine'>('in_person');
  const [teleconsultAssistance, setTeleconsultAssistance] = useState<'asha_assisted' | 'patient_independent'>(() =>
    hasAshaEncounter ? 'asha_assisted' : 'patient_independent'
  );
  const [teleconsultStatus, setTeleconsultStatus] = useState<TeleconsultationConnectionState>('NOT_STARTED');
  const [teleconsultChannel, setTeleconsultChannel] = useState<'app_media' | 'phone_call' | null>(null);
  const [clinicalFocus, setClinicalFocus] = useState<ClinicalFocus>(() => deriveInitialFocus(initialReferral?.reason));
  const [showAllVitals, setShowAllVitals] = useState<boolean>(false);

  // Stage 2: Doctor Clinical Assessment Fields
  const [chiefComplaint, setChiefComplaint] = useState(initialReferral?.reason || '');
  const [doctorSystolicBp, setDoctorSystolicBp] = useState('');
  const [doctorDiastolicBp, setDoctorDiastolicBp] = useState('');
  const [doctorHeartRate, setDoctorHeartRate] = useState('');
  const [doctorSpO2, setDoctorSpO2] = useState('');
  const [doctorTemp, setDoctorTemp] = useState('');
  const [doctorTempUnit, setDoctorTempUnit] = useState<'C' | 'F'>('C');
  const [doctorBloodGlucose, setDoctorBloodGlucose] = useState('');
  const [selectedDoctorSymptoms, setSelectedDoctorSymptoms] = useState<string[]>([]);
  const [customSymptomInput, setCustomSymptomInput] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');

  // Memoized custom physical findings (findings not already present in the active clinical focus preset chips)
  const customDoctorFindings = useMemo(() => {
    const currentPrimarySet = new Set(
      (CLINICAL_FOCUS_CONFIGS[clinicalFocus]?.primaryFindings || []).map((f) => f.toLowerCase().trim())
    );
    return selectedDoctorSymptoms.filter((s) => !currentPrimarySet.has(s.toLowerCase().trim()));
  }, [selectedDoctorSymptoms, clinicalFocus]);

  // Stage 3: Clinical Impression Fields
  const [clinicalImpression, setClinicalImpression] = useState('');
  const [impressionCertainty, setImpressionCertainty] = useState<'suspected' | 'provisional' | 'confirmed'>('provisional');
  const [clinicalReasoning, setClinicalReasoning] = useState('');

  // Stage 4: Treatment & Management Plan Fields
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [medications, setMedications] = useState<PrescriptionItem[]>([]);
  const [attachedDocument, setAttachedDocument] = useState<DocumentCaptureResult | null>(null);

  // Stage 5: Follow-up & Closed-Loop Handoff Fields
  const [followUpRequired, setFollowUpRequired] = useState<boolean>(true);
  const [followUpInterval, setFollowUpInterval] = useState<string>('1 week');
  const [patientInstructions, setPatientInstructions] = useState('');
  const [delegatedTasks, setDelegatedTasks] = useState<DelegatedAshaTaskInput[]>([]);
  const [doctorToAshaGuidance, setDoctorToAshaGuidance] = useState('');
  const [resolveExistingFollowup, setResolveExistingFollowup] = useState(true);

  // Draft state & Autosave
  const [draftPromptVisible, setDraftPromptVisible] = useState(false);
  const [existingDraft, setExistingDraft] = useState<ConsultationDraft | null>(null);
  const [lastSavedTimestamp, setLastSavedTimestamp] = useState<string>('Just now');
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);

  // Modals
  const [isRoutingModalVisible, setIsRoutingModalVisible] = useState(false);
  const [isMedModalVisible, setIsMedModalVisible] = useState(false);
  const [isFullAshaModalVisible, setIsFullAshaModalVisible] = useState(false);
  const [isTestsWorkspaceVisible, setIsTestsWorkspaceVisible] = useState(false);

  const [isRejectModalVisible, setIsRejectModalVisible] = useState(false);
  const [rejectReason, setRejectReason] = useState('Capacity unavailable');
  const [customRejectNote, setCustomRejectNote] = useState('');

  const [medName, setMedName] = useState('');
  const [medDose, setMedDose] = useState('500 mg');
  const [medFreq, setMedFreq] = useState('1-0-1');
  const [medDuration, setMedDuration] = useState('5');
  const [medInstructions, setMedInstructions] = useState('Take after food');

  // Submission & Confirmation state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [completionSuccessData, setCompletionSuccessData] = useState<{
    impression: string;
    certainty: string;
    treatment: string;
    followUp: string;
    documentAttached?: boolean;
    medCount: number;
    labCount: number;
    ashaTaskCount: number;
  } | null>(null);

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientSubtitle = `${patient.demographics.age} yrs · ${
    patient.demographics.gender === 'male' ? 'Male' : patient.demographics.gender === 'female' ? 'Female' : 'Other'
  } · ${patient.demographics.village}`;

  // Helper to package doctor vitals
  const getEffectiveDoctorVitals = useCallback((): VitalValues | undefined => {
    const sbp = parseInt(doctorSystolicBp, 10);
    const dbp = parseInt(doctorDiastolicBp, 10);
    const hr = parseInt(doctorHeartRate, 10);
    const spo2 = parseInt(doctorSpO2, 10);
    const temp = parseFloat(doctorTemp);
    const sugar = parseInt(doctorBloodGlucose, 10);

    if (isNaN(sbp) && isNaN(dbp) && isNaN(hr) && isNaN(spo2) && isNaN(temp) && isNaN(sugar)) {
      return undefined;
    }

    let tempF: number | undefined = undefined;
    let tempC: number | undefined = undefined;
    if (!isNaN(temp)) {
      if (doctorTempUnit === 'C') {
        tempC = temp;
        tempF = parseFloat(((temp * 9) / 5 + 32).toFixed(1));
      } else {
        tempF = temp;
        tempC = parseFloat((((temp - 32) * 5) / 9).toFixed(1));
      }
    }

    return {
      systolicBp: !isNaN(sbp) ? sbp : undefined,
      diastolicBp: !isNaN(dbp) ? dbp : undefined,
      heartRate: !isNaN(hr) ? hr : undefined,
      spO2: !isNaN(spo2) ? spo2 : undefined,
      temperatureFahrenheit: tempF,
      temperatureCelsius: tempC,
      temperatureUnit: !isNaN(temp) ? doctorTempUnit : undefined,
      bloodGlucoseMgDl: !isNaN(sugar) ? sugar : undefined,
    };
  }, [doctorSystolicBp, doctorDiastolicBp, doctorHeartRate, doctorSpO2, doctorTemp, doctorTempUnit, doctorBloodGlucose]);

  // Load Patient Clinical Context, Diagnostic Catalog, Existing Follow-ups, and Drafts
  useEffect(() => {
    async function loadInitialContext() {
      try {
        const encounterId = (currentReferral as any)?.encounterId;
        const isAshaReferral = Boolean(encounterId);

        if (isAshaReferral) {
          // Exact referral source encounter only
          try {
            const enc = await encounterRepository.getById(encounterId);
            setAshaEncounter(enc);

            const vList = await encounterRepository.getVitalsByEncounter(encounterId);
            const ashaVital = vList.find((v) => v.provenance === 'asha_entered') || vList[0] || null;
            setLatestAshaVitals(ashaVital);

            const syms = await encounterRepository.getSymptomsByEncounter(encounterId);
            setAshaSymptoms(syms);

            const risk = await riskAssessmentRepository.getByEncounterId(encounterId);
            setAshaRiskAssessment(risk);
          } catch (encErr) {
            logger.warn('DoctorConsultationWorkspaceScreen', 'Failed to load linked ASHA encounter', { error: String(encErr) });
          }
        } else {
          // Direct walk-in or unlinked: zero false ASHA handoff
          setLatestAshaVitals(null);
          setAshaSymptoms([]);
          setAshaEncounter(null);
          setAshaRiskAssessment(null);
        }

        // Truthful historical comparison (past vitals)
        try {
          const allVitals = await encounterRepository.getVitalsByPatient(patient.id);
          const past = isAshaReferral
            ? allVitals.filter((v) => v.encounterId !== encounterId)
            : allVitals;
          setHistoricalVitals(past);
        } catch {}

        // Load active Care Episode and access barriers
        const ep = careEpisodeId
          ? await careEpisodeRepository.getEpisodeById(careEpisodeId)
          : await careEpisodeRepository.getActiveEpisodeForPatient(patient.id);
        if (ep) {
          setActiveCareEpisode(ep);
          setAccessBarriers(ep.accessBarriers || []);
        }

        // Load patient's active orders
        const orders = await diagnosticService.getPatientOrders(patient.id);
        setOrderedInvestigations(orders);

        // Load existing ASHA tasks for this patient
        const existingTasks = await ashaTaskRepository.getTasksForPatient(patient.id);
        setPatientAshaTasks(existingTasks);

        // Load existing pending follow-ups for targeted follow-up satisfaction
        const flws = await followupRepository.getByPatientId(patient.id);
        const pending = flws.filter((f) => f.status === 'pending');
        setExistingPendingFollowups(pending);

        // Check if previous draft exists
        const draft = await consultationDraftRepository.getDraft(currentReferral.id);
        if (
          draft &&
          (draft.chiefConcern ||
            draft.clinicalImpression ||
            draft.treatmentPlan ||
            draft.examinationNotes ||
            draft.assessment ||
            draft.diagnosis)
        ) {
          setExistingDraft(draft);
          setDraftPromptVisible(true);
        }
      } catch (err) {
        logger.error('DoctorConsultationWorkspaceScreen', 'Failed to load initial clinical context', { error: String(err) });
      }
    }
    loadInitialContext();
  }, [patient.id, currentReferral.id, careEpisodeId]);

  const reloadInvestigations = async () => {
    try {
      const orders = await diagnosticService.getPatientOrders(patient.id);
      setOrderedInvestigations(orders);
    } catch (err) {
      logger.error('DoctorConsultationWorkspace', 'Failed to reload investigations', { error: String(err) });
    }
  };

  // Draft Auto-Save mechanism
  const triggerAutoSave = useCallback(
    async (overrides?: Partial<ConsultationDraft>) => {
      try {
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        const draftPayload: ConsultationDraft = {
          referralId: currentReferral.id,
          patientId: patient.id,
          doctorId,
          chiefConcern: overrides?.chiefConcern ?? chiefComplaint,
          examinationNotes: overrides?.examinationNotes ?? clinicalNotes,
          clinicalImpression: overrides?.clinicalImpression ?? clinicalImpression,
          impressionCertainty: overrides?.impressionCertainty ?? impressionCertainty,
          clinicalReasoning: overrides?.clinicalReasoning ?? clinicalReasoning,
          treatmentPlan: overrides?.treatmentPlan ?? treatmentPlan,
          medications: overrides?.medications ?? medications,
          followUpRequired: overrides?.followUpRequired ?? followUpRequired,
          followUpInterval: overrides?.followUpInterval ?? followUpInterval,
          followUpNotes: overrides?.followUpNotes ?? doctorToAshaGuidance,
          patientInstructions: overrides?.patientInstructions ?? patientInstructions,
          ashaFollowUpRequired: overrides?.ashaFollowUpRequired ?? followUpRequired,
          ashaTaskNotes: overrides?.ashaTaskNotes ?? doctorToAshaGuidance,
          activeStep: overrides?.activeStep ?? activeStage,
          lastSavedAt: now.toISOString(),
          attachedDocument: overrides?.attachedDocument !== undefined ? overrides.attachedDocument : attachedDocument,
          doctorVitals: overrides?.doctorVitals ?? getEffectiveDoctorVitals(),
          doctorTempUnit: (overrides as any)?.doctorTempUnit ?? doctorTempUnit,
          doctorSymptoms: overrides?.doctorSymptoms ?? selectedDoctorSymptoms.map((s) => ({ description: s })),
          clinicalFocus: overrides?.clinicalFocus ?? clinicalFocus,
          consultationMode: overrides?.consultationMode ?? consultationMode,
          teleconsultAssistance: overrides?.teleconsultAssistance ?? teleconsultAssistance,
          teleconsultStatus: overrides?.teleconsultStatus ?? teleconsultStatus,
          // Backward-compatibility aliases
          assessment: overrides?.examinationNotes ?? clinicalNotes,
          diagnosis: overrides?.clinicalImpression ?? clinicalImpression,
          customDiagnosisInput: '',
        };

        await consultationDraftRepository.saveDraft(draftPayload);
        setLastSavedTimestamp(timeStr);
      } catch (err) {
        logger.error('DoctorConsultationWorkspaceScreen', 'Draft autosave error', { error: String(err) });
      }
    },
    [
      currentReferral.id,
      patient.id,
      doctorId,
      chiefComplaint,
      clinicalNotes,
      clinicalImpression,
      impressionCertainty,
      clinicalReasoning,
      treatmentPlan,
      medications,
      followUpRequired,
      followUpInterval,
      doctorToAshaGuidance,
      patientInstructions,
      activeStage,
      attachedDocument,
      getEffectiveDoctorVitals,
      doctorTempUnit,
      selectedDoctorSymptoms,
    ]
  );

  // Switch temperature unit with automatic value conversion and draft sync
  const handleToggleDoctorTempUnit = useCallback(
    (newUnit: 'C' | 'F') => {
      if (newUnit === doctorTempUnit) return;
      let convertedTemp = doctorTemp;
      if (doctorTemp) {
        const val = parseFloat(doctorTemp);
        if (!isNaN(val)) {
          if (newUnit === 'F') {
            // °C to °F: (C * 9/5) + 32
            convertedTemp = ((val * 9) / 5 + 32).toFixed(1);
          } else {
            // °F to °C: (F - 32) * 5/9
            convertedTemp = (((val - 32) * 5) / 9).toFixed(1);
          }
          setDoctorTemp(convertedTemp);
        }
      }
      setDoctorTempUnit(newUnit);
      triggerAutoSave({ doctorTempUnit: newUnit } as any);
    },
    [doctorTemp, doctorTempUnit, triggerAutoSave]
  );

  // Restore Draft
  const handleResumeDraft = () => {
    if (existingDraft) {
      if (existingDraft.chiefConcern) setChiefComplaint(existingDraft.chiefConcern);
      if (existingDraft.examinationNotes || existingDraft.assessment) {
        setClinicalNotes(existingDraft.examinationNotes || existingDraft.assessment || '');
      }
      if (existingDraft.clinicalImpression || existingDraft.diagnosis) {
        setClinicalImpression(existingDraft.clinicalImpression || existingDraft.diagnosis || '');
      }
      if (existingDraft.impressionCertainty) setImpressionCertainty(existingDraft.impressionCertainty);
      if (existingDraft.clinicalReasoning) setClinicalReasoning(existingDraft.clinicalReasoning);
      if (existingDraft.treatmentPlan) setTreatmentPlan(existingDraft.treatmentPlan);
      if (existingDraft.medications) setMedications(existingDraft.medications);
      if (existingDraft.attachedDocument) setAttachedDocument(existingDraft.attachedDocument as any);
      if (existingDraft.followUpRequired !== undefined) setFollowUpRequired(existingDraft.followUpRequired);
      if (existingDraft.followUpInterval) setFollowUpInterval(existingDraft.followUpInterval);
      if (existingDraft.patientInstructions) setPatientInstructions(existingDraft.patientInstructions);
      if (existingDraft.ashaTaskNotes || existingDraft.followUpNotes) {
        setDoctorToAshaGuidance(existingDraft.ashaTaskNotes || existingDraft.followUpNotes || '');
      }
      if (existingDraft.doctorTempUnit) {
        setDoctorTempUnit(existingDraft.doctorTempUnit);
      } else if (existingDraft.doctorVitals?.temperatureUnit) {
        setDoctorTempUnit(existingDraft.doctorVitals.temperatureUnit);
      }
      const restoredUnit = existingDraft.doctorTempUnit || existingDraft.doctorVitals?.temperatureUnit || 'C';

      if (existingDraft.doctorVitals) {
        if (existingDraft.doctorVitals.systolicBp) setDoctorSystolicBp(String(existingDraft.doctorVitals.systolicBp));
        if (existingDraft.doctorVitals.diastolicBp) setDoctorDiastolicBp(String(existingDraft.doctorVitals.diastolicBp));
        if (existingDraft.doctorVitals.heartRate) setDoctorHeartRate(String(existingDraft.doctorVitals.heartRate));
        if (existingDraft.doctorVitals.spO2) setDoctorSpO2(String(existingDraft.doctorVitals.spO2));
        if (existingDraft.doctorVitals.temperatureCelsius !== undefined) {
          if (restoredUnit === 'C') {
            setDoctorTemp(String(existingDraft.doctorVitals.temperatureCelsius));
          } else if (existingDraft.doctorVitals.temperatureFahrenheit) {
            setDoctorTemp(String(existingDraft.doctorVitals.temperatureFahrenheit));
          }
        } else if (existingDraft.doctorVitals.temperatureFahrenheit) {
          if (restoredUnit === 'C') {
            const cVal = (((existingDraft.doctorVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1);
            setDoctorTemp(cVal);
          } else {
            setDoctorTemp(String(existingDraft.doctorVitals.temperatureFahrenheit));
          }
        }
        if (existingDraft.doctorVitals.bloodGlucoseMgDl) setDoctorBloodGlucose(String(existingDraft.doctorVitals.bloodGlucoseMgDl));
      }
      if (existingDraft.doctorSymptoms) {
        setSelectedDoctorSymptoms(existingDraft.doctorSymptoms.map((s) => s.description));
      }
      if (existingDraft.clinicalFocus) {
        setClinicalFocus(existingDraft.clinicalFocus as ClinicalFocus);
      }
      if (existingDraft.consultationMode) {
        setConsultationMode(existingDraft.consultationMode);
      }
      if (existingDraft.teleconsultAssistance) {
        setTeleconsultAssistance(existingDraft.teleconsultAssistance);
      }
      if (existingDraft.teleconsultStatus) {
        setTeleconsultStatus(existingDraft.teleconsultStatus);
      }
      if (existingDraft.activeStep) {
        setActiveStage(Math.max(1, Math.min(6, existingDraft.activeStep)));
      }
    }
    setDraftPromptVisible(false);
  };

  const handleDiscardDraft = async () => {
    await consultationDraftRepository.deleteDraft(currentReferral.id);
    setExistingDraft(null);
    setDraftPromptVisible(false);
  };

  // Safe Back Navigation
  useEffect(() => {
    const onBackPress = () => {
      handleSafeBack();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [chiefComplaint, clinicalNotes, clinicalImpression, treatmentPlan, medications]);

  const handleSafeBack = () => {
    if (chiefComplaint || clinicalNotes || clinicalImpression || treatmentPlan || medications.length > 0) {
      setLeaveModalVisible(true);
    } else {
      onBack();
    }
  };

  // Referral Actions
  const availableActions = referralStateMachine.getAvailableReferralActions(currentReferral, {
    id: doctorId,
    role: 'doctor',
    facilityId: assignedFacility,
  });

  const handleActionPress = async (actionType: string) => {
    if (actionType === 'ACCEPT') {
      setIsSubmitting(true);
      try {
        const res = await referralRepository.acceptReferralWithLock(
          currentReferral.id,
          doctorId,
          assignedFacility,
          `Referral claimed by Dr. ${doctorId}`
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
          Alert.alert('Referral Accepted', `${fullName} is now assigned to your consultation schedule.`);
        } else {
          Alert.alert('Unable to Accept', res.error || 'Could not claim referral.');
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsSubmitting(false);
      }
    } else if (actionType === 'REJECT') {
      setIsRejectModalVisible(true);
    } else if (actionType === 'CONFIRM_ARRIVAL') {
      setIsSubmitting(true);
      try {
        const res = await referralRepository.updateStatus(
          currentReferral.id,
          'Patient Reached',
          doctorId,
          'doctor',
          'Patient arrival confirmed at medical facility',
          assignedFacility
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsSubmitting(false);
      }
    } else if (actionType === 'START_CONSULTATION' || actionType === 'CONTINUE_CONSULTATION') {
      setIsSubmitting(true);
      try {
        const res = await referralRepository.updateStatus(
          currentReferral.id,
          'In Consultation',
          doctorId,
          'doctor',
          'Doctor initiated clinical consultation workspace',
          assignedFacility
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmReject = async () => {
    const finalReason = customRejectNote.trim() ? `${rejectReason}: ${customRejectNote.trim()}` : rejectReason;
    setIsSubmitting(true);
    try {
      const res = await referralRepository.rejectReferral(currentReferral.id, doctorId, finalReason, assignedFacility);
      if (res.success) {
        setIsRejectModalVisible(false);
        Alert.alert('Referral Rejected', 'Case has been rejected with documented clinical rationale.', [
          { text: 'Back to Queue', onPress: onConsultationCompleted },
        ]);
      } else {
        Alert.alert('Error', res.error || 'Failed to reject referral.');
      }
    } catch (err) {
      Alert.alert('Error', String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Medication Authoring
  const handleAddCustomMedicine = () => {
    if (!medName.trim()) {
      Alert.alert('Validation', 'Medicine name is required.');
      return;
    }
    const updatedMeds = [
      ...medications,
      {
        medicineName: medName.trim(),
        dosage: medDose.trim(),
        frequency: medFreq.trim(),
        durationDays: parseInt(medDuration, 10) || 5,
        instructions: medInstructions.trim(),
      },
    ];
    setMedications(updatedMeds);
    triggerAutoSave({ medications: updatedMeds });
    setMedName('');
    setIsMedModalVisible(false);
  };

  const handleAddPresetMedicine = (preset: PrescriptionItem) => {
    if (medications.some((m) => m.medicineName.toLowerCase() === preset.medicineName.toLowerCase())) {
      Alert.alert('Notice', `${preset.medicineName} is already added.`);
      return;
    }
    const updatedMeds = [...medications, preset];
    setMedications(updatedMeds);
    triggerAutoSave({ medications: updatedMeds });
  };

  const handleRemoveMedicine = (idx: number) => {
    const updatedMeds = medications.filter((_, i) => i !== idx);
    setMedications(updatedMeds);
    triggerAutoSave({ medications: updatedMeds });
  };

  // Delegated ASHA Task Toggle
  const handleToggleAshaTask = (preset: (typeof COMMON_ASHA_TASKS)[0]) => {
    setDelegatedTasks((prev) => {
      const exists = prev.some((t) => t.taskType === preset.type);
      if (exists) {
        return prev.filter((t) => t.taskType !== preset.type);
      } else {
        return [
          ...prev,
          {
            taskType: preset.type,
            title: preset.title,
            instructions: preset.instructions,
            dueDays: preset.defaultDays,
            priority: (currentReferral.urgency === 'emergency' ? 'HIGH' : currentReferral.urgency === 'urgent' ? 'URGENT' : 'ROUTINE') as any,
          },
        ];
      }
    });
  };

  // Doctor Symptom Toggle
  const handleToggleDoctorSymptom = (tag: string) => {
    const trimmedTag = tag.trim();
    if (!trimmedTag) return;

    setSelectedDoctorSymptoms((prev) => {
      const exists = prev.some((s) => s.toLowerCase().trim() === trimmedTag.toLowerCase());
      const updated = exists
        ? prev.filter((s) => s.toLowerCase().trim() !== trimmedTag.toLowerCase())
        : [...prev, trimmedTag];
      triggerAutoSave({ doctorSymptoms: updated.map((s) => ({ description: s })) });
      return updated;
    });
  };

  const handleAddCustomDoctorSymptom = (textToAdd?: string) => {
    const raw = (typeof textToAdd === 'string' ? textToAdd : customSymptomInput).trim();
    if (!raw) return;

    // Check if it matches any primaryFinding for the current clinicalFocus (case-insensitive)
    const primaryFindings = CLINICAL_FOCUS_CONFIGS[clinicalFocus]?.primaryFindings || [];
    const matchedPrimary = primaryFindings.find(
      (f) => f.toLowerCase().trim() === raw.toLowerCase()
    );
    const findingToCommit = matchedPrimary || raw;

    setSelectedDoctorSymptoms((prev) => {
      const alreadyExists = prev.some(
        (s) => s.toLowerCase().trim() === findingToCommit.toLowerCase()
      );
      if (alreadyExists) {
        return prev;
      }
      const updated = [...prev, findingToCommit];
      triggerAutoSave({ doctorSymptoms: updated.map((s) => ({ description: s })) });
      return updated;
    });

    setCustomSymptomInput('');
  };

  // Deterministic Protocol Decision Support Advisory
  const protocolAdvisories = useMemo(() => {
    const advisories: Array<{ title: string; text: string; severity: 'warning' | 'info' | 'critical' }> = [];
    const sbp = parseInt(doctorSystolicBp, 10) || latestAshaVitals?.systolicBp;
    const dbp = parseInt(doctorDiastolicBp, 10) || latestAshaVitals?.diastolicBp;
    const spo2 = parseInt(doctorSpO2, 10) || latestAshaVitals?.spO2;
    const glucose = parseInt(doctorBloodGlucose, 10) || latestAshaVitals?.bloodGlucoseMgDl;

    if (sbp && sbp >= 160) {
      advisories.push({
        title: 'Hypertension Protocol Advisory (NHM Reference)',
        text: 'Screening observation SBP >= 160 mmHg: Consider rechecking seated BP after 5 minutes of rest and assessing target organ symptoms before finalizing pharmacological management.',
        severity: 'critical',
      });
    } else if ((sbp && sbp >= 140) || (dbp && dbp >= 90)) {
      advisories.push({
        title: 'Elevated BP Advisory (NHM Reference)',
        text: 'Screening observation BP >= 140/90 mmHg: Protocol suggests evaluating dietary sodium, lifestyle factors, and assessing indication for first-line antihypertensive therapy.',
        severity: 'warning',
      });
    }

    if (spo2 && spo2 < 94) {
      advisories.push({
        title: 'Oxygenation Alert (Clinical Advisory)',
        text: 'Screening SpO2 < 94%: Protocol recommends auscultating lung fields, checking for respiratory distress, and evaluating need for supplemental oxygen.',
        severity: 'critical',
      });
    }

    if (glucose && glucose >= 200) {
      advisories.push({
        title: 'Glycaemic Advisory (NHM Reference)',
        text: 'Screening Blood Glucose >= 200 mg/dL: Protocol recommends verifying fasting vs random state and screening for osmotic symptoms before initiating glycemic therapy.',
        severity: 'warning',
      });
    }

    if (selectedDoctorSymptoms.includes('Pallor')) {
      advisories.push({
        title: 'Anemia Advisory (NHM Reference)',
        text: 'Clinical Pallor noted: Protocol suggests ordering baseline Complete Blood Count (CBC) and assessing nutritional history.',
        severity: 'info',
      });
    }

    return advisories;
  }, [doctorSystolicBp, doctorDiastolicBp, doctorSpO2, doctorBloodGlucose, latestAshaVitals, selectedDoctorSymptoms]);

  // COMPLETE CONSULTATION ACTION (Atomic Transaction with Idempotency Guard)
  const handleCompleteConsultation = async () => {
    if (isSubmitting) return; // Prevent double-submit

    setValidationErrors([]);
    const errors: string[] = [];

    const finalImpression = clinicalImpression.trim();
    const finalTreatment = treatmentPlan.trim() || (medications.length > 0 ? 'Structured prescription authored' : '');

    if (!finalImpression) {
      errors.push('Clinical Impression is required. Enter doctor diagnostic impression.');
    }
    if (!finalTreatment && medications.length === 0) {
      errors.push('Treatment plan or at least one prescribed medication is required.');
    }

    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    setIsSubmitting(true);
    try {
      logger.info('DoctorConsultationWorkspaceScreen', 'Executing atomic consultation completion', {
        referralId: initialReferral ? currentReferral.id : undefined,
        patientId: patient.id,
        impression: finalImpression,
        certainty: impressionCertainty,
      });

      const doctorVitals = getEffectiveDoctorVitals();
      const doctorSymptoms = selectedDoctorSymptoms.map((s) => ({ description: s }));

      // Target follow-up to resolve if requested
      const targetFollowup = resolveExistingFollowup && existingPendingFollowups.length > 0 ? existingPendingFollowups[0].id : undefined;

      const result = await consultationService.completeConsultation({
        patientId: patient.id,
        referralId: initialReferral ? currentReferral.id : undefined,
        careEpisodeId: activeCareEpisode?.id || careEpisodeId,
        doctorId,
        facilityId: assignedFacility,
        mode: consultationMode,
        chiefComplaint: chiefComplaint.trim() || undefined,
        clinicalNotes: clinicalNotes.trim() || undefined,
        clinicalImpression: finalImpression,
        impressionCertainty,
        treatmentPlan: finalTreatment,
        doctorVitals,
        doctorSymptoms: doctorSymptoms.length > 0 ? doctorSymptoms : undefined,
        // Backward-compatibility aliases
        finalDiagnosis: finalImpression,
        finalTreatmentPlan: finalTreatment,
        medications,
        prescriptionDocument: attachedDocument
          ? {
              localPath: attachedDocument.localPath,
              mimeType: attachedDocument.mimeType,
              fileSize: attachedDocument.fileSize,
              checksum: attachedDocument.checksum,
            }
          : undefined,
        followUpRequired,
        followUpInterval,
        followUpNotes: doctorToAshaGuidance.trim() || patientInstructions.trim() || undefined,
        resolvedFollowupId: targetFollowup,
        ashaTasks: delegatedTasks,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to complete consultation atomically.');
      }

      // Show calm confirmation screen
      setCompletionSuccessData({
        impression: finalImpression,
        certainty: impressionCertainty.toUpperCase(),
        treatment: finalTreatment,
        followUp: followUpRequired ? followUpInterval : 'No village follow-up scheduled',
        documentAttached: Boolean(attachedDocument),
        medCount: medications.length,
        labCount: orderedInvestigations.length,
        ashaTaskCount: delegatedTasks.length,
      });
    } catch (err) {
      logger.error('DoctorConsultationWorkspaceScreen', 'Failed to complete consultation', { error: String(err) });
      Alert.alert('Submission Error', 'Failed to save consultation. Your local draft has been safely retained.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const effectiveUrgency = (
    currentReferral.urgency && currentReferral.urgency !== 'routine'
      ? currentReferral.urgency
      : latestAshaVitals && ((latestAshaVitals.systolicBp && latestAshaVitals.systolicBp >= 180) || (latestAshaVitals.spO2 && latestAshaVitals.spO2 < 90))
      ? 'emergency'
      : currentReferral.urgency || 'routine'
  ).toLowerCase();

  // -------------------------------------------------------------
  // CALM CONFIRMATION VIEW (SUCCESS STATE)
  // -------------------------------------------------------------
  if (completionSuccessData) {
    return (
      <AppShell>
        <AppHeader title="Consultation Completed" subtitle={fullName} variant="page" onBack={onConsultationCompleted} />
        <ScreenContainer>
          <View style={[styles.contentContainer, styles.successContainer]}>
            <View style={styles.successCard}>
              <View style={styles.successIconBox}>
                <AppIcon name="check" size="md" color={colors.success} />
              </View>

              <Text style={styles.successHeading}>Consultation Signed & Closed</Text>
              <Text style={styles.successPatientName}>{fullName}</Text>
              <Text style={styles.successPatientMeta}>{patientSubtitle}</Text>

              <View style={styles.successSummaryBox}>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Impression:</Text>
                  <Text style={styles.successRowVal}>
                    {completionSuccessData.impression} ({completionSuccessData.certainty})
                  </Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Treatment:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.treatment}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Prescriptions:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.medCount} medication(s) authored</Text>
                </View>
                {completionSuccessData.labCount > 0 && (
                  <View style={styles.successRow}>
                    <Text style={styles.successRowLabel}>Investigations:</Text>
                    <Text style={styles.successRowVal}>{completionSuccessData.labCount} test(s) active in lab</Text>
                  </View>
                )}
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Follow-up:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.followUp}</Text>
                </View>
                {completionSuccessData.ashaTaskCount > 0 && (
                  <View style={styles.ashaNoticeBox}>
                    <Text style={styles.ashaNoticeTitle}>CLOSED-LOOP ASHA HANDOFF ACTIVE</Text>
                    <Text style={styles.ashaNoticeText}>
                      {completionSuccessData.ashaTaskCount} protocol task(s) dispatched to village ASHA worker for home visits.
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.syncNoticeRow}>
                <Text style={styles.syncNoticeText}>Committed to local clinical storage · Queued for background synchronization</Text>
              </View>

              <AppButton
                title="Back to Consultation Queue"
                size="lg"
                onPress={onConsultationCompleted}
                style={{ width: '100%', marginTop: spacing.md }}
              />
            </View>
          </View>
        </ScreenContainer>
      </AppShell>
    );
  }

  // -------------------------------------------------------------
  // MAIN WORKSPACE INTERFACE
  // -------------------------------------------------------------
  const STAGE_TITLES = [
    hasAshaEncounter ? 'ASHA Case Brief' : 'Direct Patient Intake',
    'Clinical Assessment',
    'Clinical Impression',
    'Treatment & Management',
    'Follow-up & Handoff',
    'Final Review & Sign',
  ];

  return (
    <AppShell>
      <AppHeader
        title={fullName}
        subtitle={`${STAGE_TITLES[activeStage - 1]} · ${patientSubtitle}`}
        onBack={handleSafeBack}
        backAccessibilityLabel="Return to consultation queue"
      />

      <ScreenContainer>
        <View style={styles.contentContainer}>
          {/* Top Context & Compact Stepper Ribbon */}
          <View style={styles.topContextRibbon}>
            <View style={styles.topContextRow}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' }}>
                  <Text style={styles.topPatientName}>{fullName}</Text>
                  <StatusBadge
                    label={effectiveUrgency.toUpperCase()}
                    variant={effectiveUrgency === 'emergency' ? 'error' : effectiveUrgency === 'urgent' ? 'warning' : 'info'}
                    size="sm"
                  />
                  {!hasAshaEncounter && (
                    <View style={styles.walkinBadge}>
                      <Text style={styles.walkinBadgeText}>Direct Walk-In</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.topPatientMeta}>{patientSubtitle}</Text>
              </View>
              <Text style={styles.topAutosaveText}>Draft saved · {lastSavedTimestamp}</Text>
            </View>

            {/* Compact Progress Indicator (Replaces cramped 6-item horizontal stepper) */}
            <View style={styles.compactProgressContainer}>
              <View style={styles.compactProgressHeader}>
                <Text style={styles.compactProgressStepText}>STEP {activeStage} OF 6</Text>
                <Text style={styles.compactProgressTitleText}>{STAGE_TITLES[activeStage - 1]}</Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View style={[styles.progressBarFill, { width: `${(activeStage / 6) * 100}%` }]} />
              </View>
            </View>
          </View>

          {/* Validation Alert Box */}
          {validationErrors.length > 0 && (
            <View style={styles.validationErrorBox}>
              <AppIcon name="warning" size="xs" color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={styles.validationErrorHeading}>Please complete required clinical fields:</Text>
                {validationErrors.map((err, i) => (
                  <Text key={i} style={styles.validationErrorText}>
                    • {err}
                  </Text>
                ))}
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 1: CASE BRIEF / ASHA HANDOFF (OR DIRECT INTAKE)     */}
          {/* ========================================================= */}
          {activeStage === 1 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="medical" size="sm" color={colors.primaryDark} />
                  <Text style={styles.stageTitle}>
                    {hasAshaEncounter ? 'Stage 1: ASHA Frontline Case Brief & Handoff' : 'Stage 1: Direct Patient Intake'}
                  </Text>
                </View>
                <StatusBadge
                  label={currentReferral.urgency?.toUpperCase() || 'ROUTINE'}
                  variant={currentReferral.urgency === 'emergency' ? 'error' : currentReferral.urgency === 'urgent' ? 'warning' : 'info'}
                  size="sm"
                />
              </View>

              {hasAshaEncounter ? (
                <>
                  {/* Case Brief Metadata Header */}
                  <View style={styles.briefMetaHeader}>
                    <Text style={styles.briefMetaText}>
                      Referred by ASHA {ashaEncounter?.performedBy || currentReferral.createdBy || 'Worker'} ·{' '}
                      {new Date(currentReferral.createdAt).toLocaleDateString()} at{' '}
                      {new Date(currentReferral.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {currentReferral.fromFacility || 'Village Health Post'}
                    </Text>
                  </View>

                  {/* 1. Why the patient is here */}
                  <View style={styles.briefSection}>
                    <Text style={styles.briefSectionLabel}>1. WHY THE PATIENT IS HERE (REFERRAL REASON & VISIT FOCUS)</Text>
                    <Text style={styles.briefReasonText}>
                      {currentReferral.reason || 'No referral reason recorded.'}
                    </Text>
                  </View>

                  {/* 2. Key ASHA observations */}
                  <View style={styles.briefSection}>
                    <Text style={styles.briefSectionLabel}>2. KEY ASHA OBSERVATIONS</Text>
                    <Text style={styles.briefBodyText}>
                      {ashaEncounter?.clinicalNotes || 'No additional frontline clinical observations recorded by ASHA for this visit.'}
                    </Text>
                  </View>

                  {/* 3. Key ASHA-recorded vitals */}
                  <View style={styles.briefSection}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={styles.briefSectionLabel}>3. ASHA-RECORDED VITALS</Text>
                      <View style={styles.provenanceChipAsha}>
                        <Text style={styles.provenanceChipAshaText}>Recorded by ASHA</Text>
                      </View>
                    </View>

                    {latestAshaVitals ? (
                      <View style={styles.vitalsGrid}>
                        <View style={styles.vitalTile}>
                          <Text style={styles.vitalLabel}>BP</Text>
                          <Text
                            style={[
                              styles.vitalValue,
                              latestAshaVitals.systolicBp && latestAshaVitals.systolicBp >= 140 ? { color: colors.danger } : {},
                            ]}
                          >
                            {latestAshaVitals.systolicBp || '--'}/{latestAshaVitals.diastolicBp || '--'}
                          </Text>
                          <Text style={styles.vitalUnit}>mmHg</Text>
                        </View>
                        <View style={styles.vitalTile}>
                          <Text style={styles.vitalLabel}>Pulse</Text>
                          <Text style={styles.vitalValue}>{latestAshaVitals.heartRate || '--'}</Text>
                          <Text style={styles.vitalUnit}>bpm</Text>
                        </View>
                        <View style={styles.vitalTile}>
                          <Text style={styles.vitalLabel}>SpO₂</Text>
                          <Text
                            style={[
                              styles.vitalValue,
                              latestAshaVitals.spO2 && latestAshaVitals.spO2 < 94 ? { color: colors.danger } : {},
                            ]}
                          >
                            {latestAshaVitals.spO2 ? `${latestAshaVitals.spO2}%` : '--'}
                          </Text>
                          <Text style={styles.vitalUnit}>Saturation</Text>
                        </View>
                        <View style={styles.vitalTile}>
                          <Text style={styles.vitalLabel}>Temp</Text>
                          <Text style={styles.vitalValue}>
                            {latestAshaVitals.temperatureCelsius
                              ? `${latestAshaVitals.temperatureCelsius}°C`
                              : latestAshaVitals.temperatureFahrenheit
                                ? `${(((latestAshaVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1)}°C`
                                : '--'}
                          </Text>
                          <Text style={styles.vitalUnit}>
                            {latestAshaVitals.temperatureFahrenheit ? `${latestAshaVitals.temperatureFahrenheit}°F` : 'Celsius'}
                          </Text>
                        </View>
                        <View style={styles.vitalTile}>
                          <Text style={styles.vitalLabel}>Sugar</Text>
                          <Text style={styles.vitalValue}>{latestAshaVitals.bloodGlucoseMgDl || '--'}</Text>
                          <Text style={styles.vitalUnit}>mg/dL</Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.emptyTruthNotice}>
                        <Text style={styles.emptyTruthNoticeText}>
                          No ASHA vitals recorded for this visit.
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* 4. Key Symptoms */}
                  <View style={styles.briefSection}>
                    <Text style={styles.briefSectionLabel}>4. KEY REPORTED SYMPTOMS</Text>
                    {ashaSymptoms.length > 0 ? (
                      <View style={styles.tagWrapRow}>
                        {ashaSymptoms.map((sym, idx) => (
                          <View key={idx} style={styles.ashaTagBadge}>
                            <Text style={styles.ashaTagBadgeText}>
                              • {sym.description} {sym.severity ? `(${sym.severity})` : ''} {sym.durationDays ? `· ${sym.durationDays}d` : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={styles.emptyTruthInlineText}>No symptoms recorded.</Text>
                    )}
                  </View>

                  {/* 5. Protocol Advisory */}
                  {ashaRiskAssessment && (
                    <View style={styles.briefSection}>
                      <Text style={styles.briefSectionLabel}>5. PROTOCOL ADVISORY (DECISION SUPPORT)</Text>
                      <View style={styles.advisoryContainer}>
                        <View style={styles.advisoryHeader}>
                          <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.advisoryHeaderTitle}>PROTOCOL ADVISORY · {ashaRiskAssessment.tier?.toUpperCase() || 'ROUTINE'}</Text>
                            <Text style={styles.advisoryHeaderSub}>
                              Based on recorded screening observations · Advisory — clinical assessment required
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.advisoryItemText}>
                          {ashaRiskAssessment.explanation || 'Advisory protocol evaluation documented at community screening.'}
                        </Text>
                        {ashaRiskAssessment.recommendedAction && (
                          <Text style={[styles.advisoryItemText, { fontWeight: '700', marginTop: 2 }]}>
                            Recommended Action: {ashaRiskAssessment.recommendedAction}
                          </Text>
                        )}
                      </View>
                    </View>
                  )}

                  {/* 6. Access Considerations */}
                  <View style={styles.briefSection}>
                    <Text style={styles.briefSectionLabel}>6. ACCESS CONSIDERATIONS</Text>
                    {accessBarriers.length > 0 ? (
                      <View style={styles.tagWrapRow}>
                        {accessBarriers.map((b, idx) => (
                          <View key={idx} style={styles.barrierBadge}>
                            <Text style={styles.barrierBadgeText}>
                              ⚠ {b.type.replace(/_/g, ' ')} {b.distanceKm ? `(${b.distanceKm} km)` : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={styles.emptyTruthInlineText}>No access barriers recorded.</Text>
                    )}
                  </View>
                </>
              ) : (
                <>
                  {/* Direct Walk-In Flow or Unlinked Referral */}
                  <Text style={styles.stageSubtitle}>
                    {currentReferral.id.startsWith('walkin_')
                      ? 'Patient presented directly without an ASHA referral. Review demographic summary and initiate clinical exam.'
                      : 'ASHA assessment details are not linked to this referral.'}
                  </Text>

                  <View style={styles.briefSection}>
                    <Text style={styles.briefSectionLabel}>DIRECT PRESENTATION DETAILS</Text>
                    <AppTextInput
                      label="Reason for Visit / Presenting Indication"
                      placeholder="e.g. Routine checkup, follow-up, or self-reported acute concern"
                      value={chiefComplaint}
                      onChangeText={(t) => {
                        setChiefComplaint(t);
                        triggerAutoSave({ chiefConcern: t });
                      }}
                    />
                  </View>

                  {/* Historical Records (Truthful comparison) */}
                  {historicalVitals.length > 0 && (
                    <View style={styles.briefSection}>
                      <Text style={styles.briefSectionLabel}>RELEVANT HISTORY (PAST ENCOUNTERS)</Text>
                      <View style={styles.historicalCard}>
                        <Text style={styles.historicalCardTitle}>
                          Previous recorded vitals ({new Date(historicalVitals[0].recordedAt).toLocaleDateString()}):
                        </Text>
                        <Text style={styles.historicalCardText}>
                          BP {historicalVitals[0].systolicBp || '--'}/{historicalVitals[0].diastolicBp || '--'} mmHg ·{' '}
                          Pulse {historicalVitals[0].heartRate || '--'} bpm · SpO₂ {historicalVitals[0].spO2 || '--'}%
                        </Text>
                        <Text style={styles.historicalProvenanceText}>
                          Source: Recorded in previous clinical encounter
                        </Text>
                      </View>
                    </View>
                  )}
                </>
              )}

              {/* Consultation Mode Selector (Section 14 & 57) */}
              <View style={styles.consultationModeCard}>
                <Text style={styles.briefSectionLabel}>CONSULTATION MODE</Text>
                <Text style={styles.modeQuestionText}>
                  {t('doctor.consultationMethodQuestion', { defaultValue: 'How is this consultation happening?' })}
                </Text>
                <View style={styles.modeOptionsContainer}>
                  <TouchableOpacity
                    style={[
                      styles.modeCardOption,
                      consultationMode === 'in_person' && styles.modeCardOptionActive,
                    ]}
                    onPress={() => {
                      setConsultationMode('in_person');
                      triggerAutoSave({ consultationMode: 'in_person' });
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: consultationMode === 'in_person' }}
                    accessibilityLabel="In-person Consultation"
                  >
                    <View style={[styles.radioCircle, consultationMode === 'in_person' && styles.radioCircleActive]}>
                      {consultationMode === 'in_person' && <View style={styles.radioInner} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeCardTitle, consultationMode === 'in_person' && styles.modeCardTitleActive]}>
                        In-person Consultation
                      </Text>
                      <Text style={styles.modeCardSub}>Patient is here at facility</Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modeCardOption,
                      consultationMode === 'telemedicine' && styles.modeCardOptionActive,
                    ]}
                    onPress={() => {
                      setConsultationMode('telemedicine');
                      triggerAutoSave({ consultationMode: 'telemedicine' });
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: consultationMode === 'telemedicine' }}
                    accessibilityLabel="Teleconsultation"
                  >
                    <View style={[styles.radioCircle, consultationMode === 'telemedicine' && styles.radioCircleActive]}>
                      {consultationMode === 'telemedicine' && <View style={styles.radioInner} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeCardTitle, consultationMode === 'telemedicine' && styles.modeCardTitleActive]}>
                        Teleconsultation
                      </Text>
                      <Text style={styles.modeCardSub}>Consult remotely by video or voice</Text>
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Step 2: Progressive Disclosure — Who is assisting the patient? */}
                {consultationMode === 'telemedicine' && (
                  <View style={styles.stepTwoAssistanceSection}>
                    <Text style={styles.briefSectionLabel}>WHO IS ASSISTING THE PATIENT?</Text>
                    <View style={styles.modeOptionsContainer}>
                      <TouchableOpacity
                        style={[
                          styles.modeCardOption,
                          teleconsultAssistance === 'asha_assisted' && styles.modeCardOptionActive,
                        ]}
                        onPress={() => {
                          setTeleconsultAssistance('asha_assisted');
                          triggerAutoSave({ teleconsultAssistance: 'asha_assisted' });
                        }}
                        activeOpacity={0.8}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: teleconsultAssistance === 'asha_assisted' }}
                        accessibilityLabel="ASHA-Assisted Teleconsultation"
                      >
                        <View style={[styles.radioCircle, teleconsultAssistance === 'asha_assisted' && styles.radioCircleActive]}>
                          {teleconsultAssistance === 'asha_assisted' && <View style={styles.radioInner} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.modeCardTitle, teleconsultAssistance === 'asha_assisted' && styles.modeCardTitleActive]}>
                            {hasAshaEncounter ? 'ASHA-Assisted Teleconsultation' : 'Patient Teleconsultation'}
                          </Text>
                          <Text style={styles.modeCardSub}>Community health worker is helping the patient</Text>
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.modeCardOption,
                          teleconsultAssistance === 'patient_independent' && styles.modeCardOptionActive,
                        ]}
                        onPress={() => {
                          setTeleconsultAssistance('patient_independent');
                          triggerAutoSave({ teleconsultAssistance: 'patient_independent' });
                        }}
                        activeOpacity={0.8}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: teleconsultAssistance === 'patient_independent' }}
                        accessibilityLabel="Patient-Independent Teleconsultation"
                      >
                        <View style={[styles.radioCircle, teleconsultAssistance === 'patient_independent' && styles.radioCircleActive]}>
                          {teleconsultAssistance === 'patient_independent' && <View style={styles.radioInner} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.modeCardTitle, teleconsultAssistance === 'patient_independent' && styles.modeCardTitleActive]}>
                            Patient-Independent Teleconsultation
                          </Text>
                          <Text style={styles.modeCardSub}>Patient is consulting directly</Text>
                        </View>
                      </TouchableOpacity>
                    </View>

                    {/* ASHA-Assisted Context vs Patient-Independent Context */}
                    {teleconsultAssistance === 'asha_assisted' ? (
                      <View style={styles.teleconsultContextBox}>
                        {hasAshaEncounter ? (
                          <>
                            <View style={styles.teleconsultHandoffHeader}>
                              <Text style={styles.teleconsultHandoffTitle}>ASHA-ASSISTED TELECONSULTATION</Text>
                              <Text style={styles.teleconsultHandoffMeta}>
                                ASHA: {ashaEncounter?.performedBy || currentReferral.createdBy || 'Community Health Worker'} · Recorded: {new Date(currentReferral.createdAt).toLocaleDateString()}
                              </Text>
                            </View>
                            <View style={styles.teleconsultKeyInfoBox}>
                              <Text style={styles.teleconsultKeyInfoHeading}>Key Information</Text>
                              <Text style={styles.teleconsultKeyInfoText}>
                                BP: {latestAshaVitals ? `${latestAshaVitals.systolicBp || '--'}/${latestAshaVitals.diastolicBp || '--'} mmHg` : 'Not recorded'} · Pulse: {latestAshaVitals?.heartRate ? `${latestAshaVitals.heartRate} bpm` : 'Not recorded'} · SpO₂: {latestAshaVitals?.spO2 ? `${latestAshaVitals.spO2}%` : 'Not recorded'}
                              </Text>
                              {ashaSymptoms.length > 0 && (
                                <Text style={styles.teleconsultKeyInfoSub}>
                                  Symptoms: {ashaSymptoms.map((s) => s.description).join(', ')}
                                </Text>
                              )}
                              {Boolean((currentReferral as any).notes || currentReferral.reason) && (
                                <Text style={styles.teleconsultKeyInfoSub}>
                                  Observation: {(currentReferral as any).notes || currentReferral.reason}
                                </Text>
                              )}
                              <Text style={styles.provenanceChipDoctorText}>Recorded by ASHA</Text>
                            </View>
                            <AppButton
                              title="REVIEW ASHA DETAILS"
                              size="md"
                              variant="outline"
                              onPress={() => setIsFullAshaModalVisible(true)}
                              style={{ width: '100%', marginTop: spacing.xs }}
                            />
                          </>
                        ) : (
                          <View style={styles.emptyTruthNotice}>
                            <Text style={styles.emptyTruthNoticeText}>ASHA assessment details are not linked to this referral.</Text>
                          </View>
                        )}
                      </View>
                    ) : (
                      <View style={styles.teleconsultContextBox}>
                        <Text style={styles.teleconsultHandoffTitle}>PATIENT-INDEPENDENT TELECONSULTATION</Text>
                        <Text style={styles.teleconsultDirectText}>
                          Patient is consulting directly with the Doctor. No ASHA assessment is linked to this consultation.
                        </Text>
                      </View>
                    )}

                    {/* Active Connection Banner */}
                    {teleconsultStatus === 'ACTIVE' && (
                      <View style={styles.teleconsultActiveBanner}>
                        <AppIcon name="call" size="xs" color={colors.success} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.teleconsultActiveTitle}>CONSULTATION ACTIVE</Text>
                          <Text style={styles.teleconsultActiveSub}>
                            {teleconsultChannel === 'phone_call'
                              ? 'Connected with patient via voice call'
                              : 'Consultation active · Patient connected'}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                )}
              </View>

              {/* Action Buttons: Primary Dominant CTA + Secondary actions */}
              <View style={styles.stageOneActionsCol}>
                {consultationMode === 'in_person' ? (
                  <>
                    <AppButton
                      title="START CLINICAL ASSESSMENT →"
                      size="lg"
                      variant="primary"
                      onPress={() => setActiveStage(2)}
                      style={{ width: '100%' }}
                    />

                    {hasAshaEncounter && (
                      <AppButton
                        title="VIEW FULL ASHA ASSESSMENT"
                        size="md"
                        variant="outline"
                        onPress={() => setIsFullAshaModalVisible(true)}
                        style={{ width: '100%', marginTop: spacing.xs }}
                      />
                    )}
                  </>
                ) : (
                  <>
                    {teleconsultStatus !== 'ACTIVE' ? (
                      <>
                        <AppButton
                          title="START VIDEO / VOICE CONSULTATION"
                          size="lg"
                          variant="primary"
                          onPress={() => {
                            setTeleconsultStatus('ACTIVE');
                            setTeleconsultChannel('app_media');
                            triggerAutoSave({ teleconsultStatus: 'ACTIVE' });
                            if (onNavigateToTeleconsultation) {
                              onNavigateToTeleconsultation(patient, currentReferral);
                            }
                          }}
                          style={{ width: '100%' }}
                        />

                        <TouchableOpacity
                          style={styles.phoneConnectOptionBtn}
                          onPress={() => {
                            Alert.alert(
                              'Confirm Phone Consultation',
                              `Please confirm you are currently in an active voice call with patient ${fullName}.`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Confirm Call Active',
                                  onPress: () => {
                                    setTeleconsultStatus('ACTIVE');
                                    setTeleconsultChannel('phone_call');
                                    triggerAutoSave({ teleconsultStatus: 'ACTIVE' });
                                  },
                                },
                              ]
                            );
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Already connected via phone"
                        >
                          <AppIcon name="call" size="xs" color={colors.primaryDark} />
                          <Text style={styles.phoneConnectOptionText}>Already connected via phone call</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <AppButton
                          title="BEGIN CLINICAL ASSESSMENT →"
                          size="lg"
                          variant="primary"
                          onPress={() => setActiveStage(2)}
                          style={{ width: '100%' }}
                        />

                        {onNavigateToTeleconsultation && (
                          <TouchableOpacity
                            style={styles.relaunchCallBtn}
                            onPress={() => onNavigateToTeleconsultation(patient, currentReferral)}
                            accessibilityRole="button"
                            accessibilityLabel="Re-launch video or voice window"
                          >
                            <Text style={styles.relaunchCallText}>Re-launch video / voice window</Text>
                          </TouchableOpacity>
                        )}
                      </>
                    )}
                  </>
                )}

                {availableActions.filter((a) => a.type === 'REJECT').map((action) => (
                  <TouchableOpacity
                    key={action.type}
                    onPress={() => handleActionPress(action.type)}
                    style={styles.rejectLinkBtn}
                  >
                    <Text style={styles.rejectLinkText}>Decline / Redirect Referral</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 2: DOCTOR CLINICAL ASSESSMENT (FOCUS-BASED)         */}
          {/* ========================================================= */}
          {activeStage === 2 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="medical" size="sm" color={colors.primaryDark} />
                  <Text style={styles.stageTitle}>Stage 2: Doctor Clinical Assessment</Text>
                </View>
                <View style={styles.provenanceChipDoctor}>
                  <Text style={styles.provenanceChipDoctorText}>Doctor-recorded</Text>
                </View>
              </View>
              <Text style={styles.stageSubtitle}>
                Conduct independent focused examination. Doctor-recorded measurements have clinical provenance and do not overwrite frontline records.
              </Text>

              {/* 1. Clinical Focus Selector (Section 5, 6, 7 & 8) */}
              <View style={styles.focusSection}>
                <View style={styles.focusHeaderRow}>
                  <Text style={styles.briefSectionLabel}>WHAT ARE YOU ASSESSING TODAY? (CLINICAL FOCUS)</Text>
                </View>
                <Text style={styles.focusExplainerText}>
                  Focus configures relevant measurements and observations. It does not replace your diagnostic impression.
                </Text>
                <View style={styles.focusGrid}>
                  {(Object.keys(CLINICAL_FOCUS_CONFIGS) as ClinicalFocus[]).map((focusKey) => {
                    const cfg = CLINICAL_FOCUS_CONFIGS[focusKey];
                    const isSelected = clinicalFocus === focusKey;
                    return (
                      <TouchableOpacity
                        key={focusKey}
                        style={[styles.focusGridCard, isSelected && styles.focusGridCardActive]}
                        onPress={() => {
                          setClinicalFocus(focusKey);
                          triggerAutoSave({ clinicalFocus: focusKey });
                        }}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isSelected }}
                        accessibilityLabel={cfg.label}
                      >
                        <View style={[styles.focusRadioCircle, isSelected && styles.focusRadioCircleActive]}>
                          {isSelected && <View style={styles.focusRadioDot} />}
                        </View>
                        <Text style={[styles.focusGridCardText, isSelected && styles.focusGridCardTextActive]}>
                          {cfg.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 2. Chief Concern & Duration */}
              <AppTextInput
                label="Chief Concern & Duration *"
                placeholder="e.g. Exertional breathlessness and pounding headache for 4 days"
                value={chiefComplaint}
                onChangeText={(t) => {
                  setChiefComplaint(t);
                  triggerAutoSave({ chiefConcern: t });
                  if (validationErrors.length > 0) setValidationErrors([]);
                }}
              />

              {/* 3. Vitals: Progressive Disclosure & Strict Provenance (Section 9 & 10) */}
              <View style={styles.doctorVitalsSection}>
                <View style={styles.vitalsSectionHeader}>
                  <Text style={styles.briefSectionLabel}>DOCTOR-RECORDED MEASUREMENTS</Text>
                  <View style={styles.provenanceChipDoctor}>
                    <Text style={styles.provenanceChipDoctorText}>Doctor-recorded</Text>
                  </View>
                </View>

                {/* Provenance: Frontline ASHA Reference */}
                {latestAshaVitals && (
                  <View style={styles.vitalsComparisonBox}>
                    <Text style={styles.vitalsComparisonTitle}>Recorded by ASHA:</Text>
                    <Text style={styles.vitalsComparisonText}>
                      BP {latestAshaVitals.systolicBp || '--'}/{latestAshaVitals.diastolicBp || '--'} mmHg · Pulse {latestAshaVitals.heartRate || '--'} bpm · SpO₂ {latestAshaVitals.spO2 || '--'}%
                      {latestAshaVitals.temperatureCelsius
                        ? ` · Temp ${latestAshaVitals.temperatureCelsius}°C`
                        : latestAshaVitals.temperatureFahrenheit
                          ? ` · Temp ${(((latestAshaVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1)}°C (${latestAshaVitals.temperatureFahrenheit}°F)`
                          : ''}
                      {latestAshaVitals.bloodGlucoseMgDl ? ` · Sugar ${latestAshaVitals.bloodGlucoseMgDl} mg/dL` : ''}
                    </Text>
                    <Text style={styles.vitalsProvenanceSub}>Doctor measurements below coexist independently and never overwrite ASHA data.</Text>
                  </View>
                )}

                {/* Focus-configured primary and disclosed additional inputs */}
                {(() => {
                  const cfg = CLINICAL_FOCUS_CONFIGS[clinicalFocus];
                  const hasCustomSbp = Boolean(doctorSystolicBp || doctorDiastolicBp);
                  const hasCustomHr = Boolean(doctorHeartRate);
                  const hasCustomSpo2 = Boolean(doctorSpO2);
                  const hasCustomTemp = Boolean(doctorTemp);
                  const hasCustomGlucose = Boolean(doctorBloodGlucose);

                  const showSbp = cfg.primaryVitals.includes('sbp_dbp') || showAllVitals || hasCustomSbp;
                  const showHr = cfg.primaryVitals.includes('hr') || showAllVitals || hasCustomHr;
                  const showSpo2 = cfg.primaryVitals.includes('spo2') || showAllVitals || hasCustomSpo2;
                  const showTemp = cfg.primaryVitals.includes('temp') || showAllVitals || hasCustomTemp;
                  const showGlucose = cfg.primaryVitals.includes('glucose') || showAllVitals || hasCustomGlucose;

                  return (
                    <>
                      <View style={styles.inputsGrid}>
                        {showSbp && (
                          <>
                            <View style={styles.inputCol}>
                              <AppTextInput
                                label="Systolic BP (mmHg)"
                                placeholder="e.g. 150"
                                value={doctorSystolicBp}
                                onChangeText={(t) => {
                                  const val = t.replace(/\D/g, '');
                                  setDoctorSystolicBp(val);
                                  triggerAutoSave();
                                }}
                                keyboardType="numeric"
                              />
                            </View>
                            <View style={styles.inputCol}>
                              <AppTextInput
                                label="Diastolic BP (mmHg)"
                                placeholder="e.g. 96"
                                value={doctorDiastolicBp}
                                onChangeText={(t) => {
                                  const val = t.replace(/\D/g, '');
                                  setDoctorDiastolicBp(val);
                                  triggerAutoSave();
                                }}
                                keyboardType="numeric"
                              />
                            </View>
                          </>
                        )}
                        {showHr && (
                          <View style={styles.inputCol}>
                            <AppTextInput
                              label="Pulse (bpm)"
                              placeholder="e.g. 84"
                              value={doctorHeartRate}
                              onChangeText={(t) => {
                                const val = t.replace(/\D/g, '');
                                setDoctorHeartRate(val);
                                triggerAutoSave();
                              }}
                              keyboardType="numeric"
                            />
                          </View>
                        )}
                        {showSpo2 && (
                          <View style={styles.inputCol}>
                            <AppTextInput
                              label="SpO₂ (%)"
                              placeholder="e.g. 97"
                              value={doctorSpO2}
                              onChangeText={(t) => {
                                const val = t.replace(/\D/g, '');
                                setDoctorSpO2(val);
                                triggerAutoSave();
                              }}
                              keyboardType="numeric"
                            />
                          </View>
                        )}
                        {showTemp && (
                          <View style={styles.inputCol}>
                            <View style={styles.tempHeaderRow}>
                              <Text style={styles.tempLabelCustom}>Temp (°{doctorTempUnit})</Text>
                              <View style={styles.unitToggleGroup}>
                                <TouchableOpacity
                                  style={[styles.unitToggleBtn, doctorTempUnit === 'C' && styles.unitToggleBtnActive]}
                                  onPress={() => handleToggleDoctorTempUnit('C')}
                                  accessibilityRole="button"
                                  accessibilityLabel="Record temperature in Celsius"
                                >
                                  <Text style={[styles.unitToggleText, doctorTempUnit === 'C' && styles.unitToggleTextActive]}>°C</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.unitToggleBtn, doctorTempUnit === 'F' && styles.unitToggleBtnActive]}
                                  onPress={() => handleToggleDoctorTempUnit('F')}
                                  accessibilityRole="button"
                                  accessibilityLabel="Record temperature in Fahrenheit"
                                >
                                  <Text style={[styles.unitToggleText, doctorTempUnit === 'F' && styles.unitToggleTextActive]}>°F</Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                            <AppTextInput
                              placeholder={doctorTempUnit === 'C' ? 'e.g. 37.0' : 'e.g. 98.6'}
                              value={doctorTemp}
                              onChangeText={(t) => {
                                setDoctorTemp(t);
                                triggerAutoSave();
                              }}
                              keyboardType="decimal-pad"
                              unitSuffix={`°${doctorTempUnit}`}
                              hintText={doctorTempUnit === 'C' ? 'Ref: 36.1–37.2°C' : 'Ref: 97–99°F'}
                            />
                          </View>
                        )}
                        {showGlucose && (
                          <View style={styles.inputCol}>
                            <AppTextInput
                              label="Sugar (mg/dL)"
                              placeholder="e.g. 140"
                              value={doctorBloodGlucose}
                              onChangeText={(t) => {
                                const val = t.replace(/\D/g, '');
                                setDoctorBloodGlucose(val);
                                triggerAutoSave();
                              }}
                              keyboardType="numeric"
                            />
                          </View>
                        )}
                      </View>

                      {/* Progressive Disclosure Toggle */}
                      <TouchableOpacity
                        style={styles.progressiveVitalsToggle}
                        onPress={() => setShowAllVitals(!showAllVitals)}
                        activeOpacity={0.7}
                      >
                        <AppIcon name={showAllVitals ? 'close' : 'add'} size="xs" color={colors.primaryDark} />
                        <Text style={styles.progressiveVitalsToggleText}>
                          {showAllVitals ? 'Hide additional measurements' : '+ Add measurement'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  );
                })()}
              </View>

              {/* 4. Clinical Findings (Focus-based Observations - Section 12 & 13) */}
              <View style={styles.briefSection}>
                <View style={{ marginBottom: 4 }}>
                  <Text style={styles.briefSectionLabel}>CLINICAL FINDINGS & PHYSICAL SIGNS (OBSERVATIONS)</Text>
                  <Text style={styles.observationNoteText}>Observations only · Not an automatic diagnosis</Text>
                </View>

                {/* Focus-configured finding chips */}
                <View style={styles.tagWrapRow}>
                  {CLINICAL_FOCUS_CONFIGS[clinicalFocus].primaryFindings.map((tag) => {
                    const isSelected = selectedDoctorSymptoms.some(
                      (s) => s.toLowerCase().trim() === tag.toLowerCase().trim()
                    );
                    return (
                      <TouchableOpacity
                        key={tag}
                        style={[styles.symptomChip, isSelected && styles.symptomChipActive]}
                        onPress={() => handleToggleDoctorSymptom(tag)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.symptomChipText, isSelected && styles.symptomChipTextActive]}>
                          {isSelected ? `✓ ${tag}` : `+ ${tag}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Custom physical finding input */}
                <View style={styles.customTagRow}>
                  <AppTextInput
                    containerStyle={styles.customTagInputContainer}
                    placeholder="Add custom physical finding..."
                    value={customSymptomInput}
                    onChangeText={setCustomSymptomInput}
                    returnKeyType="done"
                    onSubmitEditing={() => handleAddCustomDoctorSymptom()}
                  />
                  <AppButton
                    title="Add"
                    size="sm"
                    variant="outline"
                    onPress={() => handleAddCustomDoctorSymptom()}
                    style={styles.customTagAddBtn}
                  />
                </View>

                {/* Visibly Rendered Custom Physical Findings */}
                {customDoctorFindings.length > 0 && (
                  <View style={styles.customFindingsSection}>
                    <Text style={styles.customFindingsSectionTitle}>
                      Additional Recorded Findings ({customDoctorFindings.length}):
                    </Text>
                    <View style={styles.tagWrapRow}>
                      {customDoctorFindings.map((finding) => (
                        <TouchableOpacity
                          key={finding}
                          style={[styles.symptomChip, styles.symptomChipActive, styles.customFindingChip]}
                          onPress={() => handleToggleDoctorSymptom(finding)}
                          activeOpacity={0.7}
                          accessibilityLabel={`Remove custom finding ${finding}`}
                        >
                          <Text style={[styles.symptomChipText, styles.symptomChipTextActive]}>
                            ✓ {finding}
                          </Text>
                          <View style={styles.chipRemoveIconWrapper}>
                            <AppIcon name="close" size="xs" color={colors.primaryDark} />
                          </View>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </View>

              {/* 5. Clinical Examination Notes */}
              <AppTextInput
                label="Clinical Examination & Systemic Notes"
                placeholder="Document cardiovascular auscultation, respiratory sounds, abdomen, neurological assessment, etc."
                value={clinicalNotes}
                onChangeText={(t) => {
                  setClinicalNotes(t);
                  triggerAutoSave({ examinationNotes: t });
                }}
                multiline
                numberOfLines={3}
                style={{ minHeight: 75, textAlignVertical: 'top' }}
              />

              {/* 6. Focus-Configured Relevant History Summary (Section 11) */}
              {(() => {
                const currentConfig = CLINICAL_FOCUS_CONFIGS[clinicalFocus];
                if (currentConfig.historyType === 'bp') {
                  const priorBp = historicalVitals.find((v) => v.systolicBp);
                  return (
                    <View style={styles.historicalCard}>
                      <Text style={styles.historicalCardTitle}>Relevant Prior Blood Pressure:</Text>
                      <Text style={styles.historicalCardText}>
                        {priorBp
                          ? `BP ${priorBp.systolicBp}/${priorBp.diastolicBp || '--'} mmHg on ${new Date(priorBp.recordedAt).toLocaleDateString()}`
                          : 'No relevant previous blood pressure measurement available.'}
                      </Text>
                    </View>
                  );
                }
                if (currentConfig.historyType === 'glucose') {
                  const priorSugar = historicalVitals.find((v) => v.bloodGlucoseMgDl);
                  return (
                    <View style={styles.historicalCard}>
                      <Text style={styles.historicalCardTitle}>Relevant Prior Blood Glucose:</Text>
                      <Text style={styles.historicalCardText}>
                        {priorSugar
                          ? `Glucose ${priorSugar.bloodGlucoseMgDl} mg/dL on ${new Date(priorSugar.recordedAt).toLocaleDateString()}`
                          : 'No relevant previous blood glucose measurement available.'}
                      </Text>
                    </View>
                  );
                }
                if (currentConfig.historyType === 'spo2') {
                  const priorSpo2 = historicalVitals.find((v) => v.spO2);
                  return (
                    <View style={styles.historicalCard}>
                      <Text style={styles.historicalCardTitle}>Relevant Prior Respiratory / SpO₂:</Text>
                      <Text style={styles.historicalCardText}>
                        {priorSpo2
                          ? `SpO₂ ${priorSpo2.spO2}% · Pulse ${priorSpo2.heartRate || '--'} bpm on ${new Date(priorSpo2.recordedAt).toLocaleDateString()}`
                          : 'No relevant previous SpO₂ / respiratory measurement available.'}
                      </Text>
                    </View>
                  );
                }
                if (historicalVitals.length > 0) {
                  return (
                    <View style={styles.historicalCard}>
                      <Text style={styles.historicalCardTitle}>Relevant Prior Measurements:</Text>
                      <Text style={styles.historicalCardText}>
                        BP {historicalVitals[0].systolicBp || '--'}/{historicalVitals[0].diastolicBp || '--'} mmHg · Pulse {historicalVitals[0].heartRate || '--'} bpm on {new Date(historicalVitals[0].recordedAt).toLocaleDateString()}
                      </Text>
                    </View>
                  );
                }
                return (
                  <View style={styles.historicalCard}>
                    <Text style={styles.historicalCardTitle}>Relevant Prior History:</Text>
                    <Text style={styles.historicalCardText}>No relevant previous measurement available for this focus.</Text>
                  </View>
                );
              })()}

              {/* Single Navigation Area */}
              <View style={styles.stepBtnRow}>
                <AppButton title="← Case Brief" variant="outline" size="md" onPress={() => setActiveStage(1)} />
                <AppButton
                  title="Next: Clinical Impression →"
                  size="md"
                  onPress={() => {
                    if (customSymptomInput.trim()) {
                      handleAddCustomDoctorSymptom();
                    }
                    setActiveStage(3);
                  }}
                />
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 3: CLINICAL IMPRESSION                              */}
          {/* ========================================================= */}
          {activeStage === 3 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="medical" size="sm" color={colors.primaryDark} />
                  <Text style={styles.stageTitle}>Stage 3: Clinical Impression</Text>
                </View>
              </View>
              <Text style={styles.stageSubtitle}>
                Formulate authoritative clinical impression. Specify diagnostic certainty level and document reasoning.
              </Text>

              {/* Authoritative Free-Form Clinical Impression Input */}
              <AppTextInput
                label="What is your clinical impression? *"
                placeholder="e.g. Essential Hypertension Grade II with Hypertensive Retinopathy"
                value={clinicalImpression}
                onChangeText={(t) => {
                  setClinicalImpression(t);
                  triggerAutoSave({ clinicalImpression: t });
                  if (validationErrors.length > 0) setValidationErrors([]);
                }}
                leftIcon="medical"
              />

              {/* Diagnostic Certainty Selector */}
              <View style={styles.certaintySection}>
                <Text style={styles.briefSectionLabel}>CERTAINTY</Text>
                <View style={styles.certaintyButtonsRow}>
                  {[
                    { id: 'suspected', label: 'Suspected', icon: 'search' },
                    { id: 'provisional', label: 'Provisional', icon: 'time' },
                    { id: 'confirmed', label: 'Confirmed', icon: 'check' },
                  ].map((cert) => {
                    const isSelected = impressionCertainty === cert.id;
                    return (
                      <TouchableOpacity
                        key={cert.id}
                        style={[styles.certaintyChip, isSelected && styles.certaintyChipActive]}
                        onPress={() => {
                          setImpressionCertainty(cert.id as any);
                          triggerAutoSave({ impressionCertainty: cert.id as any });
                        }}
                        activeOpacity={0.7}
                      >
                        <AppIcon
                          name={cert.icon as any}
                          size="xs"
                          color={isSelected ? colors.textOnPrimary : colors.textSecondary}
                        />
                        <Text style={[styles.certaintyChipText, isSelected && styles.certaintyChipTextActive]}>
                          {cert.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Doctor Clinical Reasoning */}
              <AppTextInput
                label="What supports this impression? (Clinical Reasoning)"
                placeholder="Document rationale, physical examination findings supporting impression, differential diagnoses considered or excluded."
                value={clinicalReasoning}
                onChangeText={(t) => {
                  setClinicalReasoning(t);
                  triggerAutoSave({ clinicalReasoning: t });
                }}
                multiline
                numberOfLines={3}
                style={{ minHeight: 70, textAlignVertical: 'top' }}
              />

              {/* Protocol Decision Support Advisory Banner */}
              {protocolAdvisories.length > 0 && (
                <View style={styles.advisoryContainer}>
                  <View style={styles.advisoryHeader}>
                    <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.advisoryHeaderTitle}>PROTOCOL DECISION SUPPORT (ADVISORY)</Text>
                      <Text style={styles.advisoryHeaderSub}>
                        Based on recorded screening observations · Protocol reference for consideration only
                      </Text>
                    </View>
                  </View>
                  {protocolAdvisories.map((adv, idx) => (
                    <View key={idx} style={styles.advisoryItem}>
                      <Text style={styles.advisoryItemTitle}>• {adv.title}</Text>
                      <Text style={styles.advisoryItemText}>{adv.text}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Single Navigation Area */}
              <View style={styles.stepBtnRow}>
                <AppButton title="← Assessment" variant="outline" size="md" onPress={() => setActiveStage(2)} />
                <AppButton title="Next: Treatment Plan →" size="md" onPress={() => setActiveStage(4)} />
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 4: TREATMENT & MANAGEMENT PLAN                      */}
          {/* ========================================================= */}
          {activeStage === 4 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="prescription" size="sm" color={colors.primaryDark} />
                  <Text style={styles.stageTitle}>Stage 4: Treatment & Management Plan</Text>
                </View>
              </View>
              <Text style={styles.stageSubtitle}>
                Author management plan, prescribe medications, coordinate investigations in the dedicated workspace, and capture supporting document.
              </Text>

              {/* Section 1: Management Plan */}
              <AppTextInput
                label="Management Plan & Advice *"
                placeholder="e.g. Advised low-sodium diet, hydration, smoking cessation, and daily blood pressure recording."
                value={treatmentPlan}
                onChangeText={(t) => {
                  setTreatmentPlan(t);
                  triggerAutoSave({ treatmentPlan: t });
                  if (validationErrors.length > 0) setValidationErrors([]);
                }}
                multiline
                numberOfLines={3}
                style={{ minHeight: 70, textAlignVertical: 'top' }}
              />

              {/* Section 2: Medicines */}
              <View style={styles.treatmentSectionHeader}>
                <View>
                  <Text style={styles.briefSectionLabel}>MEDICINES</Text>
                  <Text style={styles.treatmentSectionCount}>{medications.length} prescribed</Text>
                </View>
                <AppButton
                  title="+ Add Custom Medicine"
                  size="sm"
                  variant="outline"
                  onPress={() => setIsMedModalVisible(true)}
                />
              </View>

              {/* Quick Presets */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsScroll}>
                {ESSENTIAL_MED_PRESETS.map((preset) => (
                  <TouchableOpacity
                    key={preset.medicineName}
                    style={styles.presetChip}
                    onPress={() => handleAddPresetMedicine(preset)}
                    activeOpacity={0.7}
                  >
                    <AppIcon name="add" size="xs" color={colors.primaryDark} />
                    <Text style={styles.presetChipText}>{preset.medicineName}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Prescribed List */}
              {medications.length > 0 ? (
                <View style={styles.medsList}>
                  {medications.map((item, idx) => (
                    <View key={`${item.medicineName}-${idx}`} style={styles.medCard}>
                      <View style={styles.medCardLeft}>
                        <Text style={styles.medNameText}>
                          {item.medicineName} ({item.dosage})
                        </Text>
                        <Text style={styles.medMetaText}>
                          {item.frequency} · {item.durationDays} days · {item.instructions}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.removeMedBtn}
                        onPress={() => handleRemoveMedicine(idx)}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${item.medicineName}`}
                      >
                        <AppIcon name="close" size="xs" color={colors.danger} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyTruthNotice}>
                  <Text style={styles.emptyTruthNoticeText}>No medications authored yet. Tap "+ Add Custom Medicine" or select a preset.</Text>
                </View>
              )}

              {/* Section 3: Investigations (Decoupled Tests & Reports Hub) */}
              <View style={styles.treatmentSectionHeader}>
                <View>
                  <Text style={styles.briefSectionLabel}>INVESTIGATIONS</Text>
                  <Text style={styles.treatmentSectionCount}>{orderedInvestigations.length} active</Text>
                </View>
                <AppButton
                  title="Open Tests & Reports →"
                  size="sm"
                  variant="primary"
                  onPress={() => setIsTestsWorkspaceVisible(true)}
                />
              </View>

              {orderedInvestigations.length > 0 ? (
                <View style={styles.compactOrdersList}>
                  {orderedInvestigations.map((ord) => (
                    <View key={ord.id} style={styles.compactOrderRow}>
                      <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                      <Text style={styles.compactOrderName} numberOfLines={1}>
                        {ord.testName}
                      </Text>
                      <View style={styles.nonBlockingBadge}>
                        <Text style={styles.nonBlockingBadgeText}>Non-blocking</Text>
                      </View>
                      <StatusBadge label={ord.status.replace(/_/g, ' ')} size="sm" variant="info" />
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.emptyTruthNotice}>
                  <Text style={styles.emptyTruthNoticeText}>
                    No investigations ordered. Tap "Open Tests & Reports →" to consider and order lab/radiology tests.
                  </Text>
                </View>
              )}

              {/* Section 4: Prescription Document */}
              <View style={{ marginTop: spacing.sm }}>
                <Text style={styles.briefSectionLabel}>PRESCRIPTION DOCUMENT</Text>
                <PrescriptionDocumentCapture
                  attachedDocument={attachedDocument}
                  patient={patient}
                  facilityName={assignedFacility}
                  onDocumentCaptured={(doc) => {
                    setAttachedDocument(doc);
                    triggerAutoSave({ attachedDocument: doc });
                  }}
                  onDocumentRemoved={() => {
                    setAttachedDocument(null);
                    triggerAutoSave({ attachedDocument: null });
                  }}
                />
              </View>

              {/* Section 5: Referral & Escalation */}
              <View style={[styles.treatmentSectionHeader, { marginTop: spacing.md }]}>
                <View>
                  <Text style={styles.briefSectionLabel}>REFERRAL & ESCALATION</Text>
                  <Text style={styles.treatmentSectionCount}>
                    {(currentReferral as any).targetFacilityName || currentReferral.toFacility
                      ? `Routed: ${(currentReferral as any).targetFacilityName || currentReferral.toFacility}`
                      : 'None required'}
                  </Text>
                </View>
                <AppButton
                  title={(currentReferral as any).targetFacilityName || currentReferral.toFacility ? 'Modify Referral' : '+ Create Referral'}
                  size="sm"
                  variant="outline"
                  onPress={() => setIsRoutingModalVisible(true)}
                />
              </View>

              {/* Single Navigation Area */}
              <View style={styles.stepBtnRow}>
                <AppButton title="← Impression" variant="outline" size="md" onPress={() => setActiveStage(3)} />
                <AppButton title="Next: Follow-up & Handoff →" size="md" onPress={() => setActiveStage(5)} />
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 5: FOLLOW-UP & CLOSED-LOOP HANDOFF                  */}
          {/* ========================================================= */}
          {activeStage === 5 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="home" size="sm" color={colors.primaryDark} />
                  <Text style={styles.stageTitle}>Stage 5: Follow-up & Closed-Loop Handoff</Text>
                </View>
              </View>
              <Text style={styles.stageSubtitle}>
                Schedule patient review date, delegate measurable community monitoring tasks to village ASHA, and provide specific guidance.
              </Text>

              {/* 1. Patient Follow-up */}
              <View style={styles.stageFiveSection}>
                <Text style={styles.stageFiveSectionTitle}>1. PATIENT FOLLOW-UP</Text>

                <View style={styles.followUpToggleRow}>
                  <Text style={styles.togglePromptText}>Clinical Review Required?</Text>
                  <View style={styles.toggleButtonsGroup}>
                    <TouchableOpacity
                      style={[styles.toggleBtn, followUpRequired && styles.toggleBtnActive]}
                      onPress={() => {
                        setFollowUpRequired(true);
                        triggerAutoSave({ followUpRequired: true });
                      }}
                    >
                      <Text style={[styles.toggleBtnText, followUpRequired && styles.toggleBtnTextActive]}>Yes</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.toggleBtn, !followUpRequired && styles.toggleBtnActive]}
                      onPress={() => {
                        setFollowUpRequired(false);
                        triggerAutoSave({ followUpRequired: false });
                      }}
                    >
                      <Text style={[styles.toggleBtnText, !followUpRequired && styles.toggleBtnTextActive]}>No</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {followUpRequired && (
                  <>
                    <View style={styles.intervalRow}>
                      {['3 days', '1 week', '2 weeks', '1 month', 'Custom'].map((intvl) => {
                        const isSelected = followUpInterval === intvl;
                        return (
                          <TouchableOpacity
                            key={intvl}
                            style={[styles.intervalChip, isSelected && styles.intervalChipActive]}
                            onPress={() => {
                              setFollowUpInterval(intvl);
                              triggerAutoSave({ followUpInterval: intvl });
                            }}
                            activeOpacity={0.7}
                          >
                            <Text style={[styles.intervalChipText, isSelected && styles.intervalChipTextActive]}>{intvl}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <AppTextInput
                      label="Patient Review Instructions"
                      placeholder="e.g. Return to PHC in 1 week with fasting blood glucose report. Take medicines daily after meals."
                      value={patientInstructions}
                      onChangeText={(t) => {
                        setPatientInstructions(t);
                        triggerAutoSave({ patientInstructions: t });
                      }}
                      multiline
                      numberOfLines={2}
                      style={{ minHeight: 60, textAlignVertical: 'top' }}
                    />
                  </>
                )}
              </View>

              {/* 2. Delegated Village ASHA Tasks */}
              <View style={styles.stageFiveSection}>
                <Text style={styles.stageFiveSectionTitle}>2. DELEGATED VILLAGE ASHA TASK</Text>
                <Text style={styles.delegatedTasksSub}>
                  Select protocol monitoring task to dispatch to frontline worker worklist
                  {patientAshaTasks.length > 0 ? ` (${patientAshaTasks.length} currently active in community)` : ''}:
                </Text>

                <View style={styles.ashaTaskChipsRow}>
                  {COMMON_ASHA_TASKS.map((preset) => {
                    const isSelected = delegatedTasks.some((t) => t.taskType === preset.type);
                    return (
                      <TouchableOpacity
                        key={preset.type}
                        style={[styles.ashaTaskChip, isSelected && styles.ashaTaskChipActive]}
                        onPress={() => handleToggleAshaTask(preset)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.ashaTaskChipText, isSelected && styles.ashaTaskChipTextActive]}>
                          {isSelected ? `✓ ${preset.title}` : `+ ${preset.title}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {delegatedTasks.length > 0 && (
                  <Text style={styles.delegatedTasksCountText}>
                    {delegatedTasks.length} community task(s) will be dispatched upon sign-off
                  </Text>
                )}
              </View>

              {/* 3. Doctor -> ASHA Guidance */}
              <View style={styles.stageFiveSection}>
                <Text style={styles.stageFiveSectionTitle}>3. DOCTOR → ASHA GUIDANCE</Text>
                <AppTextInput
                  label="Specific Home-Visit Instructions"
                  placeholder="e.g. Visit patient on day 3. Check seated BP. Escalate immediately if SBP > 160 or DBP > 100."
                  value={doctorToAshaGuidance}
                  onChangeText={(t) => {
                    setDoctorToAshaGuidance(t);
                    triggerAutoSave({ ashaTaskNotes: t, followUpNotes: t });
                  }}
                  multiline
                  numberOfLines={2}
                  style={{ minHeight: 60, textAlignVertical: 'top' }}
                />
              </View>

              {/* 4. Targeted Follow-up Resolution Safeguard */}
              {existingPendingFollowups.length > 0 && (
                <View style={styles.targetedFollowupCard}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={styles.targetedFollowupTitle}>EXISTING VILLAGE FOLLOW-UP ON RECORD</Text>
                    <StatusBadge label="PENDING" variant="warning" size="sm" />
                  </View>
                  <Text style={styles.targetedFollowupText}>
                    Due: {new Date(existingPendingFollowups[0].dueDate).toLocaleDateString()} · Instructions:{' '}
                    {existingPendingFollowups[0].instructions || 'Routine review'}
                  </Text>

                  <TouchableOpacity
                    style={styles.targetedCheckboxRow}
                    onPress={() => setResolveExistingFollowup(!resolveExistingFollowup)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.checkboxBox, resolveExistingFollowup && styles.checkboxBoxChecked]}>
                      {resolveExistingFollowup && <AppIcon name="check" size="xs" color={colors.surface} />}
                    </View>
                    <Text style={styles.targetedCheckboxLabel}>
                      Mark this specific follow-up resolved by today's consultation (preserves other unrelated follow-ups)
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Single Navigation Area */}
              <View style={styles.stepBtnRow}>
                <AppButton title="← Treatment Plan" variant="outline" size="md" onPress={() => setActiveStage(4)} />
                <AppButton title="Next: Final Review & Sign →" size="md" onPress={() => setActiveStage(6)} />
              </View>
            </View>
          )}

          {/* ========================================================= */}
          {/* STAGE 6: FINAL REVIEW & SIGN                              */}
          {/* ========================================================= */}
          {activeStage === 6 && (
            <View style={styles.stageCard}>
              <View style={styles.stageHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                  <AppIcon name="check" size="sm" color={colors.success} />
                  <Text style={styles.stageTitle}>Stage 6: Final Review & Sign</Text>
                </View>
              </View>
              <Text style={styles.stageSubtitle}>
                Review structured clinical record and verify isolated outputs for patient, village ASHA, and pharmacy before signing.
              </Text>

              {/* Completeness Summary Card (Derived directly from canonical state - no false Missing) */}
              <View style={styles.reviewSummaryCard}>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Assessment:</Text>
                  <Text style={styles.reviewValue}>✓ Recorded</Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Clinical Impression:</Text>
                  <Text style={styles.reviewValue}>
                    {clinicalImpression.trim()
                      ? `${clinicalImpression.trim()} (${impressionCertainty.toUpperCase()})`
                      : '⚠ Missing — Required'}
                  </Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Management Plan:</Text>
                  <Text style={styles.reviewValue}>
                    {treatmentPlan.trim() || (medications.length > 0 ? 'Structured prescription authored' : '⚠ Missing — Required')}
                  </Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Medicines:</Text>
                  <Text style={styles.reviewValue}>
                    {medications.length > 0 ? `${medications.length} prescribed` : 'None prescribed'}
                  </Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Investigations:</Text>
                  <Text style={styles.reviewValue}>
                    {orderedInvestigations.length > 0
                      ? `${orderedInvestigations.length} active (Non-blocking)`
                      : 'None ordered'}
                  </Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Follow-up:</Text>
                  <Text style={styles.reviewValue}>
                    {followUpRequired ? `${followUpInterval}` : 'None scheduled'}
                  </Text>
                </View>

                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>ASHA Tasks:</Text>
                  <Text style={styles.reviewValue}>
                    {delegatedTasks.length > 0 ? `${delegatedTasks.length} delegated` : 'None delegated'}
                  </Text>
                </View>
              </View>

              {/* Role Outputs Isolation Preview (No emojis; clean AppIcon) */}
              <View style={styles.rolePreviewContainer}>
                <Text style={styles.rolePreviewHeading}>ROLE OUTPUT ISOLATION PREVIEW</Text>
                <Text style={styles.rolePreviewSub}>Confidential doctor clinical reasoning is preserved and not leaked to pharmacy or ASHA:</Text>

                <View style={styles.roleTabsGrid}>
                  {/* Patient Copy */}
                  <View style={styles.roleCard}>
                    <View style={styles.roleCardHeader}>
                      <AppIcon name="user" size="xs" color={colors.primaryDark} />
                      <Text style={styles.roleCardTitle}>PATIENT</Text>
                    </View>
                    <Text style={styles.roleCardBody}>• Advice: {treatmentPlan || 'Routine clinical care'}</Text>
                    <Text style={styles.roleCardBody}>• Medicines: {medications.length} prescribed</Text>
                    <Text style={styles.roleCardBody}>• Next Review: {followUpRequired ? followUpInterval : 'As needed'}</Text>
                  </View>

                  {/* ASHA Handoff */}
                  <View style={styles.roleCard}>
                    <View style={styles.roleCardHeader}>
                      <AppIcon name="home" size="xs" color={colors.primaryDark} />
                      <Text style={styles.roleCardTitle}>ASHA HANDOFF</Text>
                    </View>
                    <Text style={styles.roleCardBody}>• Tasks: {delegatedTasks.length} delegated</Text>
                    <Text style={styles.roleCardBody}>• Guidance: {doctorToAshaGuidance || 'Standard community monitoring'}</Text>
                    <Text style={styles.roleCardBody}>• Target visit: in {followUpInterval}</Text>
                  </View>

                  {/* Chemist / Pharmacy */}
                  <View style={styles.roleCard}>
                    <View style={styles.roleCardHeader}>
                      <AppIcon name="prescription" size="xs" color={colors.primaryDark} />
                      <Text style={styles.roleCardTitle}>PHARMACY</Text>
                    </View>
                    <Text style={styles.roleCardBody}>
                      • Items: {medications.map((m) => `${m.medicineName} (${m.dosage})`).join(', ') || 'None'}
                    </Text>
                    <Text style={styles.roleCardBody}>• Instructions: intake timings only</Text>
                  </View>

                  {/* Doctor Clinical Record */}
                  <View style={styles.roleCard}>
                    <View style={styles.roleCardHeader}>
                      <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                      <Text style={styles.roleCardTitle}>DOCTOR CLINICAL RECORD</Text>
                    </View>
                    <Text style={styles.roleCardBody}>• Impression: {clinicalImpression || 'Pending'}</Text>
                    <Text style={styles.roleCardBody}>• Certainty: {impressionCertainty.toUpperCase()}</Text>
                    <Text style={styles.roleCardBody}>• Clinical reasoning: Recorded in clinical record</Text>
                  </View>
                </View>
              </View>

              {/* Single Authoritative Action Navigation Area */}
              <View style={styles.stepBtnRow}>
                <AppButton title="← Follow-up" variant="outline" size="md" onPress={() => setActiveStage(5)} />
                <AppButton
                  title="COMPLETE CONSULTATION"
                  size="lg"
                  variant="primary"
                  onPress={handleCompleteConsultation}
                  isLoading={isSubmitting}
                  disabled={isSubmitting}
                  style={{ flex: 1, marginLeft: spacing.sm }}
                />
              </View>
            </View>
          )}
        </View>
      </ScreenContainer>

      {/* ========================================================= */}
      {/* FULL ASHA ASSESSMENT MODAL (PROGRESSIVE DISCLOSURE)       */}
      {/* ========================================================= */}
      <Modal visible={isFullAshaModalVisible} animationType="slide" onRequestClose={() => setIsFullAshaModalVisible(false)}>
        <View style={styles.fullAshaContainer}>
          <AppHeader
            title="Full Frontline ASHA Assessment"
            subtitle={`${fullName} · Exact Source Encounter`}
            onBack={() => setIsFullAshaModalVisible(false)}
            variant="page"
          />

          <ScrollView contentContainerStyle={styles.fullAshaScroll} showsVerticalScrollIndicator={false}>
            {/* Context & Provenance */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>ENCOUNTER PROVENANCE</Text>
              <Text style={styles.fullAshaRow}>
                • ASHA Worker: {ashaEncounter?.performedBy || currentReferral.createdBy || 'Worker'}
              </Text>
              <Text style={styles.fullAshaRow}>
                • Date & Time: {new Date(currentReferral.createdAt).toLocaleString()}
              </Text>
              <Text style={styles.fullAshaRow}>
                • Originating Facility: {currentReferral.fromFacility || 'Village Health Post'}
              </Text>
              <Text style={styles.fullAshaRow}>
                • Provenance: Recorded by ASHA
              </Text>
            </View>

            {/* Visit Focus & Reason */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>VISIT FOCUS & REASON</Text>
              <Text style={styles.fullAshaBodyText}>{currentReferral.reason || 'No specific referral indication documented.'}</Text>
            </View>

            {/* Structured Symptoms */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>SYMPTOMS & COMPLAINTS</Text>
              {ashaSymptoms.length > 0 ? (
                ashaSymptoms.map((sym, i) => (
                  <Text key={i} style={styles.fullAshaRow}>
                    • {sym.description} — Severity: {sym.severity} · Duration: {sym.durationDays ? `${sym.durationDays} days` : 'Not stated'}
                  </Text>
                ))
              ) : (
                <Text style={styles.emptyTruthInlineText}>No symptoms recorded for this visit.</Text>
              )}
            </View>

            {/* Vitals */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>PHYSIOLOGICAL MEASUREMENTS</Text>
              {latestAshaVitals ? (
                <View style={{ gap: 4 }}>
                  <Text style={styles.fullAshaRow}>• Blood Pressure: {latestAshaVitals.systolicBp || '--'}/{latestAshaVitals.diastolicBp || '--'} mmHg</Text>
                  <Text style={styles.fullAshaRow}>• Heart Rate: {latestAshaVitals.heartRate || '--'} bpm</Text>
                  <Text style={styles.fullAshaRow}>• SpO₂: {latestAshaVitals.spO2 ? `${latestAshaVitals.spO2}%` : '--'}</Text>
                  <Text style={styles.fullAshaRow}>
                    • Temperature: {
                      latestAshaVitals.temperatureCelsius
                        ? `${latestAshaVitals.temperatureCelsius}°C (${latestAshaVitals.temperatureFahrenheit || (((latestAshaVitals.temperatureCelsius * 9) / 5) + 32).toFixed(1)}°F)`
                        : latestAshaVitals.temperatureFahrenheit
                          ? `${(((latestAshaVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1)}°C (${latestAshaVitals.temperatureFahrenheit}°F)`
                          : '--'
                    }
                  </Text>
                  <Text style={styles.fullAshaRow}>• Blood Glucose: {latestAshaVitals.bloodGlucoseMgDl ? `${latestAshaVitals.bloodGlucoseMgDl} mg/dL` : '--'}</Text>
                  <Text style={styles.fullAshaRow}>• Respiratory Rate: {latestAshaVitals.respiratoryRate || '--'} breaths/min</Text>
                </View>
              ) : (
                <Text style={styles.emptyTruthInlineText}>No ASHA vitals recorded for this visit.</Text>
              )}
            </View>

            {/* Observations & Notes */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>FRONTLINE SCREENING OBSERVATIONS</Text>
              <Text style={styles.fullAshaBodyText}>
                {ashaEncounter?.clinicalNotes || 'No additional frontline clinical notes documented.'}
              </Text>
            </View>

            {/* Access Considerations */}
            <View style={styles.fullAshaSection}>
              <Text style={styles.fullAshaHeading}>ACCESS & SOCIAL CONSIDERATIONS</Text>
              {accessBarriers.length > 0 ? (
                accessBarriers.map((b, idx) => (
                  <Text key={idx} style={styles.fullAshaRow}>
                    • {b.type.replace(/_/g, ' ')} {b.distanceKm ? `(${b.distanceKm} km)` : ''}
                  </Text>
                ))
              ) : (
                <Text style={styles.emptyTruthInlineText}>No access barriers recorded.</Text>
              )}
            </View>

            {/* Protocol Decision Support Summary */}
            {ashaRiskAssessment && (
              <View style={styles.fullAshaSection}>
                <Text style={styles.fullAshaHeading}>PROTOCOL DECISION SUPPORT SUMMARY</Text>
                <Text style={styles.fullAshaRow}>• Protocol Tier: {ashaRiskAssessment.tier?.toUpperCase()}</Text>
                <Text style={styles.fullAshaRow}>• Advisory Rationale: {ashaRiskAssessment.explanation}</Text>
                {ashaRiskAssessment.recommendedAction && (
                  <Text style={styles.fullAshaRow}>• Recommended Action: {ashaRiskAssessment.recommendedAction}</Text>
                )}
              </View>
            )}

            <AppButton
              title="Close Full Assessment"
              variant="primary"
              size="md"
              onPress={() => setIsFullAshaModalVisible(false)}
              style={{ marginTop: spacing.md }}
            />
          </ScrollView>
        </View>
      </Modal>

      {/* Decoupled Tests & Reports Operational Workspace Modal */}
      <DoctorTestsAndReportsWorkspaceModal
        visible={isTestsWorkspaceVisible}
        patient={patient}
        careEpisodeId={activeCareEpisode?.id || careEpisodeId}
        encounterId={(currentReferral as any)?.encounterId || ashaEncounter?.id}
        doctorId={doctorId}
        facilityId={assignedFacility}
        onClose={() => setIsTestsWorkspaceVisible(false)}
        onOrdersUpdated={reloadInvestigations}
      />

      {/* Back Navigation Safety Modal */}
      <Modal visible={leaveModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.draftPromptCard}>
            <Text style={styles.draftPromptTitle}>Leave consultation?</Text>
            <Text style={styles.draftPromptDesc}>
              Your clinical draft is safely saved locally. You can resume anytime from the queue.
            </Text>

            <View style={styles.modalButtonRow}>
              <AppButton title="Stay" variant="outline" size="md" onPress={() => setLeaveModalVisible(false)} style={{ flex: 1 }} />
              <AppButton
                title="Leave"
                size="md"
                onPress={() => {
                  setLeaveModalVisible(false);
                  onBack();
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Interruption Recovery / Draft Found Modal */}
      <Modal visible={draftPromptVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.draftPromptCard}>
            <Text style={styles.draftPromptTitle}>Continue consultation?</Text>
            <Text style={styles.draftPromptDesc}>An unsaved clinical draft for {fullName} was recovered.</Text>
            {existingDraft?.lastSavedAt ? (
              <Text style={styles.draftTimestampText}>
                Last saved: {new Date(existingDraft.lastSavedAt).toLocaleTimeString()}
              </Text>
            ) : null}

            <View style={styles.modalButtonRow}>
              <AppButton title="Discard Draft" variant="outline" size="md" onPress={handleDiscardDraft} style={{ flex: 1 }} />
              <AppButton title="Resume" size="md" onPress={handleResumeDraft} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Rejection Modal */}
      <KeyboardAwareModal
        visible={isRejectModalVisible}
        onClose={() => setIsRejectModalVisible(false)}
        title="Reject Referral Intake"
        icon="close"
        actions={
          <View style={styles.modalButtonRow}>
            <AppButton title="Cancel" variant="outline" size="md" onPress={() => setIsRejectModalVisible(false)} style={{ flex: 1 }} />
            <AppButton
              title="Confirm Rejection"
              variant="danger"
              size="md"
              onPress={handleConfirmReject}
              isLoading={isSubmitting}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <Text style={styles.modalDesc}>Please select a clinical or operational reason for rejecting this referral.</Text>

        <View style={styles.tagWrapRow}>
          {['Wrong facility', 'Capacity unavailable', 'Duplicate referral', 'Clinical reason', 'Other'].map((r) => {
            const isSelected = rejectReason === r;
            return (
              <TouchableOpacity
                key={r}
                style={[styles.symptomChip, isSelected && styles.symptomChipActive]}
                onPress={() => setRejectReason(r)}
              >
                <Text style={[styles.symptomChipText, isSelected && styles.symptomChipTextActive]}>{r}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <AppTextInput
          label="Additional Note"
          placeholder="e.g. Facility at critical bed capacity; redirected to Civil Hospital"
          value={customRejectNote}
          onChangeText={setCustomRejectNote}
          multiline
          numberOfLines={3}
          style={{ minHeight: 75, textAlignVertical: 'top' }}
        />
      </KeyboardAwareModal>

      {/* Add Custom Medicine Modal */}
      <KeyboardAwareModal
        visible={isMedModalVisible}
        onClose={() => setIsMedModalVisible(false)}
        title="Add Custom Medication"
        icon="prescription"
        actions={
          <View style={styles.modalButtonRow}>
            <AppButton title="Cancel" variant="outline" size="md" onPress={() => setIsMedModalVisible(false)} style={{ flex: 1 }} />
            <AppButton title="Add to Rx" size="md" onPress={handleAddCustomMedicine} style={{ flex: 1.5 }} />
          </View>
        }
      >
        <AppTextInput label="Medicine Name *" placeholder="e.g. Telmisartan" value={medName} onChangeText={setMedName} />
        <AppTextInput label="Dosage Strength *" placeholder="e.g. 40 mg" value={medDose} onChangeText={setMedDose} />
        <AppTextInput
          label="Frequency / Timing *"
          placeholder="e.g. 1-0-1 (Morning & Night)"
          value={medFreq}
          onChangeText={setMedFreq}
        />
        <AppTextInput
          label="Duration (Days) *"
          placeholder="e.g. 30"
          value={medDuration}
          onChangeText={(t) => setMedDuration(t.replace(/\D/g, ''))}
          keyboardType="numeric"
        />
        <AppTextInput
          label="Special Instructions"
          placeholder="e.g. Before breakfast"
          value={medInstructions}
          onChangeText={setMedInstructions}
        />
      </KeyboardAwareModal>

      <DoctorReferralRoutingModal
        visible={isRoutingModalVisible}
        referral={currentReferral}
        patient={patient}
        onClose={() => setIsRoutingModalVisible(false)}
        onSuccess={(updatedReferral) => {
          setCurrentReferral(updatedReferral);
          setIsRoutingModalVisible(false);
        }}
      />
    </AppShell>
  );
};

const styles = StyleSheet.create({
  contentContainer: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  topContextRibbon: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  topContextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  topPatientName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  topPatientMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  topAutosaveText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  walkinBadge: {
    backgroundColor: colors.infoBg,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.info,
  },
  walkinBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.infoText,
  },
  compactProgressContainer: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: 6,
  },
  compactProgressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  compactProgressStepText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  compactProgressTitleText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  progressBarTrack: {
    height: 4,
    backgroundColor: colors.borderSubtle,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: 4,
    backgroundColor: colors.primaryDark,
    borderRadius: 2,
  },
  stageCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.md,
    ...layout.cardShadow,
  },
  stageHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stageTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  stageSubtitle: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  briefMetaHeader: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
  },
  briefMetaText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  briefSection: {
    gap: 6,
  },
  briefSectionLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  briefReasonText: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  briefBodyText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    lineHeight: 18,
  },
  provenanceChipAsha: {
    backgroundColor: colors.infoBg,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.info,
  },
  provenanceChipAshaText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.infoText,
  },
  provenanceChipDoctor: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  provenanceChipDoctorText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.primaryDark,
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  vitalTile: {
    flex: 1,
    minWidth: 80,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs + 2,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  vitalLabel: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  vitalValue: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.textPrimary,
    marginTop: 2,
  },
  vitalUnit: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textMuted,
  },
  emptyTruthNotice: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
  },
  emptyTruthNoticeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 16,
  },
  emptyTruthInlineText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  tagWrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  ashaTagBadge: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ashaTagBadgeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
  },
  barrierBadge: {
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusPill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  barrierBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.warningText,
  },
  // Consultation Mode Card & Radio styles (Section 14 & 57)
  consultationModeCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  modeOptionsContainer: {
    gap: spacing.xs,
    marginTop: 2,
  },
  modeCardOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
    minHeight: 52,
  },
  modeCardOptionActive: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    borderColor: colors.primaryDark,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primaryDark,
  },
  modeCardTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  modeCardTitleActive: {
    color: colors.primaryDark,
  },
  modeCardSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  teleconsultSection: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  teleconsultBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    gap: spacing.xs,
  },
  teleconsultBannerTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  teleconsultBannerText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },

  // Focus Section styles (Section 5, 6, 7 & 8)
  focusSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 6,
  },
  focusHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  focusExplainerText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  focusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  focusGridCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    minHeight: 48,
    minWidth: '47%',
    flexGrow: 1,
    gap: spacing.xs,
  },
  focusGridCardActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryDark,
  },
  focusGridCardText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    flexShrink: 1,
  },
  focusGridCardTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  focusRadioCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusRadioCircleActive: {
    borderColor: colors.primaryDark,
  },
  focusRadioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primaryDark,
  },
  focusChipsScroll: {
    gap: spacing.xs,
    paddingVertical: 2,
  },
  focusChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 36,
    justifyContent: 'center',
  },
  focusChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  focusChipText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  focusChipTextActive: {
    color: colors.textOnPrimary,
  },
  modeQuestionText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  stepTwoAssistanceSection: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  teleconsultContextBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: spacing.xs,
    gap: 4,
  },
  teleconsultHandoffHeader: {
    marginBottom: 2,
  },
  teleconsultHandoffTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    letterSpacing: 0.3,
  },
  teleconsultHandoffMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  teleconsultKeyInfoBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    gap: 2,
    marginTop: 4,
  },
  teleconsultKeyInfoHeading: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  teleconsultKeyInfoText: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textPrimary,
  },
  teleconsultKeyInfoSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  teleconsultDirectText: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  teleconsultActiveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.successBorder,
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  teleconsultActiveTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.successText,
  },
  teleconsultActiveSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.successText,
    marginTop: 1,
  },
  phoneConnectOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    minHeight: 48,
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  phoneConnectOptionText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    textDecorationLine: 'underline',
  },
  relaunchCallBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    minHeight: 44,
    marginTop: 4,
  },
  relaunchCallText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
  vitalsComparisonTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  vitalsProvenanceSub: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
  },
  progressiveVitalsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: spacing.xs,
    marginTop: 4,
  },
  progressiveVitalsToggleText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  observationNoteText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  modalityRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  modalityBtn: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalityBtnActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryDark,
  },
  modalityBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  modalityBtnTextActive: {
    color: colors.primaryDark,
  },
  stageOneActionsCol: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  rejectLinkBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  rejectLinkText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.danger,
  },
  doctorVitalsSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  vitalsSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  vitalsProvenanceNote: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  vitalsComparisonBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs + 2,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  vitalsComparisonText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.primaryDark,
  },
  inputsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  inputCol: {
    flex: 1,
    minWidth: 130,
  },
  tempHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xxs,
  },
  tempLabelCustom: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: 4,
    overflow: 'hidden',
  },
  unitToggleBtn: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: colors.surface,
    minHeight: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  unitToggleBtnActive: {
    backgroundColor: colors.primary,
  },
  unitToggleText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  unitToggleTextActive: {
    color: colors.textOnPrimary,
  },
  symptomChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  symptomChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryDark,
  },
  symptomChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  symptomChipTextActive: {
    color: colors.primaryDark,
  },
  customTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
    width: '100%',
  },
  customTagInputContainer: {
    flex: 1,
    marginBottom: 0,
  },
  customTagAddBtn: {
    height: 52,
    minWidth: 72,
    justifyContent: 'center',
    alignItems: 'center',
  },
  customFindingsSection: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  customFindingsSectionTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  customFindingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 8,
  },
  chipRemoveIconWrapper: {
    marginLeft: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  certaintySection: {
    gap: 6,
  },
  certaintyButtonsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  certaintyChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  certaintyChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  certaintyChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  certaintyChipTextActive: {
    color: colors.textOnPrimary,
  },
  advisoryContainer: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    gap: spacing.xs,
  },
  advisoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 2,
  },
  advisoryHeaderTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  advisoryHeaderSub: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  advisoryItem: {
    gap: 2,
  },
  advisoryItemTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  advisoryItemText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  treatmentSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  treatmentSectionCount: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  presetsScroll: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  presetChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  medsList: {
    gap: spacing.xs,
  },
  medCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  medCardLeft: {
    flex: 1,
  },
  medNameText: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
  },
  medMetaText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  removeMedBtn: {
    padding: spacing.xs,
  },
  compactOrdersList: {
    gap: 6,
  },
  compactOrderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 8,
  },
  compactOrderName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
    flex: 1,
  },
  nonBlockingBadge: {
    backgroundColor: colors.infoBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.info,
  },
  nonBlockingBadgeText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.infoText,
  },
  stageFiveSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  stageFiveSectionTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  followUpToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  togglePromptText: {
    ...typography.cardHeading,
    fontSize: 13,
    color: colors.textPrimary,
  },
  toggleButtonsGroup: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  toggleBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  toggleBtnActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  toggleBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  toggleBtnTextActive: {
    color: colors.textOnPrimary,
  },
  intervalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  intervalChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  intervalChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  intervalChipText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  intervalChipTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  delegatedTasksSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  ashaTaskChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  ashaTaskChip: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ashaTaskChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  ashaTaskChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  ashaTaskChipTextActive: {
    color: colors.primaryDark,
  },
  delegatedTasksCountText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    marginTop: spacing.xs,
  },
  targetedFollowupCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 6,
  },
  targetedFollowupTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.warningText,
    letterSpacing: 0.5,
  },
  targetedFollowupText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
  },
  targetedCheckboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 4,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  targetedCheckboxLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1,
  },
  historicalCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 2,
  },
  historicalCardTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  historicalCardText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  historicalProvenanceText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
  },
  reviewSummaryCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs + 2,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  reviewLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    width: '35%',
  },
  reviewValue: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '600',
    flex: 1,
  },
  rolePreviewContainer: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  rolePreviewHeading: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  rolePreviewSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  roleTabsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  roleCard: {
    flex: 1,
    minWidth: 180,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 3,
  },
  roleCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  roleCardTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  roleCardBody: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    lineHeight: 15,
  },
  stepBtnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  validationErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  validationErrorHeading: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.dangerText,
    marginBottom: 2,
  },
  validationErrorText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    lineHeight: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  draftPromptCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  draftPromptTitle: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  draftPromptDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  draftTimestampText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  modalDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: spacing.xs,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  fullAshaContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  fullAshaScroll: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  fullAshaSection: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  fullAshaHeading: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  fullAshaRow: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  fullAshaBodyText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  successContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
  },
  successCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    width: '100%',
    maxWidth: 520,
    alignItems: 'center',
    ...layout.cardShadow,
  },
  successIconBox: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.successBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  successHeading: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  successPatientName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.primaryDark,
    marginTop: 2,
  },
  successPatientMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  successSummaryBox: {
    width: '100%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    gap: spacing.xs,
  },
  successRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  successRowLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    width: '32%',
  },
  successRowVal: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
    flex: 1,
  },
  ashaNoticeBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  ashaNoticeTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  ashaNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    marginTop: 2,
  },
  syncNoticeRow: {
    marginTop: spacing.md,
  },
  syncNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
});
