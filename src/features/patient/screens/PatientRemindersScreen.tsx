/**
 * Patient Reminders & Medication Schedule Screen (Real-Data Driven).
 * Shows scheduled medication doses, upcoming checkups, and follow-up visits with accessible audio narration.
 * Aligned with Design.md §8, PRD.md §13, and UI/UX Hardening Specs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useFocusEffect } from '@react-navigation/native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { EmptyState, LoadingState } from '../../../components/layout/StateViews';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { PatientHelpCard } from '../../../components/PatientHelpCard';
import { PatientNextStepCard } from '../../../components/PatientNextStepCard';
import { PatientCareSummaryCard } from '../../../components/PatientCareSummaryCard';
import { nextStepEngine } from '../../nextStep/services/nextStepEngine';
import {
  prescriptionRepository,
  patientRepository,
  followupRepository,
  clinicalDocumentRepository,
  referralRepository,
  encounterRepository,
} from '../../../storage';
import { dispensingRepository } from '../../../storage/repositories/dispensingRepository';
import { Prescription, Patient, Followup, ClinicalDocument, NextStep, Referral, PharmacyFulfillment } from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export const PatientRemindersScreen: React.FC = () => {
  const { t } = useTranslation();
  const userId = useSessionStore((state) => state.userId);
  const activePatientId = useSessionStore((state) => state.activePatientId);
  const effectivePatientId = activePatientId || userId;

  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [documentsMap, setDocumentsMap] = useState<Record<string, ClinicalDocument>>({});
  const [selectedDocument, setSelectedDocument] = useState<ClinicalDocument | null>(null);
  const [isViewerVisible, setIsViewerVisible] = useState(false);
  const [fulfillmentMap, setFulfillmentMap] = useState<Record<string, PharmacyFulfillment>>({});
  const [upcomingFollowups, setUpcomingFollowups] = useState<Followup[]>([]);
  const [overdueFollowups, setOverdueFollowups] = useState<Followup[]>([]);
  const [completedFollowups, setCompletedFollowups] = useState<Followup[]>([]);
  const [activeReferrals, setActiveReferrals] = useState<Referral[]>([]);
  const [nextStep, setNextStep] = useState<NextStep | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadReminders = useCallback(async () => {
    if (!effectivePatientId) {
      setActivePatient(null);
      setPrescriptions([]);
      setDocumentsMap({});
      setFulfillmentMap({});
      setUpcomingFollowups([]);
      setOverdueFollowups([]);
      setCompletedFollowups([]);
      setActiveReferrals([]);
      setNextStep(null);
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    try {
      // If online, refresh remote clinical & dispensing records for the patient
      if (process.env.EXPO_PUBLIC_SUPABASE_URL && !process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
        await encounterRepository.syncRemoteClinicalDataForPatient(effectivePatientId).catch(() => {});
      }

      const [patient, rxList, followups, docList, refs, step] = await Promise.all([
        patientRepository.getById(effectivePatientId),
        prescriptionRepository.getByPatientId(effectivePatientId),
        followupRepository.getByPatientId(effectivePatientId),
        clinicalDocumentRepository.getByPatientId(effectivePatientId).catch(() => []),
        referralRepository.getByPatient(effectivePatientId).catch(() => []),
        nextStepEngine.computePrimaryNextStep(effectivePatientId, 'patient').catch(() => null),
      ]);

      const docMap: Record<string, ClinicalDocument> = {};
      for (const doc of docList) {
        if (doc.prescriptionId) docMap[doc.prescriptionId] = doc;
        if (doc.encounterId) docMap[doc.encounterId] = doc;
      }

      const fulMap: Record<string, PharmacyFulfillment> = {};
      for (const rx of rxList) {
        try {
          const ful = await dispensingRepository.getPrescriptionFulfillment(rx.id);
          if (ful) fulMap[rx.id] = ful;
        } catch {
          // Ignore
        }
      }

      setActivePatient(patient);
      setPrescriptions(rxList);
      setDocumentsMap(docMap);
      setFulfillmentMap(fulMap);
      const nowMs = Date.now();
      setUpcomingFollowups(followups.filter((f) => f.status === 'pending' && new Date(f.dueDate).getTime() >= nowMs));
      setOverdueFollowups(followups.filter((f) => f.status === 'pending' && new Date(f.dueDate).getTime() < nowMs));
      setCompletedFollowups(followups.filter((f) => f.status === 'completed'));
      setActiveReferrals(refs.filter((r) => r.status !== 'Completed' && r.status !== 'Cancelled'));
      setNextStep(step);
    } catch (err) {
      logger.error('PatientRemindersScreen', 'Failed to load reminders data', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [effectivePatientId]);

  useFocusEffect(
    useCallback(() => {
      loadReminders();
    }, [loadReminders])
  );

  useEffect(() => {
    loadReminders();

    const unsubPatient = patientRepository.subscribe(() => {
      loadReminders();
    });
    const unsubFollowup = followupRepository.subscribe(() => {
      loadReminders();
    });
    const unsubDispensing = dispensingRepository.subscribe(() => {
      loadReminders();
    });
    const unsubPrescription = prescriptionRepository.subscribe(() => {
      loadReminders();
    });

    return () => {
      unsubPatient();
      unsubFollowup();
      unsubDispensing();
      unsubPrescription();
    };
  }, [loadReminders]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadReminders();
  };

  const patientFullName = activePatient
    ? `${activePatient.demographics.firstName} ${activePatient.demographics.lastName}`
    : t('roles.patient', { defaultValue: 'Patient' });

  // Compute total active medicines
  const allMedItems = prescriptions.flatMap((rx) => rx.items);

  const reminderSpeech =
    allMedItems.length > 0
      ? `You have ${allMedItems.length} active prescribed medications. ${allMedItems
          .map((m) => `${m.medicineName}, ${m.dosage}, ${m.frequency}`)
          .join('. ')}. Please take your medicines on time as instructed by your doctor.`
      : upcomingFollowups.length > 0
      ? `You have a scheduled checkup on ${new Date(upcomingFollowups[0].dueDate).toLocaleDateString()}.`
      : 'You have no active medication reminders or overdue checkups today.';

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.reminders', { defaultValue: 'Medication & Care Reminders' })}
        subtitle={patientFullName}
        rightAction={<AudioGuidanceButton textToSpeak={reminderSpeech} compact />}
      />

      <ScreenContainer refreshing={isRefreshing} onRefresh={onRefresh}>
        {/* Section 1: "YOUR NEXT STEP" (Primary Actionable Next Step) */}
        {nextStep ? (
          <PatientNextStepCard
            nextStep={nextStep}
            onActionPress={() => {
              // Action handled based on nextStep.actionRoute
            }}
          />
        ) : null}

        {/* Section 2: "MY HEALTH" Overview Summary */}
        <PatientCareSummaryCard
          activePrescriptions={prescriptions}
          activeReferrals={activeReferrals}
        />

        {/* Real Scheduled Upcoming Follow-up Checkup or Completed Care Banner */}
        {overdueFollowups.length > 0 ? (
          <Section style={[styles.bannerSection, { backgroundColor: colors.dangerBg, borderColor: colors.danger }]}>
            <View style={styles.bannerRow}>
              <View style={[styles.bannerIconCircle, { backgroundColor: colors.surface }]}>
                <AppIcon name="danger" size="md" color={colors.danger} />
              </View>
              <View style={styles.bannerInfo}>
                <Text style={[styles.bannerTitle, { color: colors.danger }]}>
                  {t('reminders.followupOverdue', { defaultValue: 'Clinical Follow-Up Overdue' })}
                </Text>
                <Text style={styles.bannerSubtitle}>
                  {t('reminders.followupOverdueDesc', {
                    defaultValue: `Was due on ${new Date(overdueFollowups[0].dueDate).toLocaleDateString()} • Please visit your clinic`,
                  })}
                </Text>
              </View>
              <StatusBadge
                label={t('common.overdue', { defaultValue: 'OVERDUE' })}
                variant="error"
                size="sm"
              />
            </View>
          </Section>
        ) : upcomingFollowups.length > 0 ? (
          <Section style={styles.bannerSection}>
            <View style={styles.bannerRow}>
              <View style={styles.bannerIconCircle}>
                <AppIcon name="calendar" size="md" color={colors.primaryDark} />
              </View>
              <View style={styles.bannerInfo}>
                <Text style={styles.bannerTitle}>
                  {t('reminders.nextCheckup', { defaultValue: 'Upcoming Healthcare Checkup' })}
                </Text>
                <Text style={styles.bannerSubtitle}>
                  {upcomingFollowups[0].instructions ||
                    t('reminders.checkupDue', {
                      defaultValue: `Scheduled for ${new Date(upcomingFollowups[0].dueDate).toLocaleDateString()}`,
                    })}
                </Text>
              </View>
              <StatusBadge
                label={t('reminders.scheduled', { defaultValue: 'SCHEDULED' })}
                variant="info"
                size="sm"
              />
            </View>
          </Section>
        ) : completedFollowups.length > 0 ? (
          <Section style={styles.bannerSectionCompleted}>
            <View style={styles.bannerRow}>
              <View style={styles.bannerIconCircleCompleted}>
                <AppIcon name="check" size="md" color={colors.successText} />
              </View>
              <View style={styles.bannerInfo}>
                <Text style={styles.bannerTitle}>
                  {t('reminders.followupCompletedTitle', { defaultValue: 'Clinical Follow-Up Visit Completed' })}
                </Text>
                <Text style={styles.bannerSubtitle}>
                  {t('reminders.followupCompletedDesc', {
                    defaultValue: `Completed on ${new Date(completedFollowups[0].updatedAt || completedFollowups[0].createdAt).toLocaleDateString()}`,
                  })}
                </Text>
              </View>
              <StatusBadge
                label={t('common.completed', { defaultValue: 'COMPLETED' })}
                variant="success"
                size="sm"
              />
            </View>
          </Section>
        ) : null}

        {/* Prescription Medication Schedule */}
        <View style={styles.sectionHeadingRow}>
          <Text style={styles.sectionHeading}>
            {t('reminders.activePrescriptions', { defaultValue: 'Daily Medication Schedule' })}
          </Text>
        </View>

        {isLoading ? (
          <LoadingState message={t('common.loading', { defaultValue: 'Loading reminders...' })} />
        ) : prescriptions.length === 0 ? (
          <EmptyState
            icon="prescription"
            title={t('reminders.noActiveMeds', { defaultValue: 'No active medications' })}
            description={t('reminders.noActiveMedsSub', {
              defaultValue:
                'When your doctor issues a digital prescription, your daily schedule and reminders will appear here.',
            })}
          />
        ) : (
          prescriptions.map((rx) => (
            <Section key={rx.id}>
              <SectionHeader
                title={`Doctor Prescription • ${new Date(rx.createdAt).toLocaleDateString()}`}
                rightElement={
                  <StatusBadge
                    label={t('reminders.active', { defaultValue: 'ACTIVE' })}
                    variant="success"
                    size="sm"
                  />
                }
              />

              {rx.items.map((item, index) => {
                const ful = fulfillmentMap[rx.id];
                const fulItem = ful?.items?.find(
                  (f) =>
                    Number(f.itemIndex) === Number(index) ||
                    (f.medicineName && item.medicineName && f.medicineName.toLowerCase() === item.medicineName.toLowerCase()) ||
                    ((ful?.items?.length === 1 && rx.items.length === 1))
                );
                const isDispensed =
                  fulItem?.status === 'DISPENSED' ||
                  (ful?.overallStatus === 'DISPENSED' && (ful?.items?.length === 1 || fulItem?.status !== 'PENDING')) ||
                  (fulItem && fulItem.quantityDispensed >= fulItem.quantityPrescribed && fulItem.quantityDispensed > 0);
                const isPartial =
                  !isDispensed &&
                  (fulItem?.status === 'PARTIALLY_DISPENSED' ||
                    ful?.overallStatus === 'PARTIALLY_DISPENSED' ||
                    (fulItem && fulItem.quantityDispensed > 0));

                return (
                  <View
                    key={index}
                    style={[styles.medicineItem, index > 0 && styles.medicineItemBorder]}
                  >
                    <View style={styles.medicineHeader}>
                      <View style={styles.medIconGroup}>
                        <AppIcon name="medication" size="xs" color={colors.primary} />
                        <Text style={styles.medicineName}>{item.medicineName}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.medicineDosage}>{item.dosage}</Text>
                        <StatusBadge
                          label={isDispensed ? 'Dispensed' : isPartial ? 'Partially Given' : 'To Collect'}
                          variant={isDispensed ? 'success' : isPartial ? 'info' : 'warning'}
                          size="sm"
                        />
                      </View>
                    </View>

                    <View style={styles.medicineDetails}>
                      <View style={styles.detailChip}>
                        <AppIcon name="time" size="xs" color={colors.textSecondary} />
                        <Text style={styles.detailText}>{item.frequency}</Text>
                      </View>
                      <View style={styles.detailChip}>
                        <AppIcon name="calendar" size="xs" color={colors.textSecondary} />
                        <Text style={styles.detailText}>
                          {item.durationDays ? `${item.durationDays} ${t('common.days', { defaultValue: 'days' })}` : ''}
                        </Text>
                      </View>
                    </View>

                    {item.instructions ? (
                      <Text style={styles.instructionsText}>
                        {t('reminders.instructions', { defaultValue: 'Note:' })} {item.instructions}
                      </Text>
                    ) : null}
                  </View>
                );
              })}

              {/* Supporting Prescription Document Attachment */}
              {documentsMap[rx.id] ? (
                <View style={styles.documentAttachmentBox}>
                  <View style={styles.docAttachmentLeft}>
                    <AppIcon name="document" size="xs" color={colors.primaryDark} />
                    <Text style={styles.docAttachmentText}>
                      {t('documents.originalDocAvailable', { defaultValue: 'Supporting Prescription Document' })}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.viewDocBtn}
                    onPress={() => {
                      setSelectedDocument(documentsMap[rx.id]);
                      setIsViewerVisible(true);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="View original prescription document"
                  >
                    <Text style={styles.viewDocBtnText}>
                      {t('documents.viewOriginal', { defaultValue: 'View Original Document ›' })}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </Section>
          ))
        )}

        {/* Post-Visit Guidance & Facility Help Desk */}
        <PatientHelpCard
          facilityId={activePatient?.primaryFacilityId || (prescriptions.length > 0 ? prescriptions[0].facilityId : undefined)}
          medicinesCount={allMedItems.length}
          dueDateText={upcomingFollowups.length > 0 ? new Date(upcomingFollowups[0].dueDate).toLocaleDateString() : undefined}
        />

        {/* Clinical Document Viewer Modal */}
        {selectedDocument ? (
          <ClinicalDocumentViewerModal
            visible={isViewerVisible}
            document={selectedDocument}
            patient={activePatient}
            onClose={() => {
              setIsViewerVisible(false);
              setSelectedDocument(null);
            }}
          />
        ) : null}
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  bannerSection: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.md,
  },
  bannerSectionCompleted: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.md,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bannerIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  bannerIconCircleCompleted: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  bannerInfo: {
    flex: 1,
  },
  bannerTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  bannerSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sectionHeadingRow: {
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  sectionHeading: {
    ...typography.sectionTitle,
    fontSize: 16,
    color: colors.textPrimary,
  },
  medicineItem: {
    paddingVertical: spacing.sm,
  },
  medicineItemBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
  },
  medicineHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  medIconGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  medicineName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  medicineDosage: {
    ...typography.captionBold,
    color: colors.primary,
    fontSize: 13,
  },
  medicineDetails: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
    marginBottom: 4,
  },
  detailChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
  },
  detailText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  instructionsText: {
    ...typography.caption,
    color: colors.textMuted,
    fontStyle: 'italic',
    fontSize: 12,
    marginTop: 2,
  },
  documentAttachmentBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  docAttachmentLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  docAttachmentText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  viewDocBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  viewDocBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
});
