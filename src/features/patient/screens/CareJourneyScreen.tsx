/**
 * Patient Care Journey Timeline Screen (Offline-First Longitudinal Record).
 * Displays complete chronological timeline of vitals, triage risk assessments, referrals, and prescriptions.
 * Prominently displays unique Patient ID (JA-PAT-XXXXXX), supports ASHA demographic editing, and PIN resets.
 * Subscribes to real-time repository updates for zero-delay UI consistency across roles.
 * Aligned with Design.md §8, PRD.md §7, Rules.md §3, and ASHA Field UX Standards.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { AppButton } from '../../../components/AppButton';
import { PinInput } from '../../../components/PinInput';
import { CareEpisodeTimelineCard } from '../components/CareEpisodeTimelineCard';
import { AppIcon } from '../../../components/icons/AppIcon';
import { EditPatientModal } from '../components/EditPatientModal';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { PrescriptionDetailsScreen } from './PrescriptionDetailsScreen';
import {
  encounterRepository,
  TimelineEvent,
  careGapRepository,
  clinicalDocumentRepository,
  visitDraftRepository,
  VisitDraftRecord,
  careEpisodeRepository,
  CareEpisodeTimelineRecord,
  referralRepository,
  prescriptionRepository,
  dispensingRepository,
  diagnosticRepository,
} from '../../../storage';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { useSessionStore } from '../../../core/sessionStore';
import { patientAuthService } from '../../../services/patientAuthService';
import { Patient, CareGap, ClinicalDocument } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface CareJourneyScreenProps {
  patient: Patient;
  onNavigateToRecordVitals?: (patient: Patient) => void;
  onNavigateToCreateReferral?: (patient: Patient) => void;
  onOpenFullDetails?: (episodeId: string) => void;
  onBack?: () => void;
}

export const CareJourneyScreen: React.FC<CareJourneyScreenProps> = ({
  patient: initialPatient,
  onNavigateToRecordVitals,
  onNavigateToCreateReferral,
  onOpenFullDetails,
  onBack,
}) => {
  const { t } = useTranslation();
  const currentRole = useSessionStore((state) => state.currentRole);
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';

  const [currentPatient, setCurrentPatient] = useState<Patient>(initialPatient);
  const [timelineEvents, setTimelineEvents] = useState<TimelineEvent[]>([]);
  const [episodeTimeline, setEpisodeTimeline] = useState<CareEpisodeTimelineRecord[]>([]);
  const [expandedEpisodeMap, setExpandedEpisodeMap] = useState<Record<string, boolean>>({});
  const [patientGaps, setPatientGaps] = useState<CareGap[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [showAllTimeline, setShowAllTimeline] = useState(false);

  // Edit Demographics Modal State
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);

  // Document Viewer State
  const [selectedDocument, setSelectedDocument] = useState<ClinicalDocument | null>(null);
  const [isDocViewerVisible, setIsDocViewerVisible] = useState(false);
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string | null>(null);

  // ASHA PIN Reset Modal State
  const [isPinResetVisible, setIsPinResetVisible] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinResetError, setPinResetError] = useState<string | null>(null);
  const [pinResetSuccess, setPinResetSuccess] = useState(false);
  const [isSavingPin, setIsSavingPin] = useState(false);

  // 1. Subscribe to real-time patient demographic updates
  useEffect(() => {
    setCurrentPatient(initialPatient);

    // Initial local-first fetch with background remote check
    patientRepository.fetchFresh(initialPatient.id).then((fresh) => {
      if (fresh) setCurrentPatient(fresh);
    });

    const unsubscribe = patientRepository.subscribeToPatient(initialPatient.id, (updated) => {
      if (updated) {
        logger.info('CareJourneyScreen', `Received real-time patient update for ${initialPatient.id}`);
        setCurrentPatient(updated);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [initialPatient.id]);

  const [activeDraft, setActiveDraft] = useState<VisitDraftRecord | null>(null);

  const loadTimeline = useCallback(async () => {
    try {
      const [events, gaps, draft, epTimeline] = await Promise.all([
        encounterRepository.getCareJourneyTimeline(initialPatient.id),
        careGapRepository.getActiveGaps().catch(() => []),
        visitDraftRepository.getDraft(initialPatient.id, currentUserId).catch(() => null),
        careEpisodeRepository.getCareEpisodeTimeline(initialPatient.id).catch(() => []),
      ]);
      setTimelineEvents(events);
      setPatientGaps((gaps || []).filter((g: CareGap) => g.patientId === initialPatient.id));
      setActiveDraft(draft);
      setEpisodeTimeline(epTimeline || []);
      if (epTimeline && epTimeline.length > 0) {
        setExpandedEpisodeMap((prev) => {
          if (Object.keys(prev).length === 0) {
            return { [epTimeline[0].id]: true };
          }
          return prev;
        });
      }
    } catch (err) {
      logger.error('CareJourneyScreen', 'Failed to load timeline events', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [initialPatient.id, currentUserId]);

  useEffect(() => {
    loadTimeline();
    const unsubEncounter = encounterRepository.subscribe(() => {
      loadTimeline();
    });
    const unsubRx = prescriptionRepository.subscribe(() => {
      loadTimeline();
    });
    const unsubDisp = dispensingRepository.subscribe(() => {
      loadTimeline();
    });
    const unsubRef = referralRepository.subscribe(() => {
      loadTimeline();
    });
    const unsubDiag = diagnosticRepository.subscribe(() => {
      loadTimeline();
    });
    return () => {
      unsubEncounter();
      unsubRx();
      unsubDisp();
      unsubRef();
      unsubDiag();
    };
  }, [loadTimeline]);

  const onRefresh = () => {
    setIsRefreshing(true);
    patientRepository.fetchFresh(initialPatient.id).then((fresh) => {
      if (fresh) setCurrentPatient(fresh);
    });
    loadTimeline();
  };

  const handleViewDocument = async (documentId: string) => {
    try {
      const doc = await clinicalDocumentRepository.getById(documentId);
      if (doc) {
        setSelectedDocument(doc);
        setIsDocViewerVisible(true);
      }
    } catch (err) {
      logger.error('CareJourneyScreen', 'Failed to retrieve clinical document for viewing', { error: String(err) });
    }
  };

  const handleResetPin = async () => {
    setPinResetError(null);

    if (newPin.length !== 6 || !/^\d{6}$/.test(newPin)) {
      setPinResetError('PIN must be exactly 6 digits');
      return;
    }

    if (newPin !== confirmNewPin) {
      setPinResetError('PINs do not match. Please re-enter.');
      return;
    }

    setIsSavingPin(true);
    try {
      const res = await patientAuthService.setupOrResetPin(initialPatient.id, newPin);
      if (res.success) {
        setPinResetSuccess(true);
        setTimeout(() => {
          setIsPinResetVisible(false);
          setPinResetSuccess(false);
          setNewPin('');
          setConfirmNewPin('');
        }, 1500);
      } else {
        setPinResetError(res.error || 'Could not reset PIN');
      }
    } catch (err) {
      setPinResetError('Failed to reset PIN. Please try again.');
    } finally {
      setIsSavingPin(false);
    }
  };

  const { firstName, lastName, age, gender, village } =
    currentPatient.demographics;
  const fullName = `${firstName} ${lastName}`;
  const genderLabel = gender.charAt(0).toUpperCase() + gender.slice(1);
  const patientIdentifier = currentPatient.patientIdentifier || 'ID Pending';
  const hasActions = Boolean(onNavigateToRecordVitals || onNavigateToCreateReferral);

  // Derived Care Status Summary & Clinical Events
  const lastVisitEvent = timelineEvents.find((e) => e.type === 'vitals' || e.type === 'encounter');
  const latestTriageEvent = timelineEvents.find((e) => e.type === 'triage');
  const activeReferralEvent = timelineEvents.find(
    (e) =>
      e.type === 'referral' &&
      e.badge?.label !== 'Completed' &&
      e.badge?.label !== 'Cancelled' &&
      e.badge?.label !== 'Rejected'
  );
  const completedReferralEvent = !activeReferralEvent
    ? timelineEvents.find((e) => e.type === 'referral' && e.badge?.label === 'Completed')
    : undefined;
  const activeCareGap = patientGaps.find((g) => !g.resolvedAt);
  const hasActiveGap = Boolean(activeCareGap);

  // Authoritative Derived Next Action (Strict Priority Model & Clinical Semantics)
  const nextAction = useMemo(() => {
    // Priority 1: Unresolved Emergency Escalation
    if (latestTriageEvent && latestTriageEvent.title.includes('EMERGENCY')) {
      return {
        tag: 'EMERGENCY PROTOCOL',
        title: 'Immediate Emergency Escalation',
        subtitle: latestTriageEvent.summary || 'Immediate emergency escalation required. Route to emergency facility.',
        icon: 'danger' as const,
        iconColor: colors.danger,
        bgColor: colors.dangerBg,
        buttonBg: colors.danger,
        buttonTextColor: colors.textOnPrimary,
        actionTitle: onNavigateToCreateReferral ? 'Emergency Escalation' : 'Review Vitals',
        onPress: () => {
          if (onNavigateToCreateReferral) onNavigateToCreateReferral(currentPatient);
          else if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
        },
      };
    }

    // Priority 2: High Risk Triage (Prompt evaluation / referral, NOT emergency)
    if (latestTriageEvent && latestTriageEvent.title.includes('HIGH')) {
      return {
        tag: 'HIGH CLINICAL RISK',
        title: 'Prompt Clinical Evaluation / Referral',
        subtitle: latestTriageEvent.summary || 'Urgent evaluation by PHC medical officer recommended within 24 hours.',
        icon: 'warning' as const,
        iconColor: colors.dangerText,
        bgColor: colors.dangerBg,
        buttonBg: colors.danger,
        buttonTextColor: colors.textOnPrimary,
        actionTitle: onNavigateToCreateReferral ? 'Refer to Facility' : 'Review Vitals',
        onPress: () => {
          if (onNavigateToCreateReferral) onNavigateToCreateReferral(currentPatient);
          else if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
        },
      };
    }

    // Priority 3: Overdue Follow-up / Clinical Care Gap
    if (activeCareGap) {
      const gapDesc = activeCareGap.type === 'missed_followup'
        ? 'Clinical follow-up is overdue'
        : activeCareGap.type === 'stalled_referral'
        ? 'Active referral requires field status check'
        : 'Patient visit is overdue';
      return {
        tag: 'CARE GAP OVERDUE',
        title: gapDesc,
        subtitle: `Due since ${new Date(activeCareGap.detectedAt).toLocaleDateString()}. Address to close clinical care gap.`,
        icon: 'warning' as const,
        iconColor: colors.warningText,
        bgColor: colors.warningBg,
        buttonBg: colors.warning,
        buttonTextColor: colors.surface,
        actionTitle: onNavigateToRecordVitals ? 'Record Field Visit' : undefined,
        onPress: () => {
          if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
        },
      };
    }

    // Priority 4: Moderate Risk Triage (Clinical review / follow-up)
    if (latestTriageEvent && (latestTriageEvent.title.includes('MEDIUM') || latestTriageEvent.title.includes('MODERATE'))) {
      return {
        tag: 'MODERATE CONCERN',
        title: 'Clinical Review / Follow-up Due',
        subtitle: latestTriageEvent.summary || 'Schedule follow-up visit with ASHA or teleconsultation within 3 days.',
        icon: 'warning' as const,
        iconColor: colors.warningText,
        bgColor: colors.warningBg,
        buttonBg: colors.warning,
        buttonTextColor: colors.surface,
        actionTitle: onNavigateToRecordVitals ? 'Record Follow-up' : undefined,
        onPress: () => {
          if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
        },
      };
    }

    // Priority 5: Referral Next Action derived from exact FSM state
    if (activeReferralEvent) {
      const refStatus = activeReferralEvent.badge?.label || '';
      if (refStatus === 'Created') {
        return {
          tag: 'REFERRAL IN PROGRESS',
          title: 'Track Referral',
          subtitle: `Referral created for ${activeReferralEvent.summary || 'facility'}. Assist patient with preparation.`,
          icon: 'referral' as const,
          iconColor: colors.primaryDark,
          bgColor: colors.primarySubtle,
          buttonBg: colors.surfaceSubtle,
          buttonTextColor: colors.primaryDark,
          actionTitle: undefined,
          onPress: undefined,
        };
      }
      if (refStatus === 'Routed') {
        return {
          tag: 'REFERRAL IN PROGRESS',
          title: 'Track Facility Arrival',
          subtitle: `Referral dispatched to ${activeReferralEvent.summary || 'facility'}. Confirm patient arrival.`,
          icon: 'referral' as const,
          iconColor: colors.primaryDark,
          bgColor: colors.primarySubtle,
          buttonBg: colors.surfaceSubtle,
          buttonTextColor: colors.primaryDark,
          actionTitle: undefined,
          onPress: undefined,
        };
      }
      if (refStatus === 'Accepted') {
        return {
          tag: 'REFERRAL ACCEPTED',
          title: 'Await Facility Action',
          subtitle: 'Designated hospital has accepted the referral and scheduled examination.',
          icon: 'referral' as const,
          iconColor: colors.primaryDark,
          bgColor: colors.primarySubtle,
          buttonBg: colors.surfaceSubtle,
          buttonTextColor: colors.primaryDark,
          actionTitle: undefined,
          onPress: undefined,
        };
      }
      if (refStatus === 'Patient Reached' || refStatus === 'In Consultation' || refStatus === 'Consultation Completed') {
        return {
          tag: 'PATIENT AT FACILITY',
          title: 'Await Medical Consultation',
          subtitle: 'Patient reached facility. Medical officer examination in progress.',
          icon: 'hospital' as const,
          iconColor: colors.primaryDark,
          bgColor: colors.primarySubtle,
          buttonBg: colors.surfaceSubtle,
          buttonTextColor: colors.primaryDark,
          actionTitle: undefined,
          onPress: undefined,
        };
      }
      if (refStatus === 'Follow-up') {
        return {
          tag: 'POST-REFERRAL FOLLOW-UP',
          title: 'Record Follow-up Visit',
          subtitle: 'Hospital consultation complete. Community follow-up monitoring required.',
          icon: 'vitals' as const,
          iconColor: colors.primaryDark,
          bgColor: colors.primarySubtle,
          buttonBg: colors.primaryDark,
          buttonTextColor: colors.textOnPrimary,
          actionTitle: onNavigateToRecordVitals ? 'Record Follow-up Visit' : undefined,
          onPress: () => {
            if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
          },
        };
      }
    }

    // Priority 6: No recorded clinical encounters yet
    if (!lastVisitEvent) {
      return {
        tag: 'INITIAL ENCOUNTER',
        title: 'No Recorded Visits',
        subtitle: 'Capture initial vital signs and clinical baseline for this patient.',
        icon: 'vitals' as const,
        iconColor: colors.primaryDark,
        bgColor: colors.surfaceSubtle,
        buttonBg: colors.primaryDark,
        buttonTextColor: colors.textOnPrimary,
        actionTitle: onNavigateToRecordVitals ? 'Record First Visit' : undefined,
        onPress: () => {
          if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
        },
      };
    }

    // Priority 7: Up to date / routine care
    return {
      tag: 'STATUS ROUTINE',
      title: 'Care Up to Date',
      subtitle: `Last visit on ${new Date(lastVisitEvent.date).toLocaleDateString()}. No urgent clinical action required today.`,
      icon: 'check' as const,
      iconColor: colors.success,
      bgColor: colors.successBg,
      buttonBg: colors.surfaceSubtle,
      buttonTextColor: colors.textPrimary,
      actionTitle: onNavigateToRecordVitals ? 'Record Routine Checkup' : undefined,
      onPress: () => {
        if (onNavigateToRecordVitals) onNavigateToRecordVitals(currentPatient);
      },
    };
  }, [latestTriageEvent, activeCareGap, activeReferralEvent, lastVisitEvent, currentPatient, onNavigateToRecordVitals, onNavigateToCreateReferral]);

  if (selectedPrescriptionId) {
    return (
      <PrescriptionDetailsScreen
        prescriptionId={selectedPrescriptionId}
        patientName={fullName}
        role="asha"
        onBack={() => setSelectedPrescriptionId(null)}
      />
    );
  }

  return (
    <AppShell>
      <AppHeader
        title={fullName}
        subtitle={`${patientIdentifier} • ${age} ${t('common.years', { defaultValue: 'yrs' })} • ${genderLabel} • ${village}`}
        onBack={onBack}
        backAccessibilityLabel="Go back to previous screen"
      />

      <ScreenContainer
        refreshing={isRefreshing}
        onRefresh={onRefresh}
        hasStickyBottom={false}
      >
        <View style={styles.contentContainer}>
          {/* Active Visit Draft Banner */}
          {activeDraft && (
            <View style={styles.activeDraftBanner}>
              <View style={styles.activeDraftHeader}>
                <AppIcon name="vitals" size="xs" color={colors.primaryDark} />
                <Text style={styles.activeDraftTitle}>UNSENT VISIT DRAFT ON THIS DEVICE</Text>
              </View>
              <Text style={styles.activeDraftDesc}>
                You were recording a visit for {firstName}. Your draft measurements are saved locally.
              </Text>
              <View style={styles.activeDraftBtnRow}>
                {onNavigateToRecordVitals && (
                  <TouchableOpacity
                    style={styles.resumeDraftBtn}
                    onPress={() => onNavigateToRecordVitals(currentPatient)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.resumeDraftBtnText}>Resume Visit Draft</Text>
                    <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.discardDraftBtn}
                  onPress={() => {
                    Alert.alert('Discard Draft?', 'Are you sure you want to discard this visit draft?', [
                      { text: 'Keep Draft', style: 'cancel' },
                      {
                        text: 'Discard',
                        style: 'destructive',
                        onPress: async () => {
                          await visitDraftRepository.deleteDraft(currentPatient.id, currentUserId);
                          setActiveDraft(null);
                        },
                      },
                    ]);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.discardDraftBtnText}>Discard</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* 1. DERIVED NEXT ACTION CARD (HIGH OPERATIONAL PRIORITY) */}
          <View style={styles.nextActionCard}>
            <View style={styles.nextActionHeaderRow}>
              <View style={[styles.nextActionIconBox, { backgroundColor: nextAction.bgColor }]}>
                <AppIcon name={nextAction.icon} size="sm" color={nextAction.iconColor} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.nextActionTag}>{nextAction.tag}</Text>
                <Text style={styles.nextActionTitle}>{nextAction.title}</Text>
                <Text style={styles.nextActionSubtitle}>{nextAction.subtitle}</Text>
              </View>
            </View>
            {nextAction.actionTitle ? (
              <TouchableOpacity
                style={[styles.nextActionButton, { backgroundColor: nextAction.buttonBg }]}
                onPress={nextAction.onPress}
                activeOpacity={0.8}
              >
                <Text style={[styles.nextActionButtonText, { color: nextAction.buttonTextColor }]}>
                  {nextAction.actionTitle}
                </Text>
                <AppIcon name="chevron-forward" size="xs" color={nextAction.buttonTextColor} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* 2. COMPACT CARE STATUS SUMMARY */}
          <View style={styles.careStatusCard}>
            <Text style={styles.careStatusHeader}>{t('careJourney.currentCareStatus', { defaultValue: 'CURRENT CARE STATUS' })}</Text>
            <View style={styles.careStatusGrid}>
              <View style={styles.careStatusTile}>
                <Text style={styles.careStatusTileLabel}>{t('careJourney.triageRisk', { defaultValue: 'Risk Tier' })}</Text>
                <Text
                  style={[
                    styles.careStatusTileValue,
                    latestTriageEvent?.title.includes('HIGH') || latestTriageEvent?.title.includes('EMERGENCY')
                      ? { color: colors.danger }
                      : { color: colors.success },
                  ]}
                >
                  {latestTriageEvent ? latestTriageEvent.title.replace('Clinical Triage: ', '') : t('careJourney.routine', { defaultValue: 'Routine' })}
                </Text>
              </View>

              <View style={styles.careStatusTile}>
                <Text style={styles.careStatusTileLabel}>{t('careJourney.referralStatus', { defaultValue: 'Referral' })}</Text>
                <Text
                  style={[
                    styles.careStatusTileValue,
                    activeReferralEvent
                      ? { color: colors.warningText }
                      : completedReferralEvent
                      ? { color: colors.successText }
                      : { color: colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {activeReferralEvent
                    ? activeReferralEvent.title.replace('Referral (', '').replace(')', '')
                    : completedReferralEvent
                    ? t('careJourney.referralCompleted', { defaultValue: 'Completed' })
                    : t('careJourney.noActiveReferral', { defaultValue: 'None active' })}
                </Text>
              </View>

              <View style={styles.careStatusTile}>
                <Text style={styles.careStatusTileLabel}>{t('careJourney.careLoop', { defaultValue: 'Care Loop' })}</Text>
                <Text
                  style={[
                    styles.careStatusTileValue,
                    hasActiveGap ? { color: colors.danger } : { color: colors.success },
                  ]}
                >
                  {hasActiveGap ? t('careJourney.overdue', { defaultValue: 'Overdue Gap' }) : t('careJourney.upToDate', { defaultValue: 'Up to date' })}
                </Text>
              </View>
            </View>
          </View>

          {/* 3. QUICK ACTIONS */}
          {hasActions && (
            <View style={styles.primaryActionRow}>
              {onNavigateToRecordVitals && (
                <AppButton
                  title="+ Record Visit"
                  variant="primary"
                  size="md"
                  onPress={() => onNavigateToRecordVitals(currentPatient)}
                  style={{ flex: 1.2 }}
                />
              )}
              {onNavigateToCreateReferral && (
                <AppButton
                  title="Create Referral"
                  variant="outline"
                  size="md"
                  onPress={() => onNavigateToCreateReferral(currentPatient)}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          )}

          {/* 4. CARE-EPISODE-FIRST LONGITUDINAL TIMELINE */}
          <Section>
            <SectionHeader
              title={t('patient.timelineTitle', { defaultValue: 'Care Journey Timeline' })}
              subtitle={t('careEpisodeTimeline.subtitle', { defaultValue: 'Care Episodes · One episode per clinical journey' })}
            />

            {isLoading ? (
              <LoadingSkeleton count={2} type="card" />
            ) : episodeTimeline.length === 0 ? (
              <EmptyState
                icon="vitals"
                title={t('patient.noEventsTitle', { defaultValue: 'No Care Events Recorded' })}
                description={t('patient.noEventsDesc', {
                  defaultValue: 'No vitals or visits recorded yet for this patient.',
                })}
                actionTitle={onNavigateToRecordVitals ? '+ Record First Visit' : undefined}
                onAction={onNavigateToRecordVitals ? () => onNavigateToRecordVitals(currentPatient) : undefined}
              />
            ) : (
              <View style={styles.timelineList}>
                {(showAllTimeline ? episodeTimeline : episodeTimeline.slice(0, 3)).map((record, idx, arr) => (
                  <CareEpisodeTimelineCard
                    key={record.id}
                    record={record}
                    isExpanded={!!expandedEpisodeMap[record.id]}
                    onToggleExpand={() =>
                      setExpandedEpisodeMap((prev) => ({
                         ...prev,
                         [record.id]: !prev[record.id],
                       }))
                    }
                    onOpenFullDetails={onOpenFullDetails}
                    isLast={idx === arr.length - 1}
                    onViewPrescription={(rxId) => setSelectedPrescriptionId(rxId)}
                    onViewDocument={handleViewDocument}
                  />
                ))}
                {episodeTimeline.length > 3 && (
                  <TouchableOpacity
                    style={styles.expandTimelineBtn}
                    onPress={() => setShowAllTimeline((prev) => !prev)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.expandTimelineText}>
                      {showAllTimeline
                        ? t('careEpisodeTimeline.showRecentOnly', { defaultValue: 'Show Recent Only' })
                        : `${t('careEpisodeTimeline.viewEarlierEpisodes', { defaultValue: 'View Earlier Episodes' })} (${episodeTimeline.length - 3} older)`}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </Section>

          {/* 5. ACCOUNT & SECURITY (SECONDARY SECTION AT BOTTOM) */}
          <View style={styles.accountSection}>
            <Text style={styles.accountSectionHeader}>PATIENT ACCOUNT & SECURITY</Text>
            <View style={styles.accountRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.accountRowLabel}>Jan-Aarogya Patient ID</Text>
                <Text style={styles.accountRowValue}>{patientIdentifier}</Text>
              </View>
              {currentRole === 'asha' && (
                <TouchableOpacity
                  style={styles.resetPinSecondaryBtn}
                  onPress={() => {
                    setPinResetError(null);
                    setPinResetSuccess(false);
                    setNewPin('');
                    setConfirmNewPin('');
                    setIsPinResetVisible(true);
                  }}
                  activeOpacity={0.7}
                >
                  <AppIcon name="lock" size="xs" color={colors.primaryDark} />
                  <Text style={styles.resetPinSecondaryText}>Reset PIN</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </ScreenContainer>

      {/* Edit Demographics Modal / Full Screen Component */}
      <EditPatientModal
        visible={isEditModalVisible}
        patient={currentPatient}
        onClose={() => setIsEditModalVisible(false)}
        onSaved={(updated) => {
          setCurrentPatient(updated);
          setIsEditModalVisible(false);
          loadTimeline();
        }}
      />

      {/* Clinical Document Viewer Modal */}
      {selectedDocument ? (
        <ClinicalDocumentViewerModal
          visible={isDocViewerVisible}
          document={selectedDocument}
          patient={currentPatient}
          onClose={() => {
            setIsDocViewerVisible(false);
            setSelectedDocument(null);
          }}
        />
      ) : null}

      {/* ASHA Patient PIN Reset Modal */}
      <Modal visible={isPinResetVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.pinResetModalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleGroup}>
                <AppIcon name="lock" size="sm" color={colors.primary} />
                <Text style={styles.modalTitleText}>Reset Patient Security PIN</Text>
              </View>
              <TouchableOpacity onPress={() => setIsPinResetVisible(false)}>
                <AppIcon name="close" size="xs" color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {pinResetSuccess ? (
              <View style={styles.successStateBox}>
                <AppIcon name="check" size="md" color={colors.success} />
                <Text style={styles.successStateTitle}>PIN Reset Successfully</Text>
                <Text style={styles.successStateSub}>
                  Patient can now log in using their new 6-digit PIN.
                </Text>
              </View>
            ) : (
              <View style={{ width: '100%' }}>
                <Text style={styles.modalInstructionText}>
                  Hand the device to {firstName} {lastName} to enter their new 6-digit PIN. Keep this private.
                </Text>

                {pinResetError ? (
                  <View style={styles.modalErrorBanner}>
                    <AppIcon name="warning" size="xs" color={colors.danger} />
                    <Text style={styles.modalErrorText}>{pinResetError}</Text>
                  </View>
                ) : null}

                <PinInput
                  label="Create New 6-Digit PIN *"
                  value={newPin}
                  onChangeText={(t) => {
                    setNewPin(t);
                    if (pinResetError) setPinResetError(null);
                  }}
                  helperText="Confidential PIN for offline login"
                />

                <PinInput
                  label="Confirm New 6-Digit PIN *"
                  value={confirmNewPin}
                  onChangeText={(t) => {
                    setConfirmNewPin(t);
                    if (pinResetError) setPinResetError(null);
                  }}
                  placeholder="Re-enter 6-digit PIN"
                />

                <View style={styles.modalBtnRow}>
                  <AppButton
                    title="Cancel"
                    variant="outline"
                    size="md"
                    onPress={() => setIsPinResetVisible(false)}
                    style={styles.modalBtn}
                  />
                  <AppButton
                    title="Update PIN"
                    size="md"
                    onPress={handleResetPin}
                    isLoading={isSavingPin}
                    style={styles.modalBtn}
                  />
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>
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
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  editProfileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  editProfileChipText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  demographicsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  demographicItem: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  demographicLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  patientIdText: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.primaryDark,
  },
  demographicValue: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
  },
  resetPinTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    marginTop: spacing.sm,
  },
  activeDraftBanner: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    marginBottom: spacing.md,
  },
  activeDraftHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  activeDraftTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  activeDraftDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  activeDraftBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  resumeDraftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryDark,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: layout.borderRadiusSm,
  },
  resumeDraftBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textOnPrimary,
  },
  discardDraftBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
  },
  discardDraftBtnText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
  nextActionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  nextActionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  nextActionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  nextActionTag: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  nextActionTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    marginTop: 2,
  },
  nextActionSubtitle: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  nextActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: layout.borderRadiusSm,
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  nextActionButtonText: {
    ...typography.captionBold,
    fontSize: 13,
  },
  expandTimelineBtn: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  expandTimelineText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  accountSection: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: spacing.sm,
    marginBottom: spacing.xxl,
  },
  accountSectionHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accountRowLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  accountRowValue: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 2,
  },
  resetPinSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  resetPinSecondaryText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  careStatusCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  careStatusHeader: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    letterSpacing: 0.5,
  },
  careStatusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  careStatusTile: {
    flex: 1,
    minWidth: 120,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  careStatusTileWide: {
    flex: 2,
    minWidth: 200,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  careStatusTileLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  careStatusTileValue: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 2,
  },
  primaryActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  timelineList: {
    gap: spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  pinResetModalCard: {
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
  modalTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  modalTitleText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  modalInstructionText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  modalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    gap: 4,
  },
  modalErrorText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    flex: 1,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalBtn: {
    flex: 1,
  },
  successStateBox: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
  successStateTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginTop: spacing.sm,
  },
  successStateSub: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
});
