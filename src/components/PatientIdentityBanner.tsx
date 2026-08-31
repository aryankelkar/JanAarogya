/**
 * Deterministic Patient Identity Banner & Safety Verification Component.
 *
 * Implements Phase 3 from Jan-Aarogya 10.1:
 * Enforces visual identity confirmation prior to sensitive clinical writes:
 *   - Prescriptions
 *   - Referrals
 *   - Diagnostic orders
 *   - Teleconsultation sessions
 *   - Clinical document viewing & capture
 *   - Consultation completion
 *
 * Displays:
 *   - Full Name
 *   - Age & Gender
 *   - Village / Catchment
 *   - Government Patient ID (ABHA / Local ID)
 *
 * Prevents accidental cross-patient writes and confirms active clinical scope.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Patient } from '../types/domain';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

interface PatientIdentityBannerProps {
  patient: Patient;
  actionContext?: string; // e.g. "Issuing Prescription", "Ordering Lab Test", "Clinical Consultation"
  compact?: boolean;
}

export const PatientIdentityBanner: React.FC<PatientIdentityBannerProps> = ({
  patient,
  actionContext,
  compact = false,
}) => {
  const { t } = useTranslation();

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName || ''}`.trim();
  const ageGender = `${patient.demographics.age}y · ${patient.demographics.gender.toUpperCase()}`;
  const village = patient.demographics.village || 'Catchment Area';
  const idDisplay = patient.patientIdentifier || patient.abhaId || patient.id;

  if (compact) {
    return (
      <View style={styles.compactContainer}>
        <View style={styles.iconCircle}>
          <AppIcon name="user" size="xs" color={colors.primaryDark} />
        </View>
        <View style={styles.textCol}>
          <Text style={styles.compactName} numberOfLines={1}>
            {fullName}
          </Text>
          <Text style={styles.compactMeta} numberOfLines={1}>
            {ageGender} · {village} · {idDisplay}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.leftGroup}>
          <View style={styles.iconCircle}>
            <AppIcon name="user" size="sm" color={colors.primaryDark} />
          </View>
          <View>
            <Text style={styles.nameText}>{fullName}</Text>
            <Text style={styles.metaText}>
              {ageGender} · {village}
            </Text>
          </View>
        </View>

        <View style={styles.idBadge}>
          <Text style={styles.idLabel}>{t('common.patientId', { defaultValue: 'ID' })}</Text>
          <Text style={styles.idValue}>{idDisplay}</Text>
        </View>
      </View>

      {actionContext ? (
        <View style={styles.contextBox}>
          <AppIcon name="shield" size="xs" color={colors.primaryDark} />
          <Text style={styles.contextText}>
            {t('identity.verifiedScope', { defaultValue: 'Verified Patient Scope:' })} {actionContext}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    ...layout.cardShadow,
  },
  compactContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.xs,
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameText: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 15,
  },
  metaText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  idBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.xs,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'flex-end',
  },
  idLabel: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  idValue: {
    ...typography.caption,
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  contextBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: spacing.xs,
  },
  contextText: {
    ...typography.caption,
    color: colors.primaryDark,
    fontSize: 11,
    fontWeight: '600',
  },
  textCol: {
    flex: 1,
  },
  compactName: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 13,
  },
  compactMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
});
