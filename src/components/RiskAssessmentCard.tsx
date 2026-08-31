/**
 * AI-Assisted Clinical Decision Support Card.
 * Transparent, explainable triage visualization with structured rule reasons and clear actions using vector icons.
 * Complies strictly with Rules.md §AI Rules, PRD.md §12, and App Layout & Icon System Specs.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { RiskAssessmentResult } from '../features/triage';
import { StatusBadge } from './StatusBadge';
import { AppIcon, AppIconName } from './icons/AppIcon';
import { AudioGuidanceButton } from './AudioGuidanceButton';
import { colors, spacing, typography, layout } from '../core/theme';

interface RiskAssessmentCardProps {
  result: RiskAssessmentResult;
}

export const RiskAssessmentCard: React.FC<RiskAssessmentCardProps> = ({ result }) => {
  const { t, i18n } = useTranslation();
  const { tier, triggeredRules, recommendedAction } = result;

  const currentLang = i18n.language || 'en';
  const languageNote =
    currentLang === 'mr'
      ? 'मराठीत ऑडिओ उपलब्ध'
      : currentLang === 'hi'
      ? 'हिंदी में ऑडियो उपलब्ध'
      : 'Audio available in Marathi, Hindi, & English';

  const getTierConfig = () => {
    switch (tier) {
      case 'emergency':
        return {
          title: t('triage.emergencyTitle', { defaultValue: 'EMERGENCY ESCALATION' }),
          subLabel: 'Immediate referral required',
          variant: 'error' as const,
          icon: 'danger' as AppIconName,
          borderColor: colors.danger,
          bgColor: colors.dangerBg,
          tagColor: colors.danger,
        };
      case 'high':
        return {
          title: t('triage.highTitle', { defaultValue: 'HIGH CLINICAL RISK' }),
          subLabel: 'Doctor consultation needed',
          variant: 'error' as const,
          icon: 'warning' as AppIconName,
          borderColor: colors.dangerBorder,
          bgColor: colors.dangerBg,
          tagColor: colors.dangerText,
        };
      case 'medium':
        return {
          title: t('triage.mediumTitle', { defaultValue: 'MODERATE RISK' }),
          subLabel: 'Follow-up monitoring advised',
          variant: 'warning' as const,
          icon: 'warning' as AppIconName,
          borderColor: colors.warning,
          bgColor: colors.warningBg,
          tagColor: colors.warningText,
        };
      case 'low':
      default:
        return {
          title: t('triage.lowTitle', { defaultValue: 'ROUTINE / LOW RISK' }),
          subLabel: 'Stable parameters',
          variant: 'success' as const,
          icon: 'check' as AppIconName,
          borderColor: colors.success,
          bgColor: colors.successBg,
          tagColor: colors.successText,
        };
    }
  };

  const config = getTierConfig();
  const speechText = `Clinical Decision Support: ${config.title}. Recommended protocol: ${recommendedAction}. Explanation: ${result.explanation}`;

  return (
    <View style={[styles.card, { borderColor: config.borderColor }]}>
      {/* Top Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.badgeContainer}>
          <View style={styles.tagRow}>
            <AppIcon name="triage" size="xs" color={config.tagColor} />
            <Text style={[styles.aiTag, { color: config.tagColor }]}>
              CLINICAL DECISION SUPPORT (ADVISORY)
            </Text>
          </View>
          <Text style={styles.tierTitle}>{config.title}</Text>
          <Text style={styles.tierSub}>{config.subLabel}</Text>
        </View>
        <StatusBadge label={tier.toUpperCase()} variant={config.variant} size="md" />
      </View>

      {/* Triggered Rules "Why?" Section */}
      <View style={styles.rulesSection}>
        <Text style={styles.sectionHeading}>
          {triggeredRules.length > 0
            ? t('triage.reasonsHeading', { defaultValue: 'Why was this flagged?' })
            : t('triage.evaluationSummary', { defaultValue: 'Observation Summary:' })}
        </Text>
        {triggeredRules.length > 0 ? (
          triggeredRules.map((rule, idx) => (
            <View key={idx} style={styles.ruleItem}>
              <AppIcon
                name={tier === 'emergency' || tier === 'high' ? 'danger' : 'warning'}
                size="xs"
                color={config.tagColor}
                style={styles.ruleIcon}
              />
              <Text style={styles.ruleText}>{rule}</Text>
            </View>
          ))
        ) : (
          <View style={styles.normalChecksList}>
            <View style={styles.ruleItem}>
              <AppIcon name="check" size="xs" color={colors.success} style={styles.ruleIcon} />
              <Text style={styles.ruleText}>Blood pressure within normal physiological bounds</Text>
            </View>
            <View style={styles.ruleItem}>
              <AppIcon name="check" size="xs" color={colors.success} style={styles.ruleIcon} />
              <Text style={styles.ruleText}>Oxygen saturation (SpO₂) stable</Text>
            </View>
            <View style={styles.ruleItem}>
              <AppIcon name="check" size="xs" color={colors.success} style={styles.ruleIcon} />
              <Text style={styles.ruleText}>No acute high-risk symptoms reported</Text>
            </View>
          </View>
        )}
      </View>

      {/* Recommended Next Step Box */}
      <View style={[styles.actionBox, { backgroundColor: config.bgColor }]}>
        <View style={styles.actionHeaderRow}>
          <AppIcon name="info" size="xs" color={config.tagColor} />
          <Text style={[styles.actionHeading, { color: config.tagColor }]}>
            {t('triage.actionHeading', { defaultValue: 'RECOMMENDED PROTOCOL' })}
          </Text>
        </View>
        <Text style={styles.actionText}>{recommendedAction}</Text>
      </View>

      {/* Footer Audio Control */}
      <View style={styles.footerRow}>
        <AudioGuidanceButton
          textToSpeak={speechText}
          label="🔊 Hear explanation"
        />
        <Text style={styles.audioLanguageNote}>{languageNote}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 2,
    marginBottom: spacing.md,
    ...layout.cardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  badgeContainer: {
    flex: 1,
    marginRight: spacing.sm,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  aiTag: {
    ...typography.captionBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  tierTitle: {
    ...typography.cardHeading,
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  tierSub: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 1,
  },
  rulesSection: {
    marginVertical: spacing.xs,
    paddingVertical: spacing.xs,
  },
  sectionHeading: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
    marginBottom: spacing.xs,
  },
  normalChecksList: {
    gap: 4,
  },
  ruleItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  ruleIcon: {
    marginRight: 6,
    marginTop: 2,
  },
  ruleText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
  actionBox: {
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm + 2,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  actionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  actionHeading: {
    ...typography.captionBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  actionText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  footerRow: {
    marginTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
    paddingTop: spacing.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  audioLanguageNote: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 11,
    fontStyle: 'italic',
  },
});
