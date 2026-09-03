/**
 * Dedicated Pharmacist / Chemist Login Screen for Jan-Aarogya.
 * Connects directly to facility medicine inventory & prescription dispensing.
 * Reuses AuthShell, AppTextInput, PasswordInput, and AppButton.
 * Aligned with UI/UX Master Plan and Pharmacist / Chemist Workflow Standards.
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

interface ChemistLoginScreenProps {
  onBack: () => void;
}

export const ChemistLoginScreen: React.FC<ChemistLoginScreenProps> = ({ onBack }) => {
  const { t } = useTranslation();
  const { loginAsChemist, isLoading, authError } = useAuth();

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
          defaultValue: 'Enter your Chemist ID / official email and password.',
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
    logger.info('ChemistLoginScreen', 'Authenticating pharmacist/chemist', { identifier: cleanId });

    await loginAsChemist({ identifier: cleanId, password });
  };

  const displayError = localError || authError;

  return (
    <AuthShell
      role="chemist"
      title={t('auth.chemistLoginTitle', { defaultValue: 'Pharmacist / Chemist' })}
      subtitle={t('auth.chemistLoginSub', { defaultValue: 'Medicine inventory & prescription fulfillment' })}
      roleIcon="medication"
      onBack={onBack}
      error={displayError}
      footer={
        <TouchableOpacity
          onPress={() => setIsHelpModalVisible(true)}
          style={styles.helpButton}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('auth.chemistHelpLink', { defaultValue: 'Forgot password or need pharmacy portal support?' })}
        >
          <Text style={styles.helpText}>
            {t('auth.chemistHelpLink', { defaultValue: 'Forgot password or need pharmacy portal support?' })}
          </Text>
        </TouchableOpacity>
      }
    >
      {/* Unified Identifier Input */}
      <AppTextInput
        ref={identifierInputRef}
        label={t('auth.chemistIdLabel', { defaultValue: 'Chemist ID or Official Email' })}
        placeholder={t('auth.chemistIdPlaceholder', { defaultValue: 'e.g. JA-CHM-000001 or chemist@hospital.gov.in' })}
        value={identifier}
        onChangeText={(text) => {
          setIdentifier(text);
          if (localError) setLocalError(null);
        }}
        autoCapitalize="none"
        leftIcon="medication"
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
        title={t('auth.signInAsChemist', { defaultValue: 'Sign In as Pharmacist / Chemist' })}
        onPress={handleSignIn}
        isLoading={isLoading}
        disabled={isLoading}
        size="lg"
        style={styles.signInButton}
      />

      {/* Chemist Support Guidance Modal */}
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
            <View style={[styles.modalIconBadge, { backgroundColor: roleColors.chemist.subtle }]}>
              <AppIcon name="medication" size="sm" color={roleColors.chemist.primary} />
            </View>
            <Text style={styles.modalTitle}>
              {t('auth.chemistHelpTitle', { defaultValue: 'Pharmacist / Chemist Account Support' })}
            </Text>
            <Text style={styles.modalBody}>
              {t(
                'auth.chemistHelpDesc',
                { defaultValue: 'Pharmacist accounts are provisioned and assigned to healthcare facilities (PHC, CHC, SDH, DH) by the District Health Administrator.' }
              )}
            </Text>
            <View style={styles.modalStepBox}>
              <Text style={styles.modalStepText}>
                {t(
                  'auth.chemistHelpSteps',
                  { defaultValue: '• Use your assigned Chemist ID (e.g. JA-CHM-XXXXXX) or your registered official email.\n• For password resets, contact your District Health Administrator or Hospital Medical Superintendent.' }
                )}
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
    minHeight: 48,
    justifyContent: 'center',
  },
  helpText: {
    fontSize: typography.caption.fontSize,
    color: roleColors.chemist.primary,
    fontWeight: '600',
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.lg,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  modalIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: typography.bodyBold.fontSize,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  modalBody: {
    fontSize: typography.caption.fontSize,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.md,
  },
  modalStepBox: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    width: '100%',
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  modalStepText: {
    fontSize: typography.caption.fontSize,
    color: colors.textSecondary,
    lineHeight: 22,
  },
});
