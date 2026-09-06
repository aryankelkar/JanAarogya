/**
 * Production-Grade Authentication Shell.
 * Provides a responsive, centered, well-proportioned layout (maxWidth: 480px) for all role logins.
 * Eliminates excess vertical whitespace while ensuring optimal keyboard and focus handling.
 * Aligned with UI/UX Master Plan and Section #3 Authentication Shell Standards.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { JanAarogyaLogo } from '../branding';
import { colors, roleColors, spacing, typography, layout } from '../../core/theme';
import { MAX_AUTH_WIDTH } from '../../core/responsive';
import { UserRole } from '../../types/domain';

export interface AuthShellProps {
  role?: UserRole;
  title: string;
  subtitle?: string;
  roleIcon?: AppIconName;
  onBack: () => void;
  error?: string | null;
  footer?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export const AuthShell: React.FC<AuthShellProps> = ({
  role = 'patient',
  title,
  subtitle,
  roleIcon = 'user',
  onBack,
  error,
  footer,
  children,
  style,
}) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const roleAccent = roleColors[role] || roleColors.patient;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 40 : 0}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + spacing.sm,
            paddingBottom: insets.bottom + spacing.lg,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={Platform.OS !== 'web' ? () => import('react-native').then(rn => rn.Keyboard.dismiss()) : undefined}
          style={{ width: '100%', alignItems: 'center' }}
        >
          <View style={[styles.cardContainer, style]}>
          {/* Top Navigation Bar */}
          <View style={styles.topNavRow}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={onBack}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Go back to role selection"
            >
              <AppIcon name="chevron-back" size="sm" color={colors.textPrimary} />
              <Text style={styles.backText}>{t('common.back', { defaultValue: 'Back' })}</Text>
            </TouchableOpacity>

            <View style={styles.brandBadge}>
              <JanAarogyaLogo size={18} decorative />
              <Text style={styles.brandName}>{t('appName')}</Text>
            </View>
          </View>

          {/* Hero Header */}
          <View style={styles.heroSection}>
            <JanAarogyaLogo size={60} style={styles.heroLogo} />
            <View style={[styles.roleEmblem, { backgroundColor: roleAccent.subtle, borderColor: roleAccent.border }]}>
              <AppIcon name={roleIcon} size="xs" color={roleAccent.primary} />
              <Text style={[styles.roleText, { color: roleAccent.primary }]}>
                {role.toUpperCase()}
              </Text>
            </View>
            <Text style={styles.titleText}>{title}</Text>
            {subtitle ? <Text style={styles.subtitleText}>{subtitle}</Text> : null}
          </View>

          {/* Inline Error Alert */}
          {error ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <AppIcon name="warning" size="sm" color={colors.danger} />
              <Text style={styles.errorBannerText}>{error}</Text>
            </View>
          ) : null}

          {/* Form Content Area */}
          <View style={styles.formSurface}>{children}</View>

          {/* Footer Slot */}
          {footer ? <View style={styles.footerContainer}>{footer}</View> : null}
        </View>
      </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  cardContainer: {
    width: '100%',
    maxWidth: MAX_AUTH_WIDTH,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md + 4,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  topNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingRight: spacing.sm,
    gap: 2,
  },
  backText: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.textPrimary,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  brandName: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryText,
    letterSpacing: 0.5,
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  heroLogo: {
    marginBottom: spacing.xs,
  },
  roleEmblem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    gap: 4,
    marginBottom: spacing.xs,
    borderWidth: 1,
  },
  roleText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  titleText: {
    ...typography.pageTitle,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  subtitleText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    gap: spacing.xs,
  },
  errorBannerText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.dangerText,
    flex: 1,
  },
  formSurface: {
    width: '100%',
  },
  footerContainer: {
    marginTop: spacing.md,
    alignItems: 'center',
  },
});
