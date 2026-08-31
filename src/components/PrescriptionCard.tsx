/**
 * Reusable Structured Digital Prescription Card.
 * Clean, scannable clinical layout displaying prescribed medications, dosage schedules, and doctor instructions using vector icons.
 * Aligned with Design.md §4, §8, PRD.md §11, and App Layout & Icon System Specs.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Prescription } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';
import { AudioGuidanceButton } from './AudioGuidanceButton';

interface PrescriptionCardProps {
  prescription: Prescription;
}

export const PrescriptionCard: React.FC<PrescriptionCardProps> = ({ prescription }) => {
  const { t } = useTranslation();

  const formattedDate = new Date(prescription.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const speechText =
    `Prescription issued on ${formattedDate}. ` +
    prescription.items
      .map(
        (item, idx) =>
          `Medicine ${idx + 1}: ${item.medicineName}, dosage ${item.dosage}, schedule ${item.frequency}, for ${item.durationDays} days.`
      )
      .join(' ') +
    (prescription.notes ? ` Doctor advice: ${prescription.notes}` : '');

  return (
    <View style={styles.card}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.dateRow}>
            <AppIcon name="time" size="xs" color={colors.textMuted} />
            <Text style={styles.dateText}>{formattedDate}</Text>
          </View>
          <Text style={styles.title}>
            {t('prescription.title', { defaultValue: 'Digital Prescription' })}
          </Text>
          <View style={styles.doctorRow}>
            <AppIcon name="hospital" size="xs" color={colors.primaryDark} />
            <Text style={styles.doctorText}>
              {t('prescription.prescribedBy', { defaultValue: 'Doctor ID' })}: {prescription.doctorId}
            </Text>
          </View>
        </View>
        <StatusBadge
          label={t('prescription.verified', { defaultValue: 'Verified Rx' })}
          variant="info"
          size="sm"
        />
      </View>

      {/* Medication List */}
      <View style={styles.medSection}>
        <Text style={styles.sectionHeading}>
          {t('prescription.medicinesCount', {
            defaultValue: 'Prescribed Medicines',
          })}{' '}
          ({prescription.items.length})
        </Text>

        {prescription.items.map((item, idx) => (
          <View key={idx} style={styles.medItem}>
            <View style={styles.medHeaderRow}>
              <View style={styles.medNameGroup}>
                <AppIcon name="medication" size="xs" color={colors.primary} />
                <Text style={styles.medName}>
                  {idx + 1}. {item.medicineName}
                </Text>
              </View>
              <View style={styles.dosageBadge}>
                <Text style={styles.dosageText}>{item.dosage}</Text>
              </View>
            </View>

            <View style={styles.timingRow}>
              <View style={styles.timingPill}>
                <Text style={styles.timingLabel}>
                  {t('prescription.frequency', { defaultValue: 'Timing' })}:
                </Text>
                <Text style={styles.timingValue}>{item.frequency}</Text>
              </View>
              <View style={styles.timingPill}>
                <Text style={styles.timingLabel}>
                  {t('prescription.duration', { defaultValue: 'Duration' })}:
                </Text>
                <Text style={styles.timingValue}>
                  {item.durationDays} {t('common.days', { defaultValue: 'days' })}
                </Text>
              </View>
            </View>

            {item.instructions ? (
              <Text style={styles.instructionsText}>
                {t('prescription.instruction', { defaultValue: 'Instruction' })}: {item.instructions}
              </Text>
            ) : null}
          </View>
        ))}
      </View>

      {/* Doctor Advice / Notes */}
      {prescription.notes ? (
        <View style={styles.notesBox}>
          <Text style={styles.notesLabel}>
            {t('prescription.doctorNotes', { defaultValue: "Doctor's Advice:" })}
          </Text>
          <Text style={styles.notesText}>{prescription.notes}</Text>
        </View>
      ) : null}

      {/* Footer Audio Control */}
      <View style={styles.footerRow}>
        <AudioGuidanceButton
          textToSpeak={speechText}
          label={t('accessibility.readRx', { defaultValue: 'Hear Medication Schedule' })}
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
    marginBottom: spacing.md,
    ...layout.cardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle,
    paddingBottom: spacing.sm,
    marginBottom: spacing.sm,
  },
  headerLeft: {
    flex: 1,
    marginRight: spacing.sm,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  dateText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  title: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  doctorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  doctorText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  medSection: {
    marginVertical: spacing.xs,
  },
  sectionHeading: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.xs,
  },
  medItem: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  medHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  medNameGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  medName: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
    fontSize: 14,
  },
  dosageBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryDark,
  },
  dosageText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  timingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginVertical: 4,
  },
  timingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  timingLabel: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 11,
  },
  timingValue: {
    ...typography.captionBold,
    color: colors.textPrimary,
    fontSize: 11,
  },
  instructionsText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 2,
  },
  notesBox: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    marginTop: spacing.xs,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
  },
  notesLabel: {
    ...typography.captionBold,
    color: colors.textPrimary,
    fontSize: 11,
    marginBottom: 2,
  },
  notesText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  footerRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
  },
});
