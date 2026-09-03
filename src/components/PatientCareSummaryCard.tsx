/**
 * Patient Care Summary Card Component ("My Health").
 *
 * Implements Phase 26 from Jan-Aarogya 10.0:
 * Provides a clean, human-readable health summary for the patient:
 *   - Recent Vitals (BP, Glucose, SpO2)
 *   - Active Care Pathways (e.g. Hypertension Management)
 *   - Active Prescriptions Count
 *   - Active Referrals
 *   - Next Step Timeline
 *
 * Aligned with UI/UX 5.0, high-contrast outdoor readability, and accessibility standards.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Vitals, Prescription, Referral } from '../types/domain';
import { AppIcon } from './icons/AppIcon';
import { formatPatientDate } from '../core/dateFormatter';
import { colors, spacing, typography, layout } from '../core/theme';

interface PatientCareSummaryCardProps {
  latestVitals?: Vitals | null;
  activePrescriptions?: Prescription[];
  activeReferrals?: Referral[];
  onViewVitalsPress?: () => void;
  onViewPrescriptionsPress?: () => void;
  onViewReferralsPress?: () => void;
}

export const PatientCareSummaryCard: React.FC<PatientCareSummaryCardProps> = ({
  latestVitals,
  activePrescriptions = [],
  activeReferrals = [],
  onViewVitalsPress,
  onViewPrescriptionsPress,
  onViewReferralsPress,
}) => {
  const { t } = useTranslation();

  const rxCount = activePrescriptions.reduce((acc, rx) => acc + (rx.items?.length || 0), 0);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerTitleGroup}>
          <AppIcon name="medical" size="sm" color={colors.primaryDark} />
          <Text style={styles.headerTitleText}>
            {t('careSummary.myHealth', { defaultValue: 'My Health Overview' })}
          </Text>
        </View>
      </View>

      {/* Grid of 3 Clinical Metrics */}
      <View style={styles.metricsGrid}>
        {/* 1. Latest Vitals */}
        <TouchableOpacity
          style={styles.metricCard}
          onPress={onViewVitalsPress}
          activeOpacity={0.7}
        >
          <View style={styles.metricHeader}>
            <AppIcon name="blood-pressure" size="xs" color={colors.primaryDark} />
            <Text style={styles.metricLabel}>{t('careSummary.latestBp', { defaultValue: 'Blood Pressure' })}</Text>
          </View>
          <Text style={styles.metricValue}>
            {latestVitals?.systolicBp && latestVitals?.diastolicBp
              ? `${latestVitals.systolicBp}/${latestVitals.diastolicBp}`
              : '— / —'}
          </Text>
          <Text style={styles.metricSub}>
            {latestVitals?.recordedAt
              ? formatPatientDate(latestVitals.recordedAt, { contextual: true })
              : t('careSummary.noRecentReading', { defaultValue: 'No recent reading' })}
          </Text>
        </TouchableOpacity>

        {/* 2. Active Prescriptions */}
        <TouchableOpacity
          style={styles.metricCard}
          onPress={onViewPrescriptionsPress}
          activeOpacity={0.7}
        >
          <View style={styles.metricHeader}>
            <AppIcon name="prescription" size="xs" color={colors.primaryDark} />
            <Text style={styles.metricLabel}>{t('careSummary.medicines', { defaultValue: 'Medicines' })}</Text>
          </View>
          <Text style={styles.metricValue}>{rxCount}</Text>
          <Text style={styles.metricSub}>
            {rxCount === 1
              ? t('careSummary.singleActiveItem', { defaultValue: '1 active item' })
              : t('careSummary.activeItems', { count: rxCount, defaultValue: `${rxCount} active items` })}
          </Text>
        </TouchableOpacity>

        {/* 3. Active Referrals */}
        <TouchableOpacity
          style={styles.metricCard}
          onPress={onViewReferralsPress}
          activeOpacity={0.7}
        >
          <View style={styles.metricHeader}>
            <AppIcon name="referral" size="xs" color={colors.primaryDark} />
            <Text style={styles.metricLabel}>{t('careSummary.referrals', { defaultValue: 'Referrals' })}</Text>
          </View>
          <Text style={styles.metricValue}>{activeReferrals.length}</Text>
          <Text style={styles.metricSub}>
            {activeReferrals.length > 0
              ? t(`referrals.state${activeReferrals[0].status.replace(/[\s-]+/g, '')}`, { defaultValue: activeReferrals[0].status })
              : t('careSummary.noneActive', { defaultValue: 'None active' })}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    ...layout.shadowSm,
    marginVertical: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerTitleText: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 16,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  metricLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 11,
  },
  metricValue: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    fontSize: 18,
    marginVertical: 2,
  },
  metricSub: {
    ...typography.captionMedium,
    color: colors.textMuted,
    fontSize: 10,
  },
});
