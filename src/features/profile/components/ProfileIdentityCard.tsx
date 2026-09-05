/**
 * Compact Role-Aware Identity & Context Hero Card — Version 3.1.
 *
 * Combines Clinician/Patient Identity with Jurisdictional Context into a single
 * sleek, space-efficient card (~90px height) preventing vertical sprawl.
 *
 * Aligned with Design.md §4, PRD.md §13, and Profile 3.0 Specs.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { UserRole } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface ProfileIdentityCardProps {
  displayName: string;
  role: UserRole;
  roleTitle: string;
  isVerified?: boolean;
  identifier?: string;
  contextTag?: string;
  secondaryTag?: string;
  onCopyIdentifier?: () => void;
}

export const ProfileIdentityCard: React.FC<ProfileIdentityCardProps> = ({
  displayName,
  role,
  roleTitle,
  isVerified = true,
  identifier,
  contextTag,
  secondaryTag,
  onCopyIdentifier,
}) => {
  const { t } = useTranslation();

  const getRoleIcon = () => {
    switch (role) {
      case 'doctor':
        return 'hospital';
      case 'asha':
        return 'nav-care';
      case 'admin':
        return 'settings';
      case 'patient':
      default:
        return 'nav-patients';
    }
  };

  const localizedRoleTitle = t(`roles.${role}`, { defaultValue: roleTitle });

  const rawId = identifier?.trim();
  const displayId = rawId && rawId.length > 0
    ? rawId.length > 16 && rawId.includes('-')
      ? `${role === 'patient' ? 'PAT' : 'STF'}-${rawId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`
      : rawId
    : undefined;

  return (
    <View style={styles.card}>
      <View style={styles.contentRow}>
        {/* 1. Proportional Avatar Circle */}
        <View style={styles.avatarCircle}>
          <AppIcon name={getRoleIcon()} size="md" color={colors.primaryDark} />
        </View>

        {/* 2. Identity Text Details */}
        <View style={styles.infoCol}>
          <View style={styles.nameRow}>
            <Text style={styles.nameText} numberOfLines={1}>
              {displayName}
            </Text>
            {isVerified ? (
              <StatusBadge label={t('profile.verified', { defaultValue: 'VERIFIED' })} variant="success" size="sm" />
            ) : null}
          </View>

          <Text style={styles.roleText}>{localizedRoleTitle}</Text>

          {/* Context & Identifier Tags Row */}
          <View style={styles.tagsRow}>
            {displayId ? (
              <TouchableOpacity
                style={styles.identifierBadge}
                onPress={onCopyIdentifier}
                activeOpacity={onCopyIdentifier ? 0.7 : 1}
                disabled={!onCopyIdentifier}
                accessibilityRole={onCopyIdentifier ? 'button' : 'text'}
                accessibilityLabel={`${role === 'patient' ? t('patient.myId', { defaultValue: 'Patient ID' }) : t('profile.staffId', { defaultValue: 'Staff ID' })} ${displayId}`}
              >
                <Text style={styles.identifierLabel}>
                  {role === 'patient'
                    ? t('patient.myId', { defaultValue: 'Patient ID' })
                    : t('profile.staffId', { defaultValue: 'Staff ID' })}
                  :{' '}
                  <Text style={styles.identifierValue}>{displayId}</Text>
                </Text>
              </TouchableOpacity>
            ) : role !== 'patient' ? (
              <View style={styles.unavailableBadge}>
                <Text style={styles.unavailableBadgeText}>Staff ID: Unavailable</Text>
              </View>
            ) : null}

            {contextTag ? (
              <View style={styles.contextBadge}>
                <Text style={styles.contextText} numberOfLines={1}>
                  {contextTag}
                </Text>
              </View>
            ) : null}

            {secondaryTag ? (
              <View style={styles.contextBadge}>
                <Text style={styles.contextText} numberOfLines={1}>
                  {secondaryTag}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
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
    ...layout.cardShadow,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
  },
  infoCol: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nameText: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    fontWeight: '700',
    flex: 1,
  },
  roleText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  identifierBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  identifierLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  identifierValue: {
    color: colors.textPrimary,
    fontWeight: '700',
  },
  contextBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  contextText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  unavailableBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unavailableBadgeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
});
