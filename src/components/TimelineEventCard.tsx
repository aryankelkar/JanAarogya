/**
 * Timeline Event Card for the Longitudinal Care Journey Feed.
 * Displays clinical interventions, triage assessments, referrals, and prescriptions in strict chronological order.
 * Aligned with Design.md §4, §8, PRD.md §7, §13, and UI/UX Master Plan.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { TimelineEvent } from '../storage/repositories/encounterRepository';
import { StatusBadge } from './StatusBadge';
import { AudioGuidanceButton } from './AudioGuidanceButton';
import { colors, spacing, typography, layout } from '../core/theme';

interface TimelineEventCardProps {
  event: TimelineEvent;
  isLast?: boolean;
  onViewDocument?: (documentId: string) => void;
  onViewPrescription?: (prescriptionId: string) => void;
}

export const TimelineEventCard = ({ event, isLast = false, onViewDocument, onViewPrescription }: TimelineEventCardProps) => {
  const { t } = useTranslation();

  const formattedDate = new Date(event.date).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const speechText = `${event.title} on ${formattedDate}. ${event.summary}`;

  const getNodeColor = () => {
    switch (event.type) {
      case 'triage':
        return colors.danger;
      case 'referral':
        return colors.info;
      case 'prescription':
        return colors.primary;
      case 'diagnostic':
        return colors.warningText;
      case 'consent':
        return colors.successText;
      case 'encounter':
      case 'vitals':
      default:
        return colors.primary;
    }
  };

  const nodeColor = getNodeColor();
  const documentId = event.details?.documentId as string | undefined;

  return (
    <View style={styles.container}>
      {/* Left Column: Chronological Line & Pulse Node */}
      <View style={styles.timelineColumn}>
        <View style={[styles.node, { borderColor: nodeColor }]} />
        {!isLast && <View style={styles.verticalLine} />}
      </View>

      {/* Right Column: Event Content Card */}
      <View style={styles.cardContent}>
        <View style={styles.headerRow}>
          <View style={styles.titleColumn}>
            <Text style={styles.dateText}>{formattedDate}</Text>
            <Text style={styles.titleText}>{event.title}</Text>
          </View>
          {event.badge ? (
            <StatusBadge label={event.badge.label} variant={event.badge.variant} size="sm" />
          ) : null}
        </View>

        <Text style={styles.summaryText}>{event.summary}</Text>

        <View style={styles.footerRow}>
          <AudioGuidanceButton
            textToSpeak={speechText}
            label={t('accessibility.readEvent', { defaultValue: 'Listen' })}
            compact
          />

          {event.type === 'prescription' && onViewPrescription ? (
            <TouchableOpacity
              style={styles.viewDocBadge}
              onPress={() => onViewPrescription(event.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="View prescription details"
            >
              <Text style={styles.viewDocBadgeText}>💊 {t('prescriptions.viewPrescription', { defaultValue: 'View Prescription >' })}</Text>
            </TouchableOpacity>
          ) : null}

          {event.details?.hasDocument && documentId && onViewDocument ? (
            <TouchableOpacity
              style={styles.viewDocBadge}
              onPress={() => onViewDocument(documentId)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="View attached document"
            >
              <Text style={styles.viewDocBadgeText}>📄 {t('documents.view', { defaultValue: 'View Document' })}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
  },
  timelineColumn: {
    width: 24,
    alignItems: 'center',
  },
  node: {
    width: 12,
    height: 12,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 3,
    marginTop: 6,
    zIndex: 2,
  },
  verticalLine: {
    width: 2,
    flex: 1,
    backgroundColor: colors.borderSubtle,
    marginTop: 2,
    marginBottom: -4,
  },
  cardContent: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginLeft: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  titleColumn: {
    flex: 1,
    marginRight: spacing.sm,
  },
  dateText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    marginBottom: 2,
  },
  titleText: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
  },
  summaryText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  footerRow: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  viewDocBadge: {
    backgroundColor: colors.primarySubtle,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  viewDocBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
});
