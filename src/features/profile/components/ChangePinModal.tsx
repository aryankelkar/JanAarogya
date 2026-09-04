/**
 * Self-Service Change PIN Modal Component.
 * Supports both Patient (Patient ID + PIN) and Staff (ASHA, Doctor, Chemist, Admin) credential updates.
 * Prompts for Current PIN, New 6-Digit PIN, and Confirm PIN.
 * Re-authenticates current credential before committing updates.
 * ONLINE ONLY.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { PinInput } from '../../../components/PinInput';
import { PasswordInput } from '../../../components/PasswordInput';
import { credentialService } from '../../../services/credentialService';
import { useSessionStore } from '../../../core/sessionStore';
import { UserRole } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';

export interface ChangePinModalProps {
  visible: boolean;
  onClose: () => void;
  role: UserRole;
  patientId?: string;
}

export const ChangePinModal: React.FC<ChangePinModalProps> = ({
  visible,
  onClose,
  role,
  patientId,
}) => {
  const { t } = useTranslation();
  const isOnline = useSessionStore((state) => state.isOnline);
  const activePatientId = useSessionStore((state) => state.activePatientId);
  const userId = useSessionStore((state) => state.userId);

  const isPasswordRole = role === 'doctor' || role === 'chemist' || role === 'admin';

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setErrorMessage(null);
    setIsSuccess(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    setErrorMessage(null);

    if (!isOnline) {
      setErrorMessage(
        isPasswordRole
          ? t('security.networkRequiredForPassword', { defaultValue: 'An internet connection is required to change your password.' })
          : t('security.networkRequiredForPin', { defaultValue: 'An internet connection is required to change this PIN.' })
      );
      return;
    }

    if (!currentPin) {
      setErrorMessage(
        isPasswordRole
          ? t('security.enterCurrentPassword', { defaultValue: 'Please enter your current password.' })
          : t('security.enterCurrentPin', { defaultValue: 'Please enter your current PIN.' })
      );
      return;
    }

    if (isPasswordRole) {
      if (!newPin || newPin.length < 6) {
        setErrorMessage(t('security.passwordMustBe6Chars', { defaultValue: 'Password must be at least 6 characters.' }));
        return;
      }
      if (newPin !== confirmPin) {
        setErrorMessage(t('security.passwordMismatch', { defaultValue: 'The passwords do not match.' }));
        return;
      }
      if (newPin === currentPin) {
        setErrorMessage(t('security.passwordMustBeDifferent', { defaultValue: 'New password must be different from current password.' }));
        return;
      }
    } else {
      if (!newPin || newPin.length !== 6 || !/^\d{6}$/.test(newPin)) {
        setErrorMessage(t('security.pinMustBe6Digits', { defaultValue: 'Enter a 6-digit PIN.' }));
        return;
      }

      if (newPin !== confirmPin) {
        setErrorMessage(t('security.pinMismatch', { defaultValue: 'The PINs do not match.' }));
        return;
      }

      if (newPin === currentPin) {
        setErrorMessage(t('security.pinMustBeDifferent', { defaultValue: 'New PIN must be different from current PIN.' }));
        return;
      }

      if (/^(\d)\1{5}$/.test(newPin) || newPin === '123456' || newPin === '654321') {
        setErrorMessage(t('security.pinTooSimple', { defaultValue: 'Please choose a PIN that does not use repeated or sequential digits.' }));
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (role === 'patient') {
        const resolvedPatientId = patientId || activePatientId || userId;
        if (!resolvedPatientId) {
          setErrorMessage(t('security.accountNotFound', { defaultValue: 'That account could not be found.' }));
          return;
        }

        const res = await credentialService.changePatientSelfPin(resolvedPatientId, currentPin, newPin);
        if (res.success) {
          setIsSuccess(true);
          setTimeout(() => {
            handleClose();
          }, 1500);
        } else {
          setErrorMessage(res.error || t('security.resetFailed', { defaultValue: 'Unable to update the PIN right now. Please try again.' }));
        }
      } else {
        // Staff self-service password / credential change
        const res = await credentialService.changeStaffSelfPin(currentPin, newPin);
        if (res.success) {
          setIsSuccess(true);
          setTimeout(() => {
            handleClose();
          }, 1500);
        } else {
          setErrorMessage(res.error || t('security.resetFailed', { defaultValue: 'Unable to update credentials right now. Please try again.' }));
        }
      }
    } catch (err) {
      setErrorMessage(t('security.resetFailed', { defaultValue: 'Unable to update credentials right now. Please try again.' }));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.headerRow}>
            <View style={styles.titleGroup}>
              <AppIcon name="lock" size="sm" color={colors.primary} />
              <Text style={styles.titleText}>
                {isPasswordRole
                  ? t('security.changePassword', { defaultValue: 'Change Password' })
                  : t('security.changePin', { defaultValue: 'Change PIN' })}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close"
            >
              <AppIcon name="close" size="xs" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {isSuccess ? (
            <View style={styles.successStateBox}>
              <AppIcon name="check" size="lg" color={colors.success} />
              <Text style={styles.successTitle}>
                {isPasswordRole
                  ? t('security.passwordUpdatedSuccess', { defaultValue: 'Password updated successfully.' })
                  : t('security.pinUpdatedSuccess', { defaultValue: 'PIN updated successfully.' })}
              </Text>
              <Text style={styles.successSub}>
                {t('security.pinUpdatedSub', { defaultValue: 'Your credentials have been updated securely.' })}
              </Text>
            </View>
          ) : (
            <View>
              <Text style={styles.instructionText}>
                {isPasswordRole
                  ? t('security.passwordChangeInstruction', { defaultValue: 'Enter your current password and choose a new secure password (min 6 characters).' })
                  : role === 'patient'
                    ? t('security.patientChangeInstruction', { defaultValue: 'Enter your current PIN and choose a new confidential 6-digit PIN.' })
                    : t('security.staffChangeInstruction', { defaultValue: 'Enter your current PIN/password to set a new confidential PIN.' })}
              </Text>

              {errorMessage && (
                <View style={styles.errorBanner}>
                  <AppIcon name="warning" size="xs" color={colors.danger} />
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              )}

              {isPasswordRole ? (
                <>
                  <PasswordInput
                    label={t('security.currentPassword', { defaultValue: 'Current Password *' })}
                    value={currentPin}
                    onChangeText={(t) => {
                      setCurrentPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Enter current password"
                  />

                  <PasswordInput
                    label={t('security.newPassword', { defaultValue: 'New Password *' })}
                    value={newPin}
                    onChangeText={(t) => {
                      setNewPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Minimum 6 characters"
                    helperText="Must be at least 6 characters"
                  />

                  <PasswordInput
                    label={t('security.confirmPassword', { defaultValue: 'Confirm New Password *' })}
                    value={confirmPin}
                    onChangeText={(t) => {
                      setConfirmPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Re-enter new password"
                  />
                </>
              ) : (
                <>
                  <PinInput
                    label={t('security.currentPin', { defaultValue: 'Current PIN *' })}
                    value={currentPin}
                    onChangeText={(t) => {
                      setCurrentPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="••••••"
                    helperText="Enter your existing PIN"
                  />

                  <PinInput
                    label={t('security.newPin', { defaultValue: 'New 6-Digit PIN *' })}
                    value={newPin}
                    onChangeText={(t) => {
                      setNewPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="••••••"
                    helperText="Enter 6 numeric digits"
                  />

                  <PinInput
                    label={t('security.confirmPin', { defaultValue: 'Confirm New 6-Digit PIN *' })}
                    value={confirmPin}
                    onChangeText={(t) => {
                      setConfirmPin(t);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="••••••"
                    placeholderTextColor={colors.textMuted}
                  />
                </>
              )}

              <View style={styles.btnRow}>
                <AppButton
                  title={t('common.cancel', { defaultValue: 'Cancel' })}
                  variant="outline"
                  size="md"
                  onPress={handleClose}
                  style={styles.modalBtn}
                />
                <AppButton
                  title={isPasswordRole
                    ? t('security.updatePassword', { defaultValue: 'Update Password' })
                    : t('security.updatePin', { defaultValue: 'Update PIN' })}
                  size="md"
                  onPress={handleSubmit}
                  isLoading={isSubmitting}
                  style={styles.modalBtn}
                />
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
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
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  titleText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  instructionText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.md,
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    gap: 4,
  },
  errorText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    flex: 1,
  },
  btnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalBtn: {
    flex: 1,
  },
  successStateBox: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
  },
  successTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginTop: spacing.sm,
  },
  successSub: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
});
