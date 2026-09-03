/**
 * Compact Doctor Referral Care Journey Card.
 *
 * Design Objectives:
 *   1. Answers WHO, WHY, WHERE, CURRENT STATE, WHAT HAPPENS NEXT in < 5 seconds.
 *   2. Compact Care Progression: Completed steps are checkmarks, current step is expanded, future steps are muted.
 *   3. Next Step indicator informing clinician of upcoming care milestone.
 *   4. Exactly ONE dominant primary action derived from canonical action engine.
 *   5. Completed referrals render with significantly lower visual weight.
 *   6. Technical audit trail collapsed by default.
 *
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Referral 4.0 Specs.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Referral, Patient, Vitals } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppButton } from './AppButton';
import { AppIcon } from './icons/AppIcon';
import { getCareJourneyConfig } from '../features/referral/services/referralCareJourneyConfig';
import { referralStateMachine } from '../features/referral/services/referralStateMachine';
import { colors, spacing, typography, layout } from '../core/theme';

interface DoctorReferralCardProps {
  referral: Referral;
  patient?: Patient;
  vitals?: Vitals;
  currentDoctorId?: string;
  facilityId?: string;
  onPressCard?: () => void;
  onExecuteAction?: (actionType: string) => void;
  isActionLoading?: boolean;
}

export const DoctorReferralCard: React.FC<DoctorReferralCardProps> = ({
  referral,
  patient,
  vitals,
  currentDoctorId = 'doc_local',
  facilityId = 'fac_hospital_queue',
  onPressCard,
  onExecuteAction,
  isActionLoading = false,
}) => {
  const [showTechnicalAudit, setShowTechnicalAudit] = useState(false);

  const careConfig = getCareJourneyConfig(referral.status);
  const isCompleted = referral.status === 'Completed';
  const isRejectedOrCancelled = referral.status === 'Rejected' || referral.status === 'Cancelled';

  const pName = patient
    ? `${patient.demographics.firstName} ${patient.demographics.lastName}`
    : 'Patient';
  const pMeta = patient
    ? `${patient.demographics.age}F · ${patient.demographics.village || 'Karjat'}`
    : 'Karjat';

  const formattedDate = new Date(referral.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  // Allowed actions from single source of truth
  const actions = referralStateMachine.getAvailableReferralActions(referral, {
    id: currentDoctorId,
    role: 'doctor',
    facilityId,
  });
  const primaryAction = actions.find((a) => a.isPrimary) || actions[0];

  // ============================================================
  // COMPLETED REFERRAL (LOWER VISUAL WEIGHT)
  // ============================================================
  if (isCompleted) {
    return (
      <TouchableOpacity
        style={styles.completedCard}
        onPress={onPressCard}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`Completed referral for ${pName}. Tap to view care history.`}
      >
        <View style={styles.completedHeaderRow}>
          <View style={styles.completedTitleGroup}>
            <AppIcon name="check" size="xs" color={colors.success} />
            <Text style={styles.completedPatientName}>{pName}</Text>
            <Text style={styles.completedMetaText}>({pMeta})</Text>
          </View>
          <StatusBadge label="Completed" variant="success" size="sm" />
        </View>

        <Text style={styles.completedReasonText} numberOfLines={1}>
          {referral.reason}
        </Text>

        <View style={styles.completedFooterRow}>
          <Text style={styles.completedRouteText}>
            {referral.fromFacility} → {referral.toFacility}
          </Text>
          <Text style={styles.completedDateText}>{formattedDate}</Text>
        </View>
      </TouchableOpacity>
    );
  }

  // ============================================================
  // REJECTED / CANCELLED REFERRAL
  // ============================================================
  if (isRejectedOrCancelled) {
    return (
      <View style={styles.terminalCard}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.patientNameText}>{pName}</Text>
          <StatusBadge
            label={referral.status}
            variant={referral.status === 'Rejected' ? 'error' : 'neutral'}
            size="sm"
          />
        </View>
        <Text style={styles.routeText}>{referral.fromFacility} → {referral.toFacility}</Text>
        <Text style={styles.terminalReasonText}>
          {referral.status === 'Rejected' ? 'Reason: ' : 'Cancelled: '}
          {referral.statusHistory?.[referral.statusHistory.length - 1]?.notes || referral.reason}
        </Text>
        <Text style={styles.dateSubText}>Updated {formattedDate}</Text>
      </View>
    );
  }

  // ============================================================
  // ACTIVE & FOLLOW-UP CARE JOURNEY CARD
  // ============================================================
  return (
    <View style={styles.activeCard}>
      {/* 1. STATE BADGE & DATE */}
      <View style={styles.cardHeaderRow}>
        <StatusBadge
          label={careConfig.label}
          variant={careConfig.badgeVariant}
          size="sm"
        />
        <Text style={styles.dateSubText}>{formattedDate}</Text>
      </View>

      {/* 2. WHO: Patient Identity (Tappable for Detail) */}
      <TouchableOpacity
        onPress={onPressCard}
        activeOpacity={0.8}
        style={styles.patientInfoBlock}
        accessibilityRole="button"
        accessibilityLabel={`View full care journey for ${pName}`}
      >
        <Text style={styles.patientNameText}>{pName}</Text>
        <Text style={styles.patientMetaText}>{pMeta}</Text>
      </TouchableOpacity>

      {/* 3. WHERE: Facility Route */}
      <View style={styles.routeRow}>
        <Text style={styles.routeOriginText} numberOfLines={1}>{referral.fromFacility}</Text>
        <AppIcon name="arrow-forward" size="xs" color={colors.primary} />
        <Text style={styles.routeDestText} numberOfLines={1}>{referral.toFacility}</Text>
      </View>

      {/* 4. WHY: Clinical Indication */}
      <View style={styles.reasonBox}>
        <Text style={styles.reasonLabel}>CLINICAL INDICATION</Text>
        <Text style={styles.reasonText} numberOfLines={2}>{referral.reason}</Text>
      </View>

      {/* 5. LATEST VITALS (If available) */}
      {vitals && (vitals.systolicBp || vitals.heartRate || (vitals.spO2 !== undefined && vitals.spO2 !== null && String(vitals.spO2).trim() !== '' && !isNaN(Number(vitals.spO2)))) ? (
        <View style={styles.vitalsPillRow}>
          <Text style={styles.vitalsLabel}>Latest:</Text>
          {vitals.systolicBp && vitals.diastolicBp ? (
            <Text style={styles.vitalVal}>BP {vitals.systolicBp}/{vitals.diastolicBp} mmHg</Text>
          ) : null}
          {vitals.heartRate ? (
            <Text style={styles.vitalVal}>Pulse {vitals.heartRate} bpm</Text>
          ) : null}
          {vitals.spO2 !== undefined && vitals.spO2 !== null && String(vitals.spO2).trim() !== '' && !isNaN(Number(vitals.spO2)) ? (
            <Text style={styles.vitalVal}>SpO₂ {vitals.spO2}%</Text>
          ) : null}
        </View>
      ) : null}

      {/* 6. CARE PROGRESSION (Completed checkmarks, Current expanded, Future muted) */}
      <View style={styles.journeyProgressionBox}>
        {/* Current State Detail */}
        <View style={styles.currentStateRow}>
          <View style={styles.currentDot} />
          <View style={{ flex: 1 }}>
            <Text style={styles.currentStateTitle}>{careConfig.label}</Text>
            <Text style={styles.currentStateDesc}>{careConfig.description}</Text>
          </View>
        </View>

        {/* Next Step Milestone */}
        <View style={styles.nextStepRow}>
          <Text style={styles.nextStepLabel}>NEXT:</Text>
          <Text style={styles.nextStepText}>{careConfig.nextStep}</Text>
        </View>
      </View>

      {/* 7. PRIMARY ACTION */}
      {primaryAction ? (
        <View style={styles.actionRow}>
          <AppButton
            title={primaryAction.label}
            size="md"
            variant={primaryAction.variant || 'primary'}
            onPress={() => onExecuteAction && onExecuteAction(primaryAction.type)}
            isLoading={isActionLoading}
            style={styles.actionButton}
          />
        </View>
      ) : null}

      {/* 8. TECHNICAL AUDIT TRAIL TOGGLE */}
      <TouchableOpacity
        style={styles.auditToggle}
        onPress={() => setShowTechnicalAudit((prev) => !prev)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Toggle technical audit trail"
      >
        <AppIcon
          name={showTechnicalAudit ? 'chevron-up' : 'chevron-down'}
          size="xs"
          color={colors.textSecondary}
        />
        <Text style={styles.auditToggleText}>
          {showTechnicalAudit
            ? 'Hide Audit Trail'
            : `Audit Trail (${referral.statusHistory?.length || 0} events)`}
        </Text>
      </TouchableOpacity>

      {/* Expandable Technical History */}
      {showTechnicalAudit && (
        <View style={styles.auditList}>
          {(referral.statusHistory || []).map((entry, idx) => (
            <View key={`${entry.status}-${idx}`} style={styles.auditItem}>
              <Text style={styles.auditStatus}>{entry.status}</Text>
              <Text style={styles.auditTime}>
                {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {entry.changedBy}
              </Text>
              {entry.notes ? <Text style={styles.auditNotes}>{entry.notes}</Text> : null}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  activeCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs + 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateSubText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  patientInfoBlock: {
    marginTop: 2,
  },
  patientNameText: {
    ...typography.cardHeading,
    fontSize: 17,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  patientMetaText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 2,
  },
  routeOriginText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  routeDestText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  reasonBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: 2,
  },
  reasonLabel: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.textMuted,
    letterSpacing: 0.5,
  },
  reasonText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
    fontWeight: '500',
  },
  vitalsPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  vitalsLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  vitalVal: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  journeyProgressionBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  currentStateRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  currentDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primaryDark,
    marginTop: 4,
  },
  currentStateTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  currentStateDesc: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  nextStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    paddingTop: 3,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  nextStepLabel: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  nextStepText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  actionRow: {
    marginTop: spacing.xs,
  },
  actionButton: {
    minHeight: 44,
    width: '100%',
  },
  auditToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 4,
    marginTop: 2,
  },
  auditToggleText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  auditList: {
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    paddingLeft: spacing.sm,
    marginLeft: spacing.xs,
    gap: 6,
    paddingTop: 4,
  },
  auditItem: {
    gap: 1,
  },
  auditStatus: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  auditTime: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  auditNotes: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  // Completed styling (Lower visual weight)
  completedCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 3,
  },
  completedHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  completedTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  completedPatientName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  completedMetaText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  completedReasonText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  completedFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  completedRouteText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  completedDateText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  // Terminal rejected / cancelled
  terminalCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 3,
  },
  routeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
  },
  terminalReasonText: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textSecondary,
  },
});
