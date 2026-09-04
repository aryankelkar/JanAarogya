/**
 * Medication Item Row Component (Level 2 Hierarchy).
 *
 * Displays a clean, scannable medication row with subtle dividers rather than a heavy card.
 * Translates clinical frequency codes (e.g., "1-0-1", "BD") into human-friendly language
 * ("Morning + Night") and shows authoritative dispensing fulfillment.
 *
 * Aligned with Patient UI/UX 2.0 Specs, 48dp touch targets, and sentence case.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PrescriptionItem } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

export interface MedicationItemRowProps {
  item: PrescriptionItem;
  fulfillmentStatus?: 'PENDING' | 'PARTIALLY_DISPENSED' | 'DISPENSED';
  isDispensed?: boolean;
  isPartial?: boolean;
  onPress?: () => void;
  showDivider?: boolean;
}

/**
 * Converts clinical frequency notation into human-readable timing
 */
export function formatMedicineTiming(frequency?: string): string {
  if (!frequency) return 'As directed by doctor';
  const clean = frequency.trim().toLowerCase();

  if (clean === '1-0-1' || clean === '1-0-1-0') return 'Morning + Night';
  if (clean === '1-1-1') return 'Morning + Afternoon + Night';
  if (clean === '1-0-0') return 'Morning';
  if (clean === '0-0-1') return 'Night';
  if (clean === '0-1-0') return 'Afternoon';
  if (clean === '1-1-0') return 'Morning + Afternoon';
  if (clean === '0-1-1') return 'Afternoon + Night';
  if (clean === 'bd' || clean === 'twice daily' || clean === 'twice a day') return 'Morning + Night';
  if (clean === 'tds' || clean === 'tid' || clean === 'thrice daily') return 'Morning + Afternoon + Night';
  if (clean === 'od' || clean === 'once daily' || clean === 'once a day') return 'Morning';
  if (clean === 'hs' || clean === 'bedtime' || clean === 'at bedtime') return 'At bedtime';
  if (clean === 'sos' || clean === 'as needed' || clean === 'prn') return 'When needed';

  return frequency;
}

export const MedicationItemRow: React.FC<MedicationItemRowProps> = ({
  item,
  fulfillmentStatus,
  isDispensed: propIsDispensed,
  isPartial: propIsPartial,
  onPress,
  showDivider = true,
}) => {
  const { t } = useTranslation();

  const isDispensed =
    propIsDispensed ??
    (fulfillmentStatus === 'DISPENSED');
  const isPartial =
    propIsPartial ??
    (fulfillmentStatus === 'PARTIALLY_DISPENSED');

  const timingText = formatMedicineTiming(item.frequency);

  return (
    <View>
      <TouchableOpacity
        style={styles.rowContainer}
        onPress={onPress}
        disabled={!onPress}
        activeOpacity={0.7}
        accessibilityRole={onPress ? 'button' : 'none'}
        accessibilityLabel={`${item.medicineName}, ${item.dosage}, ${timingText}`}
      >
        <View style={styles.iconCircle}>
          <AppIcon name="medication" size="xs" color={colors.primaryDark} />
        </View>

        <View style={styles.infoCol}>
          <View style={styles.topLine}>
            <Text style={styles.medicineName} numberOfLines={1}>
              {item.medicineName}
            </Text>
            {item.dosage ? (
              <Text style={styles.dosageBadge}>{item.dosage}</Text>
            ) : null}
          </View>

          <View style={styles.metaRow}>
            <Text style={styles.timingText}>{timingText}</Text>
            {item.durationDays ? (
              <>
                <Text style={styles.metaDot}>•</Text>
                <Text style={styles.durationText}>
                  {item.durationDays} {t('common.days', { defaultValue: 'days' })}
                </Text>
              </>
            ) : null}
            {item.instructions ? (
              <>
                <Text style={styles.metaDot}>•</Text>
                <Text style={styles.instructionsText} numberOfLines={1}>
                  {item.instructions}
                </Text>
              </>
            ) : null}
          </View>
        </View>

        <View style={styles.rightCol}>
          <StatusBadge
            label={
              isDispensed
                ? t('reminders.dispensed', { defaultValue: 'Dispensed' })
                : isPartial
                ? t('reminders.partial', { defaultValue: 'Partially given' })
                : t('reminders.toCollect', { defaultValue: 'To collect' })
            }
            variant={isDispensed ? 'success' : isPartial ? 'info' : 'warning'}
            size="sm"
          />
          {onPress && (
            <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} style={styles.arrow} />
          )}
        </View>
      </TouchableOpacity>
      {showDivider && <View style={styles.divider} />}
    </View>
  );
};

const styles = StyleSheet.create({
  rowContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.sm,
    minHeight: 52,
    gap: spacing.sm,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  medicineName: {
    ...typography.bodyBold,
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  dosageBadge: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: layout.borderRadiusSm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  timingText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  metaDot: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  durationText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  instructionsText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontStyle: 'italic',
    maxWidth: 160,
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  arrow: {
    marginLeft: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginLeft: 48,
  },
});
