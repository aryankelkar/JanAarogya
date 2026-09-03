/**
 * Interactive Workload Snapshot Component — Version 3.1.
 *
 * Provides a 1-tap actionable operational summary for Doctors and ASHA workers,
 * enclosed in a standardized card container with consistent spacing and contrast.
 *
 * Aligned with Design.md §4, PRD.md §13, and Profile 3.0 Specs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { AppIcon, AppIconName } from '../../../components/icons/AppIcon';
import { UserRole } from '../../../types/domain';
import { DoctorWorkloadMetrics, AshaWorkloadMetrics } from '../hooks/useProfileData';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface WorkloadSnapshotProps {
  role: UserRole;
  doctorMetrics?: DoctorWorkloadMetrics;
  ashaMetrics?: AshaWorkloadMetrics;
  onNavigateToQueue?: () => void;
  onNavigateToCareGaps?: () => void;
  onNavigateToReferrals?: (tab?: 'active' | 'follow_up' | 'completed' | 'all') => void;
  onNavigateToPatients?: () => void;
}

export const WorkloadSnapshot: React.FC<WorkloadSnapshotProps> = ({
  role,
  doctorMetrics,
  ashaMetrics,
  onNavigateToQueue,
  onNavigateToCareGaps,
  onNavigateToReferrals,
  onNavigateToPatients,
}) => {
  if (role === 'patient') return null;

  const renderMetricTile = (
    label: string,
    count: number,
    icon: AppIconName,
    highlight: boolean,
    onPress?: () => void
  ) => (
    <TouchableOpacity
      style={[styles.tile, highlight && styles.tileHighlight]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${count}`}
    >
      <View style={styles.tileHeader}>
        <AppIcon
          name={icon}
          size="xs"
          color={highlight ? colors.danger : colors.primaryDark}
        />
        <Text style={[styles.tileCount, highlight && styles.tileCountHighlight]}>
          {count}
        </Text>
      </View>
      <Text style={styles.tileLabel} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <Text style={styles.sectionHeader}>
        {role === 'doctor' ? 'TODAY\'S OPERATIONAL WORKLOAD' : 'TODAY\'S FIELD WORK'}
      </Text>

      {role === 'doctor' && doctorMetrics ? (
        <View style={styles.grid}>
          {renderMetricTile(
            'Needs Attention',
            doctorMetrics.needsAttentionCount,
            'warning',
            doctorMetrics.needsAttentionCount > 0,
            onNavigateToQueue
          )}
          {renderMetricTile(
            'In Consultation',
            doctorMetrics.inConsultationCount,
            'pulse',
            false,
            onNavigateToQueue
          )}
          {renderMetricTile(
            'Follow-ups',
            doctorMetrics.followUpsDueCount,
            'calendar',
            false,
            () => onNavigateToReferrals?.('follow_up')
          )}
          {renderMetricTile(
            'Completed',
            doctorMetrics.completedTodayCount,
            'check',
            false,
            () => onNavigateToReferrals?.('completed')
          )}
        </View>
      ) : role === 'asha' && ashaMetrics ? (
        <View style={styles.grid}>
          {renderMetricTile(
            'Visits Due',
            ashaMetrics.visitsDueCount,
            'nav-patients',
            false,
            onNavigateToPatients
          )}
          {renderMetricTile(
            'Follow-ups Due',
            ashaMetrics.followupsDueCount,
            'calendar',
            false,
            onNavigateToPatients
          )}
          {renderMetricTile(
            'Care Gaps',
            ashaMetrics.careGapsCount,
            'warning',
            ashaMetrics.careGapsCount > 0,
            onNavigateToCareGaps
          )}
          {renderMetricTile(
            'Active Referrals',
            ashaMetrics.pendingReferralsCount,
            'referral',
            false,
            onNavigateToReferrals
          )}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs + 2,
  },
  sectionHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  tileHighlight: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  tileHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tileCount: {
    ...typography.cardHeading,
    fontSize: 20,
    color: colors.textPrimary,
    fontWeight: '800',
  },
  tileCountHighlight: {
    color: colors.dangerText,
  },
  tileLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
});
