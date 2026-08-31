/**
 * Desktop & Laptop Top Navigation Bar for Jan-Aarogya.
 * Renders on viewports with width >= 768px (Tablet & Desktop).
 * Displays Brand, Role Badge, Navigation Links, Live Sync Pill, Language Switcher, User Chip, and Prominent Logout.
 * Aligned with Web/Laptop Responsive Specifications and UI/UX Master Plan.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../core/sessionStore';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { useSync } from '../../features/sync';
import { AppIcon } from '../icons/AppIcon';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { colors, spacing, typography, layout } from '../../core/theme';

export interface NavItem {
  id: string;
  label: string;
  iconName: any;
  onPress: () => void;
  isActive?: boolean;
}

interface DesktopNavbarProps {
  navItems?: NavItem[];
  activeTabId?: string;
  onSelectTab?: (id: string) => void;
}

export const DesktopNavbar: React.FC<DesktopNavbarProps> = ({
  navItems,
  activeTabId,
  onSelectTab,
}) => {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const session = useSessionStore();
  const { isOnline, isSyncing, pendingCount, conflictCount, triggerSync } = useSync();

  const [isLogoutModalVisible, setIsLogoutModalVisible] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const roleDisplayLabel =
    session.currentRole === 'patient'
      ? 'Patient Portal'
      : session.currentRole === 'asha'
      ? 'ASHA Field Console'
      : session.currentRole === 'doctor'
      ? 'Doctor Workstation'
      : 'Admin Console';

  const displayName = session.userName || (session.currentRole === 'patient' ? 'Patient' : 'Staff Member');
  const userIdentifier = session.activePatientId || session.userId || '';

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setIsLogoutModalVisible(false);
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <View style={styles.navbarWrapper}>
      <View style={styles.navbarContent}>
        {/* ========================================================= */}
        {/* 1. BRAND & PORTAL IDENTITY */}
        {/* ========================================================= */}
        <View style={styles.brandSection}>
          <View style={styles.logoBadge}>
            <AppIcon name="hospital" size="sm" color={colors.surface} />
          </View>
          <View style={styles.brandTextGroup}>
            <View style={styles.brandTitleRow}>
              <Text style={styles.brandTitle}>JAN-AAROGYA</Text>
              <View style={styles.roleTag}>
                <Text style={styles.roleTagText}>{roleDisplayLabel}</Text>
              </View>
            </View>
            <Text style={styles.brandSubtitle}>
              Government of Maharashtra • NHM Digital Health
            </Text>
          </View>
        </View>

        {/* ========================================================= */}
        {/* 2. DESKTOP NAVIGATION LINKS */}
        {/* ========================================================= */}
        {navItems && navItems.length > 0 && (
          <View style={styles.navLinksGroup}>
            {navItems.map((item) => {
              const isActive = activeTabId ? activeTabId === item.id : item.isActive;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.navLink, isActive && styles.navLinkActive]}
                  onPress={() => {
                    if (onSelectTab) onSelectTab(item.id);
                    item.onPress();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !!isActive }}
                  accessibilityLabel={item.label}
                >
                  <AppIcon
                    name={item.iconName}
                    size="sm"
                    color={isActive ? colors.primaryDark : colors.textSecondary}
                    focused={isActive}
                  />
                  <Text
                    style={[
                      styles.navLinkLabel,
                      isActive && styles.navLinkLabelActive,
                    ]}
                  >
                    {item.label}
                  </Text>
                  {isActive && <View style={styles.activeIndicatorBar} />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* ========================================================= */}
        {/* 3. RIGHT UTILITIES: SYNC, LANGUAGE, USER CHIP & LOGOUT */}
        {/* ========================================================= */}
        <View style={styles.rightSection}>
          {/* Sync Status Pill */}
          <TouchableOpacity
            style={[
              styles.syncPill,
              conflictCount > 0
                ? styles.syncPillDanger
                : !isOnline
                ? styles.syncPillWarning
                : styles.syncPillSuccess,
            ]}
            onPress={() => triggerSync()}
            accessibilityRole="button"
            accessibilityLabel="Sync status and manual trigger"
          >
            {isSyncing ? (
              <ActivityIndicator size="small" color={colors.primaryDark} style={{ marginRight: 4 }} />
            ) : (
              <AppIcon
                name={conflictCount > 0 ? 'conflict' : !isOnline ? 'offline' : 'sync'}
                size="xs"
                color={
                  conflictCount > 0
                    ? colors.dangerText
                    : !isOnline
                    ? colors.warningText
                    : colors.successText
                }
              />
            )}
            <Text
              style={[
                styles.syncPillText,
                conflictCount > 0
                  ? { color: colors.dangerText }
                  : !isOnline
                  ? { color: colors.warningText }
                  : { color: colors.successText },
              ]}
            >
              {isSyncing
                ? 'Syncing...'
                : conflictCount > 0
                ? `${conflictCount} Review`
                : !isOnline
                ? 'Offline'
                : pendingCount > 0
                ? `${pendingCount} Waiting`
                : '✓ Synced'}
            </Text>
          </TouchableOpacity>

          {/* Compact Language Switcher */}
          <View style={styles.langWrapper}>
            <LanguageSwitcher />
          </View>

          {/* User Identity Chip */}
          <View style={styles.userChip}>
            <View style={styles.userAvatar}>
              <AppIcon
                name={session.currentRole === 'doctor' ? 'hospital' : 'user'}
                size="xs"
                color={colors.primaryDark}
              />
            </View>
            <View style={styles.userMeta}>
              <Text style={styles.userName} numberOfLines={1}>
                {displayName}
              </Text>
              {userIdentifier ? (
                <Text style={styles.userIdText} numberOfLines={1}>
                  ID: {userIdentifier}
                </Text>
              ) : null}
            </View>
          </View>

          {/* ========================================================= */}
          {/* 4. HIGHLY PROMINENT LOGOUT BUTTON */}
          {/* ========================================================= */}
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() => setIsLogoutModalVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Log out of account"
          >
            <AppIcon name="logout" size="sm" color={colors.danger} />
            <Text style={styles.logoutButtonText}>
              {t('auth.logout', { defaultValue: 'Logout' })}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ========================================================= */}
      {/* 5. LOGOUT CONFIRMATION MODAL */}
      {/* ========================================================= */}
      <Modal
        visible={isLogoutModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsLogoutModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconBox}>
                <AppIcon name="logout" size="md" color={colors.danger} />
              </View>
              <Text style={styles.modalTitle}>
                {t('auth.logoutConfirmTitle', { defaultValue: 'Confirm Sign Out' })}
              </Text>
            </View>

            <Text style={styles.modalBodyText}>
              {t('auth.logoutConfirmMsg', {
                defaultValue:
                  'Are you sure you want to sign out? Your offline saved records remain safely stored on this device.',
              })}
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsLogoutModalVisible(false)}
                disabled={isLoggingOut}
                accessibilityRole="button"
                accessibilityLabel="Cancel sign out"
              >
                <Text style={styles.cancelBtnText} numberOfLines={1}>
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.confirmLogoutBtn, isLoggingOut && { opacity: 0.7 }]}
                onPress={handleConfirmLogout}
                disabled={isLoggingOut}
                accessibilityRole="button"
                accessibilityLabel="Confirm sign out"
              >
                {isLoggingOut ? (
                  <ActivityIndicator size="small" color={colors.surface} />
                ) : (
                  <>
                    <AppIcon name="logout" size="sm" color={colors.surface} />
                    <Text style={styles.confirmLogoutBtnText} numberOfLines={1}>
                      {t('auth.logout', { defaultValue: 'Sign Out' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  navbarWrapper: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    width: '100%',
    ...layout.cardShadow,
    zIndex: 100,
  },
  navbarContent: {
    maxWidth: 1280,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    minHeight: 64,
  },
  brandSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  logoBadge: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.primaryDark,
    justifyContent: 'center',
    alignItems: 'center',
  },
  brandTextGroup: {
    justifyContent: 'center',
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  brandTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    fontWeight: '800',
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  roleTag: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  roleTagText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  brandSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  navLinksGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginLeft: spacing.md,
  },
  navLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 4,
    borderRadius: layout.borderRadiusSm,
    position: 'relative',
    minHeight: 44,
  },
  navLinkActive: {
    backgroundColor: colors.primarySubtle,
  },
  navLinkLabel: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  navLinkLabelActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  activeIndicatorBar: {
    position: 'absolute',
    bottom: -8,
    left: spacing.sm,
    right: spacing.sm,
    height: 3,
    backgroundColor: colors.primaryDark,
    borderRadius: 2,
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    minHeight: 32,
  },
  syncPillSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
  },
  syncPillWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  syncPillDanger: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  syncPillText: {
    ...typography.captionBold,
    fontSize: 11,
    fontWeight: '700',
  },
  langWrapper: {
    maxWidth: 130,
  },
  userChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    minHeight: 40,
  },
  userAvatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userMeta: {
    justifyContent: 'center',
    maxWidth: 120,
  },
  userName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  userIdText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xs + 2,
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    minHeight: 44,
    minWidth: 44,
  },
  logoutButtonText: {
    ...typography.label,
    fontSize: 13,
    fontWeight: '700',
    color: colors.dangerText,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  modalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.dangerBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
  },
  modalBodyText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
    lineHeight: 22,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  cancelBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cancelBtnText: {
    ...typography.label,
    color: colors.textSecondary,
  },
  confirmLogoutBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md + 4,
    backgroundColor: colors.danger,
    borderRadius: layout.borderRadiusSm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmLogoutBtnText: {
    ...typography.label,
    color: colors.surface,
    fontWeight: '700',
  },
});
