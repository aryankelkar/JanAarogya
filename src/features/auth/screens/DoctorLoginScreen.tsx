/**
 * Dedicated Doctor Login Screen.
 * Uses AuthShell, PasswordInput, AppTextInput, and AppButton.
 * Aligned with UI/UX Master Plan and Doctor Workflow Standards.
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

interface DoctorLoginScreenProps {
  onBack: () => void;
}

export const DoctorLoginScreen: React.FC<DoctorLoginScreenProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const { loginAsDoctor, isLoading, authError } = useAuth();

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
          defaultValue: 'Enter your Doctor ID / official email and password.',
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
    logger.info('DoctorLoginScreen', 'Authenticating doctor', { identifier: cleanId });

    await loginAsDoctor({ identifier: cleanId, password });
  };

  const displayError = localError || authError;

  return (
    <AuthShell
      role="doctor"
      title={t('auth.doctorLoginTitle', { defaultValue: 'Doctor Portal / डॉक्टर' })}
      subtitle={t('auth.doctorLoginSub', { defaultValue: 'Clinical consultations, triage & referrals queue' })}
      roleIcon="medical"
      onBack={onBack}
      error={displayError}
      footer={
        <TouchableOpacity
          onPress={() => setIsHelpModalVisible(true)}
          style={styles.helpButton}
          activeOpacity={0.7}
        >
          <Text style={styles.helpText}>
            {t('auth.doctorHelpLink', { defaultValue: 'Forgot password or need portal support?' })}
          </Text>
        </TouchableOpacity>
      }
    >
      {/* Unified Identifier Input */}
      <AppTextInput
        ref={identifierInputRef}
        label={t('auth.doctorIdOrEmail', { defaultValue: 'Doctor ID or Official Email' })}
        placeholder="e.g. JA-DOC-733545 or doctor@hospital.gov.in"
        value={identifier}
        onChangeText={(text) => {
          setIdentifier(text);
          if (localError) setLocalError(null);
        }}
        autoCapitalize="none"
        leftIcon="medical"
        editable={!isLoading}
        returnKeyType="next"
        onSubmitEditing={() => passwordInputRef.current?.focus()}
      />

      {/* Password Input */}
      <PasswordInput
        ref={passwordInputRef as any}
        label={t('auth.password', { defaultValue: 'Account Password' })}
        placeholder="Enter your confidential password"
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
        title={t('auth.signIn', { defaultValue: 'Sign In as Doctor' })}
        onPress={handleSignIn}
        isLoading={isLoading}
        disabled={isLoading}
        size="lg"
        style={styles.signInButton}
      />

      {/* Doctor Support Guidance Modal */}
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
            <View style={[styles.modalIconBadge, { backgroundColor: roleColors.doctor.subtle }]}>
              <AppIcon name="medical" size="sm" color={roleColors.doctor.primary} />
            </View>
            <Text style={styles.modalTitle}>
              {t('auth.doctorHelpTitle', { defaultValue: 'Doctor Account Support' })}
            </Text>
            <Text style={styles.modalBody}>
              {t(
                'auth.doctorHelpDesc',
                { defaultValue: 'Doctor accounts are provisioned and assigned to healthcare facilities (PHC, CHC, SDH, DH) by the District Health Administrator.' }
              )}
            </Text>
            <View style={styles.modalStepBox}>
              <Text style={styles.modalStepText}>
                • Use your assigned Doctor ID (e.g. JA-DOC-XXXXXX) or your registered official email.{'\n'}
                • For password resets, contact your District Medical Officer or Hospital Administrator.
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
    color: roleColors.doctor.primary,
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
