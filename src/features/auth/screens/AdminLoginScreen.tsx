/**
 * Protected Administrator Login Screen.
 * Uses AuthShell, PasswordInput, AppTextInput, and AppButton.
 * Aligned with UI/UX Master Plan and Admin Security Standards.
 */

import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppTextInput } from '../../../components/AppTextInput';
import { PasswordInput } from '../../../components/PasswordInput';
import { AppButton } from '../../../components/AppButton';
import { AuthShell } from '../../../components/layout/AuthShell';
import { useAuth } from '../hooks/useAuth';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface AdminLoginScreenProps {
  onBack: () => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const { loginAsAdmin, isLoading, authError } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const emailInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);

  const handleSignIn = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setLocalError(
        t('auth.enterEmailAndPassword', {
          defaultValue: 'Enter your official administrator email and password.',
        })
      );
      if (!cleanEmail) {
        emailInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setLocalError(null);
    logger.info('AdminLoginScreen', 'Authenticating administrator', { email: cleanEmail });

    await loginAsAdmin({ email: cleanEmail, password });
  };

  const displayError = localError || authError;

  return (
    <AuthShell
      role="admin"
      title={t('auth.adminLoginTitle', { defaultValue: 'Admin Operations Console' })}
      subtitle={t('auth.adminLoginSub', { defaultValue: 'Protected access for system governance & staff provisioning' })}
      roleIcon="shield"
      onBack={onBack}
      error={displayError}
      footer={
        <View style={styles.securityNotice}>
          <AppIcon name="shield" size="xs" color={colors.textSecondary} />
          <Text style={styles.securityNoticeText}>
            Authorized administrative personnel only. All access events are audited.
          </Text>
        </View>
      }
    >
      {/* Official Administrator Email Input */}
      <AppTextInput
        ref={emailInputRef}
        label={t('auth.adminEmail', { defaultValue: 'Official Administrator Email' })}
        placeholder="e.g. admin@health.maharashtra.gov.in"
        value={email}
        onChangeText={(text) => {
          setEmail(text);
          if (localError) setLocalError(null);
        }}
        autoCapitalize="none"
        keyboardType="email-address"
        leftIcon="mail"
        editable={!isLoading}
        returnKeyType="next"
        onSubmitEditing={() => passwordInputRef.current?.focus()}
      />

      {/* Password Input */}
      <PasswordInput
        ref={passwordInputRef as any}
        label={t('auth.password', { defaultValue: 'Administrator Password' })}
        placeholder="Enter your administrative password"
        value={password}
        onChangeText={(text) => {
          setPassword(text);
          if (localError) setLocalError(null);
        }}
        editable={!isLoading}
        returnKeyType="done"
        onSubmitEditing={handleSignIn}
      />

      {/* Primary Sign In Button */}
      <AppButton
        title={t('auth.signIn', { defaultValue: 'Sign In to Operations Console' })}
        onPress={handleSignIn}
        isLoading={isLoading}
        disabled={isLoading}
        size="lg"
        style={styles.signInButton}
      />
    </AuthShell>
  );
};

const styles = StyleSheet.create({
  signInButton: {
    marginTop: spacing.xs,
    width: '100%',
  },
  securityNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  securityNoticeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 16,
  },
});
