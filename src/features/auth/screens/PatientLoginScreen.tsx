/**
 * Patient Login Screen.
 * Supports dual identifier: Mobile Number (default) OR Patient ID + 6-digit PIN.
 * Uses SegmentedControl, PinInput, AuthShell, and FamilyMemberSelectorModal.
 * Aligned with UI/UX Master Plan and Section #4 Authentication Controls.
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
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { PinInput } from '../../../components/PinInput';
import { SegmentedControl } from '../../../components/SegmentedControl';
import { AuthShell } from '../../../components/layout/AuthShell';
import { FamilyMemberSelectorModal } from '../components/FamilyMemberSelectorModal';
import { useAuth } from '../hooks/useAuth';
import { normalizePatientIdentifier } from '../../../core/patientIdGenerator';
import { normalizePhoneNumber, isValidIndianMobile } from '../../../core/phoneUtils';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface PatientLoginScreenProps {
  onLoginSuccess: () => void;
  onBack: () => void;
}

type LoginMode = 'phone' | 'patientId';

export const PatientLoginScreen: React.FC<PatientLoginScreenProps> = ({
  onLoginSuccess,
  onBack,
}) => {
  const { t } = useTranslation();
  const {
    loginWithPatientId,
    loginWithPhoneAndPin,
    selectFamilyMember,
    cancelFamilySelection,
    requiresFamilySelection,
    matchedPatients,
    pendingPhone,
    isLoading,
    authError,
  } = useAuth();

  const [loginMode, setLoginMode] = useState<LoginMode>('phone');
  const [patientId, setPatientId] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isForgotPinModalVisible, setIsForgotPinModalVisible] = useState(false);

  const patientIdInputRef = useRef<TextInput>(null);
  const phoneInputRef = useRef<TextInput>(null);
  const pinInputRef = useRef<TextInput>(null);

  const handlePatientIdChange = (text: string) => {
    setPatientId(text.toUpperCase());
    if (localError) setLocalError(null);
  };

  const handlePhoneChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, 10);
    setPhone(cleaned);
    if (localError) setLocalError(null);
  };

  const handlePinChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '').slice(0, 6);
    setPin(cleaned);
    if (localError) setLocalError(null);
  };

  const handleSignIn = async () => {
    setLocalError(null);

    // Validate PIN
    if (!pin || pin.length !== 6) {
      setLocalError(
        t('auth.enter6DigitPin', {
          defaultValue: 'Please enter your complete 6-digit security PIN.',
        })
      );
      pinInputRef.current?.focus();
      return;
    }

    if (loginMode === 'patientId') {
      const cleanId = normalizePatientIdentifier(patientId);
      if (!cleanId || cleanId.length < 5) {
        setLocalError(
          t('auth.enterValidPatientId', {
            defaultValue: 'Please enter a valid Patient ID (e.g. JA-RGD-482917).',
          })
        );
        patientIdInputRef.current?.focus();
        return;
      }

      logger.info('PatientLoginScreen', 'Attempting sign in with Patient ID', { patientId: cleanId });
      const success = await loginWithPatientId({
        patientIdentifier: cleanId,
        pin,
      });

      if (success) {
        onLoginSuccess();
      }
    } else {
      // Mobile Number mode
      if (!phone || phone.length !== 10 || !isValidIndianMobile(phone)) {
        setLocalError(
          t('auth.enterValidPhone', {
            defaultValue: 'Please enter a valid 10-digit Indian mobile number.',
          })
        );
        phoneInputRef.current?.focus();
        return;
      }

      const normalizedPhone = normalizePhoneNumber(phone);
      logger.info('PatientLoginScreen', 'Attempting sign in with Phone Number', { phone: normalizedPhone });

      const result = await loginWithPhoneAndPin({
        phone: normalizedPhone,
        pin,
      });

      if (result.success && !result.requiresFamilySelection) {
        onLoginSuccess();
      }
    }
  };

  const handleSelectFamilyMember = async (selectedPatientId: string) => {
    const success = await selectFamilyMember(selectedPatientId);
    if (success) {
      onLoginSuccess();
    }
  };

  const displayError = localError || authError;

  return (
    <AuthShell
      role="patient"
      title={t('auth.patientLoginTitle', { defaultValue: 'Jan-Aarogya Patient Portal' })}
      subtitle={t('auth.patientLoginSub', { defaultValue: 'Citizen digital health record & continuum of care' })}
      roleIcon="user"
      onBack={onBack}
      error={displayError}
      footer={
        <TouchableOpacity
          style={styles.forgotPinButton}
          onPress={() => setIsForgotPinModalVisible(true)}
          activeOpacity={0.7}
        >
          <AppIcon name="help" size="xs" color={colors.primary} />
          <Text style={styles.forgotPinText}>
            {t('auth.forgotPinLink', { defaultValue: 'Forgot or need to set up your 6-digit PIN?' })}
          </Text>
        </TouchableOpacity>
      }
    >
      {/* Login Mode Tab: Mobile Number (Default) vs Patient ID */}
      <SegmentedControl<LoginMode>
        options={[
          { key: 'phone', label: t('auth.registeredMobile', { defaultValue: 'Mobile Number' }) },
          { key: 'patientId', label: t('auth.patientIdOption', { defaultValue: 'Patient ID' }) },
        ]}
        selectedKey={loginMode}
        onSelect={(key) => {
          setLoginMode(key);
          if (localError) setLocalError(null);
        }}
      />

      {/* Mobile Number Input */}
      {loginMode === 'phone' ? (
        <AppTextInput
          ref={phoneInputRef}
          label={t('auth.mobileNumber', { defaultValue: '10-Digit Mobile Number' })}
          placeholder="e.g. 9876543210"
          value={phone}
          onChangeText={handlePhoneChange}
          keyboardType="phone-pad"
          maxLength={10}
          leftIcon="call"
          editable={!isLoading}
          returnKeyType="next"
          onSubmitEditing={() => pinInputRef.current?.focus()}
        />
      ) : (
        /* Patient ID Input */
        <AppTextInput
          ref={patientIdInputRef}
          label={t('auth.patientIdentifier', { defaultValue: 'Jan-Aarogya Patient ID' })}
          placeholder="e.g. JA-PAT-RGD-123456"
          value={patientId}
          onChangeText={handlePatientIdChange}
          autoCapitalize="characters"
          leftIcon="shield"
          editable={!isLoading}
          returnKeyType="next"
          onSubmitEditing={() => pinInputRef.current?.focus()}
        />
      )}

      {/* 6-Digit PIN Input */}
      <PinInput
        ref={pinInputRef as any}
        label={t('auth.securityPin', { defaultValue: '6-Digit Security PIN' })}
        value={pin}
        onChangeText={handlePinChange}
        editable={!isLoading}
        returnKeyType="done"
        onSubmitEditing={handleSignIn}
      />

      {/* Primary Sign In Button */}
      <AppButton
        title={t('auth.signIn', { defaultValue: 'Sign In to Health Portal' })}
        onPress={handleSignIn}
        isLoading={isLoading}
        disabled={isLoading}
        size="lg"
        style={styles.signInButton}
      />

      {/* Family Member Disambiguation Modal */}
      {requiresFamilySelection ? (
        <FamilyMemberSelectorModal
          visible={requiresFamilySelection}
          patients={matchedPatients}
          phone={pendingPhone || phone}
          onSelectPatient={handleSelectFamilyMember}
          onCancel={cancelFamilySelection}
          isLoading={isLoading}
        />
      ) : null}

      {/* Forgot PIN Guidance Modal */}
      <Modal
        visible={isForgotPinModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsForgotPinModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsForgotPinModalVisible(false)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalIconBadge}>
              <AppIcon name="shield" size="sm" color={colors.primary} />
            </View>
            <Text style={styles.modalTitle}>
              {t('auth.forgotPinTitle', { defaultValue: 'Reset Security PIN' })}
            </Text>
            <Text style={styles.modalBody}>
              {t(
                'auth.forgotPinDesc',
                { defaultValue: 'For your healthcare privacy, PIN resets are authenticated by your local ASHA worker or Primary Health Centre (PHC).' }
              )}
            </Text>
            <View style={styles.modalStepBox}>
              <Text style={styles.modalStepText}>
                1. Visit your village ASHA worker or PHC{'\n'}
                2. Verify your Identity or ABHA ID{'\n'}
                3. Set a new confidential 6-digit PIN
              </Text>
            </View>
            <AppButton
              title={t('common.close', { defaultValue: 'Close' })}
              onPress={() => setIsForgotPinModalVisible(false)}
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
  forgotPinButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  forgotPinText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.primary,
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
    backgroundColor: colors.primarySubtle,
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
