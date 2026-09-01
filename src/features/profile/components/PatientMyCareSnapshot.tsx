/**
 * Patient My Care Snapshot Component — Version 3.0.
 *
 * Displays personal healthcare status (upcoming appointments, active referrals, and reminders)
 * with direct 1-tap navigation to patient care screens.
 *
 * Aligned with Design.md §4, PRD.md §13, and Profile 3.0 Specs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { PatientCareMetrics } from '../hooks/useProfileData';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface PatientMyCareSnapshotProps {
  metrics: PatientCareMetrics;
  onNavigateToReminders?: () => void;
  onNavigateToReferrals?: () => void;
  onNavigateToCareJourney?: () => void;
}

export const PatientMyCareSnapshot: React.FC<PatientMyCareSnapshotProps> = ({
  metrics,
  onNavigateToReminders,
  onNavigateToReferrals,
  onNavigateToCareJourney,
}) => {
  const { t } = useTranslation();
  const formattedFollowupDate = metrics.upcomingFollowup
    ? new Date(`${metrics.upcomingFollowup.dueDate}T00:00:00`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })
    : null;

  return (
    <View style={styles.card}>
      <Text style={styles.sectionHeader}>{t('profile.myCare', { defaultValue: 'MY CARE' })}</Text>

      <View style={styles.rowsContainer}>
        {/* 1. Upcoming Follow-up */}
        <TouchableOpacity
          style={styles.row}
          onPress={onNavigateToReminders}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('profile.upcomingFollowup', { defaultValue: 'Upcoming Follow-up' })}
        >
          <View style={styles.rowLeft}>
            <View style={styles.iconCircle}>
              <AppIcon name="calendar" size="xs" color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{t('profile.upcomingFollowup', { defaultValue: 'Upcoming Follow-up' })}</Text>
              <Text style={styles.rowSubtitle} numberOfLines={1}>
                {metrics.upcomingFollowup
                  ? `${metrics.upcomingFollowup.instructions || t('reminders.nextCheckup', { defaultValue: 'Clinical checkup' })} · ${formattedFollowupDate}`
                  : t('profile.noFollowups', { defaultValue: 'No scheduled follow-ups' })}
              </Text>
            </View>
          </View>
          <AppIcon name="chevron-forward" size="xs" color={colors.textSecondary} />
        </TouchableOpacity>

        <View style={styles.divider} />

        {/* 2. Active Referrals */}
        <TouchableOpacity
          style={styles.row}
          onPress={onNavigateToReferrals}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('profile.activeReferrals', { defaultValue: 'Active Referrals' })}
        >
          <View style={styles.rowLeft}>
            <View style={styles.iconCircle}>
              <AppIcon name="referral" size="xs" color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{t('profile.activeReferrals', { defaultValue: 'Active Referrals' })}</Text>
              <Text style={styles.rowSubtitle}>
                {metrics.activeReferralCount > 0
                  ? t('profile.referralsInProgress', { count: metrics.activeReferralCount, defaultValue: `${metrics.activeReferralCount} in progress` })
                  : t('profile.noActiveReferrals', { defaultValue: 'No active referrals' })}
              </Text>
            </View>
          </View>
          <AppIcon name="chevron-forward" size="xs" color={colors.textSecondary} />
        </TouchableOpacity>

        <View style={styles.divider} />

        {/* 3. Care Journey & History */}
        <TouchableOpacity
          style={styles.row}
          onPress={onNavigateToCareJourney}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('profile.careJourneyAndRecords', { defaultValue: 'Care Journey & Records' })}
        >
          <View style={styles.rowLeft}>
            <View style={styles.iconCircle}>
              <AppIcon name="pulse" size="xs" color={colors.primaryDark} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{t('profile.careJourneyAndRecords', { defaultValue: 'Care Journey & Records' })}</Text>
              <Text style={styles.rowSubtitle}>{t('profile.viewVerifiedEncounters', { defaultValue: 'View verified health encounters' })}</Text>
            </View>
          </View>
          <AppIcon name="chevron-forward" size="xs" color={colors.textSecondary} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs,
  },
  sectionHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  rowsContainer: {
    gap: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    minHeight: 48,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  rowSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: colors.surfaceSubtle,
  },
});
