/**
 * Doctor Clinical Consultation Workspace & 10-Second Case Snapshot — Experience 3.0.
 *
 * Design Objectives:
 *   1. 10-Second Case Snapshot before entering active consultation.
 *   2. Progressive Disclosure Accordion: Active section is expanded; completed sections collapse into clean 1-line summaries with "Edit >".
 *   3. Back navigation safety modal ("Leave consultation? Your draft is saved locally.").
 *   4. Fast Medication authoring (presets + custom modal).
 *   5. Explicit Closed-Loop ASHA Handoff Card.
 *   6. Review Summary with actionable missing field alerts.
 *   7. Silent SQLite Draft Autosave & interruption recovery.
 *
 * Aligned with Architecture.md §10, §11, PRD.md §10, §11, and Doctor Experience 3.0 Specs.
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
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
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
import { diagnosticService } from '../../diagnostics/services/diagnosticService';
import { referralStateMachine } from '../../referral/services/referralStateMachine';
import { DoctorReferralRoutingModal } from '../../referral/components/DoctorReferralRoutingModal';
import { useSessionStore } from '../../../core/sessionStore';
import { useResponsive } from '../../../core/responsive';
import {
  Referral,
  Patient,
  PrescriptionItem,
  Vitals,
  ConsultationDraft,
  CareEpisode,
  AccessBarrier,
  DiagnosticTest,
  DiagnosticOrder,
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

const COMMON_DIAGNOSES = [
  'Essential Hypertension (I10)',
  'Acute Bronchitis / Respiratory Infection',
  'Type 2 Diabetes Mellitus',
  'Acute Gastroenteritis with Dehydration',
  'Suspected Angina Pectoris / Ischemia',
  'Severe Iron Deficiency Anemia',
  'Musculoskeletal Pain / Osteoarthritis',
  'Febrile Illness Under Evaluation',
];

const ESSENTIAL_MED_PRESETS: PrescriptionItem[] = [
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
    title: 'Random / Fasting Blood Glucose Check',
    defaultDays: 7,
    instructions: 'Check morning fasting blood sugar. Note dietary intake before test.',
  },
  {
    type: 'MEDICINE_COMPLIANCE',
    title: 'Medication Adherence Verification',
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

export const DoctorConsultationWorkspaceScreen: React.FC<DoctorConsultationWorkspaceScreenProps> = ({
  referral: initialReferral,
  patient,
  careEpisodeId,
  onNavigateToTeleconsultation,
  onBack,
  onConsultationCompleted,
}) => {
  const { isDesktop, isTablet } = useResponsive();
  const isWideScreen = isDesktop || isTablet;

  const doctorId = useSessionStore((state) => state.userId) || 'doctor_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_hospital_queue';

  const isDirectIntake = !initialReferral;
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
      reason: 'Direct Walk-In Consultation',
      status: 'In Consultation',
      statusHistory: [],
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    [patient.id, doctorId, assignedFacility]
  );

  const [currentReferral, setCurrentReferral] = useState<Referral>(initialReferral || defaultDirectReferral);
  const [latestVitals, setLatestVitals] = useState<Vitals | null>(null);
  const [activeCareEpisode, setActiveCareEpisode] = useState<CareEpisode | null>(null);
  const [accessBarriers, setAccessBarriers] = useState<AccessBarrier[]>([]);
  const [availableTests, setAvailableTests] = useState<DiagnosticTest[]>([]);
  const [orderedInvestigations, setOrderedInvestigations] = useState<DiagnosticOrder[]>([]);
  const [isInvestigationModalVisible, setIsInvestigationModalVisible] = useState(false);
  const [selectedTestId, setSelectedTestId] = useState('');
  const [investigationIndication, setInvestigationIndication] = useState('');
  const [isOrderingInvestigation, setIsOrderingInvestigation] = useState(false);
  const [delegatedTasks, setDelegatedTasks] = useState<DelegatedAshaTaskInput[]>([]);
  const [patientAshaTasks, setPatientAshaTasks] = useState<AshaTask[]>([]);

  const [activeStep, setActiveStep] = useState<number>(isDirectIntake ? 2 : 1); // 1: Snapshot, 2: Assessment, 3: Diagnosis, 4: Treatment, 5: Follow-up, 6: Review
  const [consultationMode, setConsultationMode] = useState<'in_person' | 'telemedicine'>('in_person');

  // Clinical Consultation Fields
  const [assessment, setAssessment] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [customDiagnosisInput, setCustomDiagnosisInput] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [medications, setMedications] = useState<PrescriptionItem[]>([]);
  const [attachedDocument, setAttachedDocument] = useState<DocumentCaptureResult | null>(null);
  const [followUpRequired, setFollowUpRequired] = useState<boolean>(true);
  const [followUpInterval, setFollowUpInterval] = useState<string>('1 week');
  const [followUpNotes, setFollowUpNotes] = useState('');

  // Draft state & Autosave
  const [draftPromptVisible, setDraftPromptVisible] = useState(false);
  const [existingDraft, setExistingDraft] = useState<ConsultationDraft | null>(null);
  const [lastSavedTimestamp, setLastSavedTimestamp] = useState<string>('Just now');
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);

  // Modals & Sub-states
  const [isRoutingModalVisible, setIsRoutingModalVisible] = useState(false);
  const [isMedModalVisible, setIsMedModalVisible] = useState(false);
  const [isRejectModalVisible, setIsRejectModalVisible] = useState(false);
  const [rejectReason, setRejectReason] = useState('Capacity unavailable');
  const [customRejectNote, setCustomRejectNote] = useState('');
  const [medName, setMedName] = useState('');
  const [medDose, setMedDose] = useState('500 mg');
  const [medFreq, setMedFreq] = useState('1-0-1');
  const [medDuration, setMedDuration] = useState('5');
  const [medInstructions, setMedInstructions] = useState('Take after food');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [completionSuccessData, setCompletionSuccessData] = useState<{
    diagnosis: string;
    treatment: string;
    followUp: string;
    documentAttached?: boolean;
  } | null>(null);

  // Load Patient Clinical Context (Latest Vitals), Care Episode, Diagnostics, & Draft
  useEffect(() => {
    async function loadInitialContext() {
      try {
        const vitalsList = await encounterRepository.getVitalsByPatient(patient.id);
        if (vitalsList.length > 0) {
          setLatestVitals(vitalsList[0]);
        }

        // Load active Care Episode and access barriers
        const ep = careEpisodeId
          ? await careEpisodeRepository.getEpisodeById(careEpisodeId)
          : await careEpisodeRepository.getActiveEpisodeForPatient(patient.id);
        if (ep) {
          setActiveCareEpisode(ep);
          setAccessBarriers(ep.accessBarriers || []);
        }

        // Load diagnostic catalog and patient's active orders
        const tests = await diagnosticService.getCatalog();
        setAvailableTests(tests);
        const orders = await diagnosticService.getPatientOrders(patient.id);
        setOrderedInvestigations(orders);

        // Load existing ASHA tasks for this patient
        const existingTasks = await ashaTaskRepository.getTasksForPatient(patient.id);
        setPatientAshaTasks(existingTasks);

        // Check if previous draft exists
        const draft = await consultationDraftRepository.getDraft(currentReferral.id);
        if (draft && (draft.assessment || draft.diagnosis || draft.treatmentPlan)) {
          setExistingDraft(draft);
          setDraftPromptVisible(true);
        }
      } catch (err) {
        logger.error('DoctorConsultationWorkspaceScreen', 'Failed to load initial context', { error: String(err) });
      }
    }
    loadInitialContext();
  }, [patient.id, currentReferral.id, careEpisodeId]);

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
          assessment: overrides?.assessment ?? assessment,
          diagnosis: overrides?.diagnosis ?? diagnosis,
          customDiagnosisInput: overrides?.customDiagnosisInput ?? customDiagnosisInput,
          treatmentPlan: overrides?.treatmentPlan ?? treatmentPlan,
          medications: overrides?.medications ?? medications,
          followUpRequired: overrides?.followUpRequired ?? followUpRequired,
          followUpInterval: overrides?.followUpInterval ?? followUpInterval,
          followUpNotes: overrides?.followUpNotes ?? followUpNotes,
          activeStep: overrides?.activeStep ?? activeStep,
          lastSavedAt: now.toISOString(),
          attachedDocument: overrides?.attachedDocument !== undefined ? overrides.attachedDocument : attachedDocument,
        };

        await consultationDraftRepository.saveDraft(draftPayload);
        setLastSavedTimestamp(timeStr);
      } catch (err) {
        logger.error('DoctorConsultationWorkspaceScreen', 'Draft autosave error', { error: String(err) });
      }
    },
    [currentReferral.id, patient.id, doctorId, assessment, diagnosis, customDiagnosisInput, treatmentPlan, medications, attachedDocument, followUpRequired, followUpInterval, followUpNotes, activeStep]
  );

  // Apply restored draft
  const handleResumeDraft = () => {
    if (existingDraft) {
      setAssessment(existingDraft.assessment || '');
      setDiagnosis(existingDraft.diagnosis || '');
      setCustomDiagnosisInput(existingDraft.customDiagnosisInput || '');
      setTreatmentPlan(existingDraft.treatmentPlan || '');
      setMedications(existingDraft.medications || []);
      setAttachedDocument(existingDraft.attachedDocument || null);
      setFollowUpRequired(existingDraft.followUpRequired ?? true);
      setFollowUpInterval(existingDraft.followUpInterval || '1 week');
      setFollowUpNotes(existingDraft.followUpNotes || '');
      setActiveStep(existingDraft.activeStep || 2);
    }
    setDraftPromptVisible(false);
  };

  // Discard draft
  const handleDiscardDraft = async () => {
    await consultationDraftRepository.deleteDraft(currentReferral.id);
    setExistingDraft(null);
    setDraftPromptVisible(false);
  };

  // Handle Safe Back Navigation
  useEffect(() => {
    const onBackPress = () => {
      handleSafeBack();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [assessment, diagnosis, customDiagnosisInput, treatmentPlan, medications]);

  const handleSafeBack = () => {
    if (assessment || diagnosis || customDiagnosisInput || treatmentPlan || medications.length > 0) {
      setLeaveModalVisible(true);
    } else {
      onBack();
    }
  };

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientSubtitle = `${patient.demographics.age} yrs · ${patient.demographics.gender === 'male' ? 'Male' : patient.demographics.gender === 'female' ? 'Female' : 'Other'} · ${patient.demographics.village}`;

  // Query Centralized State Machine for Allowed Actions
  const availableActions = referralStateMachine.getAvailableReferralActions(currentReferral, {
    id: doctorId,
    role: 'doctor',
    facilityId: assignedFacility,
  });

  // Action Dispatcher
  const handleActionPress = async (actionType: string) => {
    if (actionType === 'ACCEPT') {
      setIsSubmitting(true);
      try {
        const res = await referralRepository.acceptReferralWithLock(
          currentReferral.id,
          doctorId,
          assignedFacility,
          `Referral accepted by Dr. ${doctorId}`
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
          Alert.alert('Referral Accepted', `${fullName} is now assigned to you.`);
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
          setActiveStep(2); // Move to Assessment
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleConfirmReject = async () => {
    const finalReason = customRejectNote.trim()
      ? `${rejectReason}: ${customRejectNote.trim()}`
      : rejectReason;

    setIsSubmitting(true);
    try {
      const res = await referralRepository.rejectReferral(
        currentReferral.id,
        doctorId,
        finalReason,
        assignedFacility
      );
      if (res.success) {
        setIsRejectModalVisible(false);
        Alert.alert('Referral Rejected', 'Case has been rejected with documented rationale.', [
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

  // Investigation Order Action
  const handleOrderInvestigation = async () => {
    if (!selectedTestId) {
      Alert.alert('Validation', 'Please select a laboratory or radiological test.');
      return;
    }
    const test = availableTests.find((t) => t.id === selectedTestId);
    if (!test) return;

    setIsOrderingInvestigation(true);
    try {
      const order = await diagnosticService.orderTest({
        patientId: patient.id,
        testId: test.id,
        testName: test.name,
        orderedBy: doctorId,
        orderingFacilityId: assignedFacility,
        destinationFacilityId: assignedFacility,
        clinicalIndication: investigationIndication.trim() || (diagnosis || customDiagnosisInput) || 'Clinical investigation',
        urgency: currentReferral.urgency === 'emergency' ? 'emergency' : currentReferral.urgency === 'urgent' ? 'urgent' : 'routine',
      });

      setOrderedInvestigations((prev) => [order, ...prev]);
      setIsInvestigationModalVisible(false);
      setSelectedTestId('');
      setInvestigationIndication('');
      Alert.alert('Investigation Ordered', `${test.name} has been dispatched to laboratory queue.`);
    } catch (err) {
      Alert.alert('Error', `Failed to order investigation: ${String(err)}`);
    } finally {
      setIsOrderingInvestigation(false);
    }
  };

  // Delegated ASHA Task Toggle
  const handleToggleAshaTask = (preset: typeof COMMON_ASHA_TASKS[0]) => {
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

  // Complete Consultation Action (Atomic Transaction)
  const handleCompleteConsultation = async () => {
    setValidationErrors([]);

    const finalDiagnosis = (diagnosis || customDiagnosisInput).trim();
    const finalTreatmentPlan = treatmentPlan.trim() || (medications.length > 0 ? 'Prescription authored' : '');

    // Centralized Validation Engine Check
    const validation = referralStateMachine.validateConsultationCompletion({
      clinicalAssessment: assessment,
      diagnosis: finalDiagnosis,
      treatmentPlan: finalTreatmentPlan,
      medications,
      followUpInterval: followUpRequired ? followUpInterval : undefined,
    });

    if (!validation.isValid) {
      setValidationErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    try {
      logger.info('DoctorConsultationWorkspaceScreen', 'Completing clinical consultation atomically', {
        referralId: initialReferral ? currentReferral.id : undefined,
        patientId: patient.id,
      });

      // Execute Single Unified Atomic Transaction
      const result = await consultationService.completeConsultation({
        patientId: patient.id,
        referralId: initialReferral ? currentReferral.id : undefined,
        careEpisodeId: activeCareEpisode?.id || careEpisodeId,
        doctorId,
        facilityId: assignedFacility,
        mode: consultationMode,
        finalDiagnosis,
        finalTreatmentPlan,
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
        followUpNotes,
        ashaTasks: delegatedTasks,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to complete consultation atomically.');
      }

      // Show Calm Confirmation State
      setCompletionSuccessData({
        diagnosis: finalDiagnosis,
        treatment: finalTreatmentPlan,
        followUp: followUpRequired ? followUpInterval : 'No follow-up required',
        documentAttached: Boolean(attachedDocument),
      });
    } catch (err) {
      logger.error('DoctorConsultationWorkspaceScreen', 'Failed to complete consultation', { error: String(err) });
      Alert.alert('Submission Error', 'Failed to save consultation. Your local draft has been safely retained.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isConsultingState = true;

  const finalDiagnosisDisplay = (diagnosis || customDiagnosisInput).trim();

  // If completed successfully, show calm confirmation screen
  if (completionSuccessData) {
    return (
      <AppShell>
        <AppHeader
          title="Consultation Completed"
          subtitle={fullName}
          variant="page"
          onBack={onConsultationCompleted}
        />
        <ScreenContainer>
          <View style={[styles.contentContainer, styles.successContainer]}>
            <View style={styles.successCard}>
              <View style={styles.successIconBox}>
                <AppIcon name="check" size="md" color={colors.success} />
              </View>

              <Text style={styles.successHeading}>✓ Consultation Completed</Text>
              <Text style={styles.successPatientName}>{fullName}</Text>
              <Text style={styles.successPatientMeta}>{patientSubtitle}</Text>

              <View style={styles.successSummaryBox}>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Diagnosis:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.diagnosis}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Treatment:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.treatment}</Text>
                </View>
                <View style={styles.successRow}>
                  <Text style={styles.successRowLabel}>Follow-up:</Text>
                  <Text style={styles.successRowVal}>{completionSuccessData.followUp}</Text>
                </View>
                {completionSuccessData.documentAttached ? (
                  <View style={styles.successRow}>
                    <Text style={styles.successRowLabel}>Prescription Doc:</Text>
                    <Text style={[styles.successRowVal, { color: colors.successText, fontWeight: '700' }]}>
                      ✓ Photo attached & encrypted
                    </Text>
                  </View>
                ) : null}
                {followUpRequired ? (
                  <View style={styles.ashaNoticeBox}>
                    <Text style={styles.ashaNoticeTitle}>ASHA CLOSED-LOOP HANDOFF</Text>
                    <Text style={styles.ashaNoticeText}>
                      Follow-up instructions dispatched to village ASHA worker for home monitoring.
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.syncNoticeRow}>
                <Text style={styles.syncNoticeText}>Saved locally · Pending cloud synchronization</Text>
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

  const effectiveUrgency = (
    currentReferral.urgency && currentReferral.urgency !== 'routine'
      ? currentReferral.urgency
      : (latestVitals && ((latestVitals.systolicBp && latestVitals.systolicBp >= 180) || (latestVitals.spO2 && latestVitals.spO2 < 90))) ||
        (currentReferral.reason && currentReferral.reason.toLowerCase().includes('cardiac'))
      ? 'emergency'
      : currentReferral.urgency || 'routine'
  ).toLowerCase();

  return (
    <AppShell>
      <AppHeader
        title={fullName}
        subtitle={`Case: ${effectiveUrgency.toUpperCase()} · ${patientSubtitle}`}
        onBack={handleSafeBack}
        backAccessibilityLabel="Return to consultation queue"
      />

      <ScreenContainer hasStickyBottom>
        <View style={styles.contentContainer}>
          {/* ========================================================= */}
          {/* 1. 10-SECOND CLINICAL CASE SNAPSHOT (BEFORE WORKSPACE) */}
          {/* ========================================================= */}
          {!isConsultingState ? (
            <View style={styles.snapshotCard}>
              <View style={styles.snapshotHeaderRow}>
                <View style={styles.snapshotTitleGroup}>
                  <AppIcon name="medical" size="sm" color={colors.primaryDark} />
                  <View>
                    <Text style={styles.snapshotTitle}>Patient Case Snapshot</Text>
                    <Text style={styles.snapshotSub}>Referred from {currentReferral.fromFacility}</Text>
                  </View>
                </View>

                <StatusBadge
                  label={effectiveUrgency.toUpperCase()}
                  variant={
                    effectiveUrgency === 'emergency'
                      ? 'error'
                      : effectiveUrgency === 'urgent'
                      ? 'warning'
                      : 'info'
                  }
                  size="sm"
                />
              </View>

              {/* Patient & Indication */}
              <View style={styles.snapshotSection}>
                <Text style={styles.snapshotSectionLabel}>PATIENT</Text>
                <Text style={styles.snapshotMainText}>{fullName}</Text>
                <Text style={styles.snapshotSubText}>{patientSubtitle}</Text>
              </View>

              <View style={styles.snapshotSection}>
                <Text style={styles.snapshotSectionLabel}>REASON FOR REFERRAL</Text>
                <Text style={styles.snapshotReasonText}>{currentReferral.reason}</Text>
              </View>

              {/* Latest Recorded Physiological Vitals */}
              {latestVitals ? (
                <View style={styles.snapshotSection}>
                  <Text style={styles.snapshotSectionLabel}>LATEST VITALS</Text>
                  <View style={styles.vitalsSummaryRow}>
                    <View style={styles.vitalTile}>
                      <Text style={styles.vitalLabel}>BP</Text>
                      <Text style={styles.vitalValue}>
                        {latestVitals.systolicBp || '--'}/{latestVitals.diastolicBp || '--'}
                      </Text>
                      <Text style={styles.vitalUnit}>mmHg</Text>
                    </View>

                    <View style={styles.vitalTile}>
                      <Text style={styles.vitalLabel}>Pulse</Text>
                      <Text style={styles.vitalValue}>{latestVitals.heartRate || '--'}</Text>
                      <Text style={styles.vitalUnit}>bpm</Text>
                    </View>

                    <View style={styles.vitalTile}>
                      <Text style={styles.vitalLabel}>SpO₂</Text>
                      <Text style={styles.vitalValue}>{latestVitals.spO2 || '--'}</Text>
                      <Text style={styles.vitalUnit}>%</Text>
                    </View>

                    <View style={styles.vitalTile}>
                      <Text style={styles.vitalLabel}>Temp</Text>
                      <Text style={styles.vitalValue}>
                        {latestVitals.temperatureFahrenheit ? `${latestVitals.temperatureFahrenheit}°` : '--'}
                      </Text>
                      <Text style={styles.vitalUnit}>°F</Text>
                    </View>
                  </View>
                </View>
              ) : null}

              {/* Timing & Origin */}
              <View style={styles.snapshotTimingRow}>
                <Text style={styles.timingItemText}>
                  Referred: {new Date(currentReferral.createdAt).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
                <Text style={styles.timingItemText}>
                  Status: {currentReferral.status}
                </Text>
              </View>

              {/* Care Modality Selector */}
              <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm }}>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: spacing.xs,
                    alignItems: 'center',
                    borderRadius: layout.borderRadiusSm,
                    backgroundColor: consultationMode === 'in_person' ? colors.primaryLight : colors.surfaceSubtle,
                    borderWidth: 1,
                    borderColor: consultationMode === 'in_person' ? colors.primary : colors.borderSubtle,
                  }}
                  onPress={() => setConsultationMode('in_person')}
                >
                  <Text
                    style={[
                      typography.captionBold,
                      { color: consultationMode === 'in_person' ? colors.primaryDark : colors.textSecondary },
                    ]}
                  >
                    In-Person Care
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: spacing.xs,
                    alignItems: 'center',
                    borderRadius: layout.borderRadiusSm,
                    backgroundColor: consultationMode === 'telemedicine' ? colors.primaryLight : colors.surfaceSubtle,
                    borderWidth: 1,
                    borderColor: consultationMode === 'telemedicine' ? colors.primary : colors.borderSubtle,
                  }}
                  onPress={() => setConsultationMode('telemedicine')}
                >
                  <Text
                    style={[
                      typography.captionBold,
                      { color: consultationMode === 'telemedicine' ? colors.primaryDark : colors.textSecondary },
                    ]}
                  >
                    Telemedicine Care
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Action Bar */}
              {availableActions.length > 0 ? (
                <View style={styles.snapshotActionRow}>
                  {availableActions.map((action) => (
                    <AppButton
                      key={action.type}
                      title={action.label}
                      size="md"
                      variant={action.variant || (action.isPrimary ? 'primary' : 'outline')}
                      onPress={() => handleActionPress(action.type)}
                      isLoading={isSubmitting}
                      style={{ flex: 1 }}
                    />
                  ))}
                </View>
              ) : (
                <View style={{ gap: spacing.xs }}>
                  <View style={styles.noActionNotice}>
                    <Text style={styles.noActionNoticeText}>
                      {currentReferral.status === 'Created'
                        ? 'Referral created · Awaiting routing to facility'
                        : `Assigned to ${currentReferral.toFacility}`}
                    </Text>
                  </View>
                  {currentReferral.status === 'Created' && (
                    <AppButton
                      title="Route Patient to Facility"
                      size="md"
                      variant="primary"
                      onPress={() => setIsRoutingModalVisible(true)}
                      style={{ width: '100%' }}
                    />
                  )}
                </View>
              )}

              {onNavigateToTeleconsultation && (
                <View style={{ marginTop: spacing.sm }}>
                  <AppButton
                    title="Launch Video / Voice Teleconsultation"
                    size="md"
                    variant="outline"
                    onPress={() => onNavigateToTeleconsultation(patient, currentReferral)}
                    style={{ width: '100%' }}
                  />
                </View>
              )}
            </View>
          ) : (
            /* ========================================================= */
            /* 2. CLINICAL WORKSPACE WITH PROGRESSIVE ACCORDION */
            /* ========================================================= */
            <View style={isWideScreen ? styles.workstationGrid : styles.mobileWorkspace}>
              {/* LEFT PANEL: Patient Summary (Desktop/Tablet) */}
              {isWideScreen ? (
                <View style={styles.sideContextPanel}>
                  <View style={styles.contextCard}>
                    <Text style={styles.contextHeading}>PATIENT SUMMARY</Text>
                    <Text style={styles.contextPatientName}>{fullName}</Text>
                    <Text style={styles.contextPatientMeta}>{patientSubtitle}</Text>

                    <View style={styles.contextDivider} />

                    <Text style={styles.contextHeading}>REFERRAL INDICATION</Text>
                    <Text style={styles.contextReasonText}>{currentReferral.reason}</Text>

                    {latestVitals ? (
                      <>
                        <View style={styles.contextDivider} />
                        <Text style={styles.contextHeading}>LATEST VITALS</Text>
                        <View style={styles.sideVitalsList}>
                          <Text style={styles.sideVitalItem}>BP: <Text style={styles.sideVitalVal}>{latestVitals.systolicBp || '--'}/{latestVitals.diastolicBp || '--'} mmHg</Text></Text>
                          <Text style={styles.sideVitalItem}>Pulse: <Text style={styles.sideVitalVal}>{latestVitals.heartRate || '--'} bpm</Text></Text>
                          <Text style={styles.sideVitalItem}>SpO₂: <Text style={styles.sideVitalVal}>{latestVitals.spO2 || '--'}%</Text></Text>
                        </View>
                      </>
                    ) : null}
                  </View>
                </View>
              ) : null}

              {/* MAIN PANEL: Progressive Clinical Sections */}
              <View style={styles.mainConsultPanel}>
                {/* Mobile Top Context Ribbon */}
                {!isWideScreen ? (
                  <View style={styles.mobileRibbonCard}>
                    <View style={styles.mobileRibbonHeader}>
                      <Text style={styles.mobileRibbonName}>{fullName} · {patient.demographics.age}{patient.demographics.gender === 'male' ? 'M' : 'F'}</Text>
                      <StatusBadge
                        label={currentReferral.urgency?.toUpperCase() || 'ROUTINE'}
                        variant={currentReferral.urgency === 'emergency' ? 'error' : 'warning'}
                        size="sm"
                      />
                    </View>
                    <Text style={styles.mobileRibbonReason} numberOfLines={1}>{currentReferral.reason}</Text>
                  </View>
                ) : null}

                {/* 10-Second Frontline ASHA Handoff & Access Barriers Banner */}
                <View style={styles.ashaHandoffBanner}>
                  <View style={styles.ashaHandoffBannerHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                      <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                      <Text style={styles.ashaHandoffBannerTitle}>10-Second Frontline Handoff</Text>
                      {isDirectIntake && (
                        <View style={styles.walkinBadge}>
                          <Text style={styles.walkinBadgeText}>Direct Walk-In Intake</Text>
                        </View>
                      )}
                    </View>
                    <StatusBadge
                      label={currentReferral.urgency?.toUpperCase() || 'ROUTINE'}
                      variant={currentReferral.urgency === 'emergency' ? 'error' : currentReferral.urgency === 'urgent' ? 'warning' : 'info'}
                      size="sm"
                    />
                  </View>

                  {/* Physiological Vitals Quick-Read */}
                  {latestVitals ? (
                    <View style={styles.handoffVitalsRow}>
                      <View style={styles.handoffVitalChip}>
                        <Text style={styles.handoffVitalLabel}>BP</Text>
                        <Text style={[styles.handoffVitalValue, latestVitals.systolicBp && latestVitals.systolicBp >= 140 ? { color: colors.danger } : {}]}>
                          {latestVitals.systolicBp || '--'}/{latestVitals.diastolicBp || '--'}
                        </Text>
                      </View>
                      <View style={styles.handoffVitalChip}>
                        <Text style={styles.handoffVitalLabel}>Pulse</Text>
                        <Text style={styles.handoffVitalValue}>{latestVitals.heartRate || '--'} bpm</Text>
                      </View>
                      <View style={styles.handoffVitalChip}>
                        <Text style={styles.handoffVitalLabel}>SpO₂</Text>
                        <Text style={[styles.handoffVitalValue, latestVitals.spO2 && latestVitals.spO2 < 95 ? { color: colors.danger } : {}]}>
                          {latestVitals.spO2 || '--'}%
                        </Text>
                      </View>
                      <View style={styles.handoffVitalChip}>
                        <Text style={styles.handoffVitalLabel}>Temp</Text>
                        <Text style={styles.handoffVitalValue}>
                          {latestVitals.temperatureFahrenheit ? `${latestVitals.temperatureFahrenheit}°F` : '--'}
                        </Text>
                      </View>
                      {latestVitals.bloodGlucoseMgDl ? (
                        <View style={styles.handoffVitalChip}>
                          <Text style={styles.handoffVitalLabel}>Sugar</Text>
                          <Text style={styles.handoffVitalValue}>{latestVitals.bloodGlucoseMgDl} mg/dL</Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {/* Captured Access Barriers (Travel burden, transport, cost, unavailability) */}
                  {accessBarriers.length > 0 && (
                    <View style={styles.handoffBarriersRow}>
                      <Text style={styles.handoffBarriersLabel}>Access Barriers:</Text>
                      <View style={styles.handoffBarrierChips}>
                        {accessBarriers.map((b, idx) => (
                          <View key={idx} style={styles.barrierBadge}>
                            <Text style={styles.barrierBadgeText}>
                              ⚠ {b.type.replace(/_/g, ' ')} {b.distanceKm ? `(${b.distanceKm} km)` : ''}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                </View>

                {/* Progress Stepper Bar */}
                <View style={styles.progressStepperBar}>
                  {[
                    { step: 2, label: 'Assessment', isDone: !!assessment },
                    { step: 3, label: 'Diagnosis', isDone: !!finalDiagnosisDisplay },
                    { step: 4, label: 'Treatment', isDone: !!treatmentPlan || medications.length > 0 },
                    { step: 5, label: 'Follow-up', isDone: !!followUpInterval },
                    { step: 6, label: 'Review', isDone: false },
                  ].map((s) => {
                    const isActive = activeStep === s.step;
                    return (
                      <TouchableOpacity
                        key={s.step}
                        style={[styles.stepperItem, isActive && styles.stepperItemActive]}
                        onPress={() => setActiveStep(s.step)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.stepperText, isActive && styles.stepperTextActive]}>
                          {s.isDone ? `✓ ${s.label}` : s.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Validation Errors Box */}
                {validationErrors.length > 0 && (
                  <View style={styles.validationErrorBox}>
                    <AppIcon name="warning" size="xs" color={colors.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.validationErrorHeading}>Please complete required fields:</Text>
                      {validationErrors.map((err, i) => (
                        <Text key={i} style={styles.validationErrorText}>• {err}</Text>
                      ))}
                    </View>
                  </View>
                )}

                {/* SECTION 2: Clinical Assessment & History */}
                {activeStep === 2 ? (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionHeading}>Clinical Assessment & History *</Text>
                    <Text style={styles.sectionDesc}>Document chief concern, history of present illness, and physical exam findings.</Text>

                    <AppTextInput
                      placeholder="e.g. Patient reports exertional dizziness for 3 days. Elevated BP (150/95). Heart sounds regular, no peripheral edema."
                      value={assessment}
                      onChangeText={(t) => {
                        setAssessment(t);
                        triggerAutoSave({ assessment: t });
                        if (validationErrors.length > 0) setValidationErrors([]);
                      }}
                      multiline
                      numberOfLines={4}
                      style={{ minHeight: 90, textAlignVertical: 'top' }}
                    />

                    <View style={styles.stepBtnRow}>
                      <Text style={styles.autosaveText}>Saved locally · {lastSavedTimestamp}</Text>
                      <AppButton
                        title="Next: Diagnosis →"
                        size="md"
                        onPress={() => setActiveStep(3)}
                      />
                    </View>
                  </View>
                ) : assessment ? (
                  <TouchableOpacity
                    style={styles.collapsedSummaryCard}
                    onPress={() => setActiveStep(2)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.collapsedSummaryLabel}>✓ ASSESSMENT</Text>
                      <Text style={styles.collapsedSummaryText} numberOfLines={1}>
                        {assessment}
                      </Text>
                    </View>
                    <Text style={styles.editLinkText}>Edit ›</Text>
                  </TouchableOpacity>
                ) : null}

                {/* SECTION 3: Provisional / Final Diagnosis */}
                {activeStep === 3 ? (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionHeading}>Provisional / Final Diagnosis *</Text>
                    <Text style={styles.sectionDesc}>Select common clinical indication or enter custom diagnosis.</Text>

                    <View style={styles.diagnosisChipsRow}>
                      {COMMON_DIAGNOSES.map((diag) => {
                        const isSelected = diagnosis === diag;
                        return (
                          <TouchableOpacity
                            key={diag}
                            style={[styles.diagChip, isSelected && styles.diagChipActive]}
                            onPress={() => {
                              setDiagnosis(diag);
                              setCustomDiagnosisInput('');
                              triggerAutoSave({ diagnosis: diag, customDiagnosisInput: '' });
                              if (validationErrors.length > 0) setValidationErrors([]);
                            }}
                            activeOpacity={0.7}
                          >
                            <Text style={[styles.diagChipText, isSelected && styles.diagChipTextActive]}>
                              {diag}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <AppTextInput
                      label="Or Enter Custom Diagnosis / ICD-10"
                      placeholder="e.g. Acute Coronary Syndrome"
                      value={customDiagnosisInput}
                      onChangeText={(t) => {
                        setCustomDiagnosisInput(t);
                        setDiagnosis('');
                        triggerAutoSave({ customDiagnosisInput: t, diagnosis: '' });
                        if (validationErrors.length > 0) setValidationErrors([]);
                      }}
                      leftIcon="medical"
                    />

                    <View style={styles.stepBtnRow}>
                      <AppButton
                        title="← Assessment"
                        variant="outline"
                        size="md"
                        onPress={() => setActiveStep(2)}
                      />
                      <AppButton
                        title="Next: Treatment →"
                        size="md"
                        onPress={() => setActiveStep(4)}
                      />
                    </View>
                  </View>
                ) : finalDiagnosisDisplay ? (
                  <TouchableOpacity
                    style={styles.collapsedSummaryCard}
                    onPress={() => setActiveStep(3)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.collapsedSummaryLabel}>✓ DIAGNOSIS</Text>
                      <Text style={styles.collapsedSummaryText} numberOfLines={1}>
                        {finalDiagnosisDisplay}
                      </Text>
                    </View>
                    <Text style={styles.editLinkText}>Edit ›</Text>
                  </TouchableOpacity>
                ) : null}

                {/* SECTION 4: Treatment & Management Plan */}
                {activeStep === 4 ? (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionHeading}>Treatment & Management Plan *</Text>
                    <Text style={styles.sectionDesc}>Document clinical advice, diet/lifestyle plan, and optional medications.</Text>

                    <AppTextInput
                      label="Clinical Advice & Management Plan"
                      placeholder="e.g. Advised low-sodium diet, hydration, and daily blood pressure recording."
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

                    {/* Prescription Quick Presets */}
                    <View style={styles.rxHeaderRow}>
                      <Text style={styles.presetLabel}>MEDICATIONS (OPTIONAL)</Text>
                      <AppButton
                        title="+ Add Medicine"
                        size="sm"
                        variant="outline"
                        onPress={() => setIsMedModalVisible(true)}
                      />
                    </View>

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

                    {/* Authored Medications */}
                    {medications.length > 0 && (
                      <View style={styles.medsList}>
                        {medications.map((item, idx) => (
                          <View key={`${item.medicineName}-${idx}`} style={styles.medCard}>
                            <View style={styles.medCardLeft}>
                              <Text style={styles.medNameText}>{item.medicineName} ({item.dosage})</Text>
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
                    )}

                    {/* Diagnostic Investigations Ordering */}
                    <View style={styles.investigationsSection}>
                      <View style={styles.rxHeaderRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                          <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                          <Text style={styles.presetLabel}>LAB & RADIOLOGY INVESTIGATIONS</Text>
                        </View>
                        <AppButton
                          title="+ Order Test"
                          size="sm"
                          variant="outline"
                          onPress={() => setIsInvestigationModalVisible(true)}
                        />
                      </View>

                      {orderedInvestigations.length > 0 ? (
                        <View style={styles.ordersList}>
                          {orderedInvestigations.map((ord) => (
                            <View key={ord.id} style={styles.investigationCard}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.investigationTestName}>{ord.testName}</Text>
                                <Text style={styles.investigationMeta}>
                                  {ord.clinicalIndication} · {ord.urgency.toUpperCase()}
                                </Text>
                              </View>
                              <StatusBadge
                                label={ord.status}
                                variant={ord.status === 'RESULT_AVAILABLE' ? 'success' : 'info'}
                                size="sm"
                              />
                            </View>
                          ))}
                        </View>
                      ) : (
                        <View style={styles.noInvestigationsCard}>
                          <Text style={styles.noInvestigationsText}>
                            No lab investigations ordered for this episode. Tap "+ Order Test" to order CBC, Sugar, ECG, X-Ray, etc.
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* Optional Prescription Document Capture */}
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

                    <View style={styles.stepBtnRow}>
                      <AppButton
                        title="← Diagnosis"
                        variant="outline"
                        size="md"
                        onPress={() => setActiveStep(3)}
                      />
                      <AppButton
                        title="Next: Follow-up →"
                        size="md"
                        onPress={() => setActiveStep(5)}
                      />
                    </View>
                  </View>
                ) : treatmentPlan || medications.length > 0 ? (
                  <TouchableOpacity
                    style={styles.collapsedSummaryCard}
                    onPress={() => setActiveStep(4)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.collapsedSummaryLabel}>✓ TREATMENT</Text>
                      <Text style={styles.collapsedSummaryText} numberOfLines={1}>
                        {treatmentPlan || `${medications.length} medicines prescribed`}
                      </Text>
                    </View>
                    <Text style={styles.editLinkText}>Edit ›</Text>
                  </TouchableOpacity>
                ) : null}

                {/* SECTION 5: Follow-up & Closed-Loop ASHA Handoff */}
                {activeStep === 5 ? (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionHeading}>Follow-up & Closed-Loop Care</Text>
                    <Text style={styles.sectionDesc}>Specify if post-consultation village follow-up is needed by ASHA worker.</Text>

                    {/* Follow-up Required Toggle */}
                    <View style={styles.followUpToggleRow}>
                      <Text style={styles.togglePromptText}>Follow-up required?</Text>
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

                    {followUpRequired ? (
                      <>
                        <View style={styles.intervalRow}>
                          {['3 days', '1 week', '2 weeks', 'Custom'].map((intvl) => {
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
                                <Text style={[styles.intervalChipText, isSelected && styles.intervalChipTextActive]}>
                                  {intvl}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        <AppTextInput
                          label="Instructions for Village ASHA Worker"
                          placeholder="e.g. Check BP during home visit. Escalate if systolic > 160."
                          value={followUpNotes}
                          onChangeText={(t) => {
                            setFollowUpNotes(t);
                            triggerAutoSave({ followUpNotes: t });
                          }}
                          multiline
                          numberOfLines={3}
                          style={{ minHeight: 65, textAlignVertical: 'top' }}
                        />

                        {/* Explicit ASHA Handoff Card */}
                        <View style={styles.ashaHandoffCard}>
                          <Text style={styles.ashaHandoffTitle}>FOLLOW-UP FOR ASHA</Text>
                          <Text style={styles.ashaHandoffDetail}>• Visit patient in: {followUpInterval}</Text>
                          <Text style={styles.ashaHandoffDetail}>• Check: BP, medication adherence, symptoms</Text>
                          <Text style={styles.ashaHandoffDetail}>• Escalate if: Symptoms worsen or BP elevated</Text>
                        </View>

                        {/* Delegated Village ASHA Tasks */}
                        <View style={styles.delegatedTasksContainer}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs }}>
                            <AppIcon name="home" size="xs" color={colors.primaryDark} />
                            <Text style={styles.delegatedTasksHeader}>DELEGATE CLINICAL TASKS TO ASHA</Text>
                          </View>
                          <Text style={styles.delegatedTasksSub}>
                            Select specific protocols to dispatch to village ASHA's worklist:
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
                              {delegatedTasks.length} task{delegatedTasks.length > 1 ? 's' : ''} will be dispatched upon completion
                            </Text>
                          )}

                          {patientAshaTasks.length > 0 && (
                            <View style={{ marginTop: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.borderLight }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 }}>
                                RECENT COMMUNITY ASHA ACTIONS:
                              </Text>
                              {patientAshaTasks.slice(0, 3).map((task) => (
                                <View key={task.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 }}>
                                  <Text style={{ fontSize: 12, color: colors.textPrimary, flex: 1 }} numberOfLines={1}>
                                    • {task.title}
                                  </Text>
                                  <Text style={{ fontSize: 10, fontWeight: '600', color: task.status === 'COMPLETED' ? colors.success : colors.warning }}>
                                    {task.status}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                      </>
                    ) : (
                      <View style={styles.noFollowUpNotice}>
                        <Text style={styles.noFollowUpNoticeText}>
                          ✓ Case will be completed directly upon final review. No village visit scheduled.
                        </Text>
                      </View>
                    )}

                    <View style={styles.stepBtnRow}>
                      <AppButton
                        title="← Treatment"
                        variant="outline"
                        size="md"
                        onPress={() => setActiveStep(4)}
                      />
                      <AppButton
                        title="Next: Review →"
                        size="md"
                        onPress={() => setActiveStep(6)}
                      />
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.collapsedSummaryCard}
                    onPress={() => setActiveStep(5)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.collapsedSummaryLabel}>✓ FOLLOW-UP</Text>
                      <Text style={styles.collapsedSummaryText} numberOfLines={1}>
                        {followUpRequired ? `${followUpInterval} · ASHA Handoff` : 'No follow-up required'}
                      </Text>
                    </View>
                    <Text style={styles.editLinkText}>Edit ›</Text>
                  </TouchableOpacity>
                )}

                {/* SECTION 6: Review Summary & Complete */}
                {activeStep === 6 && (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionHeading}>Ready to Complete</Text>
                    <Text style={styles.sectionDesc}>Review structured clinical record before closing consultation.</Text>

                    <View style={styles.reviewSummaryCard}>
                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Assessment:</Text>
                        <Text style={styles.reviewValue}>{assessment || '⚠ Missing'}</Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Diagnosis:</Text>
                        <Text style={styles.reviewValue}>{finalDiagnosisDisplay || '⚠ Missing'}</Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Treatment Plan:</Text>
                        <Text style={styles.reviewValue}>{treatmentPlan || '⚠ Missing'}</Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Medicines:</Text>
                        <Text style={styles.reviewValue}>
                          {medications.length > 0 ? `${medications.length} items authored` : 'Not prescribed'}
                        </Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Prescription Doc:</Text>
                        <Text style={styles.reviewValue}>
                          {attachedDocument ? 'Attached (1 photo)' : 'None (Structured Rx only)'}
                        </Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Follow-up:</Text>
                        <Text style={styles.reviewValue}>
                          {followUpRequired ? `${followUpInterval} · ASHA` : 'No follow-up'}
                        </Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>Lab Tests:</Text>
                        <Text style={styles.reviewValue}>
                          {orderedInvestigations.length > 0 ? `${orderedInvestigations.length} investigation(s) ordered` : 'None ordered'}
                        </Text>
                      </View>

                      <View style={styles.reviewRow}>
                        <Text style={styles.reviewLabel}>ASHA Tasks:</Text>
                        <Text style={styles.reviewValue}>
                          {delegatedTasks.length > 0 ? `${delegatedTasks.length} community task(s) delegated` : 'None delegated'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.stepBtnRow}>
                      <AppButton
                        title="← Follow-up"
                        variant="outline"
                        size="md"
                        onPress={() => setActiveStep(5)}
                      />
                      <AppButton
                        title="Complete Consultation"
                        size="md"
                        onPress={handleCompleteConsultation}
                        isLoading={isSubmitting}
                      />
                    </View>
                  </View>
                )}
              </View>

              {/* RIGHT PANEL: Consultation Actions (Desktop/Tablet) */}
              {isWideScreen ? (
                <View style={styles.sideActionPanel}>
                  <View style={styles.sideCard}>
                    <Text style={styles.sideCardTitle}>CONSULTATION PROGRESS</Text>

                    <View style={styles.sideProgressList}>
                      <Text style={styles.sideProgressItem}>
                        {assessment ? '✓' : '○'} Assessment
                      </Text>
                      <Text style={styles.sideProgressItem}>
                        {finalDiagnosisDisplay ? '✓' : '○'} Diagnosis
                      </Text>
                      <Text style={styles.sideProgressItem}>
                        {treatmentPlan || medications.length > 0 ? '✓' : '○'} Treatment
                      </Text>
                      <Text style={styles.sideProgressItem}>
                        {followUpRequired ? `✓ Follow-up (${followUpInterval})` : '✓ No Follow-up'}
                      </Text>
                    </View>

                    <View style={styles.sideDivider} />

                    <Text style={styles.sideAutosaveText}>Saved locally · {lastSavedTimestamp}</Text>

                    <AppButton
                      title="Complete Consultation"
                      size="md"
                      onPress={handleCompleteConsultation}
                      isLoading={isSubmitting}
                      disabled={isSubmitting}
                      style={{ marginTop: spacing.sm }}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          )}
        </View>
      </ScreenContainer>

      {/* Sticky Primary Action Bar for Mobile */}
      {isConsultingState && !isWideScreen && (
        <KeyboardAwareActionFooter>
          <View style={styles.mobileStickyRow}>
            <Text style={styles.mobileStickySavedText}>Draft saved · {lastSavedTimestamp}</Text>
            <AppButton
              title={activeStep === 6 ? 'Complete Consultation' : 'Continue →'}
              size="md"
              onPress={() => {
                if (activeStep === 6) {
                  handleCompleteConsultation();
                } else {
                  setActiveStep((prev) => Math.min(prev + 1, 6));
                }
              }}
              isLoading={isSubmitting}
              style={{ flex: 1 }}
            />
          </View>
        </KeyboardAwareActionFooter>
      )}

      {/* Back Navigation Safety Modal */}
      <Modal visible={leaveModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.draftPromptCard}>
            <Text style={styles.draftPromptTitle}>Leave consultation?</Text>
            <Text style={styles.draftPromptDesc}>
              Your clinical draft is saved locally. You can resume anytime from the queue.
            </Text>

            <View style={styles.modalButtonRow}>
              <AppButton
                title="Stay"
                variant="outline"
                size="md"
                onPress={() => setLeaveModalVisible(false)}
                style={{ flex: 1 }}
              />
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
            <Text style={styles.draftPromptDesc}>
              An unsaved clinical draft for {fullName} was recovered.
            </Text>
            {existingDraft?.lastSavedAt ? (
              <Text style={styles.draftTimestampText}>
                Last saved: {new Date(existingDraft.lastSavedAt).toLocaleTimeString()}
              </Text>
            ) : null}

            <View style={styles.modalButtonRow}>
              <AppButton
                title="Discard Draft"
                variant="outline"
                size="md"
                onPress={handleDiscardDraft}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Resume"
                size="md"
                onPress={handleResumeDraft}
                style={{ flex: 1 }}
              />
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
            <AppButton
              title="Cancel"
              variant="outline"
              size="md"
              onPress={() => setIsRejectModalVisible(false)}
              style={{ flex: 1 }}
            />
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
        <Text style={styles.modalDesc}>
          Please select a clinical or operational reason for rejecting this referral.
        </Text>

        <View style={styles.diagnosisChipsRow}>
          {['Wrong facility', 'Capacity unavailable', 'Duplicate referral', 'Clinical reason', 'Other'].map((r) => {
            const isSelected = rejectReason === r;
            return (
              <TouchableOpacity
                key={r}
                style={[styles.diagChip, isSelected && styles.diagChipActive]}
                onPress={() => setRejectReason(r)}
              >
                <Text style={[styles.diagChipText, isSelected && styles.diagChipTextActive]}>{r}</Text>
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
            <AppButton
              title="Cancel"
              variant="outline"
              size="md"
              onPress={() => setIsMedModalVisible(false)}
              style={{ flex: 1 }}
            />
            <AppButton
              title="Add to Rx"
              size="md"
              onPress={handleAddCustomMedicine}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <AppTextInput
          label="Medicine Name *"
          placeholder="e.g. Telmisartan"
          value={medName}
          onChangeText={setMedName}
        />

        <AppTextInput
          label="Dosage Strength *"
          placeholder="e.g. 40 mg"
          value={medDose}
          onChangeText={setMedDose}
        />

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

      {/* Order Diagnostic Investigation Modal */}
      <KeyboardAwareModal
        visible={isInvestigationModalVisible}
        onClose={() => setIsInvestigationModalVisible(false)}
        title="Order Diagnostic Investigation"
        icon="medical"
        actions={
          <View style={styles.modalButtonRow}>
            <AppButton
              title="Cancel"
              variant="outline"
              size="md"
              onPress={() => setIsInvestigationModalVisible(false)}
              style={{ flex: 1 }}
            />
            <AppButton
              title="Confirm Order"
              size="md"
              onPress={handleOrderInvestigation}
              isLoading={isOrderingInvestigation}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <Text style={styles.modalDesc}>
          Select laboratory, point-of-care, or radiological investigation to dispatch:
        </Text>

        <ScrollView style={{ maxHeight: 220, marginBottom: spacing.sm }}>
          {availableTests.map((t) => {
            const isSelected = selectedTestId === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                style={[styles.testOptionCard, isSelected && styles.testOptionCardActive]}
                onPress={() => setSelectedTestId(t.id)}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.testOptionName, isSelected && styles.testOptionNameActive]}>
                    {t.name}
                  </Text>
                  <Text style={styles.testOptionDesc}>{t.description || t.category}</Text>
                </View>
                {isSelected && <AppIcon name="check" size="xs" color={colors.primaryDark} />}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <AppTextInput
          label="Clinical Indication / Notes"
          placeholder="e.g. Suspected acute exacerbation, check baseline CBC"
          value={investigationIndication}
          onChangeText={setInvestigationIndication}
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
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
  },
  snapshotCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.md,
  },
  snapshotHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  snapshotTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  snapshotTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  snapshotSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  snapshotSection: {
    gap: 2,
  },
  snapshotSectionLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  snapshotMainText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  snapshotSubText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  snapshotReasonText: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  vitalsSummaryRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  vitalTile: {
    flex: 1,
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
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 1,
  },
  vitalUnit: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textMuted,
  },
  snapshotTimingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.xs,
  },
  timingItemText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  snapshotActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  noActionNotice: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    alignItems: 'center',
  },
  noActionNoticeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  workstationGrid: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  mobileWorkspace: {
    gap: spacing.sm,
  },
  sideContextPanel: {
    width: 280,
  },
  sideActionPanel: {
    width: 250,
  },
  contextCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs + 2,
    ...layout.cardShadow,
  },
  contextHeading: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  contextPatientName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  contextPatientMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  contextReasonText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  contextDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: 4,
  },
  sideVitalsList: {
    gap: 4,
  },
  sideVitalItem: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  sideVitalVal: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  mainConsultPanel: {
    flex: 1,
    gap: spacing.sm,
  },
  sideCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
    ...layout.cardShadow,
  },
  sideCardTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  sideProgressList: {
    gap: 6,
  },
  sideProgressItem: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  sideDivider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  sideAutosaveText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  mobileRibbonCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 2,
  },
  mobileRibbonHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  mobileRibbonName: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  mobileRibbonReason: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textSecondary,
  },
  progressStepperBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusPill,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 2,
  },
  stepperItem: {
    flex: 1,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
  },
  stepperItemActive: {
    backgroundColor: colors.primaryDark,
  },
  stepperText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  stepperTextActive: {
    color: colors.textOnPrimary,
  },
  sectionContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
    ...layout.cardShadow,
  },
  collapsedSummaryCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  collapsedSummaryLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.successText,
    letterSpacing: 0.5,
  },
  collapsedSummaryText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '500',
    marginTop: 1,
  },
  editLinkText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  sectionHeading: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  sectionDesc: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  stepBtnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
  },
  autosaveText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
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
  diagnosisChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  diagChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  diagChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  diagChipText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  diagChipTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  rxHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  presetLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  presetsScroll: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingBottom: spacing.xs,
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
    marginTop: spacing.xs,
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
  followUpToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  togglePromptText: {
    ...typography.cardHeading,
    fontSize: 14,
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
    backgroundColor: colors.surfaceSubtle,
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
    marginVertical: spacing.xs,
  },
  intervalChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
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
  ashaHandoffCard: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    gap: 3,
  },
  ashaHandoffTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  ashaHandoffDetail: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 16,
  },
  noFollowUpNotice: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    marginVertical: spacing.xs,
  },
  noFollowUpNoticeText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textSecondary,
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
  mobileStickyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    width: '100%',
  },
  mobileStickySavedText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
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
  medModalCard: {
    width: '100%',
    maxWidth: 500,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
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
    width: '30%',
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
  ashaHandoffBanner: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.sm,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    ...layout.cardShadow,
  },
  ashaHandoffBannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  ashaHandoffBannerTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    letterSpacing: 0.3,
  },
  handoffVitalsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  handoffVitalChip: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.xs,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    minWidth: 55,
  },
  handoffVitalLabel: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.textSecondary,
  },
  handoffVitalValue: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  handoffBarriersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
    marginTop: 2,
  },
  handoffBarriersLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.warningText,
  },
  handoffBarrierChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  barrierBadge: {
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusPill,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  barrierBadgeText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.warningText,
    fontWeight: '600',
  },
  investigationsSection: {
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  ordersList: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  investigationCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  investigationTestName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  investigationMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  noInvestigationsCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderStyle: 'dashed',
  },
  noInvestigationsText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  delegatedTasksContainer: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  delegatedTasksHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  delegatedTasksSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  ashaTaskChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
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
  testOptionCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  testOptionCardActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  testOptionName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  testOptionNameActive: {
    color: colors.primaryDark,
  },
  testOptionDesc: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
