/**
 * Patient Next Step Card Component.
 *
 * Implements Phase 4 from Jan-Aarogya 10.0:
 * Directly answers the patient's primary question: "What do I need to do next?"
 *
 * Displays:
 *   - WHAT: Action title & type
 *   - WHEN: Due date / Relative time ("Due tomorrow", "Due in 3 days", "Due today")
 *   - WHERE: Assigned health facility name (e.g. "PHC Khed")
 *   - WHY: Clinical explanation and context (e.g. "Your last BP: 138/86")
 *   - WHAT TO DO: Single dominant action CTA
 *
 * If up to date:
 *   - Shows reassuring "You're up to date" state with secondary health summary action.
 *
 * Aligned with UI/UX 5.0, sentence case, 44px+ touch targets, and outdoor high-contrast standards.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { NextStep } from '../types/domain';
import { AppIcon } from './icons/AppIcon';
import { AppButton } from './AppButton';
import { AudioGuidanceButton } from './AudioGuidanceButton';
import { colors, spacing, typography, layout } from '../core/theme';

interface PatientNextStepCardProps {
  nextStep: NextStep;
  onActionPress?: (nextStep: NextStep) => void;
  onViewDetailsPress?: () => void;
}

export const PatientNextStepCard: React.FC<PatientNextStepCardProps> = ({
  nextStep,
  onActionPress,
  onViewDetailsPress,
}) => {
  const { t } = useTranslation();

  if (nextStep.isUpToDate) {
    return (
      <View style={[styles.container, styles.upToDateContainer]}>
        <View style={styles.headerRow}>
          <View style={styles.badgeRow}>
            <View style={styles.upToDateIconBox}>
              <AppIcon name="check" size="sm" color={colors.successText} />
            </View>
            <Text style={styles.upToDateBadgeText}>
              {t('nextStep.upToDateBadge', { defaultValue: "You're Up to Date" })}
            </Text>
          </View>
        </View>

        <Text style={styles.upToDateTitle}>
          {t('nextStep.noActionsDue', { defaultValue: 'No Care Actions Currently Due' })}
        </Text>
        <Text style={styles.upToDateDescription}>
          {nextStep.explanation}
        </Text>

        {onViewDetailsPress && (
          <TouchableOpacity
            style={styles.secondaryActionBtn}
            onPress={onViewDetailsPress}
            activeOpacity={0.7}
          >
            <Text style={styles.secondaryActionText}>
              {t('nextStep.viewHealthSummary', { defaultValue: 'View Health Record & Summary ›' })}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const isEmergency = nextStep.clinicalUrgency === 'emergency';
  const isUrgent = nextStep.clinicalUrgency === 'urgent';

  return (
    <View
      style={[
        styles.container,
        isEmergency && styles.emergencyContainer,
        isUrgent && styles.urgentContainer,
      ]}
    >
      {/* Step Header */}
      <View style={styles.headerRow}>
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.stepPill,
              isEmergency && styles.stepPillEmergency,
              isUrgent && styles.stepPillUrgent,
            ]}
          >
            <AppIcon
              name={isEmergency ? 'danger' : isUrgent ? 'warning' : 'calendar'}
              size="xs"
              color={isEmergency ? colors.danger : isUrgent ? colors.warning : colors.primaryDark}
            />
            <Text
              style={[
                styles.stepPillText,
                isEmergency && styles.stepPillTextEmergency,
                isUrgent && styles.stepPillTextUrgent,
              ]}
            >
              {isEmergency
                ? t('nextStep.emergencyAction', { defaultValue: 'EMERGENCY ACTION' })
                : isUrgent
                ? t('nextStep.urgentAction', { defaultValue: 'URGENT ACTION' })
                : t('nextStep.yourNextStep', { defaultValue: 'YOUR NEXT STEP' })}
            </Text>
          </View>
        </View>

        <View style={styles.headerRightActions}>
          {nextStep.overdueText ? (
            <View
              style={[
                styles.timingBadge,
                nextStep.overdueText.includes('overdue') && styles.timingBadgeOverdue,
              ]}
            >
              <Text
                style={[
                  styles.timingText,
                  nextStep.overdueText.includes('overdue') && styles.timingTextOverdue,
                ]}
              >
                {nextStep.overdueText}
              </Text>
            </View>
          ) : null}

          <AudioGuidanceButton
            textToSpeak={`${nextStep.title}. ${nextStep.facilityName ? nextStep.facilityName + '. ' : ''}${nextStep.explanation}`}
            compact
          />
        </View>
      </View>

      {/* Main Title (WHAT) */}
      <Text style={styles.actionTitleText}>{nextStep.title}</Text>

      {/* Clinical Context / Why */}
      <Text style={styles.explanationText}>{nextStep.explanation}</Text>

      {/* Meta Grid (WHERE & WHEN) */}
      <View style={styles.metaBox}>
        {nextStep.facilityName ? (
          <View style={styles.metaRow}>
            <AppIcon name="hospital" size="xs" color={colors.textSecondary} />
            <Text style={styles.metaValueText}>{nextStep.facilityName}</Text>
          </View>
        ) : null}

        {nextStep.dueAt ? (
          <View style={styles.metaRow}>
            <AppIcon name="time" size="xs" color={colors.textSecondary} />
            <Text style={styles.metaValueText}>
              {new Date(nextStep.dueAt).toLocaleDateString([], {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Single Dominant Action CTA */}
      <View style={styles.ctaRow}>
        <AppButton
          title={
            nextStep.actionTitle === 'View Referral Pass'
              ? t('reminders.viewReferralPass', { defaultValue: 'View Referral Pass' })
              : nextStep.actionTitle === 'View Health Record'
              ? t('nextStep.viewHealthSummary', { defaultValue: 'View Health Record' })
              : nextStep.actionTitle || t('common.viewDetails', { defaultValue: 'View Details' })
          }
          variant={isEmergency ? 'danger' : 'primary'}
          size="lg"
          onPress={() => onActionPress && onActionPress(nextStep)}
          style={{ width: '100%' }}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 2,
    borderColor: colors.primaryBorder,
    padding: spacing.md,
    ...layout.shadowSm,
    marginVertical: spacing.sm,
  },
  emergencyContainer: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerBg,
  },
  urgentContainer: {
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBg,
  },
  upToDateContainer: {
    borderColor: colors.successBorder,
    backgroundColor: colors.successBg,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
  },
  stepPillEmergency: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  stepPillUrgent: {
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  stepPillText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  stepPillTextEmergency: {
    color: colors.danger,
  },
  stepPillTextUrgent: {
    color: colors.warning,
  },
  timingBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
  },
  timingBadgeOverdue: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  timingText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 11,
  },
  timingTextOverdue: {
    color: colors.danger,
    fontWeight: '700',
  },
  actionTitleText: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    fontSize: 18,
    marginTop: spacing.xs,
    marginBottom: 4,
  },
  explanationText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: spacing.sm,
  },
  metaBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    marginBottom: spacing.md,
    gap: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaValueText: {
    ...typography.caption,
    color: colors.textPrimary,
    fontWeight: '500',
    fontSize: 12,
  },
  ctaRow: {
    width: '100%',
  },
  upToDateIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upToDateBadgeText: {
    ...typography.captionBold,
    color: colors.successText,
    fontSize: 12,
  },
  upToDateTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 16,
    marginTop: spacing.sm,
    marginBottom: 4,
  },
  upToDateDescription: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  secondaryActionBtn: {
    paddingVertical: spacing.xs,
  },
  secondaryActionText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
  },
});
