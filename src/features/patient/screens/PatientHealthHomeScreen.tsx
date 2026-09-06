/**
 * Patient Health Home Screen (Redesign 2.0).
 *
 * Replaces the fragmented dashboard and card wall with a calm, hierarchical,
 * Android-native healthcare home experience:
 *
 *   Level 1: Single focal Hero Status ("Care up to date" or "Medicine to collect") + Primary Next Step.
 *   Level 2: Scannable "Today's Medicines" with authoritative dispensing status + Clinical Episode Grouping.
 *   Level 3: Progressive disclosure through Medication and Facility Detail sheets.
 *
 * Aligned with Patient UI/UX 2.0 Specs, 48dp touch targets, and outdoor-readable typography.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { PatientHeroStatus, HeroStatusType } from '../../../components/PatientHeroStatus';
import { PatientNextStepCard } from '../../../components/PatientNextStepCard';
import { MedicationItemRow } from '../../../components/MedicationItemRow';
import { MedicationDetailModal } from '../../../components/MedicationDetailModal';
import { ClinicalEpisodeCard, ClinicalEpisode, EpisodeItem } from '../../../components/ClinicalEpisodeCard';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { PrescriptionDetailsScreen } from './PrescriptionDetailsScreen';
import { nextStepEngine } from '../../nextStep/services/nextStepEngine';
import {
  patientRepository,
  prescriptionRepository,
  followupRepository,
  referralRepository,
  encounterRepository,
  clinicalDocumentRepository,
  careEpisodeRepository,
  CareEpisodeTimelineRecord,
} from '../../../storage';
import { dispensingRepository } from '../../../storage/repositories/dispensingRepository';
import {
  Patient,
  Prescription,
  PrescriptionItem,
  Followup,
  Referral,
  NextStep,
  ClinicalDocument,
  PharmacyFulfillment,
} from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { formatPatientDate } from '../../../core/dateFormatter';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface PatientHealthHomeScreenProps {
  patient?: Patient;
  onOpenFullDetails?: (episodeId: string) => void;
}

export const PatientHealthHomeScreen: React.FC<PatientHealthHomeScreenProps> = ({
  patient: propPatient,
  onOpenFullDetails,
}) => {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();

  const userId = useSessionStore((state) => state.userId);
  const activePatientId = useSessionStore((state) => state.activePatientId);
  const effectivePatientId = propPatient?.id || activePatientId || userId || '';

  const [currentPatient, setCurrentPatient] = useState<Patient | null>(propPatient || null);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [fulfillmentMap, setFulfillmentMap] = useState<Record<string, PharmacyFulfillment>>({});
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [documentsMap, setDocumentsMap] = useState<Record<string, ClinicalDocument>>({});
  const [careEpisodeTimeline, setCareEpisodeTimeline] = useState<CareEpisodeTimelineRecord[]>([]);
  const [nextStep, setNextStep] = useState<NextStep | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);

  // Selected Detail Modal States
  const [selectedMedItem, setSelectedMedItem] = useState<{
    item: PrescriptionItem;
    prescription?: Prescription;
    doc?: ClinicalDocument;
    isDispensed: boolean;
    isPartial: boolean;
  } | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<ClinicalDocument | null>(null);
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string | null>(null);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isFetchingRef = useRef<boolean>(false);
  const refreshGenerationRef = useRef<number>(0);
  const lastSyncTimeRef = useRef<number>(0);

  // 1. Local-First Immediate Load (<15ms)
  const loadLocalHealthData = useCallback(async () => {
    if (!effectivePatientId) {
      setIsLoading(false);
      return;
    }

    const currentGen = ++refreshGenerationRef.current;

    try {
      const [patient, rxList, fupList, refList, docList, _events, step, epTimeline] = await Promise.all([
        propPatient ? Promise.resolve(propPatient) : patientRepository.getById(effectivePatientId),
        prescriptionRepository.getByPatientId(effectivePatientId).catch(() => []),
        followupRepository.getByPatientId(effectivePatientId).catch(() => []),
        referralRepository.getByPatient(effectivePatientId).catch(() => []),
        clinicalDocumentRepository.getByPatientId(effectivePatientId).catch(() => []),
        encounterRepository.getCareJourneyTimeline(effectivePatientId).catch(() => []),
        nextStepEngine.computePrimaryNextStep(effectivePatientId, 'patient').catch(() => null),
        careEpisodeRepository.getCareEpisodeTimeline(effectivePatientId).catch(() => []),
      ]);

      const docMap: Record<string, ClinicalDocument> = {};
      for (const d of docList || []) {
        if (d.prescriptionId) docMap[d.prescriptionId] = d;
        if (d.encounterId) docMap[d.encounterId] = d;
      }

      const rxIds = (rxList || []).map((r) => r.id);
      const fulMap = await dispensingRepository.getFulfillmentsForPrescriptions(rxIds);

      // Protect against older stale async responses committing over newer canonical state
      if (currentGen !== refreshGenerationRef.current) {
        return;
      }

      setCurrentPatient(patient || null);
      setPrescriptions(rxList || []);
      setFulfillmentMap(fulMap || {});
      setFollowups(fupList || []);
      setReferrals(refList || []);
      setDocumentsMap(docMap);
      setCareEpisodeTimeline(epTimeline || []);
      setNextStep(step);
    } catch (err) {
      logger.error('PatientHealthHomeScreen', 'Failed loading health data', { error: String(err) });
    } finally {
      if (currentGen === refreshGenerationRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [effectivePatientId, propPatient]);

  // 2. Background sync (coalesced with in-flight mutex)
  const triggerBackgroundSync = useCallback(async () => {
    if (
      !effectivePatientId ||
      !process.env.EXPO_PUBLIC_SUPABASE_URL ||
      process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')
    ) {
      return;
    }
    const now = Date.now();
    // Throttle duplicate background sync triggers arriving within 1000ms
    if (now - lastSyncTimeRef.current < 1000) {
      return;
    }
    lastSyncTimeRef.current = now;

    try {
      await encounterRepository.syncRemoteClinicalDataForPatient(effectivePatientId);
      // Data reload will be automatically dispatched via repository coalesced event
    } catch {
      // Non-blocking
    }
  }, [effectivePatientId]);

  const triggerDebouncedReload = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      if (!isFetchingRef.current) {
        isFetchingRef.current = true;
        loadLocalHealthData().finally(() => {
          isFetchingRef.current = false;
        });
      }
    }, 250);
  }, [loadLocalHealthData]);

  useFocusEffect(
    useCallback(() => {
      loadLocalHealthData();
      triggerBackgroundSync();
    }, [loadLocalHealthData, triggerBackgroundSync])
  );

  useEffect(() => {
    // Initial mount load
    loadLocalHealthData();
    triggerBackgroundSync();

    const unsubPatient = patientRepository.subscribe(triggerDebouncedReload);
    const unsubRx = prescriptionRepository.subscribe(triggerDebouncedReload);
    const unsubFup = followupRepository.subscribe(triggerDebouncedReload);
    const unsubRef = referralRepository.subscribe(triggerDebouncedReload);
    const unsubDisp = dispensingRepository.subscribe(triggerDebouncedReload);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      unsubPatient();
      unsubRx();
      unsubFup();
      unsubRef();
      unsubDisp();
    };
  }, [loadLocalHealthData, triggerBackgroundSync, triggerDebouncedReload]);

  const onRefresh = () => {
    setIsRefreshing(true);
    triggerBackgroundSync().finally(() => {
      loadLocalHealthData();
    });
  };

  // Derive Level 1 Hero Status
  const nowMs = Date.now();
  const activeRxItems = prescriptions.flatMap((rx) => rx.items);

  let hasPendingMedCollection = false;
  for (const rx of prescriptions) {
    const ful = fulfillmentMap[rx.id];
    const isOverallDispensed = ful?.overallStatus === 'DISPENSED';
    if (!isOverallDispensed) {
      const hasPendingItem = rx.items.some((_, idx) => {
        const itemFul = ful?.items?.find((f) => Number(f.itemIndex) === idx);
        return !itemFul || itemFul.status === 'PENDING';
      });
      if (hasPendingItem) {
        hasPendingMedCollection = true;
        break;
      }
    }
  }

  const upcomingFollowup = followups.find(
    (f) => f.status === 'pending' && new Date(f.dueDate).getTime() >= nowMs
  );
  const overdueFollowup = followups.find(
    (f) => f.status === 'pending' && new Date(f.dueDate).getTime() < nowMs
  );
  const activeReferral = referrals.find(
    (r) => !['Completed', 'Rejected', 'Cancelled'].includes(r.status)
  );

  let heroStatusType: HeroStatusType = 'UP_TO_DATE';
  let heroFacilityName: string | undefined;
  let heroDueDateText: string | undefined;

  if (hasPendingMedCollection) {
    heroStatusType = 'MEDS_TO_COLLECT';
  } else if (overdueFollowup) {
    heroStatusType = 'FOLLOW_UP_DUE';
    heroDueDateText = formatPatientDate(overdueFollowup.dueDate);
  } else if (upcomingFollowup) {
    heroStatusType = 'FOLLOW_UP_DUE';
    heroDueDateText = formatPatientDate(upcomingFollowup.dueDate);
  } else if (activeReferral) {
    heroStatusType = 'REFERRAL_ACTIVE';
    heroFacilityName = activeReferral.toFacility;
  }

  // Derive Clinical Episodes from canonical CareEpisodeTimelineRecord[] (SIH 26133)
  const episodes: ClinicalEpisode[] = React.useMemo(() => {
    if (careEpisodeTimeline.length === 0) return [];

    const list: ClinicalEpisode[] = [];

    for (const record of careEpisodeTimeline) {
      const items: EpisodeItem[] = [];

      // Find primary facility and doctor names
      const facilityName =
        record.referrals[0]?.targetFacilityName ||
        'Primary Health Centre';

      let doctorName: string | undefined = undefined;
      const docEnc = record.encounters.find((e) => e.actorType?.toLowerCase() === 'doctor');
      if (docEnc) {
        doctorName = docEnc.performedBy.startsWith('JA-') ? docEnc.performedBy : 'Medical Officer';
      }

      // Prescriptions & Documents
      const rx = record.prescriptions[0];
      const attachedDoc =
        (rx && documentsMap[rx.id]) ||
        (record.encounters[0] && documentsMap[record.encounters[0].id]) ||
        null;

      // 1. Encounters
      for (const enc of record.encounters) {
        const isAsha = enc.actorType?.toLowerCase() === 'asha';
        const isDoc = enc.actorType?.toLowerCase() === 'doctor';

        const encTitle = isAsha
          ? t('patient.ashaVisit', { defaultValue: 'ASHA Health Checkup' })
          : isDoc
          ? t('patient.doctorConsult', { defaultValue: 'Doctor Consultation' })
          : t('patient.clinicVisit', { defaultValue: 'Clinic Visit' });

        const v = enc.vitals?.[0];
        let vSummary = '';
        if (v) {
          const parts: string[] = [];
          if (v.systolicBp && v.diastolicBp) parts.push(`BP ${v.systolicBp}/${v.diastolicBp}`);
          if (v.heartRate) parts.push(`Pulse ${v.heartRate}`);
          if (v.spO2) parts.push(`SpO2 ${v.spO2}%`);
          if (v.temperatureCelsius) {
            parts.push(`Temp ${v.temperatureCelsius}°C`);
          } else if (v.temperatureFahrenheit) {
            const cVal = (((v.temperatureFahrenheit - 32) * 5) / 9).toFixed(1);
            parts.push(`Temp ${cVal}°C (${v.temperatureFahrenheit}°F)`);
          }
          if (v.bloodGlucoseMgDl) parts.push(`Sugar ${v.bloodGlucoseMgDl}`);
          vSummary = parts.join(' • ');
        }

        items.push({
          id: enc.id,
          type: isDoc ? 'consultation' : 'vitals',
          title: encTitle,
          subtitle: vSummary || (isAsha ? 'Health checkup completed by your village ASHA worker' : 'Consultation complete'),
          isComplete: true,
          isActionable: true,
        });

        if (enc.symptoms && enc.symptoms.length > 0) {
          items.push({
            id: `sym_${enc.id}`,
            type: 'vitals',
            title: t('patient.reportedSymptoms', { defaultValue: 'Reported Symptoms' }),
            subtitle: enc.symptoms.map((s) => s.description).join(', '),
            isComplete: true,
            isActionable: false,
          });
        }
      }

      // 2. Referrals
      for (const ref of record.referrals) {
        items.push({
          id: ref.id,
          type: 'referral',
          title: t('patient.hospitalReferral', { defaultValue: 'Hospital Referral' }),
          subtitle: `${ref.targetFacilityName || 'Hospital'} • ${ref.urgency.toUpperCase()} urgency • Status: ${ref.status}`,
          isComplete: ref.status === 'Completed' || ref.status === 'Consultation Completed',
          isActionable: true,
        });
      }

      // 3. Prescriptions
      for (const p of record.prescriptions) {
        const itemNames = p.items.map((it) => it.name).join(', ');
        items.push({
          id: p.id,
          type: 'prescription',
          title: t('patient.prescribedMedicines', { defaultValue: 'Prescribed Medicines' }),
          subtitle: attachedDoc
            ? `${itemNames} · Original prescription available`
            : `${itemNames} · No original document uploaded`,
          isComplete: true,
          actionText: t('common.view', { defaultValue: 'View' }),
          isActionable: true,
        });

        if (attachedDoc) {
          items.push({
            id: `doc_${attachedDoc.id}`,
            type: 'prescription_document',
            title: t('documents.prescriptionDoc', { defaultValue: 'Prescription Document' }),
            subtitle: t('documents.doctorUploadedSub', { defaultValue: "Doctor's prescription" }),
            isComplete: true,
            document: attachedDoc,
            actionText: t('common.view', { defaultValue: 'View' }),
            isActionable: true,
          });
        }
      }

      // 4. Diagnostics (Patient-facing plain language - Section 43)
      for (const diag of record.diagnostics) {
        const isResultAvailable = diag.status === 'RESULT_AVAILABLE' || Boolean((diag as any).attachments && (diag as any).attachments.length > 0);
        let displayStatus = 'Ordered by your doctor · Test pending';
        if (diag.status === 'REVIEWED') {
          displayStatus = 'Result reviewed by your doctor';
        } else if (diag.status === 'VERIFIED') {
          displayStatus = 'Result verified by doctor';
        } else if (isResultAvailable) {
          displayStatus = 'Result available';
        }

        items.push({
          id: diag.id,
          type: 'consultation',
          title: `Lab Test: ${diag.testName}`,
          subtitle: diag.resultSummary ? `Result: ${diag.resultSummary}` : displayStatus,
          isComplete: isResultAvailable || diag.status === 'REVIEWED' || diag.status === 'VERIFIED',
          isActionable: false,
        });
      }

      // 5. Follow-ups
      for (const fup of record.followups) {
        items.push({
          id: fup.id,
          type: 'followup',
          title: t('patient.followupScheduled', { defaultValue: 'Follow-up Checkup' }),
          subtitle: `Scheduled for ${new Date(fup.dueDate).toLocaleDateString()} • Status: ${fup.status}`,
          isComplete: fup.status === 'completed',
          isActionable: false,
        });
      }

      list.push({
        id: record.id,
        date: record.startedAt,
        title: record.isLegacy
          ? t('careEpisodeTimeline.legacyTitle', { defaultValue: 'Earlier Record · Care episode unavailable' })
          : record.title,
        facilityName,
        doctorName,
        notes: record.prescriptions[0]?.notes ?? undefined,
        prescriptionDocument: attachedDoc,
        hasPrescription: record.prescriptions.length > 0,
        prescriptionId: record.prescriptions[0]?.id,
        encounterId: record.encounters[0]?.id,
        items,
      });
    }

    return list;
  }, [careEpisodeTimeline, documentsMap, t]);

  const firstName = currentPatient?.demographics.firstName || 'Patient';
  const patientId = currentPatient?.patientIdentifier || 'ID Pending';
  const age = currentPatient?.demographics.age;
  const village = currentPatient?.demographics.village || 'Field Area';

  // Natural greeting based on local time
  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? t('greeting.morning', { defaultValue: 'Good morning' })
      : hour < 17
      ? t('greeting.afternoon', { defaultValue: 'Good afternoon' })
      : t('greeting.evening', { defaultValue: 'Good evening' });

  const speechSummary = `${greeting}, ${firstName}. ${
    heroStatusType === 'UP_TO_DATE'
      ? 'Your care is up to date.'
      : heroStatusType === 'MEDS_TO_COLLECT'
      ? 'You have prescribed medicines to collect.'
      : heroStatusType === 'FOLLOW_UP_DUE'
      ? 'You have an upcoming follow-up checkup.'
      : 'Your referral is in progress.'
  } ${activeRxItems.length > 0 ? `You have ${activeRxItems.length} prescribed medicines.` : ''}`;

  if (selectedPrescriptionId) {
    return (
      <PrescriptionDetailsScreen
        prescriptionId={selectedPrescriptionId}
        patientName={firstName}
        role="patient"
        onBack={() => setSelectedPrescriptionId(null)}
      />
    );
  }

  return (
    <AppShell>
      <AppHeader
        title={`${greeting}, ${firstName}`}
        subtitle={`${patientId} • ${village}${age ? ` • ${age} yrs` : ''}`}
        showSyncStatus
        showAccountMenu
        rightAction={<AudioGuidanceButton textToSpeak={speechSummary} compact />}
      />

      <ScreenContainer refreshing={isRefreshing} onRefresh={onRefresh}>
        {isLoading ? (
          <LoadingSkeleton count={3} type="card" />
        ) : (
          <View style={styles.contentContainer}>
            {/* Level 1: Hero Status Banner */}
            <PatientHeroStatus
              statusType={heroStatusType}
              facilityName={heroFacilityName}
              dueDateText={heroDueDateText}
              onPress={() => {
                if (heroStatusType === 'MEDS_TO_COLLECT') {
                  navigation.navigate('Reminders');
                } else if (heroStatusType === 'REFERRAL_ACTIVE') {
                  navigation.navigate('Referrals');
                } else if (heroStatusType === 'FOLLOW_UP_DUE') {
                  navigation.navigate('Reminders');
                }
              }}
            />

            {/* Level 1: Primary Actionable Next Step */}
            {nextStep && (
              <PatientNextStepCard
                nextStep={nextStep}
                onActionPress={(step) => {
                  if (step.actionRoute === 'ReferralDetail' || step.actionTitle?.includes('Referral')) {
                    navigation.navigate('Referrals');
                  } else if (step.actionRoute === 'Reminders' || step.actionTitle?.includes('Medicine')) {
                    navigation.navigate('Reminders');
                  } else if (step.actionRoute === 'FacilityMatch') {
                    navigation.navigate('Facilities');
                  }
                }}
                onViewDetailsPress={() => {
                  navigation.navigate('Reminders');
                }}
              />
            )}

            {/* Level 2: Today's Medicines Schedule */}
            <Section>
              <SectionHeader
                title={t('patient.todayMedsTitle', { defaultValue: "Today's Medicines" })}
                subtitle={
                  activeRxItems.length > 0
                    ? t('patient.todayMedsSubtitle', {
                        count: activeRxItems.length,
                        defaultValue: `${activeRxItems.length} active medicines prescribed`,
                      })
                    : t('patient.noActiveMedsSub', {
                        defaultValue: 'No active prescribed medicines currently due',
                      })
                }
                rightElement={
                  activeRxItems.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => navigation.navigate('Reminders')}
                      accessibilityRole="button"
                    >
                      <Text style={styles.viewAllText}>
                        {t('common.viewSchedule', { defaultValue: 'View schedule ›' })}
                      </Text>
                    </TouchableOpacity>
                  ) : undefined
                }
              />

              {prescriptions.length === 0 ? (
                <View style={styles.emptyMedsBox}>
                  <AppIcon name="medication" size="md" color={colors.textMuted} />
                  <Text style={styles.emptyMedsText}>
                    {t('patient.noMedsRecorded', {
                      defaultValue: 'No medicines currently prescribed for you.',
                    })}
                  </Text>
                </View>
              ) : (
                <View style={styles.medsCard}>
                  {prescriptions.flatMap((rx) =>
                    rx.items.map((item, index) => {
                      const ful = fulfillmentMap[rx.id];
                      const fulItem = ful?.items?.find((f) => Number(f.itemIndex) === index);
                      const isDispensed =
                        fulItem?.status === 'DISPENSED' || ful?.overallStatus === 'DISPENSED';
                      const isPartial =
                        !isDispensed &&
                        (fulItem?.status === 'PARTIALLY_DISPENSED' ||
                          ful?.overallStatus === 'PARTIALLY_DISPENSED');

                      return (
                        <MedicationItemRow
                          key={`${rx.id}-${index}`}
                          item={item}
                          isDispensed={isDispensed}
                          isPartial={isPartial}
                          showDivider={index < rx.items.length - 1}
                          onPress={() => {
                            setSelectedMedItem({
                              item,
                              prescription: rx,
                              doc: documentsMap[rx.id],
                              isDispensed,
                              isPartial,
                            });
                          }}
                        />
                      );
                    })
                  )}
                </View>
              )}
            </Section>

            {/* Level 2: Recent Care & Longitudinal Episodes */}
            <Section>
              <SectionHeader
                title={t('patient.recentCareTitle', { defaultValue: 'Recent Care Visits' })}
                subtitle={t('patient.recentCareSubtitle', {
                  defaultValue: 'Clinical episodes, checkups & consultations',
                })}
              />

              {episodes.length === 0 ? (
                <EmptyState
                  icon="vitals"
                  title={t('patient.noVisitsYet', { defaultValue: 'No Care Visits Recorded' })}
                  description={t('patient.noVisitsYetSub', {
                    defaultValue: 'When your doctor or ASHA nurse records a visit, it will appear here.',
                  })}
                />
              ) : (
                <View style={styles.episodesList}>
                  {/* Show top episode expanded by default */}
                  {(showAllHistory ? episodes : episodes.slice(0, 3)).map((ep, idx) => (
                    <ClinicalEpisodeCard
                      key={ep.id}
                      episode={ep}
                      initialExpanded={idx === 0}
                      onOpenFullDetails={onOpenFullDetails}
                      onViewPrescriptionSummary={(rxId) => {
                        setSelectedPrescriptionId(rxId);
                      }}
                      onViewPrescriptionDocument={(doc) => {
                        setSelectedDoc(doc);
                      }}
                      onViewItem={(item) => {
                        if (item.type === 'prescription_document' && item.document) {
                          setSelectedDoc(item.document);
                        } else if (item.type === 'prescription') {
                          const targetRxId = ep.prescriptionId || item.id;
                          if (targetRxId) {
                            setSelectedPrescriptionId(targetRxId);
                          }
                        } else if (item.type === 'dispensing') {
                          navigation.navigate('Reminders');
                        } else if (item.type === 'referral') {
                          navigation.navigate('Referrals');
                        }
                      }}
                    />
                  ))}

                  {episodes.length > 3 && (
                    <TouchableOpacity
                      style={styles.historyToggleBtn}
                      onPress={() => setShowAllHistory((prev) => !prev)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                    >
                      <AppIcon
                        name={showAllHistory ? 'chevron-up' : 'chevron-down'}
                        size="xs"
                        color={colors.primaryDark}
                      />
                      <Text style={styles.historyToggleText}>
                        {showAllHistory
                          ? t('patient.hideEarlierHistory', { defaultValue: 'Show less history' })
                          : t('patient.viewEarlierHistory', {
                              count: episodes.length - 3,
                              defaultValue: `View earlier history (${episodes.length - 3} older visits)`,
                            })}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </Section>

            {/* Quick Emergency Assistance Footer */}
            <View style={styles.emergencyCard}>
              <View style={styles.emergencyLeft}>
                <View style={styles.emergencyIconBox}>
                  <AppIcon name="phone" size="sm" color={colors.danger} />
                </View>
                <View style={styles.emergencyInfo}>
                  <Text style={styles.emergencyTitle}>Emergency Assistance 108</Text>
                  <Text style={styles.emergencySub}>Free 24x7 Government Ambulance Service · Nearest DH/SDH</Text>
                  <Text style={[typography.caption, { fontSize: 10, color: colors.textMuted, marginTop: 2 }]}>
                    Places direct 108 call. Does not automatically dispatch emergency vehicles.
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.call108Btn}
                onPress={() => {
                  Linking.openURL('tel:108').catch(() => {
                    Alert.alert('Emergency Contact', 'Dial 108 on your phone for emergency medical services.');
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel="Call 108 emergency ambulance"
              >
                <Text style={styles.call108Text}>Call 108</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScreenContainer>

      {/* Medication Detail Bottom Sheet */}
      {selectedMedItem && (
        <MedicationDetailModal
          visible={Boolean(selectedMedItem)}
          item={selectedMedItem.item}
          prescription={selectedMedItem.prescription}
          document={selectedMedItem.doc}
          isDispensed={selectedMedItem.isDispensed}
          isPartial={selectedMedItem.isPartial}
          onClose={() => setSelectedMedItem(null)}
          onViewPrescription={(rxId) => {
            setSelectedMedItem(null);
            setSelectedPrescriptionId(rxId);
          }}
          onViewDocument={(doc) => {
            setSelectedMedItem(null);
            setSelectedDoc(doc);
          }}
        />
      )}

      {/* Clinical Document Viewer Modal */}
      {selectedDoc && currentPatient && (
        <ClinicalDocumentViewerModal
          visible={Boolean(selectedDoc)}
          document={selectedDoc}
          patient={currentPatient}
          prescription={prescriptions.find(
            (p) => p.id === selectedDoc.prescriptionId || p.encounterId === selectedDoc.encounterId
          )}
          facilityName={
            episodes.find(
              (ep) =>
                ep.prescriptionDocument?.id === selectedDoc.id ||
                ep.prescriptionId === selectedDoc.prescriptionId ||
                ep.encounterId === selectedDoc.encounterId
            )?.facilityName || 'Primary Health Centre'
          }
          doctorName={
            episodes.find(
              (ep) =>
                ep.prescriptionDocument?.id === selectedDoc.id ||
                ep.prescriptionId === selectedDoc.prescriptionId ||
                ep.encounterId === selectedDoc.encounterId
            )?.doctorName
          }
          clinicalNotes={
            episodes.find(
              (ep) =>
                ep.prescriptionDocument?.id === selectedDoc.id ||
                ep.prescriptionId === selectedDoc.prescriptionId ||
                ep.encounterId === selectedDoc.encounterId
            )?.notes
          }
          followUpDate={followups.find((f) => f.patientId === currentPatient.id)?.dueDate}
          referralFacility={referrals.find((r) => r.patientId === currentPatient.id)?.toFacility}
          referralReason={referrals.find((r) => r.patientId === currentPatient.id)?.reason}
          onClose={() => setSelectedDoc(null)}
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  contentContainer: {
    maxWidth: 1000,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
  },
  viewAllText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  medsCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    overflow: 'hidden',
  },
  emptyMedsBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs,
  },
  emptyMedsText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  episodesList: {
    gap: spacing.xs,
  },
  historyToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.md,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: spacing.xs,
  },
  historyToggleText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
  },
  emergencyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginTop: spacing.md,
    ...layout.cardShadow,
  },
  emergencyLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  emergencyIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emergencyInfo: {
    flex: 1,
  },
  emergencyTitle: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  emergencySub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  call108Btn: {
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusSm,
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  call108Text: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.surface,
    fontWeight: '700',
  },
});
