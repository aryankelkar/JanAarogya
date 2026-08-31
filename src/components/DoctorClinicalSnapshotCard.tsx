/**
 * Doctor Unified Clinical Snapshot Card Component.
 *
 * Implements Phase 27 from Jan-Aarogya 10.0:
 * Provides a unified 360-degree Clinical Snapshot for the Medical Officer.
 * Consolidates:
 *   - Reason for Referral / Chief Complaint
 *   - Latest Vitals & Triage Tier
 *   - Longitudinal History
 *   - Diagnostic Lab Results (Pending / Reviewed)
 *   - Active Prescriptions
 *   - Care Gaps / Overdue Follow-ups
 *   - Next Clinical Action
 *
 * Aligned with UI/UX 5.0 and Clinical Safety Standards.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Patient, Vitals, Referral, DiagnosticOrder, Prescription } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppButton } from './AppButton';
import { colors, spacing, typography, layout } from '../core/theme';

interface DoctorClinicalSnapshotCardProps {
  patient: Patient;
  latestVitals?: Vitals | null;
  activeReferral?: Referral | null;
  diagnosticOrders?: DiagnosticOrder[];
  activePrescriptions?: Prescription[];
  careGapsCount?: number;
  onStartConsultationPress?: () => void;
  onViewTimelinePress?: () => void;
}

export const DoctorClinicalSnapshotCard: React.FC<DoctorClinicalSnapshotCardProps> = ({
  patient,
  latestVitals,
  activeReferral,
  diagnosticOrders = [],
  activePrescriptions = [],
  careGapsCount = 0,
  onStartConsultationPress,
  onViewTimelinePress,
}) => {
  const { t } = useTranslation();

  const rxCount = activePrescriptions.reduce((acc, rx) => acc + (rx.items?.length || 0), 0);
  const pendingResults = diagnosticOrders.filter((d) => d.status === 'RESULT_AVAILABLE');

  return (
    <View style={styles.container}>
      {/* Header: Patient Identity & Triage Status */}
      <View style={styles.headerRow}>
        <View style={styles.identityCol}>
          <Text style={styles.patientNameText}>
            {patient.demographics.firstName} {patient.demographics.lastName}
          </Text>
          <Text style={styles.patientMetaText}>
            {patient.demographics.age}y · {patient.demographics.gender.toUpperCase()} · {patient.demographics.village} · {patient.patientIdentifier || patient.id}
          </Text>
        </View>

        {activeReferral ? (
          <StatusBadge
            label={(activeReferral.urgency || 'routine').toUpperCase()}
            variant={activeReferral.urgency === 'emergency' ? 'error' : activeReferral.urgency === 'urgent' ? 'warning' : 'info'}
            size="sm"
          />
        ) : null}
      </View>

      {/* Referral Reason / Chief Complaint */}
      {activeReferral?.reason ? (
        <View style={styles.reasonBox}>
          <Text style={styles.reasonLabel}>{t('doctor.referralReason', { defaultValue: 'Reason for Referral:' })}</Text>
          <Text style={styles.reasonText}>{activeReferral.reason}</Text>
        </View>
      ) : null}

      {/* Clinical Grid */}
      <View style={styles.gridContainer}>
        {/* 1. Latest Vitals */}
        <View style={styles.gridCell}>
          <Text style={styles.cellLabel}>{t('doctor.latestVitals', { defaultValue: 'Latest Vitals' })}</Text>
          <Text style={styles.cellValue}>
            {latestVitals?.systolicBp && latestVitals?.diastolicBp
              ? `${latestVitals.systolicBp}/${latestVitals.diastolicBp} mmHg`
              : 'None'}
          </Text>
          <Text style={styles.cellSub}>
            Pulse: {latestVitals?.heartRate || '—'} · SpO₂: {latestVitals?.spO2 ? `${latestVitals.spO2}%` : '—'}
          </Text>
        </View>

        {/* 2. Active Medications */}
        <View style={styles.gridCell}>
          <Text style={styles.cellLabel}>{t('doctor.activeRx', { defaultValue: 'Active Rx' })}</Text>
          <Text style={styles.cellValue}>{rxCount} {t('doctor.medicines', { defaultValue: 'medicines' })}</Text>
          <Text style={styles.cellSub}>
            {activePrescriptions.length > 0 ? 'Active regimens' : 'No active Rx'}
          </Text>
        </View>

        {/* 3. Diagnostic Results */}
        <View style={styles.gridCell}>
          <Text style={styles.cellLabel}>{t('doctor.diagnostics', { defaultValue: 'Diagnostics' })}</Text>
          <Text
            style={[
              styles.cellValue,
              pendingResults.length > 0 && { color: colors.warning },
            ]}
          >
            {pendingResults.length > 0
              ? `${pendingResults.length} Result Available`
              : `${diagnosticOrders.length} Ordered`}
          </Text>
          <Text style={styles.cellSub}>
            {pendingResults.length > 0 ? pendingResults[0].testName : 'All up to date'}
          </Text>
        </View>

        {/* 4. Care Continuity & Gaps */}
        <View style={styles.gridCell}>
          <Text style={styles.cellLabel}>{t('doctor.careGaps', { defaultValue: 'Care Gaps' })}</Text>
          <Text
            style={[
              styles.cellValue,
              careGapsCount > 0 && { color: colors.danger },
            ]}
          >
            {careGapsCount > 0 ? `${careGapsCount} Overdue` : '✓ Resolved'}
          </Text>
          <Text style={styles.cellSub}>
            {careGapsCount > 0 ? 'Needs attention' : 'No overdue visits'}
          </Text>
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionRow}>
        {onStartConsultationPress && (
          <AppButton
            title={t('doctor.startConsultation', { defaultValue: 'Start Consultation' })}
            variant="primary"
            size="md"
            onPress={onStartConsultationPress}
            style={{ flex: 1.5 }}
          />
        )}
        {onViewTimelinePress && (
          <AppButton
            title={t('doctor.viewTimeline', { defaultValue: 'Timeline' })}
            variant="outline"
            size="md"
            onPress={onViewTimelinePress}
            style={{ flex: 1 }}
          />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...layout.shadowSm,
    marginVertical: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  identityCol: {
    flex: 1,
    marginRight: spacing.sm,
  },
  patientNameText: {
    ...typography.sectionHeading,
    color: colors.textPrimary,
    fontSize: 18,
  },
  patientMetaText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  reasonBox: {
    backgroundColor: colors.primarySubtle,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    padding: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.sm,
  },
  reasonLabel: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  reasonText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontSize: 13,
    marginTop: 2,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  gridCell: {
    flex: 1,
    minWidth: '47%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cellLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontSize: 11,
  },
  cellValue: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 14,
    marginVertical: 2,
  },
  cellSub: {
    ...typography.captionMedium,
    color: colors.textMuted,
    fontSize: 11,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
});
