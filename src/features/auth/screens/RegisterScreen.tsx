/**
 * Registration screen for new user profiles.
 * Aligned with Architecture.md §6 and Design.md §4.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth';
import { UserRole, LanguageCode } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { SyncStatusBar } from '../../../components/SyncStatusBar';

interface RegisterScreenProps {
  onNavigateToLogin: () => void;
}

export const RegisterScreen: React.FC<RegisterScreenProps> = ({ onNavigateToLogin }) => {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { register, isLoading, authError } = useAuth();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('asha');
  const [language, setLanguage] = useState<LanguageCode>(
    (i18n.language as LanguageCode) || 'en'
  );

  const handleRegister = async () => {
    const success = await register({
      name,
      phone,
      role,
      language,
    });
    if (success) {
      i18n.changeLanguage(language);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.keyboardContainer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >

      <SyncStatusBar />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.card}>
          <Text style={styles.title}>{t('auth.registerTitle')}</Text>

          {Boolean(authError) && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{authError}</Text>
            </View>
          )}

          <AppTextInput
            label={t('auth.nameLabel')}
            placeholder="e.g. Sunita Devi"
            value={name}
            onChangeText={setName}
          />

          <AppTextInput
            label={t('auth.phoneLabel')}
            placeholder="e.g. 9876543210"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />

          {/* Role Selection */}
          <Text style={styles.sectionLabel}>{t('auth.selectRole')}</Text>
          <View style={styles.roleRow}>
            {(['asha', 'patient', 'doctor', 'admin'] as UserRole[]).map((r) => {
              const active = role === r;
              return (
                <TouchableOpacity
                  key={r}
                  style={[styles.roleChip, active && styles.roleChipActive]}
                  onPress={() => setRole(r)}
                  accessibilityRole="button"
                  accessibilityLabel={`Role ${t(`roles.${r}`)}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.roleChipText, active && styles.roleChipTextActive]}>
                    {t(`roles.${r}`)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Language Selection */}
          <Text style={styles.sectionLabel}>Language / भाषा / भाषा</Text>
          <View style={styles.roleRow}>
            {[
              { code: 'en' as LanguageCode, label: 'English' },
              { code: 'hi' as LanguageCode, label: 'हिंदी (Hindi)' },
              { code: 'mr' as LanguageCode, label: 'मराठी (Marathi)' },
            ].map((lang) => {
              const active = language === lang.code;
              return (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.roleChip, active && styles.roleChipActive]}
                  onPress={() => {
                    setLanguage(lang.code);
                    i18n.changeLanguage(lang.code);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Language ${lang.label}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.roleChipText, active && styles.roleChipTextActive]}>
                    {lang.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <AppButton
            title={t('auth.registerButton')}
            onPress={handleRegister}
            isLoading={isLoading}
            style={styles.submitButton}
          />

          <TouchableOpacity
            style={styles.switchAuthMode}
            onPress={onNavigateToLogin}
            accessibilityRole="button"
            accessibilityLabel={t('auth.haveAccount')}
          >
            <Text style={styles.switchAuthModeText}>{t('auth.haveAccount')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginTop: spacing.md,
  },
  title: {
    ...typography.titleLarge,
    marginBottom: spacing.md,
  },
  sectionLabel: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  roleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  roleChip: {
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  roleChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  roleChipText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  roleChipTextActive: {
    color: colors.textOnPrimary,
  },
  errorBanner: {
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  errorBannerText: {
    ...typography.caption,
    color: colors.danger,
    fontWeight: '600',
  },
  submitButton: {
    marginTop: spacing.sm,
  },
  switchAuthMode: {
    minHeight: layout.minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.md,
  },
  switchAuthModeText: {
    ...typography.bodyMedium,
    color: colors.primary,
    fontWeight: '600',
  },
});
