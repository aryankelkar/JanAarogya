/**
 * Actionable Clinical Decision-Support Care Gap Card — FINAL Version.
 *
 * Visual & Clinical Hierarchy:
 *   - Compact card answering WHO, WHY, HOW LONG, WHAT WAS EXPECTED, and WHAT DO I DO in 5 seconds.
 *   - Clear distinction between Clinical Urgency (EMERGENCY / URGENT / HIGH / ROUTINE) vs Operational Aging.
 *   - Strongest text: Patient Name (18-20px bold).
 *   - Displays factual "Expected:" and "Last recorded:" clinical context.
 *   - Exactly ONE dominant primary contextual action button (48px height).
 *   - Flat, calm Level 3 rows without nested rounded box clutter.
 *
 * Aligned with Architecture.md §11, PRD.md §12, and FINAL Care Gaps Specs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import {
  DetectedCareGap,
  PatientCareGapsSummary,
} from '../features/careGaps/services/careGapEngine';
import { StatusBadge } from './StatusBadge';
import { AppButton } from './AppButton';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

interface CareGapCardProps {
  summary: PatientCareGapsSummary;
  rankNumber?: number;
  isFirstPriority?: boolean;
  onPressCard?: (summary: PatientCareGapsSummary) => void;
  onTakeAction?: (gap: DetectedCareGap, summary: PatientCareGapsSummary) => void;
  isActionLoading?: boolean;
}

export const CareGapCard: React.FC<CareGapCardProps> = ({
  summary,
  rankNumber,
  isFirstPriority = false,
  onPressCard,
  onTakeAction,
  isActionLoading = false,
}) => {
  const primaryGap = summary.primaryGap;

  const getPriorityConfig = () => {
    switch (summary.highestPriority) {
      case 'emergency':
        return {
          label: 'Emergency',
          variant: 'error' as const,
          bgStyle: styles.cardEmergency,
        };
      case 'urgent':
        return {
          label: 'Urgent',
          variant: 'error' as const,
          bgStyle: styles.cardUrgent,
        };
      case 'high':
        return {
          label: 'High priority',
          variant: 'error' as const,
          bgStyle: styles.cardHigh,
        };
      case 'medium':
      case 'routine':
      default:
        return {
          label: 'Routine',
          variant: 'info' as const,
          bgStyle: null,
        };
    }
  };

  const config = getPriorityConfig();
  const pName = summary.patientName;
  const pMeta = `${summary.patientAge} yrs · ${summary.patientGender === 'female' ? 'Female' : 'Male'} · ${summary.patientVillage}`;

  const getActionTitle = () => {
    switch (primaryGap.recommendedActionType) {
      case 'record_followup':
        return 'Record Follow-up';
      case 'record_visit':
        return 'Record Visit';
      case 'open_referral':
        return 'Open Referral';
      case 'contact_patient':
        return 'Contact Patient';
      case 'review_patient':
      default:
        return 'Review Patient';
    }
  };

  return (
    <View style={[styles.card, config.bgStyle, isFirstPriority && styles.firstPriorityCard]}>
      {/* 1. Top Header: Patient Name + Priority Badge */}
      <View style={styles.topHeaderRow}>
        <TouchableOpacity
          onPress={() => onPressCard && onPressCard(summary)}
          activeOpacity={0.7}
          style={{ flex: 1 }}
          accessibilityRole="button"
          accessibilityLabel={`View clinical summary for ${pName}`}
        >
          <View style={styles.nameRow}>
            {typeof rankNumber === 'number' ? (
              <Text style={styles.rankPrefix}>{rankNumber}. </Text>
            ) : null}
            <Text style={styles.patientNameText} numberOfLines={1}>
              {pName}
            </Text>
          </View>
          <Text style={styles.patientMetaText}>{pMeta}</Text>
        </TouchableOpacity>

        <StatusBadge label={config.label} variant={config.variant} size="sm" />
      </View>

      {/* 2. Gap Indication & Operational Aging */}
      <View style={styles.gapIndicationRow}>
        <Text style={styles.gapTitleText}>
          {primaryGap.title} <Text style={styles.gapAgingText}>· {primaryGap.agingText}</Text>
        </Text>
      </View>

      {/* 3. Factual Clinical Context (Plain Rows) */}
      <View style={styles.factualContextSection}>
        {primaryGap.rationale.expectedAction ? (
          <View style={styles.factualRow}>
            <Text style={styles.factualLabel}>Expected:</Text>
            <Text style={styles.factualValue}>{primaryGap.rationale.expectedAction}</Text>
          </View>
        ) : null}

        <View style={styles.factualRow}>
          <Text style={styles.factualLabel}>Last recorded:</Text>
          <Text style={styles.factualValue}>{primaryGap.rationale.lastRecordedContext}</Text>
        </View>
      </View>

      {/* 4. Multi-gap trigger if patient has secondary gaps */}
      {summary.totalGapsCount > 1 ? (
        <TouchableOpacity
          onPress={() => onPressCard && onPressCard(summary)}
          style={styles.additionalGapsRow}
          activeOpacity={0.7}
        >
          <Text style={styles.additionalGapsText}>
            +{summary.totalGapsCount - 1} other care gap{summary.totalGapsCount - 1 > 1 ? 's' : ''}
          </Text>
          <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
        </TouchableOpacity>
      ) : null}

      {/* 5. Primary Action Button: Exactly ONE CTA (48px touch height) */}
      <View style={styles.actionRow}>
        <AppButton
          title={getActionTitle()}
          size="md"
          variant="primary"
          onPress={() => onTakeAction && onTakeAction(primaryGap, summary)}
          isLoading={isActionLoading}
          style={styles.actionBtn}
        />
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
    gap: 8,
  },
  cardEmergency: {
    borderColor: colors.danger,
    borderWidth: 1.5,
  },
  cardUrgent: {
    borderColor: colors.dangerBorder,
    borderWidth: 1.5,
  },
  cardHigh: {
    borderColor: colors.warningBorder,
    borderWidth: 1.5,
  },
  firstPriorityCard: {
    borderLeftWidth: 4,
    borderLeftColor: colors.danger,
  },
  topHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankPrefix: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  patientNameText: {
    ...typography.cardHeading,
    fontSize: 19,
    color: colors.textPrimary,
    fontWeight: '700',
    flexShrink: 1,
  },
  patientMetaText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 1,
  },
  gapIndicationRow: {
    marginTop: 2,
  },
  gapTitleText: {
    ...typography.captionBold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  gapAgingText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '400',
  },
  factualContextSection: {
    gap: 4,
    marginTop: 2,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
  },
  factualRow: {
    gap: 1,
  },
  factualLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  factualValue: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 17,
  },
  additionalGapsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    marginTop: 2,
  },
  additionalGapsText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  actionRow: {
    marginTop: 4,
    paddingTop: 6,
  },
  actionBtn: {
    minHeight: 48,
    width: '100%',
  },
});
