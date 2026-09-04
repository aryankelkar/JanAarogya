/**
 * Patient Reminders & Medication Schedule Screen (Redesign 2.0).
 *
 * Provides a clean, calm daily medication schedule without nested card walls:
 *   - Level 1 Hero Status Banner
 *   - Follow-up checkup status banner (scheduled, overdue, or completed early)
 *   - Today's Dose scannable breakdown (Morning / Afternoon / Night)
 *   - My Medicines list with MedicationItemRow and subtle separators
 *   - Tap row to open native MedicationDetailModal bottom sheet
 *
 * Aligned with Patient UI/UX 2.0 Specs, 48dp touch targets, and sentence case.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useFocusEffect } from '@react-navigation/native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { PatientHeroStatus, HeroStatusType } from '../../../components/PatientHeroStatus';
import { MedicationItemRow } from '../../../components/MedicationItemRow';
import { MedicationDetailModal } from '../../../components/MedicationDetailModal';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { PatientHelpCard } from '../../../components/PatientHelpCard';
import { PrescriptionDetailsScreen } from './PrescriptionDetailsScreen';
import {
  prescriptionRepository,
  patientRepository,
  followupRepository,
  clinicalDocumentRepository,
  referralRepository,
  encounterRepository,
} from '../../../storage';
import { dispensingRepository } from '../../../storage/repositories/dispensingRepository';
import {
  Prescription,
  PrescriptionItem,
  Patient,
  Followup,
  ClinicalDocument,
  Referral,
  PharmacyFulfillment,
} from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { formatPatientDate } from '../../../core/dateFormatter';
import { logger } from '../../../core/logger';

export const PatientRemindersScreen: React.FC = () => {
  const { t } = useTranslation();
  const userId = useSessionStore((state) => state.userId);
  const activePatientId = useSessionStore((state) => state.activePatientId);
  const effectivePatientId = activePatientId || userId;

  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [documentsMap, setDocumentsMap] = useState<Record<string, ClinicalDocument>>({});
  const [fulfillmentMap, setFulfillmentMap] = useState<Record<string, PharmacyFulfillment>>({});
  const [upcomingFollowups, setUpcomingFollowups] = useState<Followup[]>([]);
  const [overdueFollowups, setOverdueFollowups] = useState<Followup[]>([]);
  const [completedFollowups, setCompletedFollowups] = useState<Followup[]>([]);
  const [activeReferrals, setActiveReferrals] = useState<Referral[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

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
  const loadLocalReminders = useCallback(async () => {
    if (!effectivePatientId) {
      setActivePatient(null);
      setPrescriptions([]);
      setDocumentsMap({});
      setFulfillmentMap({});
      setUpcomingFollowups([]);
      setOverdueFollowups([]);
      setCompletedFollowups([]);
      setActiveReferrals([]);
      setIsLoading(false);
      return;
    }

    const currentGen = ++refreshGenerationRef.current;

    try {
      const [patient, rxList, followups, docList, refs] = await Promise.all([
        patientRepository.getById(effectivePatientId),
        prescriptionRepository.getByPatientId(effectivePatientId).catch(() => []),
        followupRepository.getByPatientId(effectivePatientId).catch(() => []),
        clinicalDocumentRepository.getByPatientId(effectivePatientId).catch(() => []),
        referralRepository.getByPatient(effectivePatientId).catch(() => []),
      ]);

      const docMap: Record<string, ClinicalDocument> = {};
      for (const doc of docList || []) {
        if (doc.prescriptionId) docMap[doc.prescriptionId] = doc;
        if (doc.encounterId) docMap[doc.encounterId] = doc;
      }

      const rxIds = (rxList || []).map((r) => r.id);
      const fulMap = await dispensingRepository.getFulfillmentsForPrescriptions(rxIds);

      // Protect against older stale async responses committing over newer canonical state
      if (currentGen !== refreshGenerationRef.current) {
        return;
      }

      setActivePatient(patient);
      setPrescriptions(rxList || []);
      setDocumentsMap(docMap);
      setFulfillmentMap(fulMap);

      const nowMs = Date.now();
      const validFollowups = followups || [];
      setUpcomingFollowups(
        validFollowups.filter((f) => f.status === 'pending' && new Date(f.dueDate).getTime() >= nowMs)
      );
      setOverdueFollowups(
        validFollowups.filter((f) => f.status === 'pending' && new Date(f.dueDate).getTime() < nowMs)
      );
      setCompletedFollowups(validFollowups.filter((f) => f.status === 'completed'));
      setActiveReferrals((refs || []).filter((r) => r.status !== 'Completed' && r.status !== 'Cancelled'));
    } catch (err) {
      logger.error('PatientRemindersScreen', 'Failed to load local reminders data', { error: String(err) });
    } finally {
      if (currentGen === refreshGenerationRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [effectivePatientId]);

  // 2. Background Sync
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

    setIsUpdating(true);
    try {
      await encounterRepository.syncRemoteClinicalDataForPatient(effectivePatientId);
    } catch {
      // Non-blocking
    } finally {
      setIsUpdating(false);
      setIsRefreshing(false);
    }
  }, [effectivePatientId]);

  const triggerDebouncedLocalReload = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      if (!isFetchingRef.current) {
        isFetchingRef.current = true;
        loadLocalReminders().finally(() => {
          isFetchingRef.current = false;
        });
      }
    }, 250);
  }, [loadLocalReminders]);

  useFocusEffect(
    useCallback(() => {
      loadLocalReminders();
      triggerBackgroundSync();
    }, [loadLocalReminders, triggerBackgroundSync])
  );

  useEffect(() => {
    loadLocalReminders();
    triggerBackgroundSync();

    const unsubPatient = patientRepository.subscribe(triggerDebouncedLocalReload);
    const unsubFollowup = followupRepository.subscribe(triggerDebouncedLocalReload);
    const unsubDispensing = dispensingRepository.subscribe(triggerDebouncedLocalReload);
    const unsubPrescription = prescriptionRepository.subscribe(triggerDebouncedLocalReload);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      unsubPatient();
      unsubFollowup();
      unsubDispensing();
      unsubPrescription();
    };
  }, [loadLocalReminders, triggerBackgroundSync, triggerDebouncedLocalReload]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadLocalReminders();
    triggerBackgroundSync();
  };

  const patientFullName = activePatient
    ? `${activePatient.demographics.firstName} ${activePatient.demographics.lastName}`
    : t('roles.patient', { defaultValue: 'Patient' });

  // Compute total active medicines
  const allMedItems = prescriptions.flatMap((rx) => rx.items);

  // Derive Hero Status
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

  let heroStatusType: HeroStatusType = 'UP_TO_DATE';
  let heroFacilityName: string | undefined;
  let heroDueDateText: string | undefined;

  if (hasPendingMedCollection) {
    heroStatusType = 'MEDS_TO_COLLECT';
  } else if (overdueFollowups.length > 0) {
    heroStatusType = 'FOLLOW_UP_DUE';
    heroDueDateText = formatPatientDate(overdueFollowups[0].dueDate);
  } else if (upcomingFollowups.length > 0) {
    heroStatusType = 'FOLLOW_UP_DUE';
    heroDueDateText = formatPatientDate(upcomingFollowups[0].dueDate);
  } else if (activeReferrals.length > 0) {
    heroStatusType = 'REFERRAL_ACTIVE';
    heroFacilityName = activeReferrals[0].toFacility;
  }

  // Dose distribution breakdown for Today's Doses
  let morningDoseCount = 0;
  let afternoonDoseCount = 0;
  let nightDoseCount = 0;

  for (const item of allMedItems) {
    const freq = (item.frequency || '').toLowerCase();
    if (freq.includes('1-') || freq.includes('morning') || freq.includes('bd') || freq.includes('tds') || freq.includes('od')) {
      morningDoseCount++;
    }
    if (freq.includes('-1-') || freq.includes('afternoon') || freq.includes('tds') || freq.includes('tid')) {
      afternoonDoseCount++;
    }
    if (freq.includes('-1') || freq.includes('night') || freq.includes('bd') || freq.includes('tds') || freq.includes('hs')) {
      nightDoseCount++;
    }
  }

  const reminderSpeech =
    allMedItems.length > 0
      ? `You have ${allMedItems.length} active prescribed medications. ${allMedItems
          .map((m) => `${m.medicineName}, ${m.dosage || ''}`)
          .join('. ')}. Please take your medicines on time as instructed by your doctor.`
      : upcomingFollowups.length > 0
      ? `You have a scheduled checkup on ${formatPatientDate(upcomingFollowups[0].dueDate)}.`
      : 'You have no active medication reminders or overdue checkups today.';

  if (selectedPrescriptionId) {
    return (
      <PrescriptionDetailsScreen
        prescriptionId={selectedPrescriptionId}
        patientName={activePatient?.demographics ? `${activePatient.demographics.firstName} ${activePatient.demographics.lastName}` : undefined}
        role="patient"
        onBack={() => setSelectedPrescriptionId(null)}
      />
    );
  }

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.reminders', { defaultValue: 'Medication Schedule' })}
        subtitle={
          isUpdating
            ? `${patientFullName} • ${t('common.updating', { defaultValue: 'Updating...' })}`
            : patientFullName
        }
        rightAction={<AudioGuidanceButton textToSpeak={reminderSpeech} compact />}
      />

      <ScreenContainer refreshing={isRefreshing} onRefresh={onRefresh}>
        {isLoading ? (
          <LoadingSkeleton count={3} type="card" />
        ) : (
          <View style={styles.container}>
            {/* Level 1: Hero Status Banner */}
            <PatientHeroStatus
              statusType={heroStatusType}
              facilityName={heroFacilityName}
              dueDateText={heroDueDateText}
            />

            {/* Checkup / Follow-up Alert Banner */}
            {overdueFollowups.length > 0 ? (
              <View style={[styles.followupBanner, styles.followupBannerOverdue]}>
                <View style={styles.followupIconBoxOverdue}>
                  <AppIcon name="danger" size="sm" color={colors.danger} />
                </View>
                <View style={styles.followupInfo}>
                  <Text style={styles.followupTitleOverdue}>
                    {t('reminders.followupOverdue', { defaultValue: 'Clinical Follow-Up Overdue' })}
                  </Text>
                  <Text style={styles.followupSub}>
                    {`Was due on ${formatPatientDate(overdueFollowups[0].dueDate)} • Please visit your clinic`}
                  </Text>
                </View>
                <StatusBadge
                  label={t('common.overdue', { defaultValue: 'OVERDUE' })}
                  variant="error"
                  size="sm"
                />
              </View>
            ) : upcomingFollowups.length > 0 ? (
              <View style={styles.followupBanner}>
                <View style={styles.followupIconBox}>
                  <AppIcon name="calendar" size="sm" color={colors.primaryDark} />
                </View>
                <View style={styles.followupInfo}>
                  <Text style={styles.followupTitle}>
                    {t('reminders.nextCheckup', { defaultValue: 'Upcoming Healthcare Checkup' })}
                  </Text>
                  <Text style={styles.followupSub}>
                    {upcomingFollowups[0].instructions ||
                      `Scheduled for ${formatPatientDate(upcomingFollowups[0].dueDate)}`}
                  </Text>
                </View>
                <StatusBadge
                  label={t('reminders.scheduled', { defaultValue: 'SCHEDULED' })}
                  variant="info"
                  size="sm"
                />
              </View>
            ) : completedFollowups.length > 0 ? (() => {
              const fup = completedFollowups[0];
              const dueTime = new Date(fup.dueDate).getTime();
              const completedDate = fup.updatedAt || fup.createdAt;
              const completedTime = new Date(completedDate).getTime();
              const isEarly = completedTime < dueTime;

              return (
                <View style={styles.followupBannerCompleted}>
                  <View style={styles.followupIconBoxCompleted}>
                    <AppIcon name="check" size="sm" color={colors.successText} />
                  </View>
                  <View style={styles.followupInfo}>
                    <Text style={styles.followupTitle}>
                      {isEarly
                        ? t('reminders.followupCompletedEarly', { defaultValue: 'Follow-Up Completed Early' })
                        : t('reminders.followupCompletedTitle', { defaultValue: 'Follow-Up Visit Completed' })}
                    </Text>
                    <Text style={styles.followupSub}>
                      {isEarly
                        ? `Scheduled for ${formatPatientDate(fup.dueDate)} • Completed on ${formatPatientDate(completedDate)}`
                        : `Completed on ${formatPatientDate(completedDate)}`}
                    </Text>
                  </View>
                  <StatusBadge
                    label={isEarly ? 'COMPLETED EARLY' : t('common.completed', { defaultValue: 'COMPLETED' })}
                    variant="success"
                    size="sm"
                  />
                </View>
              );
            })() : null}

            {/* Today's Doses Quick Summary Row */}
            {allMedItems.length > 0 && (
              <View style={styles.doseSummaryCard}>
                <Text style={styles.doseSummaryHeader}>
                  {t('reminders.todaySchedule', { defaultValue: "Today's Dose Schedule" })}
                </Text>
                <View style={styles.dosePillsRow}>
                  <View style={styles.dosePill}>
                    <AppIcon name="time" size="xs" color={colors.primaryDark} />
                    <Text style={styles.dosePillLabel}>Morning</Text>
                    <Text style={styles.dosePillCount}>{morningDoseCount} due</Text>
                  </View>
                  <View style={styles.dosePill}>
                    <AppIcon name="time" size="xs" color={colors.primaryDark} />
                    <Text style={styles.dosePillLabel}>Afternoon</Text>
                    <Text style={styles.dosePillCount}>{afternoonDoseCount} due</Text>
                  </View>
                  <View style={styles.dosePill}>
                    <AppIcon name="time" size="xs" color={colors.primaryDark} />
                    <Text style={styles.dosePillLabel}>Night</Text>
                    <Text style={styles.dosePillCount}>{nightDoseCount} due</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Flat Medicines List (Subtle dividers, 0 nested card walls) */}
            <Section>
              <SectionHeader
                title={t('reminders.activePrescriptions', { defaultValue: 'Prescribed Medicines' })}
                subtitle={
                  allMedItems.length > 0
                    ? t('reminders.tapForDetails', {
                        defaultValue: 'Tap any medicine for full instructions and dispensing info',
                      })
                    : undefined
                }
              />

              {prescriptions.length === 0 ? (
                <EmptyState
                  icon="prescription"
                  title={t('reminders.noActiveMeds', { defaultValue: 'No active medications' })}
                  description={t('reminders.noActiveMedsSub', {
                    defaultValue:
                      'When your doctor issues a digital prescription, your daily schedule and reminders will appear here.',
                  })}
                />
              ) : (
                <View style={styles.medsCard}>
                  {prescriptions.flatMap((rx) =>
                    rx.items.map((item, index) => {
                      const ful = fulfillmentMap[rx.id];
                      const fulItem = ful?.items?.find(
                        (f) =>
                          Number(f.itemIndex) === Number(index) ||
                          (f.medicineName &&
                            item.medicineName &&
                            f.medicineName.toLowerCase() === item.medicineName.toLowerCase()) ||
                          (ful?.items?.length === 1 && rx.items.length === 1)
                      );
                      const isDispensed =
                        fulItem?.status === 'DISPENSED' ||
                        (ful?.overallStatus === 'DISPENSED' &&
                          (ful?.items?.length === 1 || fulItem?.status !== 'PENDING')) ||
                        (Boolean(fulItem) &&
                          fulItem!.quantityDispensed >= fulItem!.quantityPrescribed &&
                          fulItem!.quantityDispensed > 0);
                      const isPartial =
                        !isDispensed &&
                        (fulItem?.status === 'PARTIALLY_DISPENSED' ||
                          ful?.overallStatus === 'PARTIALLY_DISPENSED' ||
                          (Boolean(fulItem) && fulItem!.quantityDispensed > 0));

                      const isLast =
                        rx === prescriptions[prescriptions.length - 1] &&
                        index === rx.items.length - 1;

                      return (
                        <MedicationItemRow
                          key={`${rx.id}-${index}`}
                          item={item}
                          isDispensed={isDispensed}
                          isPartial={isPartial}
                          showDivider={!isLast}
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

            {/* Post-Visit Guidance & Facility Help Desk */}
            <PatientHelpCard
              facilityId={
                activePatient?.primaryFacilityId ||
                (prescriptions.length > 0 ? prescriptions[0].facilityId : undefined)
              }
              medicinesCount={allMedItems.length}
              dueDateText={
                upcomingFollowups.length > 0
                  ? formatPatientDate(upcomingFollowups[0].dueDate)
                  : undefined
              }
            />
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
      {selectedDoc && activePatient && (
        <ClinicalDocumentViewerModal
          visible={Boolean(selectedDoc)}
          document={selectedDoc}
          patient={activePatient}
          prescription={prescriptions.find(
            (p) => p.id === selectedDoc.prescriptionId || p.encounterId === selectedDoc.encounterId
          )}
          followUpDate={upcomingFollowups[0]?.dueDate || overdueFollowups[0]?.dueDate}
          onClose={() => setSelectedDoc(null)}
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    maxWidth: 1000,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: spacing.xxl,
  },
  followupBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    gap: spacing.sm,
    ...layout.cardShadow,
  },
  followupBannerOverdue: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  followupBannerCompleted: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  followupIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  followupIconBoxOverdue: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  followupIconBoxCompleted: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  followupInfo: {
    flex: 1,
    gap: 2,
  },
  followupTitle: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  followupTitleOverdue: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.danger,
    fontWeight: '700',
  },
  followupSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  doseSummaryCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    gap: spacing.xs,
    ...layout.cardShadow,
  },
  doseSummaryHeader: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  dosePillsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  dosePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  dosePillLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
    flex: 1,
  },
  dosePillCount: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  medsCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    ...layout.cardShadow,
  },
});
