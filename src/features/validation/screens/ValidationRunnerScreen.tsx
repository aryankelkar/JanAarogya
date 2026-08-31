/**
 * In-App Automated Test Console Screen for Phase 7 End-to-End Validation.
 * Accessible under __DEV__ mode for on-device regression validation.
 * Uses semantic AppIcon and AppShell layout.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import {
  runPhase7ValidationSuite,
  Phase7ValidationReport,
} from '../phase7EndToEndValidation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface ValidationRunnerScreenProps {
  onBack?: () => void;
}

export const ValidationRunnerScreen: React.FC<ValidationRunnerScreenProps> = ({
  onBack,
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [report, setReport] = useState<Phase7ValidationReport | null>(null);

  const handleRunSuite = async () => {
    setIsRunning(true);
    try {
      logger.info('ValidationRunnerScreen', 'Starting Phase 7 validation execution...');
      const res = await runPhase7ValidationSuite();
      setReport(res);
    } catch (err) {
      logger.error('ValidationRunnerScreen', 'Error running test suite', { error: String(err) });
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <AppShell>
      <AppHeader
        title="Phase 7 Test Suite"
        subtitle="Automated 25-Point Verification"
        onBack={onBack}
      />

      <View style={styles.topBar}>
        <AppButton
          title={isRunning ? 'Running 25 Test Scenarios...' : 'Run Full Phase 7 Test Suite'}
          onPress={handleRunSuite}
          isLoading={isRunning}
        />
      </View>

      <ScrollView style={styles.resultsScroll} contentContainerStyle={styles.resultsContent}>
        {report && (
          <>
            <View
              style={[
                styles.summaryCard,
                report.failedCount === 0 ? styles.summarySuccess : styles.summaryError,
              ]}
            >
              <View style={styles.summaryTitleRow}>
                <AppIcon
                  name={report.failedCount === 0 ? 'check' : 'danger'}
                  size="sm"
                  color={report.failedCount === 0 ? colors.successText : colors.dangerText}
                  style={styles.summaryIcon}
                />
                <Text style={styles.summaryTitle}>
                  {report.failedCount === 0
                    ? 'ALL 25 TESTS PASSED'
                    : `${report.failedCount} TEST(S) FAILED`}
                </Text>
              </View>
              <Text style={styles.summaryStats}>
                Passed: {report.passedCount} / {report.totalTests} | Failed: {report.failedCount}
              </Text>
            </View>

            <Text style={styles.sectionHeader}>Test Results Breakdown</Text>
            {report.results.map((res) => (
              <View
                key={res.step}
                style={[
                  styles.resultCard,
                  res.passed ? styles.resultCardPass : styles.resultCardFail,
                ]}
              >
                <View style={styles.resultHeaderRow}>
                  <Text style={styles.resultStepText}>#{res.step}</Text>
                  <Text style={styles.resultNameText}>{res.name}</Text>
                  <Text
                    style={[
                      styles.statusBadge,
                      res.passed ? styles.badgePass : styles.badgeFail,
                    ]}
                  >
                    {res.passed ? 'PASS' : 'FAIL'}
                  </Text>
                </View>
                <Text style={styles.resultDetailsText}>{res.details}</Text>
                {Boolean(res.error) && (
                  <Text style={styles.resultErrorText}>Error: {res.error}</Text>
                )}
                <Text style={styles.resultDurationText}>{res.durationMs}ms</Text>
              </View>
            ))}

            <View style={styles.auditCard}>
              <Text style={styles.auditTitle}>Security & Data Integrity Findings</Text>
              {report.securityFindings.map((f, idx) => (
                <View key={`sec-${idx}`} style={styles.bulletRow}>
                  <AppIcon name="check" size="xs" color={colors.primary} style={styles.bulletIcon} />
                  <Text style={styles.bulletItem}>{f}</Text>
                </View>
              ))}
            </View>

            <View style={styles.auditCard}>
              <Text style={styles.auditTitle}>Data Integrity & Offline Resilience</Text>
              {report.dataIntegrityFindings.map((finding, idx) => (
                <View key={`integ-${idx}`} style={styles.bulletRow}>
                  <AppIcon name="time" size="xs" color={colors.textMuted} style={styles.bulletIcon} />
                  <Text style={styles.bulletItem}>{finding}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  topBar: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  resultsScroll: {
    flex: 1,
  },
  resultsContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
  },
  summaryCard: {
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    marginBottom: spacing.md,
    ...layout.cardShadow,
  },
  summarySuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
    borderWidth: 1.5,
  },
  summaryError: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
    borderWidth: 1.5,
  },
  summaryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  summaryIcon: {
    marginRight: spacing.xs,
  },
  summaryTitle: {
    ...typography.sectionTitle,
    fontSize: 16,
    color: colors.textPrimary,
  },
  summaryStats: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
  },
  sectionHeader: {
    ...typography.label,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
  },
  resultCard: {
    backgroundColor: colors.surface,
    padding: spacing.sm + 2,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.xs + 2,
    borderWidth: 1,
  },
  resultCardPass: {
    borderColor: colors.borderSubtle,
  },
  resultCardFail: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  resultHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  resultStepText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    marginRight: spacing.xs,
  },
  resultNameText: {
    ...typography.bodyMedium,
    fontWeight: '600',
    color: colors.textPrimary,
    fontSize: 13,
    flex: 1,
  },
  statusBadge: {
    ...typography.captionBold,
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
  },
  badgePass: {
    backgroundColor: colors.successBg,
    color: colors.successText,
  },
  badgeFail: {
    backgroundColor: colors.danger,
    color: colors.textOnPrimary,
  },
  resultDetailsText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  resultErrorText: {
    ...typography.caption,
    color: colors.dangerText,
    fontWeight: '600',
    fontSize: 11,
    marginTop: 2,
  },
  resultDurationText: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  auditCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  auditTitle: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginVertical: 2,
  },
  bulletIcon: {
    marginRight: 6,
    marginTop: 2,
  },
  bulletItem: {
    ...typography.caption,
    color: colors.textPrimary,
    fontSize: 11,
    flex: 1,
    lineHeight: 16,
  },
});
