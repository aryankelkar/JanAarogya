/**
 * Family Member Profile Disambiguation Modal for Shared Household Phones.
 * Displays all verified patient profiles registered under the authenticated mobile number.
 * Requires explicit demographic confirmation before opening the selected record.
 * Aligned with Design.md §4, PRD.md §6, and Production Security Requirements.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { Patient } from '../../../types/domain';
import { formatDisplayPhone } from '../../../core/phoneUtils';
import { colors, spacing, typography, layout } from '../../../core/theme';

interface FamilyMemberSelectorModalProps {
  visible: boolean;
  phone: string;
  patients: Patient[];
  onSelectPatient: (patientId: string) => Promise<void>;
  onCancel: () => void;
  isLoading?: boolean;
}

export const FamilyMemberSelectorModal: React.FC<FamilyMemberSelectorModalProps> = ({
  visible,
  phone,
  patients,
  onSelectPatient,
  onCancel,
  isLoading = false,
}) => {
  const { t } = useTranslation();
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const displayPhone = formatDisplayPhone(phone);

  const handleConfirm = async () => {
    if (!selectedPatient) return;
    await onSelectPatient(selectedPatient.id);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <SafeAreaView style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <View style={styles.iconCircle}>
                <AppIcon name="user" size="sm" color={colors.primaryDark} />
              </View>
              <View style={styles.headerTextCol}>
                <Text style={styles.headerTitle}>
                  {t('auth.whoAreYou', { defaultValue: 'WHO ARE YOU?' })}
                </Text>
                <Text style={styles.headerSubtitle}>
                  {t('auth.linkedToPhone', {
                    defaultValue: 'This mobile number is linked to multiple family members:',
                  })}
                </Text>
                <Text style={styles.phoneBadge}>{displayPhone}</Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onCancel}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Body Content */}
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {selectedPatient ? (
              /* Step 2: Explicit Confirmation View */
              <View style={styles.confirmationCard}>
                <View style={styles.confirmationHeader}>
                  <AppIcon name="shield" size="sm" color={colors.primary} />
                  <Text style={styles.confirmationTitle}>
                    {t('auth.confirmSelection', { defaultValue: 'Confirm Profile Selection' })}
                  </Text>
                </View>

                <Text style={styles.confirmationNotice}>
                  {t('auth.youAreSelecting', { defaultValue: 'You are selecting:' })}
                </Text>

                <View style={styles.selectedDetailBox}>
                  <Text style={styles.selectedName}>
                    {selectedPatient.demographics?.firstName || ''} {selectedPatient.demographics?.lastName || ''}
                  </Text>
                  <Text style={styles.selectedMeta}>
                    {selectedPatient.demographics?.age ?? '--'}{' '}
                    {t('common.years', { defaultValue: 'yrs' })} •{' '}
                    {selectedPatient.demographics?.gender ? (selectedPatient.demographics.gender.charAt(0).toUpperCase() + selectedPatient.demographics.gender.slice(1)) : 'Other'}{' '}
                    • {selectedPatient.demographics?.village || ''}
                  </Text>
                  <View style={styles.idChipRow}>
                    <Text style={styles.idChipLabel}>PATIENT ID:</Text>
                    <Text style={styles.idChipValue}>
                      {selectedPatient.patientIdentifier || (selectedPatient.id?.startsWith("pat_") ? "JA-PAT-" + selectedPatient.id.replace("pat_", "").substring(0, 6).toUpperCase() : "JA-PAT-PENDING")}
                    </Text>
                  </View>
                </View>

                <Text style={styles.confirmationHelp}>
                  {t('auth.safetyReminder', {
                    defaultValue:
                      'Clinical records, vitals, and prescriptions for this specific patient will be loaded.',
                  })}
                </Text>

                <View style={styles.confirmBtnStack}>
                  <AppButton
                    title={t('auth.confirmAndViewRecord', {
                      defaultValue: 'Confirm & View Record',
                    })}
                    size="lg"
                    onPress={handleConfirm}
                    isLoading={isLoading}
                    style={styles.primaryActionBtn}
                  />
                  <AppButton
                    title={t('auth.chooseAnother', { defaultValue: 'Choose Another Profile' })}
                    variant="outline"
                    size="md"
                    onPress={() => setSelectedPatient(null)}
                    disabled={isLoading}
                  />
                </View>
              </View>
            ) : (
              /* Step 1: List of Linked Family Profiles */
              <View style={styles.profilesList}>
                {patients.map((patient) => {
                  const d = patient?.demographics || ({} as any);
                  const fName = d.firstName || (patient as any)?.first_name || '';
                  const lName = d.lastName || (patient as any)?.last_name || '';
                  const fullName = `${fName} ${lName}`.trim() || 'Patient';
                  const gender = String(d.gender || 'other').trim();
                  const genderLabel = gender ? (gender.charAt(0).toUpperCase() + gender.slice(1)) : 'Other';
                  const patientId = patient.patientIdentifier || 'ID Pending';

                  return (
                    <TouchableOpacity
                      key={patient.id}
                      style={styles.patientCard}
                      onPress={() => setSelectedPatient(patient)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                    >
                      <View style={styles.patientCardLeft}>
                        <View style={styles.avatarCircle}>
                          <Text style={styles.avatarInitials}>
                            {fName ? fName.charAt(0).toUpperCase() : 'P'}
                          </Text>
                        </View>
                        <View style={styles.patientCardInfo}>
                          <Text style={styles.patientName}>{fullName}</Text>
                          <Text style={styles.patientMeta}>
                            {d.age ?? '--'} {t('common.years', { defaultValue: 'yrs' })} • {genderLabel} • {d.village || ''}
                          </Text>
                          <Text style={styles.patientIdText}>{patientId}</Text>
                        </View>
                      </View>
                      <View style={styles.patientCardRight}>
                        <AppIcon name="chevron-forward" size="sm" color={colors.primary} />
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Footer cancel action */}
          {!selectedPatient && (
            <View style={styles.footer}>
              <AppButton
                title={t('common.cancel', { defaultValue: 'Cancel' })}
                variant="outline"
                size="md"
                onPress={onCancel}
                disabled={isLoading}
              />
            </View>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    maxHeight: '90%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerTitleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    flex: 1,
    paddingRight: spacing.sm,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  phoneBadge: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
    marginTop: 4,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  body: {
    paddingHorizontal: spacing.lg,
  },
  bodyContent: {
    paddingVertical: spacing.md,
  },
  profilesList: {
    gap: spacing.sm,
  },
  patientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
  },
  patientCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  avatarInitials: {
    ...typography.cardHeading,
    color: colors.primaryDark,
    fontSize: 18,
    fontWeight: '800',
  },
  patientCardInfo: {
    flex: 1,
  },
  patientName: {
    ...typography.cardHeading,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  patientMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  patientIdText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    marginTop: 2,
    letterSpacing: 0.5,
  },
  patientCardRight: {
    paddingLeft: spacing.sm,
  },
  confirmationCard: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusLg,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    padding: spacing.lg,
  },
  confirmationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  confirmationTitle: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  confirmationNotice: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 13,
  },
  selectedDetailBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  selectedName: {
    ...typography.displayHeader,
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  selectedMeta: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  idChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  idChipLabel: {
    ...typography.captionBold,
    color: colors.textMuted,
    fontSize: 10,
  },
  idChipValue: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  confirmationHelp: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
    marginBottom: spacing.lg,
  },
  confirmBtnStack: {
    gap: spacing.sm,
  },
  primaryActionBtn: {
    width: '100%',
  },
  footer: {
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
});
