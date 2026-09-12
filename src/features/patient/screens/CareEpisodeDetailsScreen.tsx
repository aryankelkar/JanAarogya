/**
 * Care Episode Details Screen (Level 3 — SIH 26133).
 *
 * Implements the full-page comprehensive clinical journey for exactly ONE Care Episode:
 * - Direct episode-scoped loading retrieving only this episode and its relational children.
 * - Authoritative Identity Invariant: careEpisodeId is the single authoritative identity.
 *   Patient identity is derived from persisted episode records, not overridden by stale navigation objects.
 * - CDSS Persisted Output Invariant: Displays persisted risk tier, explanation, and protocol guidance.
 *   Does not calculate or reconstruct internal rule expressions in the UI.
 * - Multi-Role Adaptation: Patient friendly language for patient role; professional clinical provenance for ASHA/Doctor.
 * - Granular Section-Level Audio: Dedicated [Listen] buttons per clinical section rather than one giant audio block.
 * - 100% Read-Only: No mutations, zero encounter or episode creation from viewing.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { StatusBadge, StatusVariant } from '../../../components/StatusBadge';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import {
  careEpisodeRepository,
  CareEpisodeTimelineRecord,
} from '../../../storage/repositories/careEpisodeRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { diagnosticRepository } from '../../../storage/repositories/diagnosticRepository';
import { clinicalDocumentRepository } from '../../../storage/repositories/clinicalDocumentRepository';
import { prescriptionRepository } from '../../../storage/repositories/prescriptionRepository';
import { encounterRepository } from '../../../storage/repositories/encounterRepository';
import { Patient, DiagnosticOrder, ClinicalDocument, Prescription } from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { DiagnosticReportAttachmentModal } from '../../diagnostics/components/DiagnosticReportAttachmentModal';
import { DiagnosticReportViewerModal } from '../../diagnostics/components/DiagnosticReportViewerModal';
import { DoctorResultVerificationModal } from '../../diagnostics/components/DoctorResultVerificationModal';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export function formatClinicianTitle(identifier?: string | null): string {
  if (!identifier) return 'Medical Officer';
  const trimmed = identifier.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
  if (isUuid || trimmed.startsWith('user_') || trimmed.startsWith('auth_') || trimmed.length >= 32) {
    return 'Medical Officer';
  }
  if (trimmed.startsWith('JA-DOC-')) {
    return `Medical Officer (${trimmed})`;
  }
  return trimmed;
}

export interface CareEpisodeDetailsScreenProps {
  careEpisodeId: string;
  patientId?: string;
  patient?: Patient;
  role?: 'patient' | 'asha' | 'doctor' | 'chemist';
  onBack?: () => void;
  onViewPrescription?: (prescriptionId: string) => void;
}

export const CareEpisodeDetailsScreen: React.FC<CareEpisodeDetailsScreenProps> = ({
  careEpisodeId,
  patientId: propPatientId,
  patient: initialNavPatient,
  role = 'asha',
  onBack,
  onViewPrescription,
}) => {
  const { t } = useTranslation();

  const currentUserId = useSessionStore((state) => state.userId);
  const sessionRole = useSessionStore((state) => state.currentRole);
  const effectiveActorRole: 'patient' | 'asha' | 'doctor' =
    role === 'patient' ? 'patient' : role === 'doctor' || sessionRole === 'doctor' ? 'doctor' : 'asha';

  const [isLoading, setIsLoading] = useState(true);
  const [record, setRecord] = useState<CareEpisodeTimelineRecord | null>(null);
  const [derivedPatient, setDerivedPatient] = useState<Patient | null>(initialNavPatient || null);
  const [detailedOrders, setDetailedOrders] = useState<DiagnosticOrder[]>([]);
  const [prescriptionDocuments, setPrescriptionDocuments] = useState<ClinicalDocument[]>([]);
  const [selectedPrescriptionDocForView, setSelectedPrescriptionDocForView] = useState<ClinicalDocument | null>(null);

  // Modal states for report attachments, viewing, and verification
  const [selectedOrderForAttach, setSelectedOrderForAttach] = useState<DiagnosticOrder | null>(null);
  const [isAttachModalVisible, setIsAttachModalVisible] = useState(false);

  const [selectedDocForView, setSelectedDocForView] = useState<ClinicalDocument | null>(null);
  const [selectedOrderForView, setSelectedOrderForView] = useState<DiagnosticOrder | null>(null);
  const [isViewerModalVisible, setIsViewerModalVisible] = useState(false);

  const [selectedDocForVerify, setSelectedDocForVerify] = useState<ClinicalDocument | null>(null);
  const [selectedOrderForVerify, setSelectedOrderForVerify] = useState<DiagnosticOrder | null>(null);
  const [isVerifyModalVisible, setIsVerifyModalVisible] = useState(false);

  const isPatientRole = role === 'patient';

  // 1. Direct episode-scoped loading with authoritative identity
  const loadEpisodeData = useCallback(async () => {
    setIsLoading(true);
    try {
      const effectivePatientId = propPatientId || initialNavPatient?.id;
      const result = await careEpisodeRepository.getCareEpisodeByIdWithChildren(
        careEpisodeId,
        effectivePatientId
      );
      setRecord(result);

      // Load enriched diagnostic orders with attachments for this care episode
      const episodePatientId = result?.episode?.patientId || effectivePatientId;
      let orders = await diagnosticRepository.getOrdersByCareEpisode(careEpisodeId, episodePatientId);

      // Fallback: If orders is empty but result.diagnostics has items, enrich them with their attachments
      if (orders.length === 0 && result?.diagnostics && result.diagnostics.length > 0) {
        orders = await Promise.all(
          result.diagnostics.map(async (diag: any) => {
            const attachments = (diag.attachments && diag.attachments.length > 0)
              ? diag.attachments
              : await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(diag.id);
            return {
              ...diag,
              attachments: attachments || [],
            } as DiagnosticOrder;
          })
        );
      }
      setDetailedOrders(orders);

      // Load all canonical clinical documents strictly scoped to this care episode
      const prescriptionIds = (result?.prescriptions || []).map((p) => p.id);
      const encounterIds = (result?.encounters || []).map((e) => e.id);

      const episodeDocs = await clinicalDocumentRepository.getDocumentsForEpisodeContext({
        careEpisodeId,
        prescriptionIds,
        encounterIds,
        patientId: episodePatientId,
      });

      const rxDocs = episodeDocs.filter((d) => {
        if (d.documentType === 'DIAGNOSTIC_REPORT') return false;
        if (d.documentType === 'PRESCRIPTION') return true;
        if (d.prescriptionId && prescriptionIds.includes(d.prescriptionId)) return true;
        if (d.encounterId && encounterIds.includes(d.encounterId)) return true;
        return false;
      });
      setPrescriptionDocuments(rxDocs);

      // Invariant: Derive patient from persisted episode data, never trust stale navigation context
      if (episodePatientId) {
        const persistedPatient = await patientRepository.getById(episodePatientId);
        if (persistedPatient) {
          setDerivedPatient(persistedPatient);
        }
      }
    } catch (err) {
      logger.error('CareEpisodeDetailsScreen', 'Failed loading single care episode', {
        careEpisodeId,
        error: String(err),
      });
      setRecord(null);
    } finally {
      setIsLoading(false);
    }
  }, [careEpisodeId, propPatientId, initialNavPatient?.id]);

  useEffect(() => {
    loadEpisodeData();

    // Subscribe to reactive repositories for real-time updates (cross-device sync & local mutations)
    const unsubDoc = clinicalDocumentRepository.subscribe(() => {
      loadEpisodeData();
    });
    const unsubRx = prescriptionRepository.subscribe(() => {
      loadEpisodeData();
    });
    const unsubDiag = diagnosticRepository.subscribe(() => {
      loadEpisodeData();
    });
    const unsubEnc = encounterRepository.subscribe(() => {
      loadEpisodeData();
    });

    return () => {
      unsubDoc();
      unsubRx();
      unsubDiag();
      unsubEnc();
    };
  }, [loadEpisodeData]);

  const getSeverityVariant = (sev: string): StatusVariant => {
    switch (sev) {
      case 'EMERGENCY':
        return 'error';
      case 'HIGH':
        return 'error';
      case 'MODERATE':
        return 'warning';
      case 'ROUTINE':
      default:
        return 'info';
    }
  };

  const getBlockerLabel = (blocker: string, status?: string) => {
    switch (blocker) {
      case 'EMERGENCY_ACTION_REQUIRED':
        return t('careEpisodeTimeline.emergencyAction', { defaultValue: 'Emergency Action Required' });
      case 'WAITING_FOR_DOCTOR':
        return t('careEpisodeTimeline.waitingDoctor', { defaultValue: 'Waiting for Doctor' });
      case 'WAITING_FOR_INVESTIGATION':
        return t('careEpisodeTimeline.waitingLab', { defaultValue: 'Waiting for Lab Test' });
      case 'WAITING_FOR_RESULT_REVIEW':
        return t('careEpisodeTimeline.waitingLabReview', { defaultValue: 'Lab Result Awaiting Review' });
      case 'WAITING_FOR_REFERRAL':
        return t('careEpisodeTimeline.referralInProgress', { defaultValue: 'Referral in Progress' });
      case 'WAITING_FOR_MEDICINE':
        return t('careEpisodeTimeline.medicineToCollect', { defaultValue: 'Medicine to Collect' });
      case 'WAITING_FOR_FOLLOWUP':
        return t('careEpisodeTimeline.followupScheduled', { defaultValue: 'Follow-up Scheduled' });
      case 'WAITING_FOR_TRANSPORT':
        return t('careEpisodeTimeline.transportAssistance', { defaultValue: 'Transport Assistance Needed' });
      case 'RESOLVED':
        return t('careEpisodeTimeline.careResolved', { defaultValue: 'Care Resolved' });
      case 'WAITING_FOR_PATIENT':
      default:
        return status === 'CLOSED'
          ? t('careEpisodeTimeline.completed', { defaultValue: 'Completed' })
          : t('careEpisodeTimeline.inProgress', { defaultValue: 'Active Care' });
    }
  };

  const patientName = derivedPatient
    ? `${derivedPatient.demographics.firstName} ${derivedPatient.demographics.lastName}`
    : initialNavPatient
    ? `${initialNavPatient.demographics.firstName} ${initialNavPatient.demographics.lastName}`
    : 'Patient';

  // If loading skeleton
  if (isLoading) {
    return (
      <AppShell>
        <AppHeader
          title={t('careEpisodeTimeline.fullDetailsTitle', { defaultValue: 'Care Episode' })}
          subtitle={patientName}
          onBack={onBack}
        />
        <ScreenContainer>
          <View style={styles.loadingContainer}>
            <LoadingSkeleton count={4} type="card" />
          </View>
        </ScreenContainer>
      </AppShell>
    );
  }

  // Fallback: Truthful "Care details unavailable"
  if (!record) {
    return (
      <AppShell>
        <AppHeader
          title={t('careEpisodeTimeline.fullDetailsTitle', { defaultValue: 'Care Episode' })}
          onBack={onBack}
        />
        <ScreenContainer>
          <EmptyState
            icon="document"
            title={t('careEpisodeTimeline.unavailableTitle', { defaultValue: 'Care Details Unavailable' })}
            description={t('careEpisodeTimeline.unavailableDesc', {
              defaultValue: 'The requested care episode could not be found or has no linked clinical history.',
            })}
            actionTitle={t('common.goBack', { defaultValue: 'Go Back' })}
            onAction={onBack}
          />
        </ScreenContainer>
      </AppShell>
    );
  }

  const formattedStartDate = new Date(record.startedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const formattedClosedDate = record.closedAt
    ? new Date(record.closedAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null;

  // Invariant: Outstanding diagnostic obligations strictly prevent false Care Resolved
  const allOrders: any[] = detailedOrders.length > 0 ? detailedOrders : record.diagnostics || [];
  const hasResultAvailable = allOrders.some((o: any) => o.status === 'RESULT_AVAILABLE' || (o.attachments && o.attachments.length > 0));
  const hasInFlightTests = allOrders.some((o: any) =>
    ['ORDERED', 'SCHEDULED', 'SAMPLE_PENDING', 'SAMPLE_COLLECTED', 'PROCESSING'].includes(o.status) &&
    !(o.attachments && o.attachments.length > 0)
  );

  let effectiveBlocker = record.currentBlocker;
  let effectiveStatus = record.status;

  if (hasResultAvailable) {
    effectiveBlocker = 'WAITING_FOR_RESULT_REVIEW';
    if (effectiveStatus === 'CLOSED' || effectiveStatus === 'RESOLVED') {
      effectiveStatus = 'ACTIVE';
    }
  } else if (hasInFlightTests) {
    effectiveBlocker = 'WAITING_FOR_INVESTIGATION';
    if (effectiveStatus === 'CLOSED' || effectiveStatus === 'RESOLVED') {
      effectiveStatus = 'ACTIVE';
    }
  }

  // Canonical Doctor Consultations: Only genuine consultations, deduplicated by encounter id
  const doctorConsultations = (() => {
    if (!record?.encounters) return [];
    const seenIds = new Set<string>();
    return record.encounters.filter((e) => {
      const isDoctor =
        e.type === 'consultation' ||
        e.type === 'doctor_consultation' ||
        (e.actorType?.toLowerCase() === 'doctor' &&
          e.type !== 'triage' &&
          e.type !== 'followup' &&
          e.type !== 'screening' &&
          e.type !== 'asha_visit');
      if (!isDoctor) return false;
      if (seenIds.has(e.id)) return false;
      seenIds.add(e.id);
      return true;
    });
  })();

  // Build top-level audio text without exposing UUIDs
  const topAudioText = `${record.title}. Started on ${formattedStartDate}. Severity: ${record.severity}. Current status: ${getBlockerLabel(
    effectiveBlocker,
    effectiveStatus
  )}. Patient: ${patientName}. Contains ${record.encounters.length} clinical visits, ${
    record.prescriptions.length
  } prescriptions, ${record.referrals.length} referrals.`;

  // Filter clinical data sets
  const primaryEncounter = record.encounters[0];
  const allVitals = record.encounters.flatMap((e) => e.vitals);
  const primaryVitals = allVitals[0];
  const allSymptoms = record.encounters.flatMap((e) => e.symptoms);
  const primaryCdss = record.encounters.find((e) => e.riskAssessment)?.riskAssessment;
  const hasBarriers = record.accessBarriers && record.accessBarriers.length > 0;
  const hasFollowupsOrTasks = record.followups.length > 0 || record.ashaTasks.length > 0;

  return (
    <AppShell>
      <AppHeader
        title={t('careEpisodeTimeline.fullDetailsTitle', { defaultValue: 'Care Episode' })}
        subtitle={`${record.title} • ${patientName}`}
        onBack={onBack}
        rightAction={<AudioGuidanceButton textToSpeak={topAudioText} compact />}
      />

      <ScreenContainer>
        <View style={styles.container}>
          {/* 1. CARE SUMMARY SECTION */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <AppIcon name="heart" size="sm" color={colors.primaryDark} />
                <Text style={styles.sectionHeading}>
                  {isPatientRole
                    ? t('careEpisodeTimeline.yourHealthSummary', { defaultValue: 'CARE SUMMARY' })
                    : t('careEpisodeTimeline.careSummary', { defaultValue: 'CARE EPISODE SUMMARY' })}
                </Text>
              </View>
              <AudioGuidanceButton
                textToSpeak={`Care Summary: ${record.title}. Started ${formattedStartDate}. Status: ${getBlockerLabel(
                  record.currentBlocker,
                  record.status
                )}.`}
                compact
              />
            </View>

            <Text style={styles.summaryTitleText}>{record.title}</Text>

            <View style={styles.badgeRow}>
              <StatusBadge
                label={record.severity}
                variant={getSeverityVariant(record.severity)}
                size="md"
              />
              <StatusBadge
                label={getBlockerLabel(effectiveBlocker, effectiveStatus)}
                variant={effectiveBlocker === 'RESOLVED' ? 'success' : effectiveBlocker === 'WAITING_FOR_RESULT_REVIEW' ? 'warning' : 'info'}
                size="md"
              />
            </View>

            <View style={styles.metaInfoBox}>
              <Text style={styles.metaInfoText}>
                {t('careEpisodeTimeline.startedOn', { defaultValue: 'Started' })}: {formattedStartDate}
                {formattedClosedDate
                  ? ` • ${t('careEpisodeTimeline.closedOn', { defaultValue: 'Closed' })}: ${formattedClosedDate}`
                  : ` • ${t('careEpisodeTimeline.ongoingCare', { defaultValue: 'Ongoing Longitudinal Care' })}`}
              </Text>
              {record.primaryCareNeed && (
                <Text style={styles.metaInfoText}>
                  {t('careEpisodeTimeline.careFocus', { defaultValue: 'Primary Care Need' })}: {record.primaryCareNeed}
                </Text>
              )}
            </View>
          </View>

          {/* 2. WHY THIS VISIT HAPPENED (IF COMPLAINT / REASON RECORDED) */}
          {(record.primaryCareNeed || record.referrals[0]?.reason) && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="info" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.whyThisVisitHappened', { defaultValue: 'WHY THIS VISIT HAPPENED' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Reason for care: ${record.primaryCareNeed || record.referrals[0]?.reason}`}
                  compact
                />
              </View>
              <Text style={styles.bodyText}>
                {record.primaryCareNeed || record.referrals[0]?.reason}
              </Text>
            </View>
          )}

          {/* 3. ASHA ASSESSMENT / CLINICAL VISITS */}
          {record.encounters.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="vitals" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {isPatientRole
                      ? t('careEpisodeTimeline.ashaFieldCheckup', { defaultValue: 'COMMUNITY HEALTH ASSESSMENT' })
                      : t('careEpisodeTimeline.ashaAssessment', { defaultValue: 'ASHA FIELD ASSESSMENT & VISITS' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Community Health Assessment. Recorded by ${formatClinicianTitle(primaryEncounter?.performedBy) || 'ASHA worker'} on ${new Date(
                    primaryEncounter?.date || record.startedAt
                  ).toLocaleDateString()}.`}
                  compact
                />
              </View>

              {record.encounters.map((enc) => {
                const isAsha = enc.actorType?.toLowerCase() === 'asha';
                const isDoc = enc.actorType?.toLowerCase() === 'doctor';
                return (
                  <View key={enc.id} style={styles.encounterRow}>
                    <Text style={styles.encounterTitle}>
                      {isAsha
                        ? t('careEpisodeTimeline.ashaScreening', { defaultValue: 'ASHA Field Screening Visit' })
                        : isDoc
                        ? t('careEpisodeTimeline.doctorConsult', { defaultValue: 'Doctor Consultation' })
                        : t('careEpisodeTimeline.clinicalEncounter', { defaultValue: 'Clinical Encounter' })}
                    </Text>
                    <Text style={styles.provenanceText}>
                      {isAsha
                        ? t('careEpisodeTimeline.ashaProvenance', {
                            defaultValue: 'Recorded in field by Frontline ASHA Worker',
                          })
                        : `Conducted by ${formatClinicianTitle(enc.performedBy)}`}
                      {` • ${new Date(enc.date).toLocaleDateString()}`}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* 4. RECORDED VITALS GRID */}
          {primaryVitals && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="pulse" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.recordedVitals', { defaultValue: 'RECORDED VITAL SIGNS' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Vitals: Blood pressure ${
                    primaryVitals.systolicBp && primaryVitals.diastolicBp
                      ? `${primaryVitals.systolicBp} over ${primaryVitals.diastolicBp}`
                      : 'not recorded'
                  }. Pulse ${primaryVitals.heartRate || 'not recorded'}. Oxygen level ${
                    primaryVitals.spO2 ? `${primaryVitals.spO2} percent` : 'not recorded'
                  }. Blood sugar ${primaryVitals.bloodGlucoseMgDl || 'not recorded'}.`}
                  compact
                />
              </View>

              <View style={styles.vitalsGrid}>
                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Blood Pressure</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.systolicBp && primaryVitals.diastolicBp
                      ? `${primaryVitals.systolicBp}/${primaryVitals.diastolicBp} mmHg`
                      : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>

                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Heart Rate / Pulse</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.heartRate
                      ? `${primaryVitals.heartRate} bpm`
                      : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>

                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Oxygen (SpO2)</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.spO2
                      ? `${primaryVitals.spO2}%`
                      : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>

                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Temperature</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.temperatureCelsius
                      ? `${primaryVitals.temperatureCelsius}°C`
                      : primaryVitals.temperatureFahrenheit
                        ? `${(((primaryVitals.temperatureFahrenheit - 32) * 5) / 9).toFixed(1)}°C (${primaryVitals.temperatureFahrenheit}°F)`
                        : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>

                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Blood Glucose</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.bloodGlucoseMgDl
                      ? `${primaryVitals.bloodGlucoseMgDl} mg/dL`
                      : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>

                <View style={styles.vitalCell}>
                  <Text style={styles.vitalLabel}>Respiratory Rate</Text>
                  <Text style={styles.vitalValue}>
                    {primaryVitals.respiratoryRate
                      ? `${primaryVitals.respiratoryRate} /min`
                      : t('careEpisodeTimeline.notRecorded', { defaultValue: 'Not recorded' })}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* 5. REPORTED SYMPTOMS */}
          {allSymptoms.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="warning" size="sm" color={colors.warningText} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.symptoms', { defaultValue: 'REPORTED SYMPTOMS' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Reported Symptoms: ${allSymptoms
                    .map((s) => `${s.description} with ${s.severity} severity`)
                    .join('. ')}`}
                  compact
                />
              </View>

              {allSymptoms.map((s, sIdx) => (
                <View key={sIdx} style={styles.symptomRow}>
                  <Text style={styles.symptomBullet}>•</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.symptomText}>
                      {s.description} ({s.severity} severity
                      {s.durationDays ? `, ${s.durationDays} days` : ''})
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* 6. OBSERVATIONS & ACCESS BARRIERS */}
          {hasBarriers && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="location" size="sm" color={colors.warningText} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.observationsAndBarriers', {
                      defaultValue: 'OBSERVATIONS & ACCESS BARRIERS',
                    })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Access barriers reported: ${record.accessBarriers
                    ?.map((b) => `${b.type.replace('_', ' ')}: ${b.description || 'Reported'}`)
                    .join('. ')}`}
                  compact
                />
              </View>

              {record.accessBarriers?.map((b, bIdx) => (
                <View key={bIdx} style={styles.barrierItemBox}>
                  <Text style={styles.barrierType}>• {b.type.replace('_', ' ')}</Text>
                  <Text style={styles.barrierDesc}>{b.description || 'Reported by patient during visit'}</Text>
                </View>
              ))}
            </View>
          )}

          {/* 7. CLINICAL DECISION SUPPORT (PERSISTED RESULT ONLY — INVARIANT #3) */}
          {primaryCdss && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="shield" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {isPatientRole
                      ? t('careEpisodeTimeline.healthGuidance', { defaultValue: 'CLINICAL GUIDANCE' })
                      : t('careEpisodeTimeline.clinicalDecisionSupport', {
                          defaultValue: 'CLINICAL DECISION SUPPORT (SAVED RESULT)',
                        })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Clinical guidance: Risk tier ${primaryCdss.tier}. ${primaryCdss.explanation}. Recommended next action: ${
                    primaryCdss.recommendedAction || 'None specified'
                  }.`}
                  compact
                />
              </View>

              <View style={styles.cdssHeaderBox}>
                <Text style={styles.cdssTierLabel}>{t('careEpisodeTimeline.evaluatedTier', { defaultValue: 'Assessed Risk Tier:' })}</Text>
                <StatusBadge
                  label={primaryCdss.tier}
                  variant={getSeverityVariant(primaryCdss.tier)}
                  size="md"
                />
              </View>

              <Text style={styles.cdssExplanationText}>{primaryCdss.explanation}</Text>

              {primaryCdss.recommendedAction && (
                <View style={styles.cdssActionBox}>
                  <Text style={styles.cdssActionTitle}>
                    {t('careEpisodeTimeline.recommendedNextAction', { defaultValue: 'Recommended Action:' })}
                  </Text>
                  <Text style={styles.cdssActionValue}>{primaryCdss.recommendedAction}</Text>
                </View>
              )}
            </View>
          )}

          {/* 8. REFERRAL LIFECYCLE */}
          {record.referrals.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="referral" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.referralJourney', { defaultValue: 'REFERRAL LIFECYCLE' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Referral to ${record.referrals[0]?.targetFacilityName || 'facility'}. Status is ${
                    record.referrals[0]?.status
                  }. Urgency: ${record.referrals[0]?.urgency}.`}
                  compact
                />
              </View>

              {record.referrals.map((ref) => (
                <View key={ref.id} style={styles.referralCard}>
                  <View style={styles.subCardHeader}>
                    <Text style={styles.referralFacility}>
                      {ref.targetFacilityName || 'Designated Health Facility'}
                    </Text>
                    <StatusBadge label={ref.status} variant="info" size="sm" />
                  </View>
                  <Text style={styles.referralDetail}>
                    Urgency: <Text style={{ fontWeight: '700' }}>{ref.urgency.toUpperCase()}</Text>
                  </Text>
                  <Text style={styles.referralDetail}>Reason: {ref.reason}</Text>
                  <Text style={styles.timestampText}>
                    Dispatched on {new Date(ref.createdAt).toLocaleDateString()}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* 9. DOCTOR CONSULTATION */}
          {doctorConsultations.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="medical" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.doctorConsultation', { defaultValue: 'DOCTOR CONSULTATION' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak="Doctor consultation conducted by Medical Officer. Clinical examination and treatment orders completed."
                  compact
                />
              </View>

              {doctorConsultations.map((docEnc: any) => (
                <View key={docEnc.id} style={styles.doctorConsultBox}>
                  <Text style={styles.doctorName}>
                    {formatClinicianTitle(docEnc.performedBy)}
                  </Text>
                  <Text style={styles.provenanceText}>
                    Consultation Date: {new Date(docEnc.date).toLocaleDateString()}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* 10. PRESCRIPTION & PHARMACY FULFILLMENT */}
          {record.prescriptions.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="medication" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {isPatientRole
                      ? t('careEpisodeTimeline.yourPrescription', { defaultValue: 'PRESCRIBED MEDICINES' })
                      : t('careEpisodeTimeline.prescriptionAndMeds', {
                          defaultValue: 'PRESCRIPTION & MEDICINE FULFILLMENT',
                        })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Prescribed medicines: ${record.prescriptions
                    .flatMap((p) => p.items.map((i) => `${i.name}, ${i.dosage}, ${i.frequency}`))
                    .join('. ')}`}
                  compact
                />
              </View>

              {record.prescriptions.map((rx) => (
                <View key={rx.id} style={styles.prescriptionBlock}>
                  <View style={styles.subCardHeader}>
                    <Text style={styles.rxHeaderTitle}>
                      {t('careEpisodeTimeline.prescriptionOrder', { defaultValue: 'Prescription Order' })}
                    </Text>
                    {onViewPrescription && (
                      <TouchableOpacity
                        onPress={() => onViewPrescription(rx.id)}
                        style={styles.viewRxBtn}
                        accessibilityRole="button"
                      >
                        <Text style={styles.viewRxBtnText}>View Details ›</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={styles.timestampText}>
                    Prescribed on {new Date(rx.createdAt).toLocaleDateString()}
                  </Text>
                  {rx.notes ? <Text style={styles.rxNotes}>Advice: {rx.notes}</Text> : null}

                  <View style={styles.rxItemsList}>
                    {rx.items.map((it, itIdx) => (
                      <View key={itIdx} style={styles.medItemRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.medName}>{it.name}</Text>
                          <Text style={styles.medDosage}>
                            {it.dosage} • {it.frequency} • {it.duration}
                          </Text>
                        </View>
                        <View style={styles.dispenseBadge}>
                          <StatusBadge
                            label={
                              it.dispenseStatus === 'DISPENSED'
                                ? 'Fully Dispensed'
                                : it.dispenseStatus === 'PARTIAL'
                                ? 'Partially Dispensed'
                                : 'Pending Collection'
                            }
                            variant={
                              it.dispenseStatus === 'DISPENSED'
                                ? 'success'
                                : it.dispenseStatus === 'PARTIAL'
                                ? 'warning'
                                : 'neutral'
                            }
                            size="sm"
                          />
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* 10b. PRESCRIPTION DOCUMENT */}
          {prescriptionDocuments.length > 0 ? (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="document" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('documents.prescriptionDoc', { defaultValue: 'PRESCRIPTION DOCUMENT' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={t('documents.prescriptionAudio', {
                    defaultValue: 'Doctor uploaded prescription document. Tap view prescription to examine.',
                  })}
                  compact
                />
              </View>

              {prescriptionDocuments.map((doc) => {
                const isSynced = Boolean(doc.remoteStorageKey || doc.syncedAt);
                const isLocalOnly = Boolean(doc.localPath && !isSynced);
                const syncStatusLabel = isSynced
                  ? t('sync.synced', { defaultValue: 'Synced' })
                  : isLocalOnly
                  ? t('documents.savedLocally', { defaultValue: 'Saved on this device · Waiting to sync' })
                  : t('documents.unavailableOffline', { defaultValue: "Prescription document isn't available offline" });

                const syncStatusVariant: StatusVariant = isSynced ? 'success' : isLocalOnly ? 'warning' : 'neutral';

                const prescribedDate = doc.reportDate || doc.createdAt;
                const formattedDocDate = new Date(prescribedDate).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                });

                const clinician = formatClinicianTitle(doc.capturedBy);
                const facility =
                  doc.sourceFacilityName ||
                  record.referrals[0]?.targetFacilityName ||
                  'Primary Health Centre';

                return (
                  <View key={doc.id} style={styles.prescriptionDocBlock}>
                    <View style={styles.subCardHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rxDocTitle}>
                          {t('documents.doctorUploadedSub', { defaultValue: "Doctor's prescription" })}
                        </Text>
                        <Text style={styles.timestampText}>
                          Prescribed on {formattedDocDate} • {clinician}
                        </Text>
                        {facility ? (
                          <Text style={styles.docFacilityText}>{facility}</Text>
                        ) : null}
                      </View>
                      <StatusBadge
                        label={syncStatusLabel}
                        variant={syncStatusVariant}
                        size="sm"
                      />
                    </View>

                    <TouchableOpacity
                      style={styles.viewPrescriptionDocBtn}
                      onPress={() => setSelectedPrescriptionDocForView(doc)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="View prescription document"
                    >
                      <Text style={styles.viewPrescriptionDocBtnText}>
                        {t('documents.viewPrescription', { defaultValue: 'View Prescription →' })}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          ) : record.prescriptions.length > 0 ? (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="document" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('documents.prescriptionDoc', { defaultValue: 'PRESCRIPTION DOCUMENT' })}
                  </Text>
                </View>
              </View>
              <Text style={styles.noDocText}>
                {t('documents.docNotAvailableYet', { defaultValue: 'Prescription document not available yet.' })}
              </Text>
            </View>
          ) : null}

          {/* 11. DIAGNOSTICS & LAB INVESTIGATIONS */}
          {((record.diagnostics && record.diagnostics.length > 0) || detailedOrders.length > 0) && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="document" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.investigations', { defaultValue: 'LAB INVESTIGATIONS' })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Lab tests: ${(detailedOrders.length > 0 ? detailedOrders : record.diagnostics)
                    .map((d) => `${d.testName}, status ${d.status}`)
                    .join('. ')}`}
                  compact
                />
              </View>

              {(detailedOrders.length > 0 ? detailedOrders : record.diagnostics).map((diag) => {
                const detailedOrder = detailedOrders.find((o) => o.id === diag.id) || (diag as any);
                const attachments: ClinicalDocument[] = (detailedOrder as any).attachments || (diag as any).attachments || [];
                const isDoctor = role === 'doctor' || sessionRole === 'doctor';
                const isVerified = diag.status === 'VERIFIED';
                const isResultAvailable =
                  diag.status === 'RESULT_AVAILABLE' ||
                  Boolean(detailedOrder?.attachments && detailedOrder.attachments.length > 0) ||
                  Boolean((diag as any).attachments && (diag as any).attachments.length > 0);

                const statusLabel =
                  role === 'patient'
                    ? diag.status === 'REVIEWED'
                      ? 'Result reviewed by doctor'
                      : isVerified
                      ? 'Doctor Verified'
                      : isResultAvailable
                      ? 'Result available'
                      : 'Test pending'
                    : role === 'asha'
                    ? diag.status === 'REVIEWED'
                      ? 'Doctor reviewed result'
                      : isVerified
                      ? 'Result verified · Review pending'
                      : isResultAvailable
                      ? 'Result available · Doctor review pending'
                      : 'Ordered · Awaiting completion'
                    : isVerified
                    ? 'Doctor Verified'
                    : isResultAvailable
                    ? 'Result available'
                    : diag.status.replace(/_/g, ' ');

                return (
                  <View key={diag.id} style={styles.diagCard}>
                    <View style={styles.subCardHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.diagName}>{diag.testName}</Text>
                        <Text style={styles.timestampText}>
                          Ordered on {new Date(diag.createdAt).toLocaleDateString()}
                        </Text>
                      </View>
                      <StatusBadge
                        label={statusLabel}
                        variant={diag.status === 'REVIEWED' || isVerified ? 'success' : isResultAvailable ? 'warning' : 'info'}
                        size="sm"
                      />
                    </View>

                    {diag.resultSummary && (
                      <View style={styles.diagResultBox}>
                        <Text style={styles.diagResultLabel}>
                          {t('diagnostics.verifiedResult', { defaultValue: 'Result:' })}
                        </Text>
                        <Text style={styles.diagResultText}>{diag.resultSummary}</Text>
                      </View>
                    )}

                    {detailedOrder.clinicalIndication ? (
                      <Text style={styles.diagIndication}>
                        Indication: {detailedOrder.clinicalIndication}
                      </Text>
                    ) : null}

                    {/* Supporting Reports Section */}
                    <View style={styles.attachmentsSection}>
                      <Text style={styles.attachmentsHeader}>
                        {t('diagnostics.supportingReports', { defaultValue: 'SUPPORTING MEDICAL REPORTS' })}{' '}
                        ({attachments.length})
                      </Text>

                      {attachments.length === 0 ? (
                        <Text style={styles.noAttachmentsText}>
                          {t('diagnostics.noReportsAttached', {
                            defaultValue: 'No external reports attached yet.',
                          })}
                        </Text>
                      ) : (
                        attachments.map((doc) => {
                          const isDocVerified = doc.verificationStatus === 'VERIFIED';
                          const provenanceLabel = isDocVerified
                            ? 'Doctor verified'
                            : doc.uploadedRole === 'PATIENT'
                            ? 'Patient-provided · Not verified'
                            : doc.uploadedRole === 'ASHA'
                            ? 'ASHA-uploaded · Not verified'
                            : 'Doctor-attached · Not verified';

                          const isTextReport = doc.mimeType === 'text/plain';

                          return (
                            <View key={doc.id} style={styles.attachmentItemRow}>
                              <View style={styles.attachmentIconBox}>
                                <AppIcon
                                  name={isTextReport ? 'document' : 'camera'}
                                  size="sm"
                                  color={colors.primaryDark}
                                />
                              </View>
                              <View style={styles.attachmentInfoCol}>
                                <View style={styles.attachmentTitleRow}>
                                  <Text style={styles.attachmentTitleText} numberOfLines={1}>
                                    {isTextReport
                                      ? 'Patient Manual Entry'
                                      : doc.localPath.split('/').pop() || 'Medical Report'}
                                  </Text>
                                  <StatusBadge
                                    label={provenanceLabel}
                                    variant={isDocVerified ? 'success' : 'neutral'}
                                    size="sm"
                                  />
                                </View>
                                <Text style={styles.attachmentMetaText}>
                                  {doc.reportDate ? `Report Date: ${doc.reportDate} · ` : ''}
                                  {doc.sourceFacilityName ? `${doc.sourceFacilityName} · ` : ''}
                                  Uploaded on {new Date(doc.createdAt).toLocaleDateString()}
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={styles.viewDocButton}
                                onPress={() => {
                                  setSelectedDocForView(doc);
                                  setSelectedOrderForView(detailedOrder);
                                  setIsViewerModalVisible(true);
                                }}
                                accessibilityRole="button"
                              >
                                <Text style={styles.viewDocButtonText}>
                                  {isVerified ? 'View Original' : 'View'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          );
                        })
                      )}
                    </View>

                    {/* Action Bar for this Diagnostic Order */}
                    <View style={styles.diagActionRow}>
                      {diag.status !== 'CANCELLED' && (
                        <TouchableOpacity
                          style={styles.diagAddReportBtn}
                          onPress={() => {
                            setSelectedOrderForAttach(detailedOrder);
                            setIsAttachModalVisible(true);
                          }}
                          accessibilityRole="button"
                        >
                          <AppIcon name="add" size="xs" color={colors.primaryDark} />
                          <Text style={styles.diagAddReportBtnText}>
                            {attachments.length > 0
                              ? t('diagnostics.addAnotherReport', { defaultValue: 'Add Another Report' })
                              : t('diagnostics.addReport', { defaultValue: 'Add Report' })}
                          </Text>
                        </TouchableOpacity>
                      )}

                      {isDoctor && !isVerified && (
                        <TouchableOpacity
                          style={styles.diagVerifyBtn}
                          onPress={() => {
                            setSelectedOrderForVerify(detailedOrder);
                            setSelectedDocForVerify(attachments.length > 0 ? attachments[0] : null);
                            setIsVerifyModalVisible(true);
                          }}
                          accessibilityRole="button"
                        >
                          <AppIcon name="check" size="xs" color={colors.surface} />
                          <Text style={styles.diagVerifyBtnText}>
                            {t('diagnostics.enterVerifyResult', { defaultValue: 'Enter / Verify Result' })}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* 12. COMMUNITY FOLLOW-UP & ASHA TASKS */}
          {hasFollowupsOrTasks && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleGroup}>
                  <AppIcon name="calendar" size="sm" color={colors.primaryDark} />
                  <Text style={styles.sectionHeading}>
                    {t('careEpisodeTimeline.followupAndTasks', {
                      defaultValue: 'FOLLOW-UP & COMMUNITY TASKS',
                    })}
                  </Text>
                </View>
                <AudioGuidanceButton
                  textToSpeak={`Follow-up and community tasks scheduled. ${record.ashaTasks
                    .map((t) => t.title)
                    .concat(record.followups.map(() => 'Community follow-up'))
                    .join('. ')}`}
                  compact
                />
              </View>

              {record.ashaTasks.map((task) => (
                <View key={task.id} style={styles.taskCard}>
                  <View style={styles.subCardHeader}>
                    <Text style={styles.taskTitle}>ASHA Task: {task.title}</Text>
                    <StatusBadge label={task.status} variant="info" size="sm" />
                  </View>
                  {task.instructions && (
                    <Text style={styles.taskInstructions}>{task.instructions}</Text>
                  )}
                  <Text style={styles.timestampText}>
                    Due: {new Date(task.dueDate).toLocaleDateString()}
                  </Text>
                </View>
              ))}

              {record.followups.map((fup) => (
                <View key={fup.id} style={styles.taskCard}>
                  <View style={styles.subCardHeader}>
                    <Text style={styles.taskTitle}>Community Follow-up</Text>
                    <StatusBadge label={fup.status} variant="info" size="sm" />
                  </View>
                  {fup.instructions && (
                    <Text style={styles.taskInstructions}>{fup.instructions}</Text>
                  )}
                  <Text style={styles.timestampText}>
                    Due: {new Date(fup.dueDate).toLocaleDateString()}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {/* 13. CURRENT STATUS & WHAT HAPPENS NEXT */}
          <View style={[styles.sectionCard, styles.nextStepsCard]}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <AppIcon name="check" size="sm" color={colors.primaryDark} />
                <Text style={styles.sectionHeading}>
                  {t('careEpisodeTimeline.whatHappensNext', { defaultValue: 'WHAT HAPPENS NEXT?' })}
                </Text>
              </View>
              <AudioGuidanceButton
                textToSpeak={`What happens next: Current status is ${getBlockerLabel(
                  effectiveBlocker,
                  effectiveStatus
                )}. Please follow up according to the indicated next steps.`}
                compact
              />
            </View>

            <Text style={styles.nextStepsStatusTitle}>
              {t('careEpisodeTimeline.currentEpisodeStatus', { defaultValue: 'Current Status:' })}{' '}
              <Text style={{ fontWeight: '800', color: colors.primaryDark }}>
                {getBlockerLabel(effectiveBlocker, effectiveStatus)}
              </Text>
            </Text>

            <Text style={styles.nextStepsBody}>
              {effectiveBlocker === 'WAITING_FOR_INVESTIGATION'
                ? t('careEpisodeTimeline.labExplanation', {
                    defaultValue: 'Your diagnostic test has been ordered. Please complete the test and add the medical report when available.',
                  })
                : effectiveBlocker === 'WAITING_FOR_RESULT_REVIEW'
                ? t('careEpisodeTimeline.labReviewExplanation', {
                    defaultValue: 'Diagnostic test results are available. Your Medical Officer will review them and update your care plan.',
                  })
                : effectiveBlocker === 'RESOLVED'
                ? t('careEpisodeTimeline.resolvedExplanation', {
                    defaultValue: 'All medical consultations, prescriptions, and follow-ups for this episode are complete. No further action needed unless new symptoms arise.',
                  })
                : effectiveBlocker === 'WAITING_FOR_MEDICINE'
                ? t('careEpisodeTimeline.medicineExplanation', {
                    defaultValue: 'Please collect your pending prescribed medicines from your village pharmacy or Jan Aushadhi Kendra.',
                  })
                : effectiveBlocker === 'WAITING_FOR_FOLLOWUP'
                ? t('careEpisodeTimeline.followupExplanation', {
                    defaultValue: 'A follow-up visit is scheduled with your frontline ASHA worker to monitor your recovery.',
                  })
                : t('careEpisodeTimeline.routineNextStep', {
                    defaultValue: 'Follow the prescribed treatment and health guidelines. Contact your ASHA worker if your symptoms worsen.',
                  })}
            </Text>
          </View>
        </View>
      </ScreenContainer>

      {/* Supporting Report Modals */}
      {selectedOrderForAttach && (
        <DiagnosticReportAttachmentModal
          visible={isAttachModalVisible}
          diagnosticOrder={selectedOrderForAttach}
          patient={
            derivedPatient ||
            (({
              id: selectedOrderForAttach.patientId,
              fullName: 'Patient',
              age: 0,
              gender: 'other',
              phone: '',
            } as unknown) as Patient)
          }
          careEpisodeId={careEpisodeId === 'legacy_records' ? undefined : careEpisodeId}
          encounterId={selectedOrderForAttach.encounterId}
          actorId={currentUserId || 'user_local'}
          actorRole={effectiveActorRole}
          onClose={() => {
            setIsAttachModalVisible(false);
            setSelectedOrderForAttach(null);
          }}
          onReportAttached={async () => {
            setIsAttachModalVisible(false);
            setSelectedOrderForAttach(null);
            await loadEpisodeData();
          }}
        />
      )}

      {selectedOrderForView && selectedDocForView && (
        <DiagnosticReportViewerModal
          visible={isViewerModalVisible}
          document={selectedDocForView}
          diagnosticOrder={selectedOrderForView}
          patient={derivedPatient}
          userRole={role}
          doctorId={currentUserId || 'doc_local'}
          onClose={() => {
            setIsViewerModalVisible(false);
            setSelectedDocForView(null);
            setSelectedOrderForView(null);
          }}
          onDocumentVerified={async () => {
            await loadEpisodeData();
          }}
          onOpenVerification={(order, doc) => {
            setIsViewerModalVisible(false);
            setSelectedDocForView(null);
            setSelectedOrderForView(null);
            setSelectedOrderForVerify(order);
            setSelectedDocForVerify(doc);
            setIsVerifyModalVisible(true);
          }}
        />
      )}

      {selectedOrderForVerify && (
        <DoctorResultVerificationModal
          visible={isVerifyModalVisible}
          diagnosticOrder={selectedOrderForVerify}
          patient={
            derivedPatient ||
            (({
              id: selectedOrderForVerify.patientId,
              fullName: 'Patient',
              age: 0,
              gender: 'other',
              phone: '',
            } as unknown) as Patient)
          }
          supportingDoc={selectedDocForVerify}
          doctorId={currentUserId || 'doc_local'}
          doctorRole={sessionRole || 'doctor'}
          onClose={() => {
            setIsVerifyModalVisible(false);
            setSelectedOrderForVerify(null);
            setSelectedDocForVerify(null);
          }}
          onVerified={async () => {
            setIsVerifyModalVisible(false);
            setSelectedOrderForVerify(null);
            setSelectedDocForVerify(null);
            await loadEpisodeData();
          }}
        />
      )}

      {/* Dedicated Full-Screen Prescription Document Viewer Modal */}
      {selectedPrescriptionDocForView && (
        <ClinicalDocumentViewerModal
          visible={Boolean(selectedPrescriptionDocForView)}
          document={selectedPrescriptionDocForView}
          patient={derivedPatient}
          prescription={
            (record.prescriptions.find((p) => p.id === selectedPrescriptionDocForView.prescriptionId) ||
            record.prescriptions[0] ||
            null) as unknown as Prescription | null
          }
          facilityName={
            selectedPrescriptionDocForView.sourceFacilityName ||
            record.referrals[0]?.targetFacilityName ||
            'Primary Health Centre'
          }
          doctorName={formatClinicianTitle(selectedPrescriptionDocForView.capturedBy)}
          date={selectedPrescriptionDocForView.reportDate || selectedPrescriptionDocForView.createdAt}
          onClose={() => setSelectedPrescriptionDocForView(null)}
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    maxWidth: 900,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
  },
  loadingContainer: {
    padding: spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...layout.cardShadow,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionHeading: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.8,
  },
  summaryTitleText: {
    ...typography.h3,
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  metaInfoBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    gap: 4,
  },
  metaInfoText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  bodyText: {
    ...typography.body,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  encounterRow: {
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  encounterTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  provenanceText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 4,
  },
  vitalCell: {
    width: '47%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
  },
  vitalLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  vitalValue: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  symptomRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginBottom: 4,
  },
  symptomBullet: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  symptomText: {
    ...typography.bodySmall,
    color: colors.textPrimary,
  },
  barrierItemBox: {
    backgroundColor: colors.warningBg,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 6,
  },
  barrierType: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.warningText,
  },
  barrierDesc: {
    ...typography.caption,
    color: colors.textPrimary,
    marginTop: 2,
  },
  cdssHeaderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  cdssTierLabel: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  cdssExplanationText: {
    ...typography.bodySmall,
    color: colors.textPrimary,
    lineHeight: 18,
    marginBottom: 8,
  },
  cdssActionBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: 6,
    padding: spacing.sm,
  },
  cdssActionTitle: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  cdssActionValue: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.primaryDark,
    marginTop: 2,
  },
  referralCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  subCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  referralFacility: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  referralDetail: {
    ...typography.caption,
    color: colors.textPrimary,
    marginTop: 2,
  },
  timestampText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 4,
  },
  doctorConsultBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
  },
  doctorName: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  prescriptionBlock: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rxHeaderTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  viewRxBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: colors.primarySubtle,
    borderRadius: 4,
  },
  viewRxBtnText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  prescriptionDocBlock: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rxDocTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  docFacilityText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  viewPrescriptionDocBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1,
    borderColor: colors.primaryDark,
    borderRadius: layout.borderRadiusSm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewPrescriptionDocBtnText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
  },
  noDocText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  rxNotes: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 4,
    fontStyle: 'italic',
  },
  rxItemsList: {
    marginTop: 6,
  },
  medItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  medName: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  medDosage: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  dispenseBadge: {
    marginLeft: 8,
  },
  diagCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  diagName: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  diagResult: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 2,
  },
  taskCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    padding: spacing.sm,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  taskTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  taskInstructions: {
    ...typography.caption,
    color: colors.textPrimary,
    marginTop: 2,
  },
  nextStepsCard: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  nextStepsStatusTitle: {
    ...typography.body,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  nextStepsBody: {
    ...typography.bodySmall,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  diagResultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.successBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 4,
    gap: spacing.xs,
  },
  diagResultLabel: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.successText,
  },
  diagResultText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.successText,
  },
  diagIndication: {
    ...typography.caption,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginTop: 4,
  },
  attachmentsSection: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  attachmentsHeader: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  noAttachmentsText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginVertical: 4,
  },
  attachmentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: spacing.xs,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginVertical: 3,
  },
  attachmentIconBox: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  attachmentInfoCol: {
    flex: 1,
  },
  attachmentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  attachmentTitleText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    maxWidth: 160,
  },
  attachmentMetaText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  viewDocButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: colors.primarySubtle,
    borderRadius: 4,
    marginLeft: spacing.xs,
  },
  viewDocButtonText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  diagActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  diagAddReportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.primarySubtle,
    borderRadius: 6,
  },
  diagAddReportBtnText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  diagVerifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.primary,
    borderRadius: 6,
  },
  diagVerifyBtnText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.surface,
  },
});
