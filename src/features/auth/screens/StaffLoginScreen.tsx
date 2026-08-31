/**
 * Healthcare Staff Login Screen.
 * Authenticates authorized doctors, ASHA workers, and administrators via Supabase Auth.
 * Role, facility, and operational catchment are derived authoritatively from public.profiles.
 * Aligned with Architecture.md §6, PRD.md §2, and Production Authentication Specs.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppButton } from '../../../components/AppButton';
import { useAuth } from '../hooks/useAuth';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface StaffLoginScreenProps {
  onBack: () => void;
}

export const StaffLoginScreen: React.FC<StaffLoginScreenProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { loginWithEmail, isLoading, authError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isForgotModalVisible, setIsForgotModalVisible] = useState(false);

  const handleSignIn = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setLocalError(t('auth.enterEmailAndPassword', { defaultValue: 'Enter your email address and password.' }));
      return;
    }

    setLocalError(null);
    logger.info('StaffLoginScreen', 'Authenticating staff member', { email: cleanEmail });

    // Note: Staff role is derived authoritatively from database profile on server
    await loginWithEmail({ email: cleanEmail, password });
  };

  const displayError = localError || authError;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top Bar with Back Button */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Go back to access selection"
        >
          <AppIcon name="chevron-back" size="sm" color={colors.textPrimary} />
          <Text style={styles.backButtonText}>{t('common.back', { defaultValue: 'Back' })}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={Platform.OS !== 'web' ? () => import('react-native').then(rn => rn.Keyboard.dismiss()) : undefined}
          style={{ width: '100%', alignItems: 'center' }}
        >
        <View style={styles.headerSection}>
          <View style={styles.iconCircle}>
            <AppIcon name="medical" size="md" color={colors.primary} />
          </View>
          <Text style={styles.title}>
            {t('auth.staffTitle', { defaultValue: 'Healthcare Staff' })}
          </Text>
          <Text style={styles.subtitle}>
            {t('auth.staffSubtitle', {
              defaultValue: 'Sign in with your authorized Jan-Aarogya account.',
            })}
          </Text>
        </View>

        {/* Credentials Form Card */}
        <View style={styles.formCard}>
          <AppTextInput
            label={t('auth.staffEmailLabel', { defaultValue: 'Official Email ID' })}
            placeholder={t('auth.staffEmailPlaceholder', { defaultValue: 'doctor@hospital.gov.in' })}
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              if (localError) setLocalError(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isLoading}
          />

          <View style={styles.passwordContainer}>
            <AppTextInput
              label={t('auth.staffPasswordLabel', { defaultValue: 'Password' })}
              placeholder={t('auth.staffPasswordPlaceholder', { defaultValue: '••••••••' })}
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (localError) setLocalError(null);
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isLoading}
            />
            <TouchableOpacity
              style={styles.eyeToggle}
              onPress={() => setShowPassword((prev) => !prev)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            >
              <AppIcon
                name={showPassword ? 'eye-off' : 'eye'}
                size="sm"
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          </View>

          {/* Inline Error Message */}
          {Boolean(displayError) && (
            <View style={styles.errorRow}>
              <AppIcon name="danger" size="xs" color={colors.danger} style={styles.errorIcon} />
              <Text style={styles.errorText}>{displayError}</Text>
            </View>
          )}

          {/* Forgot Password Action */}
          <View style={styles.forgotRow}>
            <TouchableOpacity
              style={styles.forgotBtn}
              onPress={() => setIsForgotModalVisible(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Forgot password help"
            >
              <Text style={styles.forgotText}>
                {t('auth.forgotPassword', { defaultValue: 'Forgot password?' })}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Primary CTA */}
          <AppButton
            title={isLoading ? t('auth.signingIn', { defaultValue: 'Authenticating...' }) : t('auth.signInBtn', { defaultValue: 'Sign In' })}
            onPress={handleSignIn}
            isLoading={isLoading}
            style={styles.submitBtn}
          />

          {/* Security & Access Reassurance Footer */}
          <View style={styles.footerNoteRow}>
            <AppIcon name="shield" size="xs" color={colors.textMuted} style={styles.footerNoteIcon} />
            <Text style={styles.footerNoteText}>
              {t('auth.needAccessFooter', {
                defaultValue: 'Need access? Contact your facility administrator.',
              })}
            </Text>
          </View>
        </View>
        </TouchableOpacity>
      </ScrollView>

      {/* Forgot Password Modal */}
      <Modal
        visible={isForgotModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsForgotModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <View style={styles.modalIconBadge}>
                <AppIcon name="lock" size="sm" color={colors.primary} />
              </View>
              <Text style={styles.modalTitle}>
                {t('auth.forgotPassword', { defaultValue: 'Forgot password?' })}
              </Text>
            </View>

            <Text style={styles.modalBody}>
              {t('auth.forgotPasswordInfo', {
                defaultValue:
                  'Please contact your Sub-District or Block Health Administrator to reset your staff credentials.',
              })}
            </Text>

            <AppButton
              title={t('auth.close', { defaultValue: 'Close' })}
              onPress={() => setIsForgotModalVisible(false)}
              style={styles.modalButton}
            />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: spacing.xs,
  },
  backButtonText: {
    ...typography.bodyMedium,
    fontWeight: '600',
    color: colors.textPrimary,
    marginLeft: 2,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
  },
  headerSection: {
    alignItems: 'flex-start',
    marginBottom: spacing.xl,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.displayHeader,
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  subtitle: {
    ...typography.bodyLarge,
    fontSize: 15,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  formCard: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  passwordContainer: {
    position: 'relative',
  },
  eyeToggle: {
    position: 'absolute',
    right: 12,
    top: 36,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  errorIcon: {
    marginRight: spacing.xs,
  },
  errorText: {
    ...typography.caption,
    color: colors.dangerText,
    fontSize: 12,
    flex: 1,
  },
  forgotRow: {
    alignItems: 'flex-end',
    marginBottom: spacing.lg,
    marginTop: -spacing.xs,
  },
  forgotBtn: {
    minHeight: 44,
    justifyContent: 'center',
  },
  forgotText: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  submitBtn: {
    minHeight: 48,
  },
  footerNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.lg,
  },
  footerNoteIcon: {
    marginRight: spacing.xs,
  },
  footerNoteText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 400,
    ...layout.cardShadow,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalBody: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    lineHeight: 22,
    marginBottom: spacing.lg,
  },
  modalButton: {
    width: '100%',
  },
});
