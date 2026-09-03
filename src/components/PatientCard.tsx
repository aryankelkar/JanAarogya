/**
 * Reusable Patient Card Component for Patient Registry and Search.
 * Highly scannable layout designed for rapid identification in the field.
 * Optimized for one-handed mobile use and outdoor legibility.
 * Aligned with Design.md §4, UI/UX Master Plan, and Icon System Specs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Patient } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

interface PatientCardProps {
  patient: Patient;
  onPress: (patient: Patient) => void;
  isSynced?: boolean;
  careStatus?: 'up_to_date' | 'missed_followup' | 'stalled_referral' | 'high_risk';
}

export const PatientCard: React.FC<PatientCardProps> = ({
  patient,
  onPress,
  isSynced = true,
  careStatus = 'up_to_date',
}) => {
  const { t } = useTranslation();
  const d = patient?.demographics || ({} as any);
  const fName = String(d.firstName || (patient as any)?.first_name || (patient as any)?.firstName || '').trim();
  const lName = String(d.lastName || (patient as any)?.last_name || (patient as any)?.lastName || '').trim();
  const fullName = `${fName} ${lName}`.trim() || 'Patient';
  const age = d.age ?? (patient as any)?.age ?? '--';
  const gender = String(d.gender || (patient as any)?.gender || 'other').trim();
  const genderLabel = gender ? (gender.charAt(0).toUpperCase() + gender.slice(1)) : 'Other';
  const village = d.village || (patient as any)?.village || 'Village';
  const patientId = patient?.patientIdentifier || (patient?.id?.startsWith('pat_') ? 'JA-PAT-' + patient.id.replace('pat_', '').substring(0, 6).toUpperCase() : 'JA-PAT-PENDING');

  const initials = `${fName.charAt(0) || 'P'}${lName.charAt(0) || ''}`.toUpperCase();

  const getStatusBadge = () => {
    if (!isSynced) {
      return {
        label: t('common.pendingSync', { defaultValue: 'Saved Locally' }),
        variant: 'warning' as const,
      };
    }
    if (careStatus === 'missed_followup') {
      return {
        label: '🔴 Overdue Visit',
        variant: 'error' as const,
      };
    }
    if (careStatus === 'stalled_referral') {
      return {
        label: '🟠 Stalled Referral',
        variant: 'warning' as const,
      };
    }
    if (careStatus === 'high_risk') {
      return {
        label: '🔴 High Risk',
        variant: 'error' as const,
      };
    }
    return {
      label: '✓ Up to date',
      variant: 'success' as const,
    };
  };

  const badge = getStatusBadge();

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      style={styles.card}
      onPress={() => onPress(patient)}
      accessibilityRole="button"
      accessibilityLabel={`Patient ${fullName}, Age ${age}, Gender ${genderLabel}, Village ${village}, ID ${patientId}`}
    >
      <View style={styles.topRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>

        <View style={styles.infoContainer}>
          <Text style={styles.name} numberOfLines={1}>
            {fullName}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {age} {t('common.years', { defaultValue: 'yrs' })} · {genderLabel} · {village}
          </Text>
        </View>

        <StatusBadge label={badge.label} variant={badge.variant} size="sm" />
      </View>

      <View style={styles.bottomRow}>
        <View style={styles.idBadge}>
          <AppIcon name="shield" size="xs" color={colors.primaryDark} />
          <Text style={styles.idText}>{patientId}</Text>
        </View>

        <View style={styles.openRow}>
          <Text style={styles.openText}>View Profile</Text>
          <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm,
    ...layout.cardShadow,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
  },
  avatarText: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.primaryDark,
    fontWeight: '800',
  },
  infoContainer: {
    flex: 1,
    marginRight: spacing.xs,
  },
  name: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  meta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs + 2,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
  },
  idBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
  },
  idText: {
    ...typography.captionBold,
    color: colors.textPrimary,
    fontSize: 11,
  },
  openRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  openText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 12,
  },
});
