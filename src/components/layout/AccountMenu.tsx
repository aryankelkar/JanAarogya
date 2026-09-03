/**
 * Global Account Menu & Session Management Component.
 * Provides user identity summary, facility/catchment scope, language switcher, and secure sign-out.
 * Mobile renders as an accessible bottom sheet; Desktop renders as a clean dropdown menu.
 * Aligned with UI/UX Master Plan and Session Architecture.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../core/sessionStore';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { AppIcon } from '../icons/AppIcon';
import { colors, roleColors, spacing, typography, layout } from '../../core/theme';
import { LanguageCode, UserRole } from '../../types/domain';

export interface AccountMenuProps {
  style?: any;
}

export const AccountMenu: React.FC<AccountMenuProps> = ({ style }) => {
  const { t, i18n } = useTranslation();
  const { logout } = useAuth();
  const userName = useSessionStore((s) => s.userName) || 'Healthcare User';
  const role = (useSessionStore((s) => s.currentRole) || 'patient') as UserRole;
  const isOnline = useSessionStore((s) => s.isOnline);
  const catchment = useSessionStore((s) => s.assignedCatchment);
  const adminScope = useSessionStore((s) => s.administrativeScope);
  const facilityId = useSessionStore((s) => s.facilityId);
  const setLanguage = useSessionStore((s) => s.setLanguage);

  const [isOpen, setIsOpen] = useState(false);

  // Compute initials
  const initials = userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0].toUpperCase())
    .join('') || 'U';

  const roleAccent = roleColors[role] || roleColors.patient;

  const roleLabelMap: Record<UserRole, string> = {
    patient: t('auth.patientCardTitle', { defaultValue: 'Patient / नागरिक' }),
    asha: t('auth.ashaCardTitle', { defaultValue: 'ASHA Worker / आशा' }),
    doctor: t('auth.doctorCardTitle', { defaultValue: 'Doctor / डॉक्टर' }),
    chemist: t('roles.chemist', { defaultValue: 'Pharmacist / Chemist' }),
    admin: t('auth.adminRole', { defaultValue: 'Administrator / प्रशासक' }),
  };

  const handleLanguageChange = (lang: LanguageCode) => {
    i18n.changeLanguage(lang);
    setLanguage(lang);
  };

  const handleLogout = () => {
    setIsOpen(false);
    Alert.alert(
      t('auth.logoutConfirmTitle', { defaultValue: 'Sign Out' }),
      t('auth.logoutConfirmMsg', { defaultValue: 'Are you sure you want to sign out of Jan-Aarogya?' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('auth.logout', { defaultValue: 'Sign Out' }),
          style: 'destructive',
          onPress: async () => {
            await logout();
          },
        },
      ]
    );
  };

  return (
    <>
      <TouchableOpacity
        style={[styles.avatarButton, style]}
        onPress={() => setIsOpen(true)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`User menu for ${userName}`}
      >
        <View style={[styles.avatarCircle, { backgroundColor: roleAccent.light }]}>
          <Text style={[styles.avatarText, { color: roleAccent.text }]}>{initials}</Text>
        </View>
        <View
          style={[
            styles.onlineDot,
            { backgroundColor: isOnline ? colors.success : colors.warning },
          ]}
        />
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsOpen(false)}
        >
          <View style={styles.menuCard} onStartShouldSetResponder={() => true}>
            {/* Header: User & Role info */}
            <View style={styles.userHeader}>
              <View style={[styles.largeAvatar, { backgroundColor: roleAccent.light }]}>
                <Text style={[styles.largeAvatarText, { color: roleAccent.text }]}>{initials}</Text>
              </View>
              <View style={styles.userMeta}>
                <Text style={styles.userName} numberOfLines={1}>
                  {userName}
                </Text>
                <View style={styles.roleTag}>
                  <Text style={[styles.roleTagText, { color: roleAccent.primary }]}>
                    {roleLabelMap[role]}
                  </Text>
                </View>
                {catchment ? (
                  <Text style={styles.scopeText} numberOfLines={1}>
                    Catchment: {catchment}
                  </Text>
                ) : adminScope ? (
                  <Text style={styles.scopeText} numberOfLines={1}>
                    Scope: {adminScope}
                  </Text>
                ) : facilityId ? (
                  <Text style={styles.scopeText} numberOfLines={1}>
                    Facility ID: {facilityId}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity onPress={() => setIsOpen(false)} style={styles.closeBtn}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.divider} />

            {/* Language Switcher Section */}
            <View style={styles.sectionRow}>
              <Text style={styles.sectionLabel}>Language / भाषा</Text>
              <View style={styles.langPillGroup}>
                {(['en', 'hi', 'mr'] as LanguageCode[]).map((lang) => {
                  const isActive = i18n.language === lang;
                  const labelMap: Record<LanguageCode, string> = {
                    en: 'EN',
                    hi: 'हिंदी',
                    mr: 'मराठी',
                  };
                  return (
                    <TouchableOpacity
                      key={lang}
                      style={[styles.langChip, isActive && styles.langChipActive]}
                      onPress={() => handleLanguageChange(lang)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.langChipText, isActive && styles.langChipTextActive]}>
                        {labelMap[lang]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.divider} />

            {/* Sign Out Action */}
            <TouchableOpacity
              style={styles.signOutButton}
              onPress={handleLogout}
              activeOpacity={0.7}
            >
              <AppIcon name="logout" size="sm" color={colors.danger} />
              <Text style={styles.signOutText}>
                {t('auth.logout', { defaultValue: 'Sign Out' })}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  avatarButton: {
    position: 'relative',
    padding: 2,
  },
  avatarCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  avatarText: {
    fontSize: 13,
    fontWeight: '700',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  menuCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  userHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  largeAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
  },
  largeAvatarText: {
    fontSize: 17,
    fontWeight: '700',
  },
  userMeta: {
    flex: 1,
  },
  userName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  roleTag: {
    marginTop: 2,
  },
  roleTagText: {
    fontSize: 12,
    fontWeight: '600',
  },
  scopeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.md,
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionLabel: {
    ...typography.label,
    fontSize: 13,
    color: colors.textSecondary,
  },
  langPillGroup: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusPill,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  langChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
  },
  langChipActive: {
    backgroundColor: colors.primary,
  },
  langChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  langChipTextActive: {
    color: colors.textOnPrimary,
  },
  signOutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  signOutText: {
    ...typography.label,
    fontSize: 14,
    color: colors.dangerText,
    fontWeight: '700',
  },
});
