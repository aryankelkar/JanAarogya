/**
 * Referral Card Component with Clinical Timeline & Collapsible Technical Audit Trail.
 * Displays facility provenance, urgency tier, and closed-loop FSM progression.
 * Aligned with Design.md §4, PRD.md §10, and Doctor Experience 3.0 Specs.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Referral, ReferralStatus, UserRole } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppButton } from './AppButton';
import { AppIcon } from './icons/AppIcon';
import { formatPatientDate } from '../core/dateFormatter';
import { ReferralStatusStepper } from './ReferralStatusStepper';
import { referralStateMachine } from '../features/referral/services/referralStateMachine';
import { colors, spacing, typography, layout } from '../core/theme';

interface ReferralCardProps {
  referral: Referral;
  patientName?: string;
  userRole?: UserRole;
  onUpdateStatus?: (referral: Referral, nextStatus: ReferralStatus) => void;
  isUpdating?: boolean;
}


function sanitizeClinicalNotes(notes?: string | null): string {
  if (!notes) return '';
  return notes
    .replace(/Referred by ASHA:\s*[0-9a-fA-F-]+/g, 'Referred by ASHA Worker')
    .replace(/at fac_[a-z0-9_]+/g, 'at hospital')
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, '')
    .trim();
}

export const ReferralCard: React.FC<ReferralCardProps> = ({
  referral,
  patientName,
  userRole = 'asha',
  onUpdateStatus,
  isUpdating = false,
}) => {
  const { t } = useTranslation();
  const [showTechnicalAudit, setShowTechnicalAudit] = useState(false);

  const allowedNext = referralStateMachine.getAllowedNextStatuses(referral.status);
  const isDoctor = userRole === 'doctor';

  const formattedDate = formatPatientDate(referral.createdAt);

  const getStatusVariant = (status: ReferralStatus) => {
    switch (status) {
      case 'Completed':
        return 'success' as const;
      case 'Accepted':
      case 'Patient Reached':
      case 'In Consultation':
      case 'Consulted':
      case 'Treatment':
      case 'Follow-up':
        return 'info' as const;
      case 'Created':
      case 'Routed':
      default:
        return 'warning' as const;
    }
  };

  return (
    <View style={styles.card}>
      {/* Top Header: Route & Status Badge */}
      <View style={styles.headerRow}>
        <View style={styles.facilityContainer}>
          <View style={styles.dateRow}>
            <AppIcon name="time" size="xs" color={colors.textMuted} />
            <Text style={styles.dateText}>{formattedDate}</Text>
          </View>
          <View style={styles.facilityRouteRow}>
            <Text style={styles.facilityText} numberOfLines={1}>
              {referral.fromFacility}
            </Text>
            <AppIcon
              name="arrow-forward"
              size="xs"
              color={colors.primary}
              style={styles.arrowIcon}
            />
            <Text style={styles.facilityText} numberOfLines={1}>
              {referral.toFacility}
            </Text>
          </View>
          {patientName ? (
            <View style={styles.patientNameRow}>
              <AppIcon name="user" size="xs" color={colors.primaryDark} />
              <Text style={styles.patientText}>{patientName}</Text>
            </View>
          ) : null}
        </View>
        <StatusBadge
          label={t(`referrals.state${referral.status.replace(/[\s-]+/g, '')}`, { defaultValue: referral.status })}
          variant={getStatusVariant(referral.status)}
          size="sm"
        />
      </View>

      {/* Clinical Reason Box */}
      <View style={styles.reasonBox}>
        <View style={styles.reasonHeaderRow}>
          <AppIcon name="medical" size="xs" color={colors.textSecondary} />
          <Text style={styles.reasonLabel}>
            {t('referrals.reasonLabel', { defaultValue: 'Clinical Indication' })}
          </Text>
        </View>
        <Text style={styles.reasonText}>{referral.reason}</Text>
      </View>

      {/* Compact Visual Clinical Lifecycle Stepper */}
      <ReferralStatusStepper currentStatus={referral.status} statusHistory={referral.statusHistory} />

      {/* Action Controls for Clinicians/Doctors */}
      {isDoctor && allowedNext.length > 0 && onUpdateStatus ? (
        <View style={styles.actionRow}>
          {allowedNext.slice(0, 2).map((nextStatus) => (
            <AppButton
              key={nextStatus}
              title={`Advance to: ${t(`referrals.state${nextStatus.replace(/[\s-]+/g, '')}`, { defaultValue: nextStatus })}`}
              size="sm"
              onPress={() => onUpdateStatus(referral, nextStatus)}
              isLoading={isUpdating}
              style={styles.actionBtn}
            />
          ))}
        </View>
      ) : null}

      {/* Technical Audit Trail Toggle (Clinicians and ASHAs only) */}
      {userRole !== 'patient' && (
        <TouchableOpacity
          style={styles.historyToggle}
          onPress={() => setShowTechnicalAudit((prev) => !prev)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('referrals.toggleAuditTrail', { defaultValue: 'Toggle audit trail' })}
        >
          <AppIcon
            name={showTechnicalAudit ? 'chevron-up' : 'chevron-down'}
            size="xs"
            color={colors.primary}
            style={styles.toggleIcon}
          />
          <Text style={styles.historyToggleText}>
            {showTechnicalAudit
              ? t('referrals.toggleAuditTrail', { defaultValue: 'Hide Audit Trail' })
              : (referral.statusHistory?.length || 0) === 1
              ? t('referrals.auditTrailSingle', { defaultValue: 'View Audit Trail (1 event)' })
              : t('referrals.viewAuditTrail', { count: referral.statusHistory?.length || 0, defaultValue: `View Audit Trail (${referral.statusHistory?.length || 0} events)` })}
          </Text>
        </TouchableOpacity>
      )}

      {/* Expandable Technical History Feed (Clinicians and ASHAs only) */}
      {userRole !== 'patient' && showTechnicalAudit && (
        <View style={styles.historyFeed}>
          {(referral.statusHistory || []).map((entry, idx) => {
            const timeStr = new Date(entry.timestamp).toLocaleString(undefined, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });
            const roleLabel = entry.role ? t(`roles.${entry.role}`, { defaultValue: entry.role.toUpperCase() }) : 'Staff';
            const actorDisplay = entry.changedBy && entry.changedBy.startsWith('JA-')
              ? `${roleLabel} (${entry.changedBy})`
              : roleLabel;

            return (
              <View key={`${entry.status}-${idx}`} style={styles.historyItem}>
                <View style={styles.historyDot} />
                <View style={styles.historyContent}>
                  <View style={styles.historyTitleRow}>
                    <Text style={styles.historyStatus}>
                      {t(`referrals.state${entry.status.replace(/[\s-]+/g, '')}`, { defaultValue: entry.status })}
                    </Text>
                    <Text style={styles.historyTime}>{timeStr}</Text>
                  </View>
                  <Text style={styles.historyActor}>
                    {t('referrals.updated', { defaultValue: 'Updated' })}: {actorDisplay}
                  </Text>
                  {entry.notes ? (
                    <Text style={styles.historyNotes}>{sanitizeClinicalNotes(entry.notes)}</Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}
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
    gap: spacing.xs + 2,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  facilityContainer: {
    flex: 1,
    marginRight: spacing.sm,
    gap: 3,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  facilityRouteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
  },
  facilityText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  arrowIcon: {
    marginHorizontal: 2,
  },
  patientNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  patientText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  reasonBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 2,
  },
  reasonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  reasonLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  reasonText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  historyToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    marginTop: 4,
  },
  toggleIcon: {
    marginRight: 4,
  },
  historyToggleText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primary,
  },
  historyFeed: {
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    marginLeft: spacing.sm,
    paddingLeft: spacing.sm,
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  historyItem: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  historyDot: {
    position: 'absolute',
    left: -13,
    top: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  historyContent: {
    flex: 1,
    gap: 2,
  },
  historyTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  historyStatus: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  historyTime: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  historyActor: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  historyNotes: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    fontStyle: 'italic',
    backgroundColor: colors.surfaceSubtle,
    padding: 4,
    borderRadius: layout.borderRadiusSm,
    marginTop: 2,
  },
});
