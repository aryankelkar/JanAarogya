/**
 * Doctor Referral Care Journey Detail Screen.
 * Displays comprehensive clinical progression, care team handoff, latest vitals,
 * and next-step actions without visual clutter.
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Referral 4.0 Specs.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, Modal, ScrollView } from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { LoadingSkeleton, ErrorState } from '../../../components/layout/StateViews';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { Referral, Patient, Vitals, PrescriptionSummary } from '../../../types/domain';
import { encounterRepository, referralRepository, followupRepository, patientRepository } from '../../../storage';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { PrescriptionDetailsScreen } from '../../patient/screens/PrescriptionDetailsScreen';
import { prescriptionSummaryService } from '../../../services/prescriptionSummaryService';
import { referralStateMachine } from '../services/referralStateMachine';
import { getCareJourneyConfig, CANONICAL_CARE_STEPS } from '../services/referralCareJourneyConfig';
import { DoctorReferralRoutingModal } from '../components/DoctorReferralRoutingModal';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export interface DoctorReferralDetailScreenProps {
  referral?: Referral;
  patient?: Patient;
  referralId?: string;
  onBack: () => void;
  onNavigateToConsultation?: (referral: Referral, patient: Patient) => void;
  onNavigateToTeleconsultation?: (patient: Patient, referral?: Referral) => void;
}

export const DoctorReferralDetailScreen: React.FC<DoctorReferralDetailScreenProps> = ({
  referral: initialReferral,
  patient: initialPatient,
  referralId,
  onBack,
  onNavigateToConsultation,
  onNavigateToTeleconsultation,
}) => {
  const session = useSessionStore();
  const doctorId = session.userId || 'doc_local';
  const assignedFacility = session.facilityId || 'fac_hospital_queue';

  const [currentReferral, setCurrentReferral] = useState<Referral | null>(initialReferral || null);
  const [currentPatient, setCurrentPatient] = useState<Patient | null>(initialPatient || null);
  const [isLoading, setIsLoading] = useState(!initialReferral || !initialPatient);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [careMode, setCareMode] = useState<'in_person' | 'telemedicine'>('in_person');
  const [latestVitals, setLatestVitals] = useState<Vitals | null>(null);
  const [followupDetails, setFollowupDetails] = useState<any | null>(null);
  const [showTechnicalAudit, setShowTechnicalAudit] = useState(false);
  const [isExecutingAction, setIsExecutingAction] = useState(false);
  const [isRoutingModalVisible, setIsRoutingModalVisible] = useState(false);
  const [isIntakeModalVisible, setIsIntakeModalVisible] = useState(false);
  const [latestRxSummary, setLatestRxSummary] = useState<PrescriptionSummary | null>(null);
  const [isDocViewerVisible, setIsDocViewerVisible] = useState<boolean>(false);
  const [isStructuredRxVisible, setIsStructuredRxVisible] = useState<boolean>(false);

  useEffect(() => {
    async function loadData() {
      try {
        let ref = initialReferral;
        if (!ref && referralId) {
          const found = await referralRepository.getById(referralId);
          if (!found) {
            setLoadError(`Referral "${referralId}" not found.`);
            setIsLoading(false);
            return;
          }
          ref = found;
          setCurrentReferral(found);
        }

        if (ref) {
          let pat = initialPatient;
          if (!pat) {
            const foundPat = await patientRepository.getById(ref.patientId);
            if (foundPat) {
              pat = foundPat;
              setCurrentPatient(foundPat);
            }
          }

          if (pat) {
            const vitalsList = await encounterRepository.getVitalsByPatient(pat.id);
            if (vitalsList.length > 0) {
              setLatestVitals(vitalsList[0]);
            }
            const followups = await followupRepository.getByPatientId(pat.id);
            if (followups.length > 0) {
              setFollowupDetails(followups[0]);
            }
            const rxSummaries = await prescriptionSummaryService.getSummariesForPatient(pat.id);
            if (rxSummaries.length > 0) {
              setLatestRxSummary(rxSummaries[0]);
            }
          }
        }
      } catch (err) {
        logger.error('DoctorReferralDetailScreen', 'Error loading context', { error: String(err) });
        setLoadError('Failed to load referral details.');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, [referralId, initialReferral, initialPatient]);

  if (isLoading) {
    return (
      <AppShell>
        <AppHeader title="Referral Detail" onBack={onBack} variant="page" />
        <ScreenContainer>
          <LoadingSkeleton count={3} type="card" />
        </ScreenContainer>
      </AppShell>
    );
  }

  if (loadError || !currentReferral || !currentPatient) {
    return (
      <AppShell>
        <AppHeader title="Referral Detail" onBack={onBack} variant="page" />
        <ScreenContainer>
          <ErrorState
            title="Referral Not Found"
            message={loadError || `Could not find referral details for identifier ${referralId || 'unknown'}.`}
            onRetry={onBack}
          />
        </ScreenContainer>
      </AppShell>
    );
  }

  const patient = currentPatient;
  const pName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const pMeta = `${patient.demographics.age} yrs · ${patient.demographics.gender === 'male' ? 'Male' : 'Female'} · ${patient.demographics.village}`;
  const careConfig = getCareJourneyConfig(currentReferral.status);

  const doctorFallbackEntry = currentReferral.statusHistory?.find(
    (h) => h.metadata?.routingResponsibility === 'doctor_fallback'
  );

  // Allowed actions from single authority
  const actions = referralStateMachine.getAvailableReferralActions(currentReferral, {
    id: doctorId,
    role: 'doctor',
    facilityId: assignedFacility,
  });
  const primaryAction = actions.find((a) => a.isPrimary) || actions[0];

  const handleActionPress = async (actionType: string) => {
    if (actionType === 'INTAKE_PATIENT') {
      setIsIntakeModalVisible(true);
      return;
    }

    if (actionType === 'ROUTE_PATIENT') {
      setIsRoutingModalVisible(true);
      return;
    }

    if (actionType === 'START_CONSULTATION' || actionType === 'CONTINUE_CONSULTATION') {
      if (currentReferral.status !== 'In Consultation') {
        setIsExecutingAction(true);
        try {
          const res = await referralRepository.updateStatus(
            currentReferral.id,
            'In Consultation',
            doctorId,
            'doctor',
            'Doctor initiated clinical consultation',
            assignedFacility
          );
          if (res.success && res.referral) {
            setCurrentReferral(res.referral);
            if (onNavigateToConsultation) {
              onNavigateToConsultation(res.referral, patient);
            }
          } else {
            if (onNavigateToConsultation) {
              onNavigateToConsultation(currentReferral, patient);
            }
          }
        } catch (err) {
          Alert.alert('Error', String(err));
        } finally {
          setIsExecutingAction(false);
        }
      } else {
        if (onNavigateToConsultation) {
          onNavigateToConsultation(currentReferral, patient);
        }
      }
      return;
    }

    if (actionType === 'COMPLETE_CARE') {
      setIsExecutingAction(true);
      try {
        const res = await referralRepository.updateStatus(
          currentReferral.id,
          'Completed',
          doctorId,
          'doctor',
          'Care marked completed after clinical follow-up review',
          assignedFacility
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
          Alert.alert('Care Completed', `Care journey for ${pName} has been marked as completed.`);
        } else {
          Alert.alert('Unable to Complete', res.error || 'Could not complete care.');
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsExecutingAction(false);
      }
      return;
    }

    if (actionType === 'ACCEPT') {
      setIsExecutingAction(true);
      try {
        const res = await referralRepository.acceptReferralWithLock(
          currentReferral.id,
          doctorId,
          assignedFacility,
          `Referral accepted by Dr. ${session.userName || doctorId}`
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
          Alert.alert('Referral Accepted', `${pName} is now assigned to you.`);
        } else {
          Alert.alert('Unable to Accept', res.error || 'Referral was claimed by another clinician.');
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsExecutingAction(false);
      }
    } else if (actionType === 'CONFIRM_ARRIVAL') {
      setIsExecutingAction(true);
      try {
        const res = await referralRepository.updateStatus(
          currentReferral.id,
          'Patient Reached',
          doctorId,
          'doctor',
          'Patient arrival confirmed at health facility',
          assignedFacility
        );
        if (res.success && res.referral) {
          setCurrentReferral(res.referral);
        }
      } catch (err) {
        Alert.alert('Error', String(err));
      } finally {
        setIsExecutingAction(false);
      }
    }
  };

  const formattedCreatedDate = new Date(currentReferral.createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isStructuredRxVisible && latestRxSummary) {
    return (
      <PrescriptionDetailsScreen
        prescriptionId={latestRxSummary.prescriptionId}
        patientName={pName}
        role="doctor"
        onBack={() => setIsStructuredRxVisible(false)}
      />
    );
  }

  return (
    <AppShell>
      <AppHeader
        title={pName}
        subtitle={`Care Journey · ${(currentReferral.urgency || 'routine').toUpperCase()}`}
        variant="page"
        onBack={onBack}
      />

      <ScreenContainer hasStickyBottom={!!primaryAction && currentReferral.status !== 'Completed'}>
        <View style={styles.container}>
          {/* 1. PATIENT SUMMARY & ROUTE */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View>
                <Text style={styles.patientName}>{pName}</Text>
                <Text style={styles.patientMeta}>{pMeta}</Text>
              </View>
              <StatusBadge
                label={(currentReferral.urgency || 'routine').toUpperCase()}
                variant={
                  currentReferral.urgency === 'emergency'
                    ? 'error'
                    : currentReferral.urgency === 'urgent'
                    ? 'warning'
                    : 'info'
                }
                size="sm"
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.routeBox}>
              <Text style={styles.sectionLabel}>FACILITY ROUTE</Text>
              <View style={styles.routeRow}>
                <Text style={styles.routeOrigin}>{currentReferral.fromFacility}</Text>
                <AppIcon name="arrow-forward" size="xs" color={colors.primary} />
                <Text style={styles.routeDest}>{currentReferral.toFacility}</Text>
              </View>
              <Text style={styles.createdDateText}>Referred on {formattedCreatedDate}</Text>
            </View>
          </View>

          {/* 2. CARE MODALITY SELECTOR & NEXT ACTION */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>CARE MODALITY & NEXT ACTION</Text>

            {/* Modality Segmented Controls */}
            <View style={styles.modalitySelectorRow}>
              <TouchableOpacity
                style={[
                  styles.modalityOption,
                  careMode === 'in_person' && styles.modalityOptionActive,
                ]}
                onPress={() => setCareMode('in_person')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.modalityOptionText,
                    careMode === 'in_person' && styles.modalityOptionTextActive,
                  ]}
                >
                  In-Person Care
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalityOption,
                  careMode === 'telemedicine' && styles.modalityOptionActive,
                ]}
                onPress={() => setCareMode('telemedicine')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.modalityOptionText,
                    careMode === 'telemedicine' && styles.modalityOptionTextActive,
                  ]}
                >
                  Telemedicine Care
                </Text>
              </TouchableOpacity>
            </View>

            {careMode === 'telemedicine' ? (
              <View style={styles.unroutedBox}>
                <Text style={styles.unroutedTitle}>Telemedicine Care Mode Selected</Text>
                <Text style={styles.unroutedSub}>
                  Initiate a real-time clinical teleconsultation session with the patient or frontline ASHA worker via audio/video.
                </Text>
                <View style={{ marginTop: spacing.sm }}>
                  <AppButton
                    title="Launch Video / Voice Teleconsultation"
                    variant="primary"
                    size="md"
                    onPress={() => {
                      if (onNavigateToTeleconsultation && patient) {
                        onNavigateToTeleconsultation(patient, currentReferral);
                      } else {
                        Alert.alert('Telemedicine Notice', 'Teleconsultation workspace is currently loading or unconfigured.');
                      }
                    }}
                    style={{ width: '100%' }}
                  />
                </View>
              </View>
            ) : currentReferral.status === 'Created' || currentReferral.status === 'Routed' ? (
              <View style={styles.unroutedBox}>
                <Text style={styles.unroutedTitle}>Patient referred by ASHA</Text>
                <Text style={styles.unroutedSub}>
                  If the patient is present at this facility, begin clinical intake to proceed with consultation.
                </Text>
                <View style={{ flexDirection: 'column', gap: spacing.sm, marginTop: spacing.sm }}>
                  <AppButton
                    title="Intake Patient"
                    variant="primary"
                    size="md"
                    onPress={() => setIsIntakeModalVisible(true)}
                    style={{ width: '100%' }}
                  />
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <AppButton
                      title="Route to Facility"
                      variant="outline"
                      size="md"
                      onPress={() => setIsRoutingModalVisible(true)}
                      style={{ flex: 1 }}
                    />
                    {onNavigateToConsultation ? (
                      <AppButton
                        title="Start Consultation"
                        variant="outline"
                        size="md"
                        onPress={() => handleActionPress('START_CONSULTATION')}
                        style={{ flex: 1 }}
                      />
                    ) : null}
                  </View>
                </View>
                {doctorFallbackEntry ? (
                  <View style={[styles.fallbackAlertBox, { marginTop: spacing.sm }]}>
                    <View style={styles.teamRow}>
                      <Text style={styles.teamLabel}>Routing responsibility:</Text>
                      <Text style={styles.teamValue}>Doctor Fallback</Text>
                    </View>
                    <View style={styles.teamRow}>
                      <Text style={styles.teamLabel}>Reason:</Text>
                      <Text style={styles.teamValue}>
                        {(doctorFallbackEntry.metadata?.fallbackReason as string) || doctorFallbackEntry.notes}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : currentReferral.status === 'Accepted' || currentReferral.status === 'Patient Reached' ? (
              <View style={styles.routedBox}>
                <View style={styles.teamRow}>
                  <Text style={styles.teamLabel}>Status:</Text>
                  <Text style={styles.teamValue}>{currentReferral.status}</Text>
                </View>
                <Text style={[styles.unroutedSub, { marginTop: spacing.xs, marginBottom: spacing.sm }]}>
                  Patient intake recorded. Clinical consultation can begin immediately.
                </Text>
                {onNavigateToConsultation ? (
                  <AppButton
                    title="Start Consultation"
                    variant="primary"
                    size="md"
                    onPress={() => handleActionPress('START_CONSULTATION')}
                    isLoading={isExecutingAction}
                    style={{ width: '100%' }}
                  />
                ) : null}
                {doctorFallbackEntry ? (
                  <View style={styles.fallbackAlertBox}>
                    <View style={styles.teamRow}>
                      <Text style={styles.teamLabel}>Routing responsibility:</Text>
                      <Text style={styles.teamValue}>Doctor Fallback</Text>
                    </View>
                    <View style={styles.teamRow}>
                      <Text style={styles.teamLabel}>Reason:</Text>
                      <Text style={styles.teamValue}>
                        {(doctorFallbackEntry.metadata?.fallbackReason as string) || doctorFallbackEntry.notes}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            ) : currentReferral.status === 'In Consultation' || currentReferral.status === 'Consulted' || currentReferral.status === 'Treatment Recorded' || currentReferral.status === 'Treatment' ? (
              <View style={styles.routedBox}>
                <View style={styles.teamRow}>
                  <Text style={styles.teamLabel}>Status:</Text>
                  <Text style={styles.teamValue}>In Consultation</Text>
                </View>
                <Text style={[styles.unroutedSub, { marginTop: spacing.xs, marginBottom: spacing.sm }]}>
                  Clinical consultation is currently open. Resume authoring assessment, diagnosis, or prescription.
                </Text>
                {onNavigateToConsultation ? (
                  <AppButton
                    title="Continue Consultation"
                    variant="primary"
                    size="md"
                    onPress={() => handleActionPress('CONTINUE_CONSULTATION')}
                    isLoading={isExecutingAction}
                    style={{ width: '100%' }}
                  />
                ) : null}
              </View>
            ) : currentReferral.status === 'Follow-up' ? (
              <View style={styles.routedBox}>
                <View style={styles.teamRow}>
                  <Text style={styles.teamLabel}>Status:</Text>
                  <Text style={styles.teamValue}>Follow-up</Text>
                </View>
                <Text style={[styles.unroutedSub, { marginTop: spacing.xs, marginBottom: spacing.sm }]}>
                  Patient is scheduled for follow-up review. Conduct clinical re-assessment or mark care completed.
                </Text>
                <View style={{ flexDirection: 'column', gap: spacing.sm }}>
                  {onNavigateToConsultation ? (
                    <AppButton
                      title="Start Follow-up Consultation"
                      variant="primary"
                      size="md"
                      onPress={() => handleActionPress('START_CONSULTATION')}
                      isLoading={isExecutingAction}
                      style={{ width: '100%' }}
                    />
                  ) : null}
                  <AppButton
                    title="Mark Care Completed"
                    variant="outline"
                    size="md"
                    onPress={() => handleActionPress('COMPLETE_CARE')}
                    isLoading={isExecutingAction}
                    style={{ width: '100%' }}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.routedBox}>
                <View style={styles.teamRow}>
                  <Text style={styles.teamLabel}>Status:</Text>
                  <Text style={styles.teamValue}>Completed</Text>
                </View>
                <Text style={[styles.unroutedSub, { marginTop: spacing.xs, marginBottom: spacing.sm }]}>
                  Care journey completed and finalized. All clinical encounters and prescriptions are archived.
                </Text>
                <StatusBadge label="CARE COMPLETED" variant="success" size="sm" />
              </View>
            )}
          </View>

          {/* 2. CLINICAL INDICATION & PHYSIOLOGICAL VITALS */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>CLINICAL INDICATION</Text>
            <Text style={styles.reasonText}>{currentReferral.reason}</Text>

            <View style={styles.divider} />
            <Text style={styles.sectionLabel}>LATEST PHYSIOLOGICAL VITALS</Text>
            {latestVitals ? (
              <View style={styles.vitalsGrid}>
                <View style={styles.vitalTile}>
                  <Text style={styles.vitalLabel}>Blood Pressure</Text>
                  <Text style={styles.vitalValue}>
                    {latestVitals.systolicBp && latestVitals.diastolicBp
                      ? `${latestVitals.systolicBp}/${latestVitals.diastolicBp} mmHg`
                      : 'Not recorded'}
                  </Text>
                </View>
                <View style={styles.vitalTile}>
                  <Text style={styles.vitalLabel}>Heart Rate</Text>
                  <Text style={styles.vitalValue}>
                    {latestVitals.heartRate ? `${latestVitals.heartRate} bpm` : 'Not recorded'}
                  </Text>
                </View>
                <View style={styles.vitalTile}>
                  <Text style={styles.vitalLabel}>Oxygen SpO₂</Text>
                  <Text style={styles.vitalValue}>
                    {latestVitals.spO2 !== undefined && latestVitals.spO2 !== null
                      ? `${latestVitals.spO2}%`
                      : 'Not recorded'}
                  </Text>
                </View>
                <View style={styles.vitalTile}>
                  <Text style={styles.vitalLabel}>Temperature</Text>
                  <Text style={styles.vitalValue}>
                    {latestVitals.temperatureFahrenheit ? `${latestVitals.temperatureFahrenheit}°F` : 'Not recorded'}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={styles.unrecordedVitalsText}>No vitals recorded for this patient yet.</Text>
            )}
          </View>

          {/* 2b. PRESCRIPTION & CLINICAL DOCUMENTATION CARD */}
          {latestRxSummary ? (
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionLabel}>PRESCRIPTION & MEDICINES</Text>
                  <Text style={styles.rxPrescribedBy}>
                    Prescribed by {latestRxSummary.prescribedBy} · {latestRxSummary.facility}
                  </Text>
                </View>
                <StatusBadge
                  label={latestRxSummary.fulfillmentStatus.replace('_', ' ')}
                  variant={
                    latestRxSummary.fulfillmentStatus === 'DISPENSED'
                      ? 'success'
                      : latestRxSummary.fulfillmentStatus === 'PARTIALLY_GIVEN'
                      ? 'info'
                      : 'warning'
                  }
                  size="sm"
                />
              </View>

              <Text style={styles.rxMedicinesListText}>
                {latestRxSummary.medicines.map((m) => `${m.medicineName} (${m.dosage || ''})`).join(', ')}
              </Text>

              <View style={styles.divider} />

              <View style={styles.rxActionsRow}>
                <TouchableOpacity
                  style={styles.rxActionButton}
                  onPress={() => setIsStructuredRxVisible(true)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <AppIcon name="medication" size="xs" color={colors.primary} />
                  <Text style={styles.rxActionButtonText}>Structured prescription [View &gt;]</Text>
                </TouchableOpacity>

                {latestRxSummary.originalDocument ? (
                  <TouchableOpacity
                    style={[styles.rxActionButton, styles.rxActionButtonDoc]}
                    onPress={() => setIsDocViewerVisible(true)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <AppIcon name="document" size="xs" color={colors.primaryDark} />
                    <Text style={[styles.rxActionButtonText, { color: colors.primaryDark }]}>
                      Original prescription [View &gt;]
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.rxDocMissingInline}>
                    <Text style={styles.rxDocMissingText}>No uploaded prescription document</Text>
                  </View>
                )}
              </View>
            </View>
          ) : null}

          {/* 3. CLINICAL CARE PROGRESSION */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>CARE JOURNEY PROGRESSION</Text>

            <View style={styles.progressionList}>
              {CANONICAL_CARE_STEPS.map((step, idx) => {
                const stepConfig = getCareJourneyConfig(step as any);
                const isCurrent = currentReferral.status === step;
                const currentIdx = careConfig.stepIndex;
                const isCompleted = stepConfig.stepIndex < currentIdx;
                const isFuture = stepConfig.stepIndex > currentIdx;

                return (
                  <View key={step} style={styles.progressionItem}>
                    <View style={styles.stepperDotColumn}>
                      <View
                        style={[
                          styles.stepDot,
                          isCompleted && styles.stepDotCompleted,
                          isCurrent && styles.stepDotCurrent,
                          isFuture && styles.stepDotFuture,
                        ]}
                      >
                        {isCompleted ? (
                          <AppIcon name="check" size="xs" color={colors.surface} />
                        ) : isCurrent ? (
                          <View style={styles.stepDotInner} />
                        ) : null}
                      </View>
                      {idx < CANONICAL_CARE_STEPS.length - 1 ? (
                        <View
                          style={[
                            styles.stepLine,
                            isCompleted ? styles.stepLineCompleted : styles.stepLineFuture,
                          ]}
                        />
                      ) : null}
                    </View>

                    <View style={styles.stepContentColumn}>
                      <Text
                        style={[
                          styles.stepTitle,
                          isCompleted && styles.stepTitleCompleted,
                          isCurrent && styles.stepTitleCurrent,
                          isFuture && styles.stepTitleFuture,
                        ]}
                      >
                        {stepConfig.label}
                      </Text>
                      {isCurrent ? (
                        <View style={styles.currentStepDetailsBox}>
                          <Text style={styles.currentStepDesc}>{stepConfig.description}</Text>
                          <Text style={styles.currentStepNext}>Next milestone: {stepConfig.nextStep}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </View>

          {/* 4. CARE TEAM & ATTRIBUTION */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>CARE TEAM</Text>
            <View style={styles.teamRow}>
              <Text style={styles.teamLabel}>Referring ASHA:</Text>
              <Text style={styles.teamValue}>{currentReferral.createdBy}</Text>
            </View>
            <View style={styles.teamRow}>
              <Text style={styles.teamLabel}>Destination Facility:</Text>
              <Text style={styles.teamValue}>{currentReferral.toFacility}</Text>
            </View>
            {currentReferral.acceptedBy ? (
              <View style={styles.teamRow}>
                <Text style={styles.teamLabel}>Attending Clinician:</Text>
                <Text style={styles.teamValue}>{currentReferral.acceptedBy}</Text>
              </View>
            ) : null}
          </View>

          {/* 5. FOLLOW-UP DETAILS (IF SCHEDULED) */}
          {followupDetails ? (
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>FOLLOW-UP HANDOFF</Text>
              <View style={styles.teamRow}>
                <Text style={styles.teamLabel}>Due Date:</Text>
                <Text style={styles.teamValue}>{followupDetails.dueDate}</Text>
              </View>
              {followupDetails.instructions ? (
                <View style={{ marginTop: 4 }}>
                  <Text style={styles.teamLabel}>Instructions for ASHA:</Text>
                  <Text style={styles.instructionsText}>{followupDetails.instructions}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* 6. TECHNICAL AUDIT TRAIL (COLLAPSIBLE) */}
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.auditToggleRow}
              onPress={() => setShowTechnicalAudit((p) => !p)}
              activeOpacity={0.7}
            >
              <Text style={styles.sectionLabel}>
                TECHNICAL AUDIT TRAIL ({currentReferral.statusHistory?.length || 0} EVENTS)
              </Text>
              <AppIcon
                name={showTechnicalAudit ? 'chevron-up' : 'chevron-down'}
                size="xs"
                color={colors.textSecondary}
              />
            </TouchableOpacity>

            {showTechnicalAudit && (
              <View style={styles.auditList}>
                {(currentReferral.statusHistory || []).map((entry, idx) => (
                  <View key={`${entry.status}-${idx}`} style={styles.auditItem}>
                    <View style={styles.auditHeader}>
                      <Text style={styles.auditStatus}>{entry.status}</Text>
                      <Text style={styles.auditTimestamp}>
                        {new Date(entry.timestamp).toLocaleString()}
                      </Text>
                    </View>
                    <Text style={styles.auditActor}>By: {entry.changedBy} ({entry.role || 'user'})</Text>
                    {entry.notes ? <Text style={styles.auditNotes}>{entry.notes}</Text> : null}
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      </ScreenContainer>

      {/* Sticky Primary Action Bar */}
      {primaryAction ? (
        <KeyboardAwareActionFooter>
          <AppButton
            title={primaryAction.label}
            size="lg"
            variant="primary"
            onPress={() => handleActionPress(primaryAction.type)}
            isLoading={isExecutingAction}
            style={{ width: '100%' }}
          />
        </KeyboardAwareActionFooter>
      ) : null}

      {/* Doctor Referral Routing Fallback Modal */}
      {isRoutingModalVisible ? (
        <DoctorReferralRoutingModal
          visible={isRoutingModalVisible}
          referral={currentReferral}
          patient={patient}
          onClose={() => setIsRoutingModalVisible(false)}
          onSuccess={(updatedRef) => {
            setCurrentReferral(updatedRef);
            setIsRoutingModalVisible(false);
          }}
        />
      ) : null}

      {/* Patient Intake Confirmation Gate Modal */}
      {isIntakeModalVisible ? (
        <Modal
          visible={isIntakeModalVisible}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setIsIntakeModalVisible(false)}
        >
          <View style={styles.intakeOverlay}>
            <View style={styles.intakeCard}>
              <View style={styles.intakeHeader}>
                <View style={styles.intakeIconCircle}>
                  <AppIcon name="check" size="md" color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.intakeTitle}>Confirm Patient Intake</Text>
                  <Text style={styles.intakeSubtitle}>Verify clinical and identity details before intake</Text>
                </View>
              </View>

              <ScrollView style={styles.intakeBody} showsVerticalScrollIndicator={false}>
                <View style={styles.intakeSection}>
                  <Text style={styles.intakeSectionTitle}>PATIENT IDENTIFIER</Text>
                  <Text style={styles.intakeDataMain}>{pName}</Text>
                  <Text style={styles.intakeDataSub}>{pMeta}</Text>
                  <Text style={styles.intakeDataSub}>ID: {patient.patientIdentifier || patient.abhaId || patient.id}</Text>
                </View>

                <View style={styles.intakeSection}>
                  <Text style={styles.intakeSectionTitle}>REFERRAL DETAILS</Text>
                  <Text style={styles.intakeDataMain}>{currentReferral.reason}</Text>
                  <Text style={styles.intakeDataSub}>Priority: {(currentReferral.urgency || 'routine').toUpperCase()}</Text>
                  <Text style={styles.intakeDataSub}>Originating Facility: {currentReferral.fromFacility}</Text>
                  <Text style={styles.intakeDataSub}>Target Facility: {currentReferral.toFacility}</Text>
                </View>

                <View style={styles.intakeSection}>
                  <Text style={styles.intakeSectionTitle}>RECEIVING CLINICIAN</Text>
                  <Text style={styles.intakeDataMain}>Dr. {session.userName || doctorId}</Text>
                  <Text style={styles.intakeDataSub}>Facility: {assignedFacility}</Text>
                </View>
              </ScrollView>

              <View style={styles.intakeActions}>
                <AppButton
                  title="Confirm Patient Intake"
                  variant="primary"
                  size="lg"
                  isLoading={isExecutingAction}
                  onPress={async () => {
                    setIsExecutingAction(true);
                    try {
                      const res = await referralRepository.intakeReferral({
                        referralId: currentReferral.id,
                        doctorId,
                        doctorName: session.userName || undefined,
                        doctorFacilityId: assignedFacility,
                        notes: `Direct patient intake confirmed at ${assignedFacility}`,
                      });
                      if (res.success && res.referral) {
                        setCurrentReferral(res.referral);
                        setIsIntakeModalVisible(false);
                        Alert.alert(
                          'Patient Intake Confirmed',
                          `${pName} has been intaked at this facility. You can start the clinical consultation immediately.`,
                          [
                            {
                              text: 'Start Consultation',
                              onPress: () => {
                                if (onNavigateToConsultation) {
                                  onNavigateToConsultation(res.referral!, patient);
                                }
                              },
                            },
                            { text: 'Stay on Details', style: 'cancel' },
                          ]
                        );
                      } else {
                        Alert.alert('Intake Failed', res.error || 'Could not complete intake.');
                      }
                    } catch (err) {
                      Alert.alert('Intake Error', String(err));
                    } finally {
                      setIsExecutingAction(false);
                    }
                  }}
                  style={{ width: '100%' }}
                />
                <AppButton
                  title="Cancel"
                  variant="outline"
                  size="md"
                  onPress={() => setIsIntakeModalVisible(false)}
                  style={{ width: '100%', marginTop: spacing.xs }}
                />
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Dedicated Full-Screen Clinical Document Viewer */}
      {latestRxSummary?.originalDocument && (
        <ClinicalDocumentViewerModal
          visible={isDocViewerVisible}
          document={latestRxSummary.originalDocument}
          patient={currentPatient}
          facilityName={latestRxSummary.facility}
          date={latestRxSummary.prescribedAt}
          onClose={() => setIsDocViewerVisible(false)}
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  rxPrescribedBy: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rxMedicinesListText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: spacing.xs,
  },
  rxActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  rxActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  rxActionButtonDoc: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  rxActionButtonText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primary,
  },
  rxDocMissingInline: {
    paddingHorizontal: spacing.xs,
  },
  rxDocMissingText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  modalitySelectorRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginVertical: spacing.xs,
  },
  modalityOption: {
    flex: 1,
    paddingVertical: spacing.xs + 2,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalityOptionActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primaryDark,
  },
  modalityOptionText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  modalityOptionTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  unrecordedVitalsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  unroutedBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  unroutedTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
  },
  unroutedSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  actionButtonRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  routedBox: {
    gap: spacing.xs,
  },
  fallbackAlertBox: {
    backgroundColor: colors.primaryLight,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    gap: 4,
    marginTop: spacing.xs,
  },
  viewHistoryLink: {
    marginTop: 4,
  },
  viewHistoryLinkText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    textDecorationLine: 'underline',
  },
  container: {
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs + 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  patientName: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  patientMeta: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.xs,
  },
  routeBox: {
    gap: 4,
  },
  sectionLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 2,
  },
  routeOrigin: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  routeDest: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  createdDateText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  reasonText: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
    lineHeight: 20,
    fontWeight: '500',
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  vitalTile: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  vitalLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  vitalValue: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 2,
  },
  progressionList: {
    marginTop: spacing.xs,
    gap: 2,
  },
  progressionItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stepperDotColumn: {
    alignItems: 'center',
    width: 20,
  },
  stepDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  stepDotCompleted: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  stepDotCurrent: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryDark,
  },
  stepDotInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primaryDark,
  },
  stepDotFuture: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  stepLine: {
    width: 2,
    height: 24,
    marginVertical: 2,
  },
  stepLineCompleted: {
    backgroundColor: colors.success,
  },
  stepLineFuture: {
    backgroundColor: colors.borderSubtle,
  },
  stepContentColumn: {
    flex: 1,
    paddingTop: 1,
    paddingBottom: 8,
  },
  stepTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  stepTitleCompleted: {
    color: colors.textSecondary,
  },
  stepTitleCurrent: {
    color: colors.primaryDark,
    fontSize: 14,
  },
  stepTitleFuture: {
    color: colors.textMuted,
  },
  currentStepDetailsBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    gap: 2,
  },
  currentStepDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
  },
  currentStepNext: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  teamRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  teamLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  teamValue: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  instructionsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    fontStyle: 'italic',
    marginTop: 2,
  },
  auditToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  auditList: {
    marginTop: spacing.sm,
    gap: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    paddingLeft: spacing.sm,
    marginLeft: 4,
  },
  auditItem: {
    gap: 2,
  },
  auditHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  auditStatus: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  auditTimestamp: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  auditActor: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  auditNotes: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    fontStyle: 'italic',
  },
  intakeOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  intakeCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    maxHeight: '85%',
  },
  intakeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  intakeIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  intakeTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
  },
  intakeSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  intakeBody: {
    marginVertical: spacing.sm,
  },
  intakeSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  intakeSectionTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  intakeDataMain: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  intakeDataSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  intakeActions: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
});
