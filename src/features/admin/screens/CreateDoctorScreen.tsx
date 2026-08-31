/**
 * Doctor Account Provisioning Screen for Administrators.
 * 4-Step Progressive Workflow:
 * 1. Personal Details (Doctor Full Name, Official Email, Mobile Number)
 * 2. Clinical Profile & Specialization
 * 3. Hospital Facility & Temporary Password Setup
 * 4. Structured Review & Confirm
 * Aligned with UI/UX Master Plan, Progressive Disclosure, and Doctor Provisioning Standards.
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

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'CreateDoctor'>;

const STEPS = [
  { key: 'personal', label: 'Doctor details' },
  { key: 'clinical', label: 'Specialization' },
  { key: 'facility', label: 'Facility & access' },
  { key: 'review', label: 'Review & confirm' },
];

const SPECIALIZATIONS = [
  'General Medicine',
  'Obstetrics & Gynecology (OB/GYN)',
  'Pediatrics & Child Health',
  'Cardiology',
  'Orthopedics & Trauma',
  'Community Health & Family Medicine',
  'General Surgery',
  'Dermatology',
];

export const CreateDoctorScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();

  const [currentStep, setCurrentStep] = useState(0);

  // Form Fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [specialization, setSpecialization] = useState(SPECIALIZATIONS[0]);
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [staffIdentifier] = useState(() => generateStaffIdentifier('doctor'));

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
          const preferred = facs.find((f) => ['district_hospital', 'sub_district_hospital', 'chc'].includes(f.type)) || facs[0];
          setSelectedFacility(preferred);
        }
      } catch (err) {
        logger.error('CreateDoctorScreen', 'Failed to load facility list', { error: String(err) });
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
        errs.name = 'Full doctor name is required (at least 2 characters)';
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        errs.email = 'Valid official email is required';
      }
      if (cleanPhone && cleanPhone.length !== 10) {
        errs.phone = 'Mobile number must be exactly 10 digits';
      }
    } else if (currentStep === 1) {
      if (!specialization) {
        errs.specialization = 'Please select a clinical specialization';
      }
    } else if (currentStep === 2) {
      if (!selectedFacility) {
        errs.facility = 'Please assign a primary hospital/facility';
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

  const handleCreate = async () => {
    setIsSaving(true);
    try {
      const result = await adminService.createDoctor({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim().replace(/\D/g, '') || undefined,
        facilityId: selectedFacility?.id || 'fac_karjat_sdh',
        specialization,
        initialPassword: initialPassword.trim(),
        staffIdentifier: staffIdentifier,
      });

      if (result.data) {
        setCreatedProfile(result.data);
      } else if (result.error) {
        setErrors({ global: result.error });
      }
    } catch (err: any) {
      logger.error('CreateDoctorScreen', 'Provisioning error', { error: String(err) });
      setErrors({ global: err.message || 'Failed to provision doctor account' });
    } finally {
      setIsSaving(false);
    }
  };

  const filteredFacilities = availableFacilities.filter((f) =>
    f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase()) ||
    f.district.toLowerCase().includes(facilitySearchQuery.toLowerCase())
  );

  return (
    <AppShell>
      <AppHeader
        title="Provision Doctor Account"
        subtitle="Onboard licensed clinical specialist"
        onBack={handleBack}
      />

      <ScreenContainer hasStickyBottom={!createdProfile}>
        <View style={styles.formContainer}>
            {/* Step Progress Tracker */}
            <StepIndicator steps={STEPS} currentStepIndex={currentStep} />

            {/* Error Banner */}
            {errors.global ? (
              <View style={styles.errorBanner}>
                <AppIcon name="warning" size="xs" color={colors.danger} />
                <Text style={styles.errorBannerText}>{errors.global}</Text>
              </View>
            ) : null}

            {/* Success Confirmation View */}
            {createdProfile ? (
              <View style={styles.successCard}>
                <View style={styles.successIconBadge}>
                  <AppIcon name="check" size="md" color={colors.success} />
                </View>
                <Text style={styles.successTitle}>Doctor Account Provisioned</Text>
                <Text style={styles.successSub}>
                  Clinical account created and linked to hospital referral queue.
                </Text>

                <View style={styles.summaryBox}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Assigned Doctor ID</Text>
                    <Text style={styles.summaryValueHighlight}>{createdProfile.staffIdentifier}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Doctor Name</Text>
                    <Text style={styles.summaryValue}>{createdProfile.name}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Official Email</Text>
                    <Text style={styles.summaryValue}>{createdProfile.email}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Specialization</Text>
                    <Text style={styles.summaryValue}>{createdProfile.specialization}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Assigned Facility</Text>
                    <Text style={styles.summaryValue}>{selectedFacility?.name}</Text>
                  </View>
                </View>

                <AppButton
                  title="Done & Return to Directory"
                  onPress={() => navigation.goBack()}
                  size="md"
                  style={{ width: '100%', marginTop: spacing.md }}
                />
              </View>
            ) : (
              /* Step Form Panes */
              <>
                {/* STEP 1: Personal Details */}
                {currentStep === 0 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Doctor Details</Text>
                    <Text style={styles.stepSectionDesc}>Enter the clinician's legal name, official email, and contact number.</Text>

                    <AppTextInput
                      label="Full Name *"
                      placeholder="e.g. Dr. Sanjeev Kapoor"
                      value={name}
                      onChangeText={(t) => {
                        setName(t);
                        if (errors.name) setErrors((e) => ({ ...e, name: '' }));
                      }}
                      error={errors.name}
                      leftIcon="medical"
                    />

                    <AppTextInput
                      label="Official Email *"
                      placeholder="e.g. sanjeev.kapoor@hospital.gov.in"
                      value={email}
                      onChangeText={(t) => {
                        setEmail(t);
                        if (errors.email) setErrors((e) => ({ ...e, email: '' }));
                      }}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      error={errors.email}
                      leftIcon="mail"
                    />

                    <AppTextInput
                      label="Mobile Number (Optional)"
                      placeholder="e.g. 9820011223"
                      value={phone}
                      onChangeText={(t) => {
                        setPhone(t.replace(/\D/g, '').slice(0, 10));
                        if (errors.phone) setErrors((e) => ({ ...e, phone: '' }));
                      }}
                      keyboardType="phone-pad"
                      maxLength={10}
                      error={errors.phone}
                      leftIcon="call"
                    />
                  </View>
                )}

                {/* STEP 2: Clinical Specialization */}
                {currentStep === 1 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Clinical Specialization</Text>
                    <Text style={styles.stepSectionDesc}>Select the primary medical specialty for referral triage routing.</Text>

                    <View style={styles.specList}>
                      {SPECIALIZATIONS.map((spec) => {
                        const isSelected = specialization === spec;
                        return (
                          <TouchableOpacity
                            key={spec}
                            style={[styles.specCard, isSelected && styles.specCardActive]}
                            onPress={() => setSpecialization(spec)}
                            activeOpacity={0.7}
                          >
                            <View style={[styles.specRadio, isSelected && styles.specRadioActive]}>
                              {isSelected && <View style={styles.specRadioInner} />}
                            </View>
                            <Text style={[styles.specText, isSelected && styles.specTextActive]}>
                              {spec}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}

                {/* STEP 3: Facility Assignment & Temporary Password */}
                {currentStep === 2 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Facility & Access Setup</Text>
                    <Text style={styles.stepSectionDesc}>Assign the doctor to a destination hospital and configure temporary login credentials.</Text>

                    {/* Facility Selector */}
                    <Text style={styles.fieldLabel}>Assigned Healthcare Facility *</Text>
                    <TouchableOpacity
                      style={styles.pickerSelector}
                      onPress={() => setIsFacilityModalVisible(true)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.pickerLeft}>
                        <AppIcon name="hospital" size="xs" color={colors.primary} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pickerValueText} numberOfLines={1}>
                            {selectedFacility ? selectedFacility.name : 'Select Destination Hospital'}
                          </Text>
                          {selectedFacility ? (
                            <Text style={styles.pickerSubText}>{selectedFacility.district} · {selectedFacility.type.toUpperCase()}</Text>
                          ) : null}
                        </View>
                      </View>
                      <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                    </TouchableOpacity>

                    {/* Password Setup */}
                    <View style={{ marginTop: spacing.md }}>
                      <PasswordInput
                        label="Temporary Password *"
                        placeholder="Create temporary password"
                        value={initialPassword}
                        onChangeText={(t) => {
                          setInitialPassword(t);
                          if (errors.initialPassword) setErrors((e) => ({ ...e, initialPassword: '' }));
                        }}
                        error={errors.initialPassword}
                        helperText="The doctor will be prompted to change this on first login"
                      />

                      <PasswordInput
                        label="Confirm Password"
                        placeholder="Re-enter password"
                        value={confirmPassword}
                        onChangeText={(t) => {
                          setConfirmPassword(t);
                          if (errors.confirmPassword) setErrors((e) => ({ ...e, confirmPassword: '' }));
                        }}
                        error={errors.confirmPassword}
                      />
                    </View>
                  </View>
                )}

                {/* STEP 4: Review & Confirm */}
                {currentStep === 3 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Review & Confirm</Text>
                    <Text style={styles.stepSectionDesc}>Verify details before provisioning the doctor account.</Text>

                    <View style={styles.summaryBox}>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Assigned Doctor ID</Text>
                        <Text style={styles.summaryValueHighlight}>{staffIdentifier}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Doctor Name</Text>
                        <Text style={styles.summaryValue}>{name}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Official Email</Text>
                        <Text style={styles.summaryValue}>{email}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Specialization</Text>
                        <Text style={styles.summaryValue}>{specialization}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Assigned Facility</Text>
                        <Text style={styles.summaryValue}>{selectedFacility?.name}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Temporary Credential</Text>
                        <Text style={styles.summaryValue}>Configured (Encrypted)</Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* Step Action Buttons */}
                <View style={styles.buttonRow}>
                  {currentStep > 0 && (
                    <AppButton
                      title="Back"
                      variant="secondary"
                      onPress={handleBack}
                      disabled={isSaving}
                      style={{ flex: 1 }}
                    />
                  )}
                  {currentStep < STEPS.length - 1 ? (
                    <AppButton
                      title="Next"
                      onPress={handleNext}
                      style={{ flex: 1 }}
                    />
                  ) : (
                    <AppButton
                      title="Create Doctor Account"
                      onPress={handleCreate}
                      isLoading={isSaving}
                      disabled={isSaving}
                      style={{ flex: 2 }}
                    />
                  )}
                </View>
              </>
            )}
          </View>
      </ScreenContainer>

      {/* Facility Picker Modal */}
      <Modal visible={isFacilityModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Healthcare Facility</Text>
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search facility name or district..."
              value={facilitySearchQuery}
              onChangeText={setFacilitySearchQuery}
            />
            <FlatList
              data={filteredFacilities}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalListItem}
                  onPress={() => {
                    setSelectedFacility(item);
                    setIsFacilityModalVisible(false);
                    setFacilitySearchQuery('');
                  }}
                >
                  <Text style={styles.modalListItemText}>{item.name}</Text>
                  <Text style={styles.modalListItemSub}>{item.district} · {item.type.toUpperCase()}</Text>
                </TouchableOpacity>
              )}
              style={{ maxHeight: 300 }}
            />
            <AppButton
              title="Cancel"
              variant="secondary"
              onPress={() => setIsFacilityModalVisible(false)}
              size="sm"
              style={{ marginTop: spacing.sm }}
            />
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  formContainer: {
    width: '100%',
    maxWidth: MAX_FORM_WIDTH,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  stepPane: {
    paddingVertical: spacing.xs,
  },
  stepSectionHeader: {
    ...typography.sectionTitle,
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  stepSectionDesc: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  fieldLabel: {
    ...typography.label,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  specList: {
    gap: spacing.xs,
  },
  specCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  specCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  specRadio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  specRadioActive: {
    borderColor: colors.primary,
  },
  specRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  specText: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
  },
  specTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  pickerSelector: {
    minHeight: layout.inputHeight,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  pickerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  pickerValueText: {
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  pickerSubText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  summaryBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
  },
  summaryValue: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  summaryValueHighlight: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: roleColors.doctor.primary,
    fontWeight: '800',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    gap: spacing.xs,
  },
  errorBannerText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.dangerText,
    flex: 1,
  },
  successCard: {
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  successIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.successBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  successTitle: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  successSub: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.md,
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
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  modalSearchInput: {
    minHeight: 40,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    fontSize: 14,
    marginBottom: spacing.sm,
  },
  modalListItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  modalListItemText: {
    fontSize: 14,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  modalListItemSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
