/**
 * Searchable Patient Registry List Screen for ASHA Field Operations.
 * Displays compact, highly scannable patient rows with quick search, village filter chips, care gap indicators, and one-tap registration CTA.
 * Aligned with Design.md §4, PRD.md §9, and ASHA Field UX Standards.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { PatientCard } from '../../../components/PatientCard';
import { SearchBar } from '../../../components/SearchBar';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import {
  patientRepository,
  careGapRepository,
  visitDraftRepository,
  ashaTaskRepository,
  VisitDraftRecord,
} from '../../../storage';
import { useSessionStore } from '../../../core/sessionStore';
import { Patient, CareGap, AshaTask } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface PatientListScreenProps {
  onSelectPatient: (patient: Patient) => void;
  onNavigateToRegister: () => void;
  onNavigateToWorklist?: () => void;
}

export const PatientListScreen: React.FC<PatientListScreenProps> = ({
  onSelectPatient,
  onNavigateToRegister,
  onNavigateToWorklist,
}) => {
  const { t } = useTranslation();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [careGaps, setCareGaps] = useState<CareGap[]>([]);
  const [doctorTasks, setDoctorTasks] = useState<AshaTask[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVillage, setSelectedVillage] = useState<string>('All');
  const [activeCohortFilter, setActiveCohortFilter] = useState<'all' | 'needs_attention' | 'doctor_tasks' | 'recent'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const [latestDraft, setLatestDraft] = useState<VisitDraftRecord | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [list, gaps, draft, tasks] = await Promise.all([
        patientRepository.getAll(),
        careGapRepository.getActiveGaps().catch(() => []),
        visitDraftRepository.getLatestDraftForAsha(currentUserId).catch(() => null),
        ashaTaskRepository.getTasksForAsha(currentUserId, 'PENDING').catch(() => []),
      ]);
      setPatients(list);
      setCareGaps(gaps);
      setLatestDraft(draft);
      setDoctorTasks(tasks);
    } catch (err) {
      logger.error('PatientListScreen', 'Failed to load patients', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    loadData();

    const unsubscribe = patientRepository.subscribe(() => {
      logger.info('PatientListScreen', 'Received patient change event, refreshing list');
      loadData();
    });

    const unsubTasks = ashaTaskRepository.subscribe(() => {
      logger.info('PatientListScreen', 'Received asha task change event, refreshing list');
      loadData();
    });

    return () => {
      unsubscribe();
      unsubTasks();
    };
  }, [loadData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  // Map patient IDs to active care gap type
  const patientGapMap = useMemo(() => {
    const map = new Map<string, 'missed_followup' | 'stalled_referral' | 'high_risk'>();
    for (const g of careGaps) {
      if (g.type === 'missed_followup') {
        map.set(g.patientId, 'missed_followup');
      } else if (g.type === 'stalled_referral' && !map.has(g.patientId)) {
        map.set(g.patientId, 'stalled_referral');
      } else if (g.type === 'overdue_triage' && !map.has(g.patientId)) {
        map.set(g.patientId, 'high_risk');
      }
    }
    return map;
  }, [careGaps]);

  // Extract unique villages for quick filter chips
  const villageList = useMemo(() => {
    const set = new Set<string>();
    patients.forEach((p) => {
      if (p.demographics.village) {
        set.add(p.demographics.village.trim());
      }
    });
    return ['All', ...Array.from(set)];
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const now = Date.now();
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

    return patients.filter((p) => {
      // 1. Cohort Filter
      if (activeCohortFilter === 'needs_attention') {
        if (!patientGapMap.has(p.id)) return false;
      } else if (activeCohortFilter === 'doctor_tasks') {
        const hasDoctorTask = doctorTasks.some((dt) => dt.patientId === p.id);
        if (!hasDoctorTask) return false;
      } else if (activeCohortFilter === 'recent') {
        const created = p.createdAt ? new Date(p.createdAt).getTime() : 0;
        const updated = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
        if (created < sevenDaysAgo && updated < sevenDaysAgo) return false;
      }

      // 2. Village Filter
      const matchesVillage =
        selectedVillage === 'All' || p.demographics.village?.trim() === selectedVillage;
      if (!matchesVillage) return false;

      // 3. Search Query
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;

      const fullName = `${p.demographics.firstName} ${p.demographics.lastName}`.toLowerCase();
      const village = p.demographics.village?.toLowerCase() || '';
      const phone = p.demographics.contactNumber?.toLowerCase() || '';
      const abha = p.demographics.abhaId?.toLowerCase() || '';
      const pid = (p.patientIdentifier || p.id).toLowerCase();

      return (
        fullName.includes(q) ||
        village.includes(q) ||
        phone.includes(q) ||
        abha.includes(q) ||
        pid.includes(q)
      );
    });
  }, [patients, searchQuery, selectedVillage, activeCohortFilter, patientGapMap]);

  // Derive Top-Priority Work Items for ASHA Home Banner (bounded, no N+1)
  const todayPriorities = useMemo(() => {
    const list: {
      patient: Patient;
      reason: string;
      tag: string;
      variant: 'error' | 'warning' | 'info';
    }[] = [];

    for (const p of patients) {
      const gap = careGaps.find((g) => g.patientId === p.id && !g.resolvedAt);
      if (gap) {
        if (gap.type === 'overdue_triage') {
          list.push({
            patient: p,
            reason: 'High risk screening — requires immediate follow-up',
            tag: 'HIGH RISK',
            variant: 'error',
          });
        } else if (gap.type === 'missed_followup') {
          list.push({
            patient: p,
            reason: 'Clinical follow-up is overdue',
            tag: 'OVERDUE VISIT',
            variant: 'error',
          });
        } else if (gap.type === 'stalled_referral') {
          list.push({
            patient: p,
            reason: 'Referral awaiting hospital verification',
            tag: 'REFERRAL ACTION',
            variant: 'warning',
          });
        }
      }
      if (list.length >= 3) break;
    }
    return list;
  }, [patients, careGaps]);

  const activeReferralsCount = useMemo(() => {
    return careGaps.filter((g) => g.type === 'stalled_referral' && !g.resolvedAt).length;
  }, [careGaps]);

  const visitsDueCount = useMemo(() => {
    return careGaps.filter((g) => (g.type === 'missed_followup' || g.type === 'overdue_triage') && !g.resolvedAt).length;
  }, [careGaps]);

  const draftPatient = useMemo(() => {
    if (!latestDraft) return null;
    return patients.find((p) => p.id === latestDraft.patientId) || null;
  }, [latestDraft, patients]);

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.patientsList', { defaultValue: 'Patient Registry' })}
        subtitle={`${patients.length} ${t('patients.registeredPatients', { defaultValue: 'patients registered' })}`}
        rightAction={
          <AppButton
            title={`+ ${t('patient.newButton', { defaultValue: 'Register' })}`}
            size="sm"
            onPress={onNavigateToRegister}
          />
        }
      />

      <View style={styles.searchSection}>
        <View style={styles.constrainedWidth}>
          {/* RESUME LAST TASK BANNER */}
          {draftPatient && (
            <View style={styles.resumeTaskCard}>
              <View style={styles.resumeTaskHeaderRow}>
                <AppIcon name="vitals" size="xs" color={colors.primaryDark} />
                <Text style={styles.resumeTaskTag}>RESUME LAST TASK</Text>
              </View>
              <Text style={styles.resumeTaskDesc}>
                You were recording a visit for{' '}
                <Text style={{ fontWeight: '700', color: colors.textPrimary }}>
                  {draftPatient.demographics.firstName} {draftPatient.demographics.lastName}
                </Text>
                {' · '}{draftPatient.demographics.village}
              </Text>
              <TouchableOpacity
                style={styles.resumeTaskButton}
                onPress={() => onSelectPatient(draftPatient)}
                activeOpacity={0.7}
              >
                <Text style={styles.resumeTaskButtonText}>Resume visit</Text>
                <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
              </TouchableOpacity>
            </View>
          )}

          {/* 1. TODAY'S WORK OPERATIONAL SUMMARY */}
          <View style={styles.todayWorkCard}>
            <View style={styles.todayWorkHeaderRow}>
              <Text style={styles.todayWorkTitle}>TODAY'S WORK</Text>
              <View style={styles.onlineBadge}>
                <View style={styles.onlineDot} />
                <Text style={styles.onlineBadgeText}>Offline ready</Text>
              </View>
            </View>

            <View style={styles.metricsGrid}>
              <View style={styles.metricItem}>
                <Text style={styles.metricNumber}>{patientGapMap.size}</Text>
                <Text style={styles.metricLabel}>Needs attention</Text>
              </View>
              <TouchableOpacity
                style={[styles.metricItem, doctorTasks.length > 0 && styles.metricItemAlert]}
                onPress={() => setActiveCohortFilter('doctor_tasks')}
                activeOpacity={0.7}
              >
                <Text style={[styles.metricNumber, doctorTasks.length > 0 && { color: colors.primaryDark }]}>
                  {doctorTasks.length}
                </Text>
                <Text style={styles.metricLabel}>Doctor tasks</Text>
              </TouchableOpacity>
              <View style={styles.metricItem}>
                <Text style={styles.metricNumber}>{visitsDueCount}</Text>
                <Text style={styles.metricLabel}>Visits due</Text>
              </View>
              <View style={styles.metricItem}>
                <Text style={styles.metricNumber}>{activeReferralsCount}</Text>
                <Text style={styles.metricLabel}>Active referrals</Text>
              </View>
            </View>

            {/* DOCTOR DELEGATED TASKS SECTION */}
            {doctorTasks.length > 0 && (
              <View style={styles.doctorTasksSection}>
                <View style={styles.doctorTasksHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    <AppIcon name="hospital" size="xs" color={colors.primaryDark} />
                    <Text style={styles.doctorTasksSectionLabel}>
                      DOCTOR DELEGATED TASKS ({doctorTasks.length})
                    </Text>
                  </View>
                  {onNavigateToWorklist && (
                    <TouchableOpacity onPress={onNavigateToWorklist} activeOpacity={0.7} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primaryDark }}>
                        View All →
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                {doctorTasks.slice(0, 3).map((task) => {
                  const taskPatient = patients.find((p) => p.id === task.patientId);
                  return (
                    <TouchableOpacity
                      key={task.id}
                      style={styles.doctorTaskRow}
                      onPress={() => {
                        if (taskPatient) onSelectPatient(taskPatient);
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.doctorTaskBadge}>
                        <Text
                          style={[
                            styles.doctorTaskBadgeText,
                            task.priority === 'HIGH' || task.priority === 'URGENT'
                              ? { color: colors.danger }
                              : { color: colors.primaryDark },
                          ]}
                        >
                          {task.priority}
                        </Text>
                      </View>
                      <View style={{ flex: 1, marginHorizontal: spacing.xs }}>
                        <Text style={styles.priorityPatientName} numberOfLines={1}>
                          {taskPatient
                            ? `${taskPatient.demographics.firstName} ${taskPatient.demographics.lastName}`
                            : 'Patient'}
                          {taskPatient?.demographics.village ? ` · ${taskPatient.demographics.village}` : ''}
                        </Text>
                        <Text style={styles.doctorTaskTitleText} numberOfLines={1}>
                          {task.title}
                        </Text>
                        {task.instructions ? (
                          <Text style={styles.priorityReasonText} numberOfLines={1}>
                            {task.instructions}
                          </Text>
                        ) : null}
                      </View>
                      <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* NEEDS YOUR ATTENTION HIGH-PRIORITY ITEMS (1-3 items only) */}
            {todayPriorities.length > 0 ? (
              <View style={styles.prioritiesContainer}>
                <Text style={styles.prioritiesSectionLabel}>NEEDS ATTENTION</Text>
                {todayPriorities.map((item) => (
                  <TouchableOpacity
                    key={item.patient.id}
                    style={styles.priorityRow}
                    onPress={() => onSelectPatient(item.patient)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.priorityBadge}>
                      <Text style={[styles.priorityBadgeText, item.variant === 'error' && { color: colors.danger }]}>
                        {item.tag}
                      </Text>
                    </View>
                    <View style={{ flex: 1, marginHorizontal: spacing.xs }}>
                      <Text style={styles.priorityPatientName} numberOfLines={1}>
                        {item.patient.demographics.firstName} {item.patient.demographics.lastName}
                        <Text style={styles.priorityVillageText}> · {item.patient.demographics.village}</Text>
                      </Text>
                      <Text style={styles.priorityReasonText} numberOfLines={1}>{item.reason}</Text>
                    </View>
                    <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>

          {/* Search Bar */}
          <SearchBar
            placeholder={t('patients.searchPlaceholder', { defaultValue: 'Search by name, patient ID, village or phone' })}
            value={searchQuery}
            onChangeText={setSearchQuery}
            containerStyle={styles.searchContainer}
          />

          {/* Primary Filter Tabs: All / Needs Attention / Recent */}
          <View style={styles.cohortFilterRow}>
            <TouchableOpacity
              style={[styles.cohortPill, activeCohortFilter === 'all' && styles.cohortPillActive]}
              onPress={() => setActiveCohortFilter('all')}
              accessibilityRole="tab"
            >
              <Text style={[styles.cohortText, activeCohortFilter === 'all' && styles.cohortTextActive]}>
                All ({patients.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.cohortPill,
                activeCohortFilter === 'needs_attention' && styles.cohortPillActiveWarning,
              ]}
              onPress={() => setActiveCohortFilter('needs_attention')}
              accessibilityRole="tab"
            >
              <AppIcon
                name="warning"
                size="xs"
                color={activeCohortFilter === 'needs_attention' ? colors.warningText : colors.textSecondary}
              />
              <Text
                style={[
                  styles.cohortText,
                  activeCohortFilter === 'needs_attention' && styles.cohortTextWarningActive,
                ]}
              >
                Needs Attention ({patientGapMap.size})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.cohortPill,
                activeCohortFilter === 'doctor_tasks' && styles.cohortPillActive,
              ]}
              onPress={() => setActiveCohortFilter('doctor_tasks')}
              accessibilityRole="tab"
            >
              <AppIcon
                name="hospital"
                size="xs"
                color={activeCohortFilter === 'doctor_tasks' ? colors.textOnPrimary : colors.textSecondary}
              />
              <Text
                style={[
                  styles.cohortText,
                  activeCohortFilter === 'doctor_tasks' && styles.cohortTextActive,
                ]}
              >
                Doctor Tasks ({doctorTasks.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.cohortPill, activeCohortFilter === 'recent' && styles.cohortPillActive]}
              onPress={() => setActiveCohortFilter('recent')}
              accessibilityRole="tab"
            >
              <Text style={[styles.cohortText, activeCohortFilter === 'recent' && styles.cohortTextActive]}>
                Recent
              </Text>
            </TouchableOpacity>
          </View>

          {/* Village Filter Chips (if multiple villages) */}
          {villageList.length > 2 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterScroll}
            >
              {villageList.map((village) => {
                const isSelected = selectedVillage === village;
                return (
                  <TouchableOpacity
                    key={village}
                    style={[styles.filterChip, isSelected && styles.filterChipActive]}
                    onPress={() => setSelectedVillage(village)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.filterText, isSelected && styles.filterTextActive]}>
                      {village === 'All' ? t('common.allVillages', { defaultValue: 'All Villages' }) : village}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </View>

      {/* Patient List Body */}
      {isLoading ? (
        <LoadingSkeleton count={3} type="card" />
      ) : (
        <FlatList
          data={filteredPatients}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <PatientCard
              patient={item}
              onPress={onSelectPatient}
              isSynced={Boolean(item.updatedAt)}
              careStatus={patientGapMap.get(item.id) || 'up_to_date'}
            />
          )}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={[colors.primaryDark]}
              tintColor={colors.primaryDark}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={searchQuery ? 'search' : 'nav-patients'}
              title={
                searchQuery
                  ? t('patients.noSearchResults', { defaultValue: 'No matching patients found' })
                  : activeCohortFilter === 'needs_attention'
                  ? 'All patients are up to date!'
                  : t('patients.noPatients', { defaultValue: 'No patients in registry yet' })
              }
              description={
                searchQuery
                  ? t('patients.tryDifferentQuery', { defaultValue: 'Try searching by patient ID, name, or phone number.' })
                  : activeCohortFilter === 'needs_attention'
                  ? 'No overdue visits or stalled referrals found.'
                  : t('patients.noPatientsSub', { defaultValue: 'Tap below to register a patient.' })
              }
              actionTitle={!searchQuery && activeCohortFilter === 'all' ? t('navigation.registerPatient', { defaultValue: 'Register New Patient' }) : undefined}
              onAction={!searchQuery && activeCohortFilter === 'all' ? onNavigateToRegister : undefined}
            />
          }
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  searchSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.borderSubtle,
    alignItems: 'center',
  },
  constrainedWidth: {
    width: '100%',
    maxWidth: 1200,
  },
  resumeTaskCard: {
    width: '100%',
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    marginBottom: spacing.sm,
    ...layout.cardShadow,
  },
  resumeTaskHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  resumeTaskTag: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  resumeTaskDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  resumeTaskButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 4,
  },
  resumeTaskButtonText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  todayWorkCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    ...layout.cardShadow,
  },
  todayWorkHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  todayWorkTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  onlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successBg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.success,
  },
  onlineBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.successText,
  },
  metricsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: spacing.xs,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderSubtle,
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricNumber: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.primaryDark,
  },
  metricLabel: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
  },
  prioritiesContainer: {
    marginTop: spacing.xs,
  },
  prioritiesSectionLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.danger,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  priorityBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  priorityBadgeText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.textSecondary,
  },
  priorityPatientName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  priorityVillageText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  priorityReasonText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  searchContainer: {
    marginBottom: spacing.xs,
  },
  cohortFilterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginVertical: spacing.xs,
  },
  cohortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cohortPillActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  cohortPillActiveWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  cohortText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
  },
  cohortTextActive: {
    color: colors.textOnPrimary,
  },
  cohortTextWarningActive: {
    color: colors.warningText,
  },
  filterScroll: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  filterText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  filterTextActive: {
    color: colors.textOnPrimary,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
  },
  metricItemAlert: {
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  doctorTasksSection: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  doctorTasksHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: spacing.xs,
  },
  doctorTasksSectionLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  doctorTaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: 4,
  },
  doctorTaskBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  doctorTaskBadgeText: {
    ...typography.captionBold,
    fontSize: 9,
  },
  doctorTaskTitleText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
});
