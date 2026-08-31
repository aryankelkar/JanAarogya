/**
 * Production-Grade Application Header System.
 * Supports 3 standardized header types:
 * - Type A: Application Header (Post-login with Brand/Title, compact Sync badge, and Account avatar menu)
 * - Type B: Page Header (Navigational sub-screens with Back button, Title, Subtitle, and contextual actions)
 * - Type C: Authentication Header (Login screens with Back button, Role emblem, and Subtitle)
 * Aligned with UI/UX Master Plan and Section #2 Header System.
 */

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { SyncStatusBadge } from '../SyncStatusBar';
import { AccountMenu } from './AccountMenu';
import { colors, spacing, typography, layout } from '../../core/theme';

export type HeaderVariant = 'app' | 'page' | 'auth';

interface AppHeaderProps {
  title?: string;
  subtitle?: string;
  variant?: HeaderVariant;
  onBack?: () => void;
  backAccessibilityLabel?: string;
  showSyncStatus?: boolean;
  showAccountMenu?: boolean;
  roleIcon?: AppIconName;
  roleIconColor?: string;
  roleIconBg?: string;
  rightAction?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  title,
  subtitle,
  variant = 'page',
  onBack,
  backAccessibilityLabel = 'Go back',
  showSyncStatus = false,
  showAccountMenu = false,
  roleIcon,
  roleIconColor = colors.primary,
  roleIconBg = colors.primarySubtle,
  rightAction,
  style,
}) => {
  // If variant is 'app' or explicitly requested, enable sync & account menu defaults
  const shouldShowSync = showSyncStatus || variant === 'app';
  const shouldShowAccount = showAccountMenu || variant === 'app';

  return (
    <View style={[styles.header, style]}>
      {/* Left Slot: Back Button or Brand Emblem */}
      {onBack ? (
        <View style={styles.leftSlot}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={backAccessibilityLabel}
          >
            <AppIcon name="chevron-back" size="sm" color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      ) : roleIcon ? (
        <View style={styles.leftSlot}>
          <View style={[styles.roleIconBox, { backgroundColor: roleIconBg }]}>
            <AppIcon name={roleIcon} size="xs" color={roleIconColor} />
          </View>
        </View>
      ) : null}

      {/* Center Slot: Title & Subtitle */}
      <View style={[styles.titleContainer, onBack ? styles.titleWithBack : null]}>
        {title ? (
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {/* Right Slot: Sync Status + Account Avatar + Custom Actions */}
      <View style={styles.rightSlot}>
        {shouldShowSync ? <SyncStatusBadge style={styles.syncBadge} /> : null}
        {rightAction || null}
        {shouldShowAccount ? <AccountMenu style={styles.accountMenu} /> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  leftSlot: {
    marginRight: spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: layout.borderRadiusSm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  roleIconBox: {
    width: 32,
    height: 32,
    borderRadius: layout.borderRadiusSm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  titleWithBack: {
    paddingLeft: spacing.xxs,
  },
  title: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
  },
  syncBadge: {
    marginRight: spacing.xxs,
  },
  accountMenu: {
    marginLeft: spacing.xxs,
  },
});
