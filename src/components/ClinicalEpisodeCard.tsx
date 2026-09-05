/**
 * Clinical Episode Card Component.
 *
 * Unifies multi-event encounters (Consultation + Prescription + Dispensing + Follow-up)
 * that occur during the same healthcare visit into a single, cohesive clinical episode.
 *
 * Eliminates the repetitive "card-inside-card" explosion on patient timelines.
 *
 * Aligned with Patient UI/UX 2.0 Specs, sentence case, and Android Material Design.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon, AppIconName } from './icons/AppIcon';
import { AudioGuidanceButton } from './AudioGuidanceButton';
import { formatPatientDate } from '../core/dateFormatter';
import { ClinicalDocument } from '../types/domain';
import { colors, spacing, typography, layout } from '../core/theme';

export interface EpisodeItem {
  id: string;
  type: 'vitals' | 'consultation' | 'prescription' | 'prescription_document' | 'dispensing' | 'referral' | 'followup';
  title: string;
  subtitle?: string;
  isComplete?: boolean;
  document?: ClinicalDocument | null;
  actionText?: string;
  isActionable?: boolean;
}

export interface ClinicalEpisode {
  id: string;
  encounterId?: string;
  prescriptionId?: string;
  date: string;
  title: string;
  facilityName: string;
  doctorName?: string;
  notes?: string;
  items: EpisodeItem[];
  prescriptionDocument?: ClinicalDocument | null;
  hasPrescription?: boolean;
}

export interface ClinicalEpisodeCardProps {
  episode: ClinicalEpisode;
  initialExpanded?: boolean;
  onOpenFullDetails?: (episodeId: string) => void;
  onViewItem?: (item: EpisodeItem) => void;
  onViewPrescriptionDocument?: (doc: ClinicalDocument, episode: ClinicalEpisode) => void;
  onViewPrescriptionSummary?: (prescriptionId: string, episode: ClinicalEpisode) => void;
}

export const ClinicalEpisodeCard: React.FC<ClinicalEpisodeCardProps> = ({
  episode,
  initialExpanded = false,
  onOpenFullDetails,
  onViewItem,
  onViewPrescriptionDocument,
  onViewPrescriptionSummary,
}) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(initialExpanded);

  const formattedDate = formatPatientDate(episode.date);

  const ttsText = `${episode.title} at ${episode.facilityName} on ${formattedDate}. ${
    episode.doctorName ? `Seen by ${episode.doctorName}. ` : ''
  }${episode.notes ? `Doctor notes: ${episode.notes}. ` : ''}${episode.items
    .map((i) => i.title)
    .join('. ')}.`;

  const getItemIcon = (type: EpisodeItem['type']): AppIconName => {
    switch (type) {
      case 'vitals':
        return 'vitals';
      case 'consultation':
        return 'medical';
      case 'prescription':
        return 'medication';
      case 'prescription_document':
        return 'document';
      case 'dispensing':
        return 'check';
      case 'referral':
        return 'referral';
      case 'followup':
        return 'calendar';
      default:
        return 'document';
    }
  };

  return (
    <View style={styles.cardContainer}>
      {/* Header Row (Always visible & clickable) */}
      <TouchableOpacity
        style={styles.headerTouch}
        onPress={() => setIsExpanded((prev) => !prev)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${episode.title} at ${episode.facilityName}, ${formattedDate}`}
      >
        <View style={styles.dateBadge}>
          <AppIcon name="calendar" size="xs" color={colors.primaryDark} />
          <Text style={styles.dateText}>{formattedDate}</Text>
        </View>

        <View style={styles.mainRow}>
          <View style={styles.iconBox}>
            <AppIcon name="hospital" size="sm" color={colors.primaryDark} />
          </View>

          <View style={styles.headerInfo}>
            <Text style={styles.episodeTitle} numberOfLines={1}>
              {episode.title}
            </Text>
            <Text style={styles.facilityText} numberOfLines={1}>
              {episode.facilityName}
              {episode.doctorName ? ` • ${episode.doctorName}` : ''}
            </Text>
          </View>

          <View style={styles.chevronBox}>
            <AppIcon
              name={isExpanded ? 'chevron-up' : 'chevron-down'}
              size="xs"
              color={colors.textSecondary}
            />
          </View>
        </View>

        {/* Compact checklist summary chips */}
        <View style={styles.chipsRow}>
          {episode.items.slice(0, 3).map((item) => (
            <View key={item.id} style={styles.summaryChip}>
              <Text style={styles.chipCheck}>✓</Text>
              <Text style={styles.chipText} numberOfLines={1}>
                {item.title}
              </Text>
            </View>
          ))}
          {episode.items.length > 3 && (
            <View style={styles.moreChip}>
              <Text style={styles.moreChipText}>+{episode.items.length - 3} more</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>

      {/* Expandable Clinical Details */}
      {isExpanded && (
        <View style={styles.expandedContent}>
          <View style={styles.divider} />

          {/* Audio narration button for the visit */}
          <View style={styles.audioRow}>
            <Text style={styles.detailsHeader}>
              {t('episode.visitBreakdown', { defaultValue: 'Care Visit Details' })}
            </Text>
            <AudioGuidanceButton textToSpeak={ttsText} compact />
          </View>

          {/* Doctor clinical notes if available */}
          {episode.notes ? (
            <View style={styles.notesBox}>
              <View style={styles.notesHeaderRow}>
                <AppIcon name="info" size="xs" color={colors.primaryDark} />
                <Text style={styles.notesLabel}>
                  {t('episode.clinicalNotes', { defaultValue: 'Doctor Advice / Notes' })}
                </Text>
              </View>
              <Text style={styles.notesText}>{episode.notes}</Text>
            </View>
          ) : null}

          {/* Chronological Checklist of Actions taken in this episode */}
          <View style={styles.itemsList}>
            {episode.items.map((item, index) => {
              const isLast = index === episode.items.length - 1;
              const isDocRow = item.type === 'prescription_document';
              const isPrescriptionRow = item.type === 'prescription';
              const isActionable = item.isActionable !== false;
              const canPress =
                isActionable &&
                Boolean(
                  (isDocRow && item.document && onViewPrescriptionDocument) ||
                    (isPrescriptionRow && onViewPrescriptionSummary && (episode.prescriptionId || item.id)) ||
                    onViewItem
                );

              const handlePress = () => {
                if (isDocRow && item.document && onViewPrescriptionDocument) {
                  onViewPrescriptionDocument(item.document, episode);
                } else if (isPrescriptionRow && onViewPrescriptionSummary && (episode.prescriptionId || item.id)) {
                  onViewPrescriptionSummary(episode.prescriptionId || item.id, episode);
                } else if (onViewItem && isActionable) {
                  onViewItem(item);
                }
              };

              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.itemRow, !canPress && styles.itemRowDisabled]}
                  onPress={handlePress}
                  disabled={!canPress}
                  activeOpacity={canPress ? 0.7 : 1}
                  accessibilityRole={canPress ? 'button' : undefined}
                >
                  <View style={styles.itemLeft}>
                    <View
                      style={[
                        styles.itemDot,
                        isDocRow && !item.document
                          ? styles.itemDotMissing
                          : item.isComplete !== false
                          ? styles.itemDotComplete
                          : styles.itemDotPending,
                      ]}
                    >
                      <AppIcon
                        name={getItemIcon(item.type)}
                        size="xs"
                        color={
                          isDocRow && !item.document
                            ? colors.textMuted
                            : item.isComplete !== false
                            ? colors.successText
                            : colors.primaryDark
                        }
                      />
                    </View>
                    {!isLast && <View style={styles.verticalTrack} />}
                  </View>

                  <View style={styles.itemContent}>
                    <Text
                      style={[
                        styles.itemTitle,
                        isDocRow && !item.document && styles.itemTitleMuted,
                      ]}
                    >
                      {item.title}
                    </Text>
                    {item.subtitle ? (
                      <Text style={styles.itemSubtitle}>{item.subtitle}</Text>
                    ) : null}
                  </View>

                  {item.actionText ? (
                    <View style={styles.actionChip}>
                      <Text style={styles.actionChipText}>{item.actionText}</Text>
                      <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
                    </View>
                  ) : canPress ? (
                    <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          {onOpenFullDetails && (
            <TouchableOpacity
              style={styles.openFullButton}
              onPress={() => onOpenFullDetails(episode.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('careEpisodeTimeline.openFullCare', { defaultValue: 'Open Full Care Details' })}
            >
              <Text style={styles.openFullButtonText}>
                {t('careEpisodeTimeline.openFullCare', { defaultValue: 'OPEN FULL CARE DETAILS →' })}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    ...layout.cardShadow,
    overflow: 'hidden',
  },
  headerTouch: {
    padding: spacing.md,
    gap: spacing.xs + 2,
  },
  dateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  dateText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerInfo: {
    flex: 1,
  },
  episodeTitle: {
    ...typography.bodyBold,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  facilityText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  chevronBox: {
    padding: 4,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  summaryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipCheck: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.successText,
  },
  chipText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    maxWidth: 140,
  },
  moreChip: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
  },
  moreChipText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  expandedContent: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginBottom: spacing.xs,
  },
  audioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailsHeader: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  notesBox: {
    backgroundColor: colors.primaryLight,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: 2,
  },
  notesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notesLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  notesText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 17,
  },
  itemsList: {
    marginTop: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: 40,
    gap: spacing.sm,
  },
  itemLeft: {
    alignItems: 'center',
    width: 28,
  },
  itemDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  itemDotComplete: {
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  itemDotPending: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  verticalTrack: {
    width: 2,
    flex: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: 2,
  },
  itemContent: {
    flex: 1,
    paddingBottom: spacing.sm,
  },
  itemTitle: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  itemSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    alignSelf: 'center',
  },
  actionChipText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
  },
  itemRowDisabled: {
    opacity: 0.85,
  },
  itemDotMissing: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  itemTitleMuted: {
    color: colors.textSecondary,
    fontWeight: '500',
  },
  openFullButton: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  openFullButtonText: {
    ...typography.captionBold,
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
