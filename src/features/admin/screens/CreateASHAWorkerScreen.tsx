/**
 * ASHA Worker Provisioning & Catchment Assignment Screen for Administrators.
 * 4-Step Progressive Workflow:
 * 1. Personal Details (Name, Phone, Email)
 * 2. Field Assignment (District, Taluka, Village/Locality)
 * 3. Facility & Security (Primary Health Facility, Initial PIN Setup)
 * 4. Structured Review & Confirm
 * Aligned with UI/UX Master Plan, Progressive Disclosure, and Maharashtra Geographic Standards.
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
import { PinInput } from '../../../components/PinInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { adminService } from '../../../services/adminService';
import { generateStaffIdentifier } from '../../../core/staffIdGenerator';
import { MAHARASHTRA_DISTRICTS, DistrictReference } from '../../../core/geographicData';
import { Facility, Profile } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { MAX_FORM_WIDTH } from '../../../core/responsive';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'CreateASHAWorker'>;

const STEPS = [
  { key: 'personal', label: 'Personal details' },
  { key: 'assignment', label: 'Field catchment' },
  { key: 'facility', label: 'Facility & security' },
  { key: 'review', label: 'Review & confirm' },
];

export const CreateASHAWorkerScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();

  const [currentStep, setCurrentStep] = useState(0);

  // Form Fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [initialPin, setInitialPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictReference>(() => {
    return MAHARASHTRA_DISTRICTS.find((d) => d.code === 'RGD') || MAHARASHTRA_DISTRICTS[0];
  });
  const [selectedTaluka, setSelectedTaluka] = useState<string>('');
  const [village, setVillage] = useState('');
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [staffIdentifier] = useState(() => generateStaffIdentifier('asha'));

  // Modals State
  const [isDistrictModalVisible, setIsDistrictModalVisible] = useState(false);
  const [districtSearchQuery, setDistrictSearchQuery] = useState('');
  const [availableFacilities, setAvailableFacilities] = useState<Facility[]>([]);
  const [isFacilityModalVisible, setIsFacilityModalVisible] = useState(false);
  const [facilitySearchQuery, setFacilitySearchQuery] = useState('');

  // Submission State
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [createdProfile, setCreatedProfile] = useState<Profile | null>(null);

  // Set default taluka when district changes
  useEffect(() => {
    if (selectedDistrict && selectedDistrict.talukas.length > 0) {
      setSelectedTaluka(selectedDistrict.talukas[0]);
    }
  }, [selectedDistrict]);

  // Load facilities for the selected district
  useEffect(() => {
    async function loadFacilities() {
      try {
        const facs = await facilityRepository.getByDistrict(selectedDistrict.name);
        setAvailableFacilities(facs);
        if (facs.length > 0) {
          const preferred = facs.find((f) => ['sub_centre', 'phc'].includes(f.type)) || facs[0];
          setSelectedFacility(preferred);
        }
      } catch (err) {
        logger.error('CreateASHAWorkerScreen', 'Failed to load district facilities', { error: String(err) });
      }
    }
    loadFacilities();
  }, [selectedDistrict]);

  const handleNext = () => {
    const errs: Record<string, string> = {};

    if (currentStep === 0) {
      const cleanName = name.trim();
      const cleanPhone = phone.trim().replace(/\D/g, '');
      if (!cleanName || cleanName.length < 2) {
        errs.name = 'Full name is required (at least 2 characters)';
      }
      if (!cleanPhone || cleanPhone.length !== 10) {
        errs.phone = 'Valid 10-digit Indian mobile number is required';
      }
      if (email.trim() && !email.includes('@')) {
        errs.email = 'Enter a valid email address';
      }
    } else if (currentStep === 1) {
      if (!village.trim()) {
        errs.village = 'Operational catchment village / locality is required';
      }
      if (!selectedTaluka) {
        errs.taluka = 'Please select a taluka';
      }
    } else if (currentStep === 2) {
      if (!initialPin || initialPin.length !== 6) {
        errs.initialPin = '6-digit initial security PIN is required';
      }
      if (confirmPin && initialPin !== confirmPin) {
        errs.confirmPin = 'PINs do not match';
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
      const result = await adminService.createASHAWorker({
        name: name.trim(),
        phone: phone.trim().replace(/\D/g, ''),
        email: email.trim() || undefined,
        district: selectedDistrict.name,
        taluka: selectedTaluka,
        village: village.trim(),
        facilityId: selectedFacility?.id,
        initialPin: initialPin.trim(),
        staffIdentifier: staffIdentifier,
      });

      if (result.data) {
        setCreatedProfile(result.data);
      } else if (result.error) {
        setErrors({ global: result.error });
      }
    } catch (err: any) {
      logger.error('CreateASHAWorkerScreen', 'Provisioning error', { error: String(err) });
      setErrors({ global: err.message || 'Failed to provision ASHA worker account' });
    } finally {
      setIsSaving(false);
    }
  };

  // Filter districts and facilities for modals
  const filteredDistricts = MAHARASHTRA_DISTRICTS.filter((d) =>
    d.name.toLowerCase().includes(districtSearchQuery.toLowerCase())
  );
  const filteredFacilities = availableFacilities.filter((f) =>
    f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase())
  );

  return (
    <AppShell>
      <AppHeader
        title="Provision ASHA Worker"
        subtitle="Create verified field worker identity"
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
                <Text style={styles.successTitle}>ASHA Account Provisioned</Text>
                <Text style={styles.successSub}>
                  Official worker identity created and linked to operational catchment.
                </Text>

                <View style={styles.summaryBox}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Staff ID</Text>
                    <Text style={styles.summaryValueHighlight}>{createdProfile.staffIdentifier}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Worker Name</Text>
                    <Text style={styles.summaryValue}>{createdProfile.name}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Mobile</Text>
                    <Text style={styles.summaryValue}>{createdProfile.phone}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Catchment</Text>
                    <Text style={styles.summaryValue}>{createdProfile.assignedCatchment}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Facility</Text>
                    <Text style={styles.summaryValue}>{selectedFacility?.name || 'Primary Sub-Centre'}</Text>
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
                    <Text style={styles.stepSectionHeader}>ASHA Worker Details</Text>
                    <Text style={styles.stepSectionDesc}>Enter the field worker's legal name and contact details.</Text>

                    <AppTextInput
                      label="Full Name *"
                      placeholder="e.g. Sunita Anant Patil"
                      value={name}
                      onChangeText={(t) => {
                        setName(t);
                        if (errors.name) setErrors((e) => ({ ...e, name: '' }));
                      }}
                      error={errors.name}
                      leftIcon="user"
                    />

                    <AppTextInput
                      label="Mobile Number (10 Digits) *"
                      placeholder="e.g. 9876543210"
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

                    <AppTextInput
                      label="Official Email (Optional)"
                      placeholder="e.g. sunita.patil@gov.in"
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
                  </View>
                )}

                {/* STEP 2: Field Catchment Assignment */}
                {currentStep === 1 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Catchment Assignment</Text>
                    <Text style={styles.stepSectionDesc}>Assign the operational village and geographic catchment boundary.</Text>

                    {/* District Selector */}
                    <Text style={styles.fieldLabel}>District *</Text>
                    <TouchableOpacity
                      style={styles.pickerSelector}
                      onPress={() => setIsDistrictModalVisible(true)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.pickerLeft}>
                        <AppIcon name="location" size="xs" color={colors.primary} />
                        <Text style={styles.pickerValueText}>{selectedDistrict.name} District</Text>
                      </View>
                      <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                    </TouchableOpacity>

                    {/* Taluka Selector */}
                    <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>Taluka / Block *</Text>
                    <View style={styles.talukaList}>
                      {selectedDistrict.talukas.slice(0, 8).map((taluka) => {
                        const isSelected = selectedTaluka === taluka;
                        return (
                          <TouchableOpacity
                            key={taluka}
                            style={[styles.talukaChip, isSelected && styles.talukaChipActive]}
                            onPress={() => setSelectedTaluka(taluka)}
                            activeOpacity={0.7}
                          >
                            <Text style={[styles.talukaChipText, isSelected && styles.talukaChipTextActive]}>
                              {taluka}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Village Name Input */}
                    <View style={{ marginTop: spacing.md }}>
                      <AppTextInput
                        label="Village / Settlement Locality *"
                        placeholder="e.g. Shivajinagar"
                        value={village}
                        onChangeText={(t) => {
                          setVillage(t);
                          if (errors.village) setErrors((e) => ({ ...e, village: '' }));
                        }}
                        error={errors.village}
                        leftIcon="home"
                      />
                    </View>
                  </View>
                )}

                {/* STEP 3: Healthcare Facility & Security */}
                {currentStep === 2 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Facility & Initial PIN</Text>
                    <Text style={styles.stepSectionDesc}>Link the worker to a primary health facility and configure access.</Text>

                    {/* Facility Selector */}
                    <Text style={styles.fieldLabel}>Supervising Healthcare Facility</Text>
                    <TouchableOpacity
                      style={styles.pickerSelector}
                      onPress={() => setIsFacilityModalVisible(true)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.pickerLeft}>
                        <AppIcon name="hospital" size="xs" color={colors.primary} />
                        <Text style={styles.pickerValueText} numberOfLines={1}>
                          {selectedFacility ? selectedFacility.name : 'Select Primary Sub-Centre / PHC'}
                        </Text>
                      </View>
                      <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
                    </TouchableOpacity>

                    {/* PIN Setup */}
                    <View style={{ marginTop: spacing.md }}>
                      <PinInput
                        label="Initial 6-Digit PIN *"
                        value={initialPin}
                        onChangeText={(t) => {
                          setInitialPin(t);
                          if (errors.initialPin) setErrors((e) => ({ ...e, initialPin: '' }));
                        }}
                        error={errors.initialPin}
                        helperText="Confidential PIN for offline login on field mobile"
                      />

                      <PinInput
                        label="Confirm PIN"
                        value={confirmPin}
                        onChangeText={(t) => {
                          setConfirmPin(t);
                          if (errors.confirmPin) setErrors((e) => ({ ...e, confirmPin: '' }));
                        }}
                        error={errors.confirmPin}
                        placeholder="Re-enter PIN"
                      />
                    </View>
                  </View>
                )}

                {/* STEP 4: Review & Confirm */}
                {currentStep === 3 && (
                  <View style={styles.stepPane}>
                    <Text style={styles.stepSectionHeader}>Review & Confirm</Text>
                    <Text style={styles.stepSectionDesc}>Verify details before generating the official ASHA identity.</Text>

                    <View style={styles.summaryBox}>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Assigned Staff ID</Text>
                        <Text style={styles.summaryValueHighlight}>{staffIdentifier}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Worker Name</Text>
                        <Text style={styles.summaryValue}>{name}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Contact Mobile</Text>
                        <Text style={styles.summaryValue}>{phone}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Catchment Location</Text>
                        <Text style={styles.summaryValue}>{village}, {selectedTaluka}, {selectedDistrict.name}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>Supervising Facility</Text>
                        <Text style={styles.summaryValue}>{selectedFacility?.name || 'Primary Sub-Centre'}</Text>
                      </View>
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabel}>PIN Configuration</Text>
                        <Text style={styles.summaryValue}>Configured (6 Digits)</Text>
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
                      title="Create ASHA Account"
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

      {/* District Picker Modal */}
      <Modal visible={isDistrictModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Maharashtra District</Text>
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search district name..."
              value={districtSearchQuery}
              onChangeText={setDistrictSearchQuery}
            />
            <FlatList
              data={filteredDistricts}
              keyExtractor={(item) => item.code}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalListItem}
                  onPress={() => {
                    setSelectedDistrict(item);
                    setIsDistrictModalVisible(false);
                    setDistrictSearchQuery('');
                  }}
                >
                  <Text style={styles.modalListItemText}>{item.name}</Text>
                </TouchableOpacity>
              )}
              style={{ maxHeight: 300 }}
            />
            <AppButton
              title="Cancel"
              variant="secondary"
              onPress={() => setIsDistrictModalVisible(false)}
              size="sm"
              style={{ marginTop: spacing.sm }}
            />
          </View>
        </View>
      </Modal>

      {/* Facility Picker Modal */}
      <Modal visible={isFacilityModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Healthcare Facility</Text>
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search facility name..."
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
                  <Text style={styles.modalListItemSub}>{item.type.toUpperCase()}</Text>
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
  talukaList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  talukaChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  talukaChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  talukaChipText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  talukaChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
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
    color: roleColors.asha.primary,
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
