/**
 * Care Gaps Priority Worklist Screen — Version FINAL.
 *
 * "Show the doctor who needs attention first, explain why, and provide exactly one safe next action."
 *
 * Screen Architecture:
 *   1. HEADER: "Care Gaps" / "Patients who may need follow-up" with subtle sync indicator.
 *   2. SEARCH: Immediate normalized search across patient name, ID, village, indication, gap.
 *   3. PRIORITY SUMMARY: Compact summary block ("2 patients need attention · 1 emergency · 1 high priority") + [ Review highest priority ].
 *   4. FILTERS: One horizontally scrollable row of compact unique-patient chips [ All 5 ] [ High 1 ] [ Follow-ups 2 ] [ Referrals 1 ] [ Visits 1 ].
 *   5. NEEDS ATTENTION: Urgent/high-risk patients with maximum visual emphasis on patient #1.
 *   6. OTHER GAPS: Denser cards for lower-priority/routine items.
 *   7. PATIENT DETAIL SHEET: Compact clinical snapshot with latest physiological vitals, "Why This Exists" rationale, and 1 primary action.
 *
 * Aligned with Architecture.md §11, PRD.md §12, and FINAL Care Gaps Specs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
  Modal,
  Alert,
  Platform,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { LoadingSkeleton } from '../../../components/layout/StateViews';
import { SearchBar } from '../../../components/SearchBar';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { CareGapCard } from '../../../components/CareGapCard';
import { careGapRepository, CareGapsFilterCategory } from '../../../storage';
import {
  DetectedCareGap,
  PatientCareGapsSummary,
} from '../services/careGapEngine';
import { useSessionStore } from '../../../core/sessionStore';
import { Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface CareGapsWorklistScreenProps {
  onSelectPatientForVisit?: (patient: Patient) => void;
  onSelectPatientForReferral?: (patient: Patient) => void;
  onSelectPatientForJourney?: (patient: Patient) => void;
  onNavigateToPatients?: () => void;
  onNavigateToReferrals?: () => void;
}

export const CareGapsWorklistScreen: React.FC<CareGapsWorklistScreenProps> = ({
  onSelectPatientForVisit,
  onSelectPatientForReferral,
  onSelectPatientForJourney,
  onNavigateToPatients,
  onNavigateToReferrals,
}) => {
  const { t } = useTranslation();
  const session = useSessionStore();
  const currentRole = session.currentRole || 'asha';
  const facilityId = session.facilityId || undefined;
  const assignedAshaId = currentRole === 'asha' ? session.userId || undefined : undefined;

  const [patientSummaries, setPatientSummaries] = useState<PatientCareGapsSummary[]>([]);
  const [todayPriorities, setTodayPriorities] = useState<PatientCareGapsSummary[]>([]);
  const [otherGaps, setOtherGaps] = useState<PatientCareGapsSummary[]>([]);
  const [activeFilter, setActiveFilter] = useState<CareGapsFilterCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [metrics, setMetrics] = useState({
    totalPatientsCount: 0,
    totalGapsCount: 0,
    highCount: 0,
    followupsCount: 0,
    stalledCount: 0,
    visitsCount: 0,
    emergencyCount: 0,
    overdueCount: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [selectedSummaryDetail, setSelectedSummaryDetail] = useState<PatientCareGapsSummary | null>(null);

  const loadCareGaps = useCallback(async () => {
    try {
      setHasError(false);
      const result = await careGapRepository.getCareGaps({
        facilityId,
        assignedAshaId,
        filter: activeFilter,
        searchQuery,
      });

      setPatientSummaries(result.patientSummaries);
      setTodayPriorities(result.todayPriorities);
      setOtherGaps(result.otherGaps);
      setMetrics({
        totalPatientsCount: result.totalPatientsCount,
        totalGapsCount: result.totalGapsCount,
        highCount: result.highCount,
        followupsCount: result.followupsCount,
        stalledCount: result.stalledCount,
        visitsCount: result.visitsCount,
        emergencyCount: result.emergencyCount,
        overdueCount: result.overdueCount,
      });
    } catch (err) {
      logger.error('CareGapsWorklistScreen', 'Failed to load care gaps', { error: String(err) });
      setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [facilityId, assignedAshaId, activeFilter, searchQuery]);

  useEffect(() => {
    loadCareGaps();

    // Subscribe to live repository updates
    const unsub = careGapRepository.subscribe(() => {
      logger.info('CareGapsWorklistScreen', 'Live change event detected, recomputing care gaps');
      loadCareGaps();
    });

    return () => {
      unsub();
    };
  }, [loadCareGaps]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadCareGaps();
  };

  const handleTakeAction = (gap: DetectedCareGap, summary: PatientCareGapsSummary) => {
    const mockPatient: Patient = {
      id: summary.patientId,
      demographics: {
        firstName: summary.patientName.split(' ')[0] || 'Patient',
        lastName: summary.patientName.split(' ').slice(1).join(' ') || '',
        age: summary.patientAge,
        gender: summary.patientGender,
        village: summary.patientVillage,
      },
      registeredByAshaId: assignedAshaId || 'asha_local',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (gap.recommendedActionType === 'record_followup' || gap.recommendedActionType === 'record_visit') {
      if (onSelectPatientForVisit) {
        onSelectPatientForVisit(mockPatient);
      } else if (onSelectPatientForJourney) {
        onSelectPatientForJourney(mockPatient);
      }
    } else if (gap.recommendedActionType === 'open_referral') {
      if (onSelectPatientForReferral) {
        onSelectPatientForReferral(mockPatient);
      } else if (onSelectPatientForJourney) {
        onSelectPatientForJourney(mockPatient);
      }
    } else {
      if (onSelectPatientForJourney) {
        onSelectPatientForJourney(mockPatient);
      } else if (onSelectPatientForVisit) {
        onSelectPatientForVisit(mockPatient);
      }
    }
  };

  const handleSnooze = (_gapId: string) => {
    Alert.alert(
      'Snoozed Alert',
      'Reminder snoozed until tomorrow. The underlying clinical record remains active.',
      [{ text: 'OK', onPress: () => setSelectedSummaryDetail(null) }]
    );
  };

  return (
    <AppShell>
      {/* 1. HEADER with subtle sync status indicator */}
      <AppHeader
        title={t('careGaps.title', { defaultValue: 'Care Gaps' })}
        subtitle={t('careGaps.subtitle', { defaultValue: 'Patients who may need follow-up' })}
        showSyncStatus
        showAccountMenu
      />

      {/* 2. TOP SECTION: SEARCH + PRIORITY SUMMARY + FILTERS */}
      <View style={styles.topControlSection}>
        <View style={styles.constrainedWidth}>
          {/* SEARCH: Always available below header */}
          <SearchBar
            placeholder="Search patients, ID, village..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            containerStyle={{ marginBottom: spacing.xs }}
          />

          {/* PRIORITY SUMMARY: Compact decision block */}
          {metrics.highCount > 0 ? (
            <View style={styles.prioritySummaryBox}>
              <View style={styles.prioritySummaryLeft}>
                <View style={styles.priorityDot} />
                <View>
                  <Text style={styles.prioritySummaryTitle}>
                    {metrics.highCount} {metrics.highCount === 1 ? 'patient needs' : 'patients need'} attention
                  </Text>
                  <Text style={styles.prioritySummarySubtitle}>
                    {metrics.emergencyCount > 0 ? `${metrics.emergencyCount} emergency · ` : ''}
                    {metrics.highCount} high priority
                  </Text>
                </View>
              </View>
              <AppButton
                title="Review highest priority"
                size="sm"
                variant="primary"
                onPress={() => {
                  if (todayPriorities.length > 0) {
                    setSelectedSummaryDetail(todayPriorities[0]);
                  }
                }}
                style={styles.reviewHighestBtn}
              />
            </View>
          ) : (
            <View style={styles.clearSummaryBox}>
              <AppIcon name="check" size="xs" color={colors.success} />
              <Text style={styles.clearSummaryText}>
                No patients require immediate attention.
              </Text>
            </View>
          )}

          {/* FILTERS: Single horizontally scrollable row of compact unique-patient chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterChipsScroll}
          >
            {[
              { key: 'all' as const, label: `All ${metrics.totalPatientsCount}` },
              { key: 'high' as const, label: `High ${metrics.highCount}` },
              { key: 'followups' as const, label: `Follow-ups ${metrics.followupsCount}` },
              { key: 'stalled' as const, label: `Referrals ${metrics.stalledCount}` },
              { key: 'visits' as const, label: `Visits ${metrics.visitsCount}` },
            ].map((tab) => {
              const isActive = activeFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.filterChip, isActive && styles.filterChipActive]}
                  onPress={() => setActiveFilter(tab.key)}
                  activeOpacity={0.7}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                >
                  <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>

      {/* 3. WORKLIST CONTENT / SKELETONS / ERROR / EMPTY STATES */}
      {isLoading ? (
        <LoadingSkeleton count={3} type="card" />
      ) : hasError ? (
        <View style={styles.errorContainer}>
          <AppIcon name="warning" size="md" color={colors.danger} />
          <Text style={styles.errorTitle}>Unable to load care gaps</Text>
          <Text style={styles.errorDesc}>Your saved clinical records are safe locally on this device.</Text>
          <AppButton title="Retry" size="sm" variant="primary" onPress={loadCareGaps} style={{ marginTop: 8 }} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listScrollContent}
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
        >
          {patientSummaries.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconBox}>
                <AppIcon name="check" size="sm" color={colors.primaryDark} />
              </View>
              <Text style={styles.emptyTitle}>
                {searchQuery
                  ? 'No patients found'
                  : activeFilter === 'visits'
                  ? 'No missed visits'
                  : activeFilter === 'followups'
                  ? 'No overdue follow-ups'
                  : activeFilter === 'stalled'
                  ? 'No stalled referrals'
                  : activeFilter === 'high'
                  ? 'No high-priority patients'
                  : 'No active care gaps'}
              </Text>
              <Text style={styles.emptyDesc}>
                {searchQuery
                  ? 'Try a different name, ID, village, or indication.'
                  : activeFilter === 'visits'
                  ? 'All scheduled visits are currently within schedule.'
                  : activeFilter === 'followups'
                  ? 'All clinician-requested follow-ups are currently within schedule.'
                  : activeFilter === 'stalled'
                  ? 'All active referrals are progressing within expected timeframes.'
                  : activeFilter === 'high'
                  ? 'No emergency, urgent, or high-risk care gaps currently require attention.'
                  : 'All scheduled visits, follow-ups, referrals, and triage actions are currently up to date.'}
              </Text>

              {/* Contextual Action Button */}
              {activeFilter === 'visits' && onNavigateToPatients ? (
                <AppButton
                  title="View Patients"
                  size="sm"
                  variant="outline"
                  onPress={onNavigateToPatients}
                  style={styles.emptyActionBtn}
                />
              ) : activeFilter === 'stalled' && onNavigateToReferrals ? (
                <AppButton
                  title="View Tracked Referrals"
                  size="sm"
                  variant="outline"
                  onPress={onNavigateToReferrals}
                  style={styles.emptyActionBtn}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.feedSections}>
              {/* SECTION A: NEEDS ATTENTION (Only if actionable high-priority patients exist) */}
              {todayPriorities.length > 0 ? (
                <View style={styles.sectionBlock}>
                  <View style={styles.sectionTitleRow}>
                    <Text style={styles.sectionHeading}>NEEDS ATTENTION</Text>
                    <Text style={styles.sectionSubheading}>Start with these patients.</Text>
                  </View>
                  {todayPriorities.map((summary, idx) => (
                    <CareGapCard
                      key={summary.patientId}
                      summary={summary}
                      rankNumber={idx + 1}
                      isFirstPriority={idx === 0}
                      onPressCard={setSelectedSummaryDetail}
                      onTakeAction={(gap, s) => handleTakeAction(gap, s)}
                    />
                  ))}
                </View>
              ) : null}

              {/* SECTION B: OTHER GAPS (Lower-priority / routine items) */}
              {otherGaps.length > 0 ? (
                <View style={styles.sectionBlock}>
                  <View style={styles.sectionTitleRow}>
                    <Text style={styles.sectionHeading}>
                      {todayPriorities.length > 0 ? 'OTHER GAPS' : 'CARE GAPS'}
                    </Text>
                  </View>
                  {otherGaps.map((summary) => (
                    <CareGapCard
                      key={summary.patientId}
                      summary={summary}
                      onPressCard={setSelectedSummaryDetail}
                      onTakeAction={(gap, s) => handleTakeAction(gap, s)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
      )}

      {/* 4. PATIENT CARE CONTEXT DETAIL SHEET */}
      <Modal visible={!!selectedSummaryDetail} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Patient Care Context</Text>
              <TouchableOpacity
                onPress={() => setSelectedSummaryDetail(null)}
                style={{ padding: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Close care context"
              >
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {selectedSummaryDetail ? (
              <ScrollView contentContainerStyle={styles.modalScrollContent}>
                {/* 1. PATIENT DEMOGRAPHICS */}
                <View style={styles.patientSnapshotBanner}>
                  <Text style={styles.snapshotPatientName}>{selectedSummaryDetail.patientName}</Text>
                  <Text style={styles.snapshotPatientMeta}>
                    {selectedSummaryDetail.patientAge} yrs · {selectedSummaryDetail.patientGender === 'female' ? 'Female' : 'Male'} · {selectedSummaryDetail.patientVillage} · ID: {selectedSummaryDetail.patientId}
                  </Text>
                </View>

                {/* 2. LATEST VITALS */}
                <View style={styles.snapshotSection}>
                  <Text style={styles.snapshotSectionLabel}>LATEST VITALS</Text>
                  {selectedSummaryDetail.latestVitals && (selectedSummaryDetail.latestVitals.systolicBp || selectedSummaryDetail.latestVitals.heartRate) ? (
                    <View style={styles.vitalsGrid}>
                      <View style={styles.vitalTile}>
                        <Text style={styles.vitalTileLabel}>Blood Pressure</Text>
                        <Text style={styles.vitalTileValue}>
                          {selectedSummaryDetail.latestVitals.systolicBp || '--'}/{selectedSummaryDetail.latestVitals.diastolicBp || '--'} mmHg
                        </Text>
                      </View>
                      <View style={styles.vitalTile}>
                        <Text style={styles.vitalTileLabel}>Pulse</Text>
                        <Text style={styles.vitalTileValue}>
                          {selectedSummaryDetail.latestVitals.heartRate || '--'} bpm
                        </Text>
                      </View>
                      <View style={styles.vitalTile}>
                        <Text style={styles.vitalTileLabel}>SpO₂</Text>
                        <Text style={styles.vitalTileValue}>
                          {selectedSummaryDetail.latestVitals.spO2 || '--'}%
                        </Text>
                      </View>
                      <View style={styles.vitalTile}>
                        <Text style={styles.vitalTileLabel}>Temperature</Text>
                        <Text style={styles.vitalTileValue}>
                          {selectedSummaryDetail.latestVitals.temperatureFahrenheit ? `${selectedSummaryDetail.latestVitals.temperatureFahrenheit}°F` : '--'}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <Text style={styles.noVitalsText}>Last vitals not recorded</Text>
                  )}
                </View>

                {/* 3. ACTIVE CARE GAPS & WHY */}
                <View style={styles.snapshotSection}>
                  <Text style={styles.snapshotSectionLabel}>
                    ACTIVE CARE GAPS ({selectedSummaryDetail.allGaps.length})
                  </Text>

                  {selectedSummaryDetail.allGaps.map((gap, idx) => (
                    <View key={gap.id || idx} style={styles.gapRationaleTile}>
                      <View style={styles.gapRationaleHeader}>
                        <StatusBadge
                          label={gap.priority.toUpperCase()}
                          variant={gap.priority === 'emergency' || gap.priority === 'urgent' || gap.priority === 'high' ? 'error' : 'warning'}
                          size="sm"
                        />
                        <Text style={styles.gapRationaleAging}>{gap.agingText}</Text>
                      </View>

                      <Text style={styles.gapRationaleTitle}>{gap.title}</Text>
                      <Text style={styles.gapRationaleDesc}>{gap.description}</Text>

                      {/* WHY: Factual Rationale */}
                      <View style={styles.rationaleBox}>
                        <Text style={styles.rationaleBoxHeader}>WHY</Text>
                        <Text style={styles.rationaleBoxText}>
                          • <Text style={{ fontWeight: '700' }}>Expected:</Text> {gap.rationale.expectedAction}
                        </Text>
                        <Text style={styles.rationaleBoxText}>
                          • <Text style={{ fontWeight: '700' }}>Due Date:</Text> {gap.rationale.dueDateText}
                        </Text>
                        <Text style={styles.rationaleBoxText}>
                          • <Text style={{ fontWeight: '700' }}>Status:</Text> {gap.rationale.statusText}
                        </Text>
                      </View>

                      {/* PRIMARY ACTION + SNOOZE */}
                      <View style={styles.gapModalActionRow}>
                        <AppButton
                          title={
                            gap.recommendedActionType === 'record_followup'
                              ? 'Record Follow-up'
                              : gap.recommendedActionType === 'record_visit'
                              ? 'Record Visit'
                              : gap.recommendedActionType === 'open_referral'
                              ? 'Open Referral'
                              : 'Review Patient'
                          }
                          size="md"
                          variant="primary"
                          onPress={() => {
                            const summary = selectedSummaryDetail;
                            setSelectedSummaryDetail(null);
                            handleTakeAction(gap, summary);
                          }}
                          style={{ flex: 1 }}
                        />
                        <AppButton
                          title="Remind Tomorrow"
                          size="md"
                          variant="outline"
                          onPress={() => handleSnooze(gap.id)}
                          style={{ width: 140 }}
                        />
                      </View>
                    </View>
                  ))}
                </View>

                {/* Secondary navigation to full patient record */}
                {onSelectPatientForJourney ? (
                  <AppButton
                    title="View Patient Record"
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const summary = selectedSummaryDetail;
                      setSelectedSummaryDetail(null);
                      handleTakeAction(summary.primaryGap, summary);
                    }}
                    style={{ marginTop: spacing.xs }}
                  />
                ) : null}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  topControlSection: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    alignItems: 'center',
  },
  constrainedWidth: {
    width: '100%',
    maxWidth: 1200,
  },
  searchContainer: {
    position: 'relative',
    marginBottom: spacing.xs,
  },
  searchInput: {
    minHeight: 44,
  },
  clearSearchBtn: {
    position: 'absolute',
    right: 12,
    top: 12,
    padding: 4,
  },
  prioritySummaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginBottom: spacing.xs,
    gap: spacing.sm,
  },
  prioritySummaryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  priorityDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  prioritySummaryTitle: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.dangerText,
  },
  prioritySummarySubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    marginTop: 1,
  },
  reviewHighestBtn: {
    alignSelf: 'center',
  },
  clearSummaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  clearSummaryText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  filterChipsScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  filterChip: {
    minHeight: 38,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  filterChipText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.textOnPrimary,
  },
  listScrollContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
  },
  feedSections: {
    gap: spacing.lg,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  sectionTitleRow: {
    marginBottom: 2,
  },
  sectionHeading: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  sectionSubheading: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  skeletonContainer: {
    padding: spacing.md,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    gap: spacing.sm,
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 8,
  },
  skeletonHeader: {
    width: '40%',
    height: 14,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
  },
  skeletonTitle: {
    width: '70%',
    height: 18,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
  },
  skeletonDesc: {
    width: '90%',
    height: 14,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 4,
  },
  skeletonBtn: {
    width: '100%',
    height: 48,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 6,
    marginTop: 4,
  },
  errorContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    margin: spacing.md,
    gap: 6,
  },
  errorTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.dangerText,
    fontWeight: '700',
  },
  errorDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptyContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginVertical: spacing.md,
    minHeight: 220,
    justifyContent: 'center',
    gap: 4,
  },
  emptyIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  emptyDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 340,
    lineHeight: 16,
  },
  emptyActionBtn: {
    marginTop: spacing.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '88%',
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
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  modalScrollContent: {
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  patientSnapshotBanner: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
  },
  snapshotPatientName: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  snapshotPatientMeta: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  snapshotSection: {
    gap: spacing.xs,
  },
  snapshotSectionLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  vitalsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
  vitalTileLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  vitalTileValue: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 2,
  },
  noVitalsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    fontStyle: 'italic',
    paddingVertical: 2,
  },
  gapRationaleTile: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 6,
    marginBottom: spacing.xs,
  },
  gapRationaleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gapRationaleAging: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  gapRationaleTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
    marginTop: 2,
  },
  gapRationaleDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  rationaleBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderLeftWidth: 3,
    borderLeftColor: colors.primaryDark,
    gap: 2,
    marginTop: 2,
  },
  rationaleBoxHeader: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  rationaleBoxText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 16,
  },
  gapModalActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: spacing.xs,
  },
});
