/**
 * Dedicated ASHA Worker Login Screen.
 * Uses AuthShell, PasswordInput, AppTextInput, and AppButton.
 * Aligned with UI/UX Master Plan and ASHA Workflow Standards.
 */

import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppTextInput } from '../../../components/AppTextInput';
import { PasswordInput } from '../../../components/PasswordInput';
import { AppButton } from '../../../components/AppButton';
import { AuthShell } from '../../../components/layout/AuthShell';
import { useAuth } from '../hooks/useAuth';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface AshaLoginScreenProps {
  onBack: () => void;
}

export const AshaLoginScreen: React.FC<AshaLoginScreenProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const { loginAsAsha, isLoading, authError } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isHelpModalVisible, setIsHelpModalVisible] = useState(false);

  const identifierInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);

  const handleSignIn = async () => {
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      setLocalError(
        t('auth.enterEmailAndPassword', {
          defaultValue: 'Enter your ASHA ID / mobile and password.',
        })
      );
      if (!cleanId) {
        identifierInputRef.current?.focus();
      } else {
        passwordInputRef.current?.focus();
      }
      return;
    }

    setLocalError(null);
    logger.info('AshaLoginScreen', 'Authenticating ASHA worker', { identifier: cleanId });

    await loginAsAsha({ identifier: cleanId, password });
  };

  const displayError = localError || authError;

  return (
    <AuthShell
      role="asha"
      title={t('auth.ashaLoginTitle', { defaultValue: 'ASHA Worker Portal / आशा' })}
      subtitle={t('auth.ashaLoginSub', { defaultValue: 'Sign in to access your field register & household visits' })}
      roleIcon="users"
      onBack={onBack}
      error={displayError}
      footer={
        <TouchableOpacity
          onPress={() => setIsHelpModalVisible(true)}
          style={styles.helpButton}
          activeOpacity={0.7}
        >
          <Text style={styles.helpText}>
            {t('auth.ashaHelpLink', { defaultValue: 'Need help with your ASHA credentials?' })}
          </Text>
        </TouchableOpacity>
      }
    >
      {/* Unified Identifier Input */}
      <AppTextInput
        ref={identifierInputRef}
        label={t('auth.ashaIdentifier', { defaultValue: 'Registered Mobile Number or ASHA ID' })}
        placeholder="e.g. 9876543210 or JA-ASHA-019284"
        value={identifier}
        onChangeText={(text) => {
          setIdentifier(text);
          if (localError) setLocalError(null);
        }}
        autoCapitalize="none"
        leftIcon="users"
        editable={!isLoading}
        returnKeyType="next"
        onSubmitEditing={() => passwordInputRef.current?.focus()}
      />

      {/* 6-Digit PIN Input */}
      <PasswordInput
        ref={passwordInputRef as any}
        label={t('auth.ashaPin', { defaultValue: '6-Digit Security PIN / ६-अंकी पिन' })}
        placeholder="Enter 6-digit PIN (e.g. 123456)"
        value={password}
        keyboardType="numeric"
        maxLength={6}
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
        title={t('auth.signInAshaPin', { defaultValue: 'Sign In with PIN / लॉगिन करा' })}
        onPress={handleSignIn}
        isLoading={isLoading}
        disabled={isLoading}
        size="lg"
        style={styles.signInButton}
      />

      {/* ASHA Access Guidance Modal */}
      <Modal
        visible={isHelpModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsHelpModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsHelpModalVisible(false)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <View style={[styles.modalIconBadge, { backgroundColor: roleColors.asha.subtle }]}>
              <AppIcon name="users" size="sm" color={roleColors.asha.primary} />
            </View>
            <Text style={styles.modalTitle}>
              {t('auth.ashaHelpTitle', { defaultValue: 'ASHA Worker Access' })}
            </Text>
            <Text style={styles.modalBody}>
              {t(
                'auth.ashaHelpDesc',
                { defaultValue: 'ASHA accounts are provisioned by your District Health Administrator or Primary Health Centre Medical Officer.' }
              )}
            </Text>
            <View style={styles.modalStepBox}>
              <Text style={styles.modalStepText}>
                • Use your official Staff ID (e.g. JA-ASHA-XXXXXX) or your registered 10-digit mobile number.{'\n'}
                • For PIN/password resets, contact your Block Health Office or Medical Officer.
              </Text>
            </View>
            <AppButton
              title={t('common.close', { defaultValue: 'Close' })}
              onPress={() => setIsHelpModalVisible(false)}
              size="md"
              style={{ width: '100%', marginTop: spacing.md }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </AuthShell>
  );
};

const styles = StyleSheet.create({
  signInButton: {
    marginTop: spacing.xs,
    width: '100%',
  },
  helpButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  helpText: {
    ...typography.caption,
    fontSize: 13,
    color: roleColors.asha.primary,
    fontWeight: '600',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    alignItems: 'center',
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  modalBody: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  modalStepBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    width: '100%',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalStepText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 18,
  },
});
