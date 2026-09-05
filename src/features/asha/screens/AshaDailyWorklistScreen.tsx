/**
 * ASHA Daily Worklist Screen ("Today's Field Work").
 *
 * Implements Phase 9 & Phase 10 from Jan-Aarogya 10.0:
 * Converts raw patient lists into a focused daily field work schedule grouped by:
 *   - Village Catchment
 *   - Clinical Urgency & Priority
 *   - Due Time / Overdue Status
 *
 * Each task card features ONE dominant action CTA (e.g. [ Record Visit ]).
 *
 * Aligned with UI/UX 5.0, sentence case, 44px+ touch targets, and offline-first capabilities.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { EmptyState, LoadingState } from '../../../components/layout/StateViews';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { careObligationRepository } from '../../../storage/repositories/careObligationRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { ashaTaskRepository } from '../../../storage/repositories/ashaTaskRepository';
import { useSessionStore } from '../../../core/sessionStore';
import { CareObligation, Patient, AshaTask } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface WorklistItem {
  obligation: CareObligation;
  patient: Patient;
}

interface DoctorTaskItem {
  task: AshaTask;
  patient: Patient;
}

interface VillageWorkGroup {
  village: string;
  items: WorklistItem[];
}

interface AshaDailyWorklistScreenProps {
  onNavigateToRecordVisit?: (patient: Patient, initialFocus?: string, targetTaskId?: string) => void;
  onNavigateToPatientDetails?: (patient: Patient) => void;
  onBack?: () => void;
}

export const AshaDailyWorklistScreen: React.FC<AshaDailyWorklistScreenProps> = ({
  onNavigateToRecordVisit,
  onNavigateToPatientDetails,
  onBack,
}) => {
  const { t } = useTranslation();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';

  const [activeTab, setActiveTab] = useState<'visits' | 'doctor_tasks'>('visits');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [villageGroups, setVillageGroups] = useState<VillageWorkGroup[]>([]);
  const [doctorTasks, setDoctorTasks] = useState<DoctorTaskItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const loadWorklist = useCallback(async () => {
    try {
      const [allPatients, tasks] = await Promise.all([
        patientRepository.getAll(),
        ashaTaskRepository.getTasksForAsha(currentUserId, 'PENDING').catch(() => []),
      ]);
      const worklistItems: WorklistItem[] = [];

      for (const patient of allPatients) {
        const obligations = await careObligationRepository.getPatientObligations(patient.id);
        const ashaObligations = obligations.filter(
          (o) => o.assignedRole === 'asha' && (o.status === 'PENDING' || o.status === 'OVERDUE' || o.status === 'SCHEDULED')
        );

        for (const obl of ashaObligations) {
          worklistItems.push({ obligation: obl, patient });
        }
      }

      // Group by Village
      const groupMap = new Map<string, WorklistItem[]>();
      for (const item of worklistItems) {
        const village = item.patient.demographics.village || 'Other Area';
        if (!groupMap.has(village)) {
          groupMap.set(village, []);
        }
        groupMap.get(village)!.push(item);
      }

      // Sort items within village by priority
      const groups: VillageWorkGroup[] = [];
      for (const [village, items] of groupMap.entries()) {
        items.sort((a, b) => b.obligation.priority - a.obligation.priority);
        groups.push({ village, items });
      }

      // Map doctor tasks to patient items
      const mappedDoctorTasks: DoctorTaskItem[] = [];
      for (const task of tasks) {
        const patient = allPatients.find((p) => p.id === task.patientId);
        if (patient) {
          mappedDoctorTasks.push({ task, patient });
        }
      }

      setVillageGroups(groups);
      setDoctorTasks(mappedDoctorTasks);
      setTotalCount(worklistItems.length);
    } catch (err) {
      logger.error('AshaDailyWorklistScreen', 'Failed to load worklist', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    loadWorklist();
    const unsub = ashaTaskRepository.subscribe(loadWorklist);
    return () => unsub();
  }, [loadWorklist]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadWorklist();
  };

  return (
    <AppShell>
      <AppHeader
        title={t('asha.worklistTitle', { defaultValue: "Today's Field Work" })}
        subtitle={`${totalCount + doctorTasks.length} ${t('asha.pendingVisits', { defaultValue: 'tasks scheduled today' })}`}
        variant="page"
        onBack={onBack}
      />
      <ScreenContainer>
        {/* Worklist Tab Selector */}
        <View style={styles.tabToggleRow}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'visits' && styles.tabButtonActive]}
            onPress={() => setActiveTab('visits')}
            activeOpacity={0.7}
          >
            <AppIcon
              name="calendar"
              size="xs"
              color={activeTab === 'visits' ? colors.textOnPrimary : colors.textSecondary}
            />
            <Text style={[styles.tabButtonText, activeTab === 'visits' && styles.tabButtonTextActive]}>
              Field Visits ({totalCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'doctor_tasks' && styles.tabButtonActive]}
            onPress={() => setActiveTab('doctor_tasks')}
            activeOpacity={0.7}
          >
            <AppIcon
              name="hospital"
              size="xs"
              color={activeTab === 'doctor_tasks' ? colors.textOnPrimary : colors.textSecondary}
            />
            <Text style={[styles.tabButtonText, activeTab === 'doctor_tasks' && styles.tabButtonTextActive]}>
              Doctor Tasks ({doctorTasks.length})
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.contentContainer}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
        >
          {isLoading ? (
            <LoadingState message={t('common.loading', { defaultValue: 'Loading worklist...' })} />
          ) : activeTab === 'doctor_tasks' ? (
            doctorTasks.length === 0 ? (
              <EmptyState
                icon="check"
                title="All Doctor Tasks Completed"
                description="No pending tasks assigned by medical officers. Routine home screenings and visits are up to date."
              />
            ) : (
              doctorTasks.map(({ task, patient }) => {
                const isUrgent = task.priority === 'HIGH' || task.priority === 'URGENT';
                return (
                  <View
                    key={task.id}
                    style={[styles.taskCard, isUrgent && styles.taskCardUrgent]}
                  >
                    <View style={styles.taskHeaderRow}>
                      <View style={styles.taskIdentityCol}>
                        <Text style={styles.patientNameText}>
                          {patient.demographics.firstName} {patient.demographics.lastName}
                        </Text>
                        <Text style={styles.patientMetaText}>
                          {patient.demographics.age}y · {patient.demographics.gender.toUpperCase()} · {patient.demographics.village} · {patient.patientIdentifier || patient.id}
                        </Text>
                      </View>

                      <StatusBadge
                        label={task.priority}
                        variant={isUrgent ? 'error' : 'info'}
                        size="sm"
                      />
                    </View>

                    <Text style={styles.taskTitleText}>{task.title}</Text>
                    {task.instructions && (
                      <Text style={styles.taskDescText}>{task.instructions}</Text>
                    )}

                    <View style={styles.actionBtnRow}>
                      <AppButton
                        title="+ Record Visit"
                        variant={isUrgent ? 'danger' : 'primary'}
                        size="md"
                        onPress={() => onNavigateToRecordVisit && onNavigateToRecordVisit(patient, 'FOLLOWUP', task.id)}
                        style={{ flex: 1.5 }}
                      />
                      {onNavigateToPatientDetails && (
                        <AppButton
                          title={t('common.details', { defaultValue: 'Details' })}
                          variant="outline"
                          size="md"
                          onPress={() => onNavigateToPatientDetails(patient)}
                          style={{ flex: 1 }}
                        />
                      )}
                    </View>
                  </View>
                );
              })
            )
          ) : villageGroups.length === 0 ? (
            <EmptyState
              icon="check"
              title={t('asha.allDoneTitle', { defaultValue: 'All Field Visits Completed' })}
              description={t('asha.allDoneDesc', {
                defaultValue: 'Great job! All scheduled home visits, ANC checks, and follow-ups are up to date.',
              })}
            />
          ) : (
            villageGroups.map((group) => (
              <View key={group.village} style={styles.villageSection}>
                <View style={styles.villageHeaderRow}>
                  <AppIcon name="location" size="xs" color={colors.primaryDark} />
                  <Text style={styles.villageHeaderText}>
                    {t('common.village', { defaultValue: 'Village' })} {group.village}
                  </Text>
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{group.items.length}</Text>
                  </View>
                </View>

                {group.items.map(({ obligation, patient }) => {
                  const isEmergency = obligation.clinicalUrgency === 'emergency';
                  const isUrgent = obligation.clinicalUrgency === 'urgent';
                  const isOverdue = obligation.overdueDays && obligation.overdueDays > 0;

                  return (
                    <View
                      key={obligation.id}
                      style={[
                        styles.taskCard,
                        isEmergency && styles.taskCardEmergency,
                        isUrgent && styles.taskCardUrgent,
                      ]}
                    >
                      <View style={styles.taskHeaderRow}>
                        <View style={styles.taskIdentityCol}>
                          <Text style={styles.patientNameText}>
                            {patient.demographics.firstName} {patient.demographics.lastName}
                          </Text>
                          <Text style={styles.patientMetaText}>
                            {patient.demographics.age}y · {patient.demographics.gender.toUpperCase()} · {patient.patientIdentifier || patient.id}
                          </Text>
                        </View>

                        <StatusBadge
                          label={
                            isEmergency
                              ? 'EMERGENCY'
                              : isUrgent
                              ? 'URGENT'
                              : isOverdue
                              ? `${obligation.overdueDays}D OVERDUE`
                              : 'TODAY'
                          }
                          variant={isEmergency ? 'error' : isUrgent ? 'warning' : 'info'}
                          size="sm"
                        />
                      </View>

                      <Text style={styles.taskTitleText}>{obligation.title}</Text>
                      <Text style={styles.taskDescText}>{obligation.description}</Text>

                      <View style={styles.actionBtnRow}>
                        <AppButton
                          title={t('asha.recordVisit', { defaultValue: '+ Record Visit' })}
                          variant={isEmergency ? 'danger' : 'primary'}
                          size="md"
                          onPress={() => onNavigateToRecordVisit && onNavigateToRecordVisit(patient)}
                          style={{ flex: 1.5 }}
                        />
                        {onNavigateToPatientDetails && (
                          <AppButton
                            title={t('common.details', { defaultValue: 'Details' })}
                            variant="outline"
                            size="md"
                            onPress={() => onNavigateToPatientDetails(patient)}
                            style={{ flex: 1 }}
                          />
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            ))
          )}
        </ScrollView>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingBottom: spacing.xxl,
  },
  villageSection: {
    marginBottom: spacing.lg,
  },
  villageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
    paddingHorizontal: 4,
  },
  villageHeaderText: {
    ...typography.sectionHeading,
    color: colors.primaryDark,
    fontSize: 16,
  },
  countBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
  },
  countBadgeText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  taskCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginBottom: spacing.sm,
    ...layout.shadowSm,
  },
  taskCardEmergency: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  taskCardUrgent: {
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBg,
  },
  taskHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  taskIdentityCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  patientNameText: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 15,
  },
  patientMetaText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  taskTitleText: {
    ...typography.bodyBold,
    color: colors.textPrimary,
    fontSize: 14,
    marginTop: 2,
  },
  taskDescText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2,
    marginBottom: spacing.sm,
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  tabToggleRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  tabButtonActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  tabButtonText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textSecondary,
  },
  tabButtonTextActive: {
    color: colors.textOnPrimary,
  },
});
