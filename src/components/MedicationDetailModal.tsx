/**
 * Medication Detail Modal Component (Level 3 Detail Sheet).
 *
 * Provides progressive disclosure for a single prescribed medicine:
 *   - Dosage & clinical frequency
 *   - Meal instructions & precautions
 *   - Authoritative dispensing status & pharmacy
 *   - Prescribing doctor & prescription date
 *   - Audio narration (TTS) for accessibility
 *   - One-tap link to view original prescription paper/image if available
 *
 * Aligned with Patient UI/UX 2.0 Specs, sentence case, and Android native bottom sheet design.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { PrescriptionItem, Prescription, ClinicalDocument } from '../types/domain';
import { AppIcon } from './icons/AppIcon';
import { AudioGuidanceButton } from './AudioGuidanceButton';
import { AppButton } from './AppButton';
import { formatPatientDate } from '../core/dateFormatter';
import { formatMedicineTiming } from './MedicationItemRow';
import { colors, spacing, typography, layout } from '../core/theme';

export interface MedicationDetailModalProps {
  visible: boolean;
  item: PrescriptionItem | null;
  prescription?: Prescription | null;
  document?: ClinicalDocument | null;
  isDispensed?: boolean;
  isPartial?: boolean;
  onClose: () => void;
  onViewDocument?: (doc: ClinicalDocument) => void;
  onViewPrescription?: (prescriptionId: string) => void;
}

export const MedicationDetailModal: React.FC<MedicationDetailModalProps> = ({
  visible,
  item,
  prescription,
  document,
  isDispensed,
  isPartial,
  onClose,
  onViewDocument,
  onViewPrescription,
}) => {
  const { t } = useTranslation();

  if (!item) return null;

  const timingText = formatMedicineTiming(item.frequency);

  const ttsText = `${item.medicineName}, ${item.dosage || ''}. ${timingText}. ${
    item.durationDays ? `For ${item.durationDays} days.` : ''
  } ${item.instructions ? `Instructions: ${item.instructions}.` : ''} ${
    isDispensed
      ? 'This medicine has been dispensed by the pharmacy.'
      : 'Please collect this medicine from the pharmacy.'
  }`;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdropTouch}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel="Dismiss modal"
        />

        <View style={styles.sheetContainer}>
          {/* Top handle bar */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleGroup}>
              <View style={styles.medIconBox}>
                <AppIcon name="medication" size="sm" color={colors.primaryDark} />
              </View>
              <View style={styles.nameCol}>
                <Text style={styles.medicineName} numberOfLines={1}>
                  {item.medicineName}
                </Text>
                {item.dosage ? (
                  <Text style={styles.dosageSub}>{item.dosage}</Text>
                ) : null}
              </View>
            </View>

            <View style={styles.headerActions}>
              <AudioGuidanceButton textToSpeak={ttsText} compact />
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <AppIcon name="close" size="xs" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* Status Highlight Banner */}
            <View
              style={[
                styles.statusBanner,
                isDispensed
                  ? styles.statusBannerSuccess
                  : isPartial
                  ? styles.statusBannerInfo
                  : styles.statusBannerWarning,
              ]}
            >
              <AppIcon
                name={isDispensed ? 'check' : isPartial ? 'time' : 'danger'}
                size="xs"
                color={
                  isDispensed
                    ? colors.successText
                    : isPartial
                    ? colors.primaryDark
                    : colors.warningText
                }
              />
              <Text
                style={[
                  styles.statusBannerText,
                  isDispensed
                    ? { color: colors.successText }
                    : isPartial
                    ? { color: colors.primaryDark }
                    : { color: colors.warningText },
                ]}
              >
                {isDispensed
                  ? t('reminders.statusDispensedBanner', {
                      defaultValue: 'Dispensed · Ready to take as prescribed',
                    })
                  : isPartial
                  ? t('reminders.statusPartialBanner', {
                      defaultValue: 'Partially dispensed · Additional doses pending',
                    })
                  : t('reminders.statusToCollectBanner', {
                      defaultValue: 'To collect · Please pick up at the facility pharmacy',
                    })}
              </Text>
            </View>

            {/* Structured Detail Grid */}
            <View style={styles.detailCard}>
              <View style={styles.detailRow}>
                <View style={styles.detailLabelCol}>
                  <AppIcon name="time" size="xs" color={colors.textSecondary} />
                  <Text style={styles.detailLabel}>
                    {t('reminders.whenToTake', { defaultValue: 'When to take' })}
                  </Text>
                </View>
                <Text style={styles.detailValue}>{timingText}</Text>
              </View>

              <View style={styles.divider} />

              {item.durationDays ? (
                <>
                  <View style={styles.detailRow}>
                    <View style={styles.detailLabelCol}>
                      <AppIcon name="calendar" size="xs" color={colors.textSecondary} />
                      <Text style={styles.detailLabel}>
                        {t('reminders.duration', { defaultValue: 'Duration' })}
                      </Text>
                    </View>
                    <Text style={styles.detailValue}>
                      {item.durationDays} {t('common.days', { defaultValue: 'days' })}
                    </Text>
                  </View>
                  <View style={styles.divider} />
                </>
              ) : null}

              {item.instructions ? (
                <>
                  <View style={styles.detailRow}>
                    <View style={styles.detailLabelCol}>
                      <AppIcon name="info" size="xs" color={colors.textSecondary} />
                      <Text style={styles.detailLabel}>
                        {t('reminders.instructions', { defaultValue: 'Instructions' })}
                      </Text>
                    </View>
                    <Text style={styles.detailValueBold}>{item.instructions}</Text>
                  </View>
                  <View style={styles.divider} />
                </>
              ) : null}

              {prescription?.createdAt ? (
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <AppIcon name="time" size="xs" color={colors.textSecondary} />
                    <Text style={styles.detailLabel}>
                      {t('reminders.prescribedOn', { defaultValue: 'Prescribed on' })}
                    </Text>
                  </View>
                  <Text style={styles.detailValue}>
                    {formatPatientDate(prescription.createdAt)}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Link to Full Canonical Prescription Details */}
            {prescription?.id && onViewPrescription ? (
              <TouchableOpacity
                style={styles.documentActionRow}
                onPress={() => onViewPrescription(prescription.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <View style={styles.docLeft}>
                  <AppIcon name="medication" size="xs" color={colors.primaryDark} />
                  <Text style={styles.docText}>
                    {t('documents.viewPrescriptionDetails', {
                      defaultValue: 'View Full Prescription Details',
                    })}
                  </Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
              </TouchableOpacity>
            ) : null}

            {/* Supporting Original Prescription Document */}
            {document && onViewDocument ? (
              <TouchableOpacity
                style={styles.documentActionRow}
                onPress={() => onViewDocument(document)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <View style={styles.docLeft}>
                  <AppIcon name="document" size="xs" color={colors.primaryDark} />
                  <Text style={styles.docText}>
                    {t('documents.viewOriginal', {
                      defaultValue: 'View Original Prescription Document',
                    })}
                  </Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
              </TouchableOpacity>
            ) : null}
          </ScrollView>

          {/* Bottom Close Button */}
          <View style={styles.footerRow}>
            <AppButton
              title={t('common.done', { defaultValue: 'Done' })}
              variant="primary"
              size="lg"
              onPress={onClose}
              style={{ width: '100%' }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  backdropTouch: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.md,
    maxHeight: '82%',
    ...layout.cardShadow,
  },
  handleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderSubtle,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  medIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameCol: {
    flex: 1,
  },
  medicineName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  dosageSub: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
  },
  statusBannerSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
  },
  statusBannerInfo: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primaryBorder,
  },
  statusBannerWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  statusBannerText: {
    ...typography.captionBold,
    fontSize: 12,
    flex: 1,
  },
  detailCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  detailLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailLabel: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  detailValue: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    textAlign: 'right',
  },
  detailValueBold: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    textAlign: 'right',
    maxWidth: '55%',
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  documentActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  docLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  docText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
  },
  footerRow: {
    paddingTop: spacing.xs,
  },
});
