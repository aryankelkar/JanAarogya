/**
 * Care-Episode-First Timeline Card (SIH 26133).
 *
 * Implements the canonical Care-Episode-First longitudinal timeline presentation:
 * - One Care Episode = One top-level timeline record.
 * - Collapsed state is concise, clean, and actionable (start date, care need/title, severity, blocker, summary badges).
 * - Expanded state reveals complete, detailed, auditable clinical child records
 *   (ASHA assessment with provenance & vitals, CDSS reasoning, next action, referrals, doctor consultations,
 *    prescriptions with dispensing status, diagnostics, follow-ups, and current blocker).
 * - Anti-Guessing Invariant: Truthfully presents legacy records without inventing episode IDs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CareEpisodeTimelineRecord } from '../../../storage/repositories/careEpisodeRepository';
import { StatusBadge, StatusVariant } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { colors, spacing, typography } from '../../../core/theme';

interface CareEpisodeTimelineCardProps {
  record: CareEpisodeTimelineRecord;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onOpenFullDetails?: (episodeId: string) => void;
  onViewPrescription?: (prescriptionId: string) => void;
  onViewDocument?: (documentId: string) => void;
  patientLanguageMode?: boolean;
  isLast?: boolean;
}

export const CareEpisodeTimelineCard: React.FC<CareEpisodeTimelineCardProps> = ({
  record,
  isExpanded,
  onToggleExpand,
  onOpenFullDetails,
  isLast = false,
}) => {
  const { t } = useTranslation();

  const formattedDate = new Date(record.startedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const getSeverityVariant = (): StatusVariant => {
    switch (record.severity) {
      case 'EMERGENCY':
        return 'error';
      case 'HIGH':
        return 'error';
      case 'MODERATE':
        return 'warning';
      case 'ROUTINE':
      default:
        return 'info';
    }
  };

  const getBlockerLabel = () => {
    switch (record.currentBlocker) {
      case 'EMERGENCY_ACTION_REQUIRED':
        return t('careEpisodeTimeline.emergencyAction', { defaultValue: 'Emergency Action Required' });
      case 'WAITING_FOR_DOCTOR':
        return t('careEpisodeTimeline.waitingDoctor', { defaultValue: 'Waiting for Doctor' });
      case 'WAITING_FOR_INVESTIGATION':
        return t('careEpisodeTimeline.waitingLab', { defaultValue: 'Waiting for Lab Test' });
      case 'WAITING_FOR_RESULT_REVIEW':
        return t('careEpisodeTimeline.waitingLabReview', { defaultValue: 'Lab Result Awaiting Review' });
      case 'WAITING_FOR_REFERRAL':
        return t('careEpisodeTimeline.referralInProgress', { defaultValue: 'Referral in Progress' });
      case 'WAITING_FOR_MEDICINE':
        return t('careEpisodeTimeline.medicineToCollect', { defaultValue: 'Medicine to Collect' });
      case 'WAITING_FOR_FOLLOWUP':
        return t('careEpisodeTimeline.followupScheduled', { defaultValue: 'Follow-up Scheduled' });
      case 'WAITING_FOR_TRANSPORT':
        return t('careEpisodeTimeline.transportAssistance', { defaultValue: 'Transport Assistance Needed' });
      case 'RESOLVED':
        return t('careEpisodeTimeline.careResolved', { defaultValue: 'Care Resolved' });
      case 'WAITING_FOR_PATIENT':
      default:
        return record.status === 'CLOSED'
          ? t('careEpisodeTimeline.completed', { defaultValue: 'Completed' })
          : t('careEpisodeTimeline.inProgress', { defaultValue: 'Active Care' });
    }
  };

  const getKeyFinding = () => {
    for (const enc of record.encounters) {
      const v = enc.vitals?.[0];
      if (v?.bloodGlucoseMgDl) return `Blood glucose ${v.bloodGlucoseMgDl} mg/dL`;
      if (v?.systolicBp && v?.diastolicBp) return `Blood pressure ${v.systolicBp}/${v.diastolicBp} mmHg`;
      if (v?.spO2) return `SpO2 ${v.spO2}%`;
      if (v?.heartRate) return `Pulse ${v.heartRate} bpm`;
      if (enc.symptoms && enc.symptoms.length > 0) return enc.symptoms.map((s) => s.description).join(', ');
    }
    if (record.diagnostics.length > 0 && record.diagnostics[0].resultSummary) {
      return `${record.diagnostics[0].testName}: ${record.diagnostics[0].resultSummary}`;
    }
    if (record.prescriptions.length > 0 && record.prescriptions[0].items.length > 0) {
      return `Prescribed: ${record.prescriptions[0].items.map((i) => i.name).join(', ')}`;
    }
    return t('careEpisodeTimeline.routineEvaluation', { defaultValue: 'Clinical baseline evaluation recorded' });
  };

  const getNextActionSummary = () => {
    for (const enc of record.encounters) {
      if (enc.riskAssessment?.recommendedAction) {
        return enc.riskAssessment.recommendedAction;
      }
    }
    if (record.currentBlocker === 'RESOLVED') {
      return t('careEpisodeTimeline.careResolved', { defaultValue: 'Care resolved · No pending clinical actions' });
    }
    return getBlockerLabel();
  };

  // Build audio summary
  const speechText = `${record.title} started on ${formattedDate}. Severity: ${record.severity}. Current status: ${getBlockerLabel()}. Contains ${record.encounters.length} visits, ${record.prescriptions.length} prescriptions, ${record.referrals.length} referrals.`;

  return (
    <View style={styles.container}>
      {/* Left Timeline Guide Line & Node */}
      <View style={styles.timelineColumn}>
        <View
          style={[
            styles.node,
            record.severity === 'EMERGENCY'
              ? { borderColor: colors.danger, backgroundColor: colors.dangerBg }
              : record.severity === 'HIGH'
              ? { borderColor: colors.warningText, backgroundColor: colors.warningBg }
              : { borderColor: colors.primary, backgroundColor: colors.primarySubtle },
          ]}
        >
          <AppIcon
            name={record.isLegacy ? 'document' : 'heart'}
            size="xs"
            color={
              record.severity === 'EMERGENCY'
                ? colors.danger
                : record.severity === 'HIGH'
                ? colors.warningText
                : colors.primaryDark
            }
          />
        </View>
        {!isLast && <View style={styles.verticalLine} />}
      </View>

      {/* Main Card */}
      <View
        style={[
          styles.card,
          record.severity === 'EMERGENCY' && styles.cardEmergency,
          record.isLegacy && styles.cardLegacy,
        ]}
      >
        {/* Top Header Row */}
        <View style={styles.cardHeader}>
          <View style={styles.dateRow}>
            <Text style={styles.dateText}>{formattedDate}</Text>
            {record.isLegacy ? (
              <StatusBadge
                label={t('careEpisodeTimeline.legacyBadge', { defaultValue: 'Earlier Record' })}
                variant="neutral"
                size="sm"
              />
            ) : (
              <StatusBadge
                label={record.severity}
                variant={getSeverityVariant()}
                size="sm"
              />
            )}
            <StatusBadge
              label={getBlockerLabel()}
              variant={record.currentBlocker === 'RESOLVED' ? 'success' : 'info'}
              size="sm"
            />
          </View>

          <Text style={styles.titleText}>{record.title}</Text>

          {/* Collapsed Summary Badges */}
          {record.summaryBadges.length > 0 && (
            <View style={styles.badgeRow}>
              {record.summaryBadges.map((badge, idx) => (
                <View key={idx} style={styles.summaryPill}>
                  <Text style={styles.summaryPillText}>{badge}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Action Toggle Footer for Collapsed / Expanded */}
        <View style={styles.toggleRow}>
          <AudioGuidanceButton
            textToSpeak={speechText}
            label={t('accessibility.readEvent', { defaultValue: 'Listen' })}
            compact
          />

          <TouchableOpacity
            style={styles.expandButton}
            onPress={onToggleExpand}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={isExpanded ? 'Hide care details' : 'View care details'}
          >
            <Text style={styles.expandButtonText}>
              {isExpanded
                ? t('careEpisodeTimeline.hideDetails', { defaultValue: 'Hide Details ▴' })
                : t('careEpisodeTimeline.viewDetails', { defaultValue: 'View Care Details ▾' })}
            </Text>
          </TouchableOpacity>
        </View>

        {/* LEVEL 2 — EXPANDED INLINE (STRICTLY BOUNDED PREVIEW) */}
        {isExpanded && (
          <View style={styles.expandedContent}>
            {/* CARE SUMMARY */}
            <View style={styles.previewSection}>
              <Text style={styles.previewSectionHeader}>
                {t('careEpisodeTimeline.careSummary', { defaultValue: 'CARE SUMMARY' })}
              </Text>

              <Text style={styles.previewTitle}>{record.title}</Text>

              <View style={styles.previewBadgeRow}>
                <StatusBadge
                  label={record.severity}
                  variant={getSeverityVariant()}
                  size="sm"
                />
                <StatusBadge
                  label={getBlockerLabel()}
                  variant={record.currentBlocker === 'RESOLVED' ? 'success' : 'info'}
                  size="sm"
                />
              </View>

              {/* Milestone Badges */}
              {record.summaryBadges.length > 0 && (
                <View style={styles.milestoneRow}>
                  {record.summaryBadges.map((badge, idx) => (
                    <View key={idx} style={styles.milestonePill}>
                      <Text style={styles.milestonePillText}>{badge}</Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Key finding */}
              <View style={styles.keyFindingBox}>
                <Text style={styles.keyFindingLabel}>
                  {t('careEpisodeTimeline.keyFinding', { defaultValue: 'Key finding:' })}
                </Text>
                <Text style={styles.keyFindingValue}>{getKeyFinding()}</Text>
              </View>

              {/* Next: */}
              <View style={styles.nextActionBox}>
                <Text style={styles.nextActionLabel}>
                  {t('careEpisodeTimeline.nextActionLabel', { defaultValue: 'Next:' })}
                </Text>
                <Text style={styles.nextActionValue}>{getNextActionSummary()}</Text>
              </View>
            </View>

            {/* OPEN FULL CARE DETAILS BUTTON */}
            <TouchableOpacity
              style={styles.openFullButton}
              onPress={() => onOpenFullDetails?.(record.id)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('careEpisodeTimeline.openFullCare', { defaultValue: 'Open Full Care Details' })}
            >
              <Text style={styles.openFullButtonText}>
                {t('careEpisodeTimeline.openFullCare', { defaultValue: 'OPEN FULL CARE DETAILS →' })}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    marginBottom: spacing.md,
  },
  timelineColumn: {
    width: 32,
    alignItems: 'center',
  },
  node: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  verticalLine: {
    flex: 1,
    width: 2,
    backgroundColor: colors.borderSubtle,
    marginTop: 2,
  },
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginLeft: spacing.xs,
  },
  cardEmergency: {
    borderColor: colors.danger,
    backgroundColor: '#fff9f9',
  },
  cardLegacy: {
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceSubtle,
  },
  cardHeader: {
    marginBottom: spacing.xs,
  },
  dateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  dateText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginRight: 4,
  },
  titleText: {
    ...typography.h3,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
    marginBottom: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  summaryPill: {
    backgroundColor: colors.primarySubtle,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  summaryPillText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  expandButton: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  expandButtonText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  expandedContent: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1.5,
    borderTopColor: colors.borderSubtle,
  },
  previewSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  previewSectionHeader: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '800',
    color: colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  previewTitle: {
    ...typography.bodyBold,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  previewBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  milestoneRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  milestonePill: {
    backgroundColor: colors.primarySubtle,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  milestonePillText: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  keyFindingBox: {
    backgroundColor: colors.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.sm,
    marginBottom: 6,
  },
  keyFindingLabel: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 2,
  },
  keyFindingValue: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  nextActionBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: 6,
    padding: spacing.sm,
  },
  nextActionLabel: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
    marginBottom: 2,
  },
  nextActionValue: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  openFullButton: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  openFullButtonText: {
    ...typography.captionBold,
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});
