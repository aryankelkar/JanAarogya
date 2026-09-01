/**
 * Compact Progressive Referral Lifecycle Tracker.
 * Follows the progressive disclosure rule:
 *   - Current state = prominent (highlighted card with timestamp)
 *   - Completed states = compact (green checkmark pills)
 *   - Future states = muted (subtle dots/text)
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Workflow Standards.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ReferralStatus, ReferralStatusEntry } from '../types/domain';
import { referralStateMachine } from '../features/referral/services/referralStateMachine';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

interface ReferralStatusStepperProps {
  currentStatus: ReferralStatus;
  statusHistory?: ReferralStatusEntry[];
}

interface StageItem {
  key: ReferralStatus;
  labelKey: string;
  descKey: string;
  defaultLabel: string;
  defaultDesc: string;
}

const STAGES: StageItem[] = [
  { key: 'Created', labelKey: 'referrals.stateCreated', descKey: 'referrals.stateCreatedDesc', defaultLabel: 'Created', defaultDesc: 'ASHA recorded initial referral' },
  { key: 'Routed', labelKey: 'referrals.stateRouted', descKey: 'referrals.stateRoutedDesc', defaultLabel: 'Routed', defaultDesc: 'Routed to destination facility' },
  { key: 'Accepted', labelKey: 'referrals.stateAccepted', descKey: 'referrals.stateAcceptedDesc', defaultLabel: 'Accepted', defaultDesc: 'Facility accepted case' },
  { key: 'Patient Reached', labelKey: 'referrals.stateArrived', descKey: 'referrals.stateArrivedDesc', defaultLabel: 'Arrived', defaultDesc: 'Patient arrived at facility' },
  { key: 'In Consultation', labelKey: 'referrals.stateInConsultation', descKey: 'referrals.stateInConsultationDesc', defaultLabel: 'In Consultation', defaultDesc: 'Physician evaluating patient' },
  { key: 'Treatment', labelKey: 'referrals.stateTreatment', descKey: 'referrals.stateTreatmentDesc', defaultLabel: 'Treatment', defaultDesc: 'Prescription & treatment recorded' },
  { key: 'Follow-up', labelKey: 'referrals.stateFollowup', descKey: 'referrals.stateFollowupDesc', defaultLabel: 'Follow-up', defaultDesc: 'Follow-up scheduled with village ASHA' },
  { key: 'Completed', labelKey: 'referrals.stateCompleted', descKey: 'referrals.stateCompletedDesc', defaultLabel: 'Completed', defaultDesc: 'Care loop closed and completed' },
];

export const ReferralStatusStepper: React.FC<ReferralStatusStepperProps> = ({
  currentStatus,
  statusHistory = [],
}) => {
  const { t } = useTranslation();
  const currentIdx = referralStateMachine.getStepIndex(currentStatus);

  const getEntryForStage = (stageKey: ReferralStatus) => {
    return statusHistory.find((entry) => entry.status === stageKey);
  };

  const currentStage = STAGES[currentIdx] || STAGES[0];
  const currentHistoryEntry = getEntryForStage(currentStage.key);

  const formattedTime = currentHistoryEntry?.timestamp
    ? new Date(currentHistoryEntry.timestamp).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : undefined;

  return (
    <View style={styles.container}>
      {/* 1. Compact Completed Stages Row */}
      {currentIdx > 0 && (
        <View style={styles.completedStagesRow}>
          {STAGES.slice(0, currentIdx).map((stg) => {
            const entry = getEntryForStage(stg.key);
            const timeStr = entry?.timestamp
              ? new Date(entry.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
              : '';
            const localizedLabel = t(stg.labelKey as any, { defaultValue: stg.defaultLabel });

            return (
              <View key={stg.key} style={styles.completedChip}>
                <AppIcon name="check" size="xs" color={colors.success} />
                <Text style={styles.completedChipText}>{localizedLabel}</Text>
                {timeStr ? <Text style={styles.completedTimeText}>{timeStr}</Text> : null}
              </View>
            );
          })}
        </View>
      )}

      {/* 2. Prominent Current State Box */}
      <View style={styles.currentStageCard}>
        <View style={styles.currentStageHeader}>
          <View style={styles.activeDotPulse}>
            <View style={styles.activeDotInner} />
          </View>
          <Text style={styles.currentStageTitle}>
            {t(currentStage.labelKey as any, { defaultValue: currentStage.defaultLabel })}
          </Text>
          <View style={styles.currentBadge}>
            <Text style={styles.currentBadgeText}>
              {t('referrals.currentStep', { defaultValue: 'CURRENT STEP' })}
            </Text>
          </View>
        </View>

        <Text style={styles.currentStageDesc}>
          {t(currentStage.descKey as any, { defaultValue: currentStage.defaultDesc })}
        </Text>

        {formattedTime ? (
          <View style={styles.timestampRow}>
            <AppIcon name="time" size="xs" color={colors.textMuted} />
            <Text style={styles.timestampText}>
              {t('referrals.updated', { defaultValue: 'Updated' })}: {formattedTime}
            </Text>
          </View>
        ) : null}
      </View>

      {/* 3. Muted Future Stages Indicator */}
      {currentIdx < STAGES.length - 1 && (
        <View style={styles.futureStagesRow}>
          <Text style={styles.futureLabel}>
            {t('referrals.tabFollowup', { defaultValue: 'Upcoming' })}:
          </Text>
          {STAGES.slice(currentIdx + 1).map((stg, i) => (
            <Text key={stg.key} style={styles.futureStageText}>
              {t(stg.labelKey as any, { defaultValue: stg.defaultLabel })}
              {i < STAGES.length - currentIdx - 2 ? ' → ' : ''}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs + 2,
    marginVertical: spacing.xs,
  },
  completedStagesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  completedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  completedChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.successText,
  },
  completedTimeText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  currentStageCard: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    gap: 4,
  },
  currentStageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  activeDotPulse: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  activeDotInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primaryDark,
  },
  currentStageTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.primaryDark,
    flex: 1,
  },
  currentBadge: {
    backgroundColor: colors.primaryDark,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
  },
  currentBadgeText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.textOnPrimary,
    letterSpacing: 0.5,
  },
  currentStageDesc: {
    ...typography.body,
    fontSize: 12,
    color: colors.textSecondary,
    marginLeft: 22,
  },
  timestampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 22,
    marginTop: 2,
  },
  timestampText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  futureStagesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  futureLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  futureStageText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
});
