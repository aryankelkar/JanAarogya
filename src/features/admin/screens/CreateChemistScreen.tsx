/**
 * Pharmacist / Chemist Account Provisioning Screen for Administrators.
 * 3-Step Progressive Workflow:
 * 1. Personal Details (Chemist Full Name, Official Email, Mobile Number)
 * 2. Facility Assignment & Temporary Password Setup
 * 3. Structured Review & Confirm
 *
 * Aligned with UI/UX Master Plan, Progressive Disclosure, and Staff Provisioning Standards.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { StepIndicator } from '../../../components/layout/StepIndicator';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { PasswordInput } from '../../../components/PasswordInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { adminService } from '../../../services/adminService';
import { generateStaffIdentifier } from '../../../core/staffIdGenerator';
import { Facility, Profile } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { MAX_FORM_WIDTH } from '../../../core/responsive';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'CreateChemist'>;

const STEPS = [
  { key: 'personal', label: 'Chemist details' },
  { key: 'facility', label: 'Facility & access' },
  { key: 'review', label: 'Review & confirm' },
];

export const CreateChemistScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();

  const [currentStep, setCurrentStep] = useState(0);

  // Form Fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [staffIdentifier] = useState(() => generateStaffIdentifier('chemist'));

  // Facility Modal State
  const [availableFacilities, setAvailableFacilities] = useState<Facility[]>([]);
  const [isFacilityModalVisible, setIsFacilityModalVisible] = useState(false);
  const [facilitySearchQuery, setFacilitySearchQuery] = useState('');

  // Submission State
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [createdProfile, setCreatedProfile] = useState<Profile | null>(null);

  useEffect(() => {
    async function loadFacilities() {
      try {
        const facs = await facilityRepository.getAll();
        setAvailableFacilities(facs);
        if (facs.length > 0 && !selectedFacility) {
          const preferred = facs.find((f) => ['district_hospital', 'sub_district_hospital', 'chc', 'phc'].includes(f.type)) || facs[0];
          setSelectedFacility(preferred);
        }
      } catch (err) {
        logger.error('CreateChemistScreen', 'Failed to load facility list', { error: String(err) });
      }
    }
    loadFacilities();
  }, []);

  const handleNext = () => {
    const errs: Record<string, string> = {};

    if (currentStep === 0) {
      const cleanName = name.trim();
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = phone.trim().replace(/\D/g, '');

      if (!cleanName || cleanName.length < 2) {
        errs.name = 'Full chemist / pharmacist name is required (at least 2 characters)';
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        errs.email = 'Valid official email is required';
      }
      if (cleanPhone && cleanPhone.length !== 10) {
        errs.phone = 'Mobile number must be exactly 10 digits';
      }
    } else if (currentStep === 1) {
      if (!selectedFacility) {
        errs.facility = 'Please assign a hospital or PHC pharmacy';
      }
      if (!initialPassword || initialPassword.length < 6) {
        errs.initialPassword = 'Temporary password must be at least 6 characters';
      }
      if (confirmPassword && initialPassword !== confirmPassword) {
        errs.confirmPassword = 'Passwords do not match';
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setErrors({});
    setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1));
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    } else {
      navigation.goBack();
    }
  };

  const handleCreateChemist = async () => {
    if (!selectedFacility) return;
    setIsSaving(true);
    setErrors({});

    try {
      const res = await adminService.createChemist({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        facilityId: selectedFacility.id,
        initialPassword: initialPassword || 'Password@123',
        staffIdentifier,
      });

      if (res.success && res.data) {
        setCreatedProfile(res.data);
      } else {
        setErrors({ general: res.error || 'Failed to provision chemist account' });
      }
    } catch (err) {
      logger.error('CreateChemistScreen', 'Provisioning exception', { error: String(err) });
      setErrors({ general: String(err) });
    } finally {
      setIsSaving(false);
    }
  };

  // SUCCESS SCREEN
  if (createdProfile) {
    return (
      <AppShell>
        <AppHeader variant="page" title="Account provisioned" />
        <ScreenContainer>
          <View style={styles.successContainer}>
            <View style={styles.successIconCircle}>
              <AppIcon name="check" size="lg" color="#FFFFFF" />
            </View>

            <Text style={styles.successTitle}>Chemist Provisioned Successfully</Text>
            <Text style={styles.successSubtitle}>
              The pharmacist has been onboarded with authorized facility scoping and cloud sync capabilities.
            </Text>

            <View style={styles.credentialCard}>
              <View style={styles.credentialRow}>
                <Text style={styles.credentialLabel}>Staff Identifier</Text>
                <Text style={styles.credentialValueHighlight}>{createdProfile.staffIdentifier || staffIdentifier}</Text>
              </View>
              <View style={styles.credentialRow}>
                <Text style={styles.credentialLabel}>Full Name</Text>
                <Text style={styles.credentialValue}>{createdProfile.name}</Text>
              </View>
              <View style={styles.credentialRow}>
                <Text style={styles.credentialLabel}>Official Email</Text>
                <Text style={styles.credentialValue}>{createdProfile.email}</Text>
              </View>
              <View style={styles.credentialRow}>
                <Text style={styles.credentialLabel}>Hospital / PHC</Text>
                <Text style={styles.credentialValue}>{selectedFacility?.name}</Text>
              </View>
            </View>

            <View style={styles.successActions}>
              <AppButton
                title="Return to User Directory"
                variant="primary"
                size="lg"
                onPress={() => navigation.navigate('AdminUsers')}
              />
            </View>
          </View>
        </ScreenContainer>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <AppHeader variant="page" title="Provision Pharmacist" subtitle={staffIdentifier} />

      <ScreenContainer>
        <View style={styles.formContainer}>
          <StepIndicator steps={STEPS} currentStepIndex={currentStep} />

          {/* STEP 0: Personal Details */}
          {currentStep === 0 && (
            <View style={styles.stepBlock}>
              <Text style={styles.stepTitle}>Pharmacist details</Text>
              <Text style={styles.stepSubtitle}>Enter government identity and official contact credentials</Text>

              <AppTextInput
                label="Full Pharmacist Name"
                placeholder="e.g. Ramesh S. Patil"
                value={name}
                onChangeText={setName}
                error={errors.name}
              />

              <AppTextInput
                label="Official Email Address"
                placeholder="e.g. chemist.karjat@hospital.gov.in"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
                error={errors.email}
              />

              <AppTextInput
                label="Mobile Phone Number (Optional)"
                placeholder="10-digit mobile number"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
                error={errors.phone}
              />
            </View>
          )}

          {/* STEP 1: Facility Assignment & Temporary Password */}
          {currentStep === 1 && (
            <View style={styles.stepBlock}>
              <Text style={styles.stepTitle}>Facility assignment & security</Text>
              <Text style={styles.stepSubtitle}>Assign the hospital or PHC pharmacy and initial credentials</Text>

              <Text style={styles.inputLabel}>Assigned Healthcare Facility</Text>
              <TouchableOpacity style={styles.selectorBox} onPress={() => setIsFacilityModalVisible(true)}>
                <View>
                  <Text style={styles.selectorValue}>{selectedFacility ? selectedFacility.name : 'Select hospital'}</Text>
                  <Text style={styles.selectorSub}>
                    {selectedFacility ? `${selectedFacility.type.toUpperCase()} · ${selectedFacility.block}` : 'Tap to change facility'}
                  </Text>
                </View>
                <AppIcon name="chevron-down" size="xs" color={colors.textSecondary} />
              </TouchableOpacity>
              {errors.facility && <Text style={styles.errorText}>{errors.facility}</Text>}

              <PasswordInput
                label="Temporary Password"
                placeholder="At least 6 characters"
                value={initialPassword}
                onChangeText={setInitialPassword}
                error={errors.initialPassword}
              />

              <PasswordInput
                label="Confirm Temporary Password"
                placeholder="Re-enter temporary password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                error={errors.confirmPassword}
              />
            </View>
          )}

          {/* STEP 2: Review & Confirm */}
          {currentStep === 2 && (
            <View style={styles.stepBlock}>
              <Text style={styles.stepTitle}>Review & confirm provisioning</Text>
              <Text style={styles.stepSubtitle}>Verify pharmacist credentials before cloud commit</Text>

              {errors.general && (
                <View style={styles.generalErrorBanner}>
                  <AppIcon name="warning" size="xs" color={colors.error} />
                  <Text style={styles.generalErrorText}>{errors.general}</Text>
                </View>
              )}

              <View style={styles.reviewCard}>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Staff Identifier</Text>
                  <Text style={styles.reviewHighlight}>{staffIdentifier}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Pharmacist Name</Text>
                  <Text style={styles.reviewValue}>{name}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Email</Text>
                  <Text style={styles.reviewValue}>{email}</Text>
                </View>
                {phone && (
                  <View style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>Mobile</Text>
                    <Text style={styles.reviewValue}>{phone}</Text>
                  </View>
                )}
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Hospital / Pharmacy</Text>
                  <Text style={styles.reviewValue}>{selectedFacility?.name}</Text>
                </View>
                <View style={styles.reviewRow}>
                  <Text style={styles.reviewLabel}>Role Scoping</Text>
                  <Text style={styles.reviewValue}>Chemist (Facility Scoped)</Text>
                </View>
              </View>
            </View>
          )}

          {/* Flow Action Buttons */}
          <View style={styles.actionButtonsRow}>
            <AppButton
              title={currentStep === 0 ? 'Cancel' : 'Back'}
              variant="outline"
              size="md"
              onPress={handleBack}
              disabled={isSaving}
            />
            {currentStep < STEPS.length - 1 ? (
              <AppButton title="Next step" variant="primary" size="md" onPress={handleNext} />
            ) : (
              <AppButton
                title={isSaving ? 'Provisioning...' : 'Confirm & Provision'}
                variant="primary"
                size="md"
                onPress={handleCreateChemist}
                disabled={isSaving}
              />
            )}
          </View>
        </View>

        {/* Facility Picker Modal */}
        <Modal
          visible={isFacilityModalVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setIsFacilityModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Select Healthcare Facility</Text>
                <TouchableOpacity onPress={() => setIsFacilityModalVisible(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <TextInput
                style={styles.modalSearch}
                placeholder="Search facility name or block..."
                value={facilitySearchQuery}
                onChangeText={setFacilitySearchQuery}
              />

              <FlatList
                data={availableFacilities.filter(
                  (f) =>
                    !facilitySearchQuery ||
                    f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase()) ||
                    f.block.toLowerCase().includes(facilitySearchQuery.toLowerCase())
                )}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[styles.facilityItem, selectedFacility?.id === item.id && styles.facilityItemActive]}
                    onPress={() => {
                      setSelectedFacility(item);
                      setIsFacilityModalVisible(false);
                    }}
                  >
                    <Text style={styles.facilityItemName}>{item.name}</Text>
                    <Text style={styles.facilityItemMeta}>
                      {item.type.toUpperCase()} · {item.block}, {item.district}
                    </Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          </View>
        </Modal>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  formContainer: {
    maxWidth: MAX_FORM_WIDTH,
    alignSelf: 'center',
    width: '100%',
    padding: spacing.md,
  },
  stepBlock: {
    marginVertical: spacing.md,
  },
  stepTitle: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  stepSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.md,
    marginTop: spacing.xxs,
  },
  inputLabel: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  selectorBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  selectorValue: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  selectorSub: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  errorText: {
    ...typography.caption,
    color: colors.error,
    marginTop: -spacing.sm,
    marginBottom: spacing.sm,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  reviewCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.md,
    gap: spacing.sm,
  },
  reviewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xxs,
  },
  reviewLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  reviewValue: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  reviewHighlight: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: roleColors.chemist.primary,
  },
  generalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.errorLight,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    marginBottom: spacing.md,
  },
  generalErrorText: {
    ...typography.caption,
    color: colors.error,
  },
  successContainer: {
    alignItems: 'center',
    padding: spacing.xl,
  },
  successIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: roleColors.chemist.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  successTitle: {
    ...typography.h2,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  successSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  credentialCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 450,
    gap: spacing.sm,
  },
  credentialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  credentialLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  credentialValue: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  credentialValueHighlight: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: roleColors.chemist.primary,
  },
  successActions: {
    marginTop: spacing.xl,
    width: '100%',
    maxWidth: 450,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.lg,
    padding: spacing.lg,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  modalSearch: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    ...typography.body,
  },
  facilityItem: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  facilityItemActive: {
    backgroundColor: roleColors.chemist.subtle,
  },
  facilityItemName: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  facilityItemMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
