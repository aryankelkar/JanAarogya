/**
 * ASHA-Assisted Patient Registration & Enrollment Screen.
 * Maharashtra-Wide 3-Step Wizard:
 *   Step 1: Patient Details (Name, Age, Gender)
 *   Step 2: Location, Contact & Address (District, Taluka, Village with contextual suggestions, Mobile, ABHA ID, Address)
 *   Step 3: Review & 6-Digit PIN Setup (Unique Patient ID, PIN creation, Duplicate detection)
 *   Completion: Registration Complete Success Confirmation
 * Aligned with UI/UX 5.0 Mobile-First Information Architecture and Layout Standards.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  BackHandler,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  ScrollView,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../../../components/layout/AppHeader';
import { KeyboardAwareFormScreen } from '../../../components/layout/KeyboardAwareFormScreen';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { PinInput } from '../../../components/PinInput';
import { StepIndicator } from '../../../components/layout/StepIndicator';
import { AppIcon } from '../../../components/icons/AppIcon';
import { patientRepository } from '../../../storage';
import { accountPatientRepository } from '../../../storage/repositories/accountPatientRepository';
import { useSessionStore } from '../../../core/sessionStore';
import { generatePatientIdentifier } from '../../../core/patientIdGenerator';
import { normalizePhoneNumber } from '../../../core/phoneUtils';
import { generateSalt, hashPin } from '../../../core/pinCrypto';
import {
  patientRegistrationSchema,
  PatientRegistrationInput,
} from '../validation/patientSchemas';
import {
  DistrictReference,
  MAHARASHTRA_DISTRICTS,
  validateMaharashtraHierarchy,
  getVillagesForTaluka,
} from '../../../core/geographicData';
import { Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface RegisterPatientScreenProps {
  onPatientRegistered?: (patient: Patient) => void;
  onNavigateToProfile?: (patient: Patient) => void;
  onCancel?: () => void;
}

export const RegisterPatientScreen: React.FC<RegisterPatientScreenProps> = ({
  onPatientRegistered,
  onNavigateToProfile,
  onCancel,
}) => {
  const { t } = useTranslation();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_general';
  const assignedCatchment = useSessionStore((state) => state.assignedCatchment);

  // Wizard Step: 1 = Details, 2 = Location & Contact, 3 = Review & PIN, 4 = Success
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1 Form Fields
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('female');

  // Step 2 Maharashtra Geographic Fields
  const [selectedDistrict, setSelectedDistrict] = useState<DistrictReference>(() => {
    return MAHARASHTRA_DISTRICTS.find((d) => d.code === 'RGD') || MAHARASHTRA_DISTRICTS[0];
  });
  const [selectedTaluka, setSelectedTaluka] = useState<string>('');
  const [village, setVillage] = useState(assignedCatchment || '');
  const [address, setAddress] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [abhaId, setAbhaId] = useState('');

  // District Selection Modal State
  const [isDistrictModalVisible, setIsDistrictModalVisible] = useState(false);
  const [districtSearchQuery, setDistrictSearchQuery] = useState('');

  // Step 3 PIN Credentials & Assigned Patient ID
  const [patientId, setPatientId] = useState(() => generatePatientIdentifier(selectedDistrict.code));
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [confirmDuplicateAccepted, setConfirmDuplicateAccepted] = useState(false);

  // State Management
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<Patient[]>([]);
  const [createdPatient, setCreatedPatient] = useState<Patient | null>(null);

  // Input Navigation Refs
  const firstNameRef = useRef<TextInput>(null);
  const lastNameRef = useRef<TextInput>(null);
  const ageRef = useRef<TextInput>(null);
  const villageRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const contactNumberRef = useRef<TextInput>(null);
  const abhaIdRef = useRef<TextInput>(null);

  // Set default taluka when district changes
  useEffect(() => {
    if (selectedDistrict && selectedDistrict.talukas.length > 0) {
      const defaultTaluka = selectedDistrict.talukas[0];
      setSelectedTaluka(defaultTaluka);
      setPatientId(generatePatientIdentifier(selectedDistrict.code));
      if (!assignedCatchment) {
        const villages = getVillagesForTaluka(selectedDistrict.name, defaultTaluka);
        if (villages.length > 0) {
          setVillage(villages[0]);
        }
      }
    }
  }, [selectedDistrict, assignedCatchment]);

  // Step 1 Validation -> Proceed to Step 2
  const handleNextToStep2 = () => {
    const fieldErrors: Record<string, string> = {};
    if (!firstName.trim() || firstName.trim().length < 2) {
      fieldErrors.firstName = 'First name must be at least 2 characters';
    }
    if (!lastName.trim()) {
      fieldErrors.lastName = 'Last name is required';
    }
    const ageNum = parseInt(age, 10);
    if (isNaN(ageNum) || ageNum < 0 || ageNum > 120) {
      fieldErrors.age = 'Enter a valid age between 0 and 120';
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      if (fieldErrors.firstName) {
        firstNameRef.current?.focus();
      } else if (fieldErrors.lastName) {
        lastNameRef.current?.focus();
      } else if (fieldErrors.age) {
        ageRef.current?.focus();
      }
      return;
    }

    setErrors({});
    setCurrentStep(2);
  };

  // Step 2 Validation & Duplicate Check -> Proceed to Step 3
  const handleNextToStep3 = async () => {
    const fieldErrors: Record<string, string> = {};
    if (!village.trim()) {
      fieldErrors.village = 'Village / locality name is required';
    }

    // Validate Maharashtra geographic hierarchy
    const geoValidation = validateMaharashtraHierarchy(selectedDistrict.name, selectedTaluka);
    if (!geoValidation.valid) {
      fieldErrors.village = geoValidation.error || 'Invalid geographic location';
    }

    if (contactNumber.trim()) {
      const cleanPhone = contactNumber.replace(/[^0-9]/g, '');
      if (cleanPhone.length < 10) {
        fieldErrors.contactNumber = 'Enter a valid 10-digit mobile number';
      }
    }

    if (abhaId.trim()) {
      const cleanAbha = abhaId.replace(/[^0-9]/g, '');
      if (cleanAbha.length !== 14) {
        fieldErrors.abhaId = 'ABHA Health ID must be exactly 14 digits';
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    // Check for duplicate patient records
    try {
      const duplicates = await patientRepository.checkDuplicate({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        age: parseInt(age, 10) || 0,
        gender,
        village: village.trim(),
        contactNumber: contactNumber.trim() || undefined,
        abhaId: abhaId.trim() || undefined,
      });

      setDuplicateMatches(duplicates);
      setConfirmDuplicateAccepted(duplicates.length === 0);
    } catch (err) {
      logger.warn('RegisterPatientScreen', 'Duplicate check warning', { error: String(err) });
      setDuplicateMatches([]);
      setConfirmDuplicateAccepted(true);
    }

    setErrors({});
    setCurrentStep(3);
  };

  // Step 3 PIN Validation & Final Submission
  const handleCompleteEnrollment = async () => {
    const fieldErrors: Record<string, string> = {};

    if (!pin || pin.length !== 6 || !/^\d{6}$/.test(pin)) {
      fieldErrors.pin = 'PIN must be exactly 6 digits';
    }
    if (pin !== confirmPin) {
      fieldErrors.confirmPin = 'PINs do not match. Please re-enter';
    }
    if (duplicateMatches.length > 0 && !confirmDuplicateAccepted) {
      fieldErrors.form = 'Please review duplicate warning and confirm before registering';
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    const ageNum = parseInt(age, 10);
    const normalizedPhone = contactNumber.trim() ? normalizePhoneNumber(contactNumber.trim()) : undefined;

    const input: PatientRegistrationInput = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      age: ageNum,
      gender,
      village: village.trim(),
      district: selectedDistrict.name,
      taluka: selectedTaluka,
      state: 'Maharashtra',
      address: address.trim() || undefined,
      contactNumber: normalizedPhone,
      abhaId: abhaId.trim() || undefined,
    };

    const validation = patientRegistrationSchema.safeParse(input);
    if (!validation.success) {
      const valErrors: Record<string, string> = {};
      for (const err of validation.error.errors) {
        if (err.path[0]) {
          valErrors[err.path[0].toString()] = err.message;
        }
      }
      setErrors(valErrors);
      return;
    }

    setIsSaving(true);
    try {
      logger.info('RegisterPatientScreen', `Enrolling new patient in ${selectedDistrict.name}...`, {
        patientId,
        village: input.village,
      });

      // 1. Generate salt and hash 6-digit PIN
      const pinSalt = generateSalt();
      const pinHash = hashPin(pin, pinSalt);

      // 2. Clear plaintext PIN state immediately
      setPin('');
      setConfirmPin('');

      // 3. Persist locally to SQLite via repository
      const patient = await patientRepository.create({
        patientIdentifier: patientId,
        demographics: {
          firstName: input.firstName,
          lastName: input.lastName,
          age: input.age,
          gender: input.gender,
          village: input.village,
          district: input.district,
          taluka: input.taluka,
          state: input.state,
          address: input.address,
          contactNumber: input.contactNumber,
          abhaId: input.abhaId,
        },
        registeredByAshaId: currentUserId,
        primaryFacilityId: assignedFacility,
        assignedAshaId: currentUserId,
        pinHash,
        pinSalt,
      });

      // 4. Link account_patients mapping for shared family phone
      if (normalizedPhone) {
        try {
          await accountPatientRepository.linkPatient({
            accountId: `acc_${normalizedPhone.replace(/\+/g, '')}`,
            patientId: patient.id,
            relationship: 'self',
            isPrimary: true,
          });
        } catch (linkErr) {
          logger.warn('RegisterPatientScreen', 'Account patient link notice', { error: String(linkErr) });
        }
      }

      setCreatedPatient(patient);
      setCurrentStep(4);
    } catch (err) {
      logger.error('RegisterPatientScreen', 'Patient registration failed', { error: String(err) });
      setErrors({ form: (err instanceof Error && err.message) ? err.message : 'Could not register patient. Please check inputs and try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      handleBackOrCancel();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [currentStep, firstName, lastName, age]);

  const handleBackOrCancel = () => {
    if (currentStep === 4) {
      if (onCancel) onCancel();
      return;
    }
    if (currentStep > 1) {
      setCurrentStep((prev) => ((prev - 1) as 1 | 2 | 3));
      return;
    }
    const isDirty = firstName.trim().length > 0 || lastName.trim().length > 0 || age.trim().length > 0;
    if (isDirty) {
      Alert.alert(
        'Discard Registration?',
        'You have entered patient information. Are you sure you want to leave without saving?',
        [
          { text: 'Keep Editing', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () => {
              if (onCancel) onCancel();
            },
          },
        ]
      );
    } else {
      if (onCancel) onCancel();
    }
  };

  const filteredDistricts = MAHARASHTRA_DISTRICTS.filter((d) =>
    d.name.toLowerCase().includes(districtSearchQuery.toLowerCase()) ||
    d.code.toLowerCase().includes(districtSearchQuery.toLowerCase()) ||
    d.headquarters.toLowerCase().includes(districtSearchQuery.toLowerCase())
  );

  return (
    <>
      <KeyboardAwareFormScreen
        header={
          <AppHeader
            title={t('patient.registerHeader', { defaultValue: 'Register New Patient' })}
            subtitle={
              currentStep === 4
                ? t('patient.registrationComplete', { defaultValue: 'Registration Complete' })
                : 'Maharashtra Continuum of Care'
            }
            onBack={handleBackOrCancel}
          />
        }
        actionFooter={
          currentStep < 4 ? (
            <KeyboardAwareActionFooter>
              <View style={styles.bottomButtonsRow}>
                {currentStep > 1 && (
                  <AppButton
                    title={t('common.back', { defaultValue: 'Back' })}
                    variant="outline"
                    size="lg"
                    onPress={handleBackOrCancel}
                    style={styles.backButton}
                  />
                )}

                {currentStep === 1 && (
                  <AppButton
                    title={t('common.next', { defaultValue: 'Next: Location' })}
                    variant="primary"
                    size="lg"
                    onPress={handleNextToStep2}
                    style={styles.nextButton}
                  />
                )}

                {currentStep === 2 && (
                  <AppButton
                    title={t('common.next', { defaultValue: 'Next: Set PIN' })}
                    variant="primary"
                    size="lg"
                    onPress={handleNextToStep3}
                    style={styles.nextButton}
                  />
                )}

                {currentStep === 3 && (
                  <AppButton
                    title={t('patient.completeEnrollment', { defaultValue: 'Complete Enrollment' })}
                    variant="primary"
                    size="lg"
                    onPress={handleCompleteEnrollment}
                    isLoading={isSaving}
                    style={styles.nextButton}
                  />
                )}
              </View>
            </KeyboardAwareActionFooter>
          ) : null
        }
      >
        {/* Compact Step Progress Indicator */}
        {currentStep < 4 && (
          <StepIndicator
            steps={[
              { key: 'details', label: 'Patient details' },
              { key: 'location', label: 'Location & contact' },
              { key: 'pin', label: 'PIN & review' },
            ]}
            currentStepIndex={currentStep - 1}
          />
        )}

        {/* Global Error Banner */}
        {errors.form ? (
          <View style={styles.errorBanner}>
            <AppIcon name="warning" size="xs" color={colors.danger} />
            <Text style={styles.errorBannerText}>{errors.form}</Text>
          </View>
        ) : null}

        {/* ========================================================
            STEP 1: PATIENT DEMOGRAPHIC DETAILS
            ======================================================== */}
        {currentStep === 1 && (
          <View style={styles.formContainer}>
            <AppTextInput
              ref={firstNameRef}
              label={`${t('patient.firstName', { defaultValue: 'First Name / नाव' })} *`}
              value={firstName}
              onChangeText={(text) => {
                setFirstName(text);
                if (errors.firstName) setErrors((prev) => ({ ...prev, firstName: '' }));
              }}
              placeholder="e.g. Sunita"
              error={errors.firstName}
              returnKeyType="next"
              onSubmitEditing={() => lastNameRef.current?.focus()}
            />

            <AppTextInput
              ref={lastNameRef}
              label={`${t('patient.lastName', { defaultValue: 'Last Name / आडनाव' })} *`}
              value={lastName}
              onChangeText={(text) => {
                setLastName(text);
                if (errors.lastName) setErrors((prev) => ({ ...prev, lastName: '' }));
              }}
              placeholder="e.g. Patil"
              error={errors.lastName}
              returnKeyType="next"
              onSubmitEditing={() => ageRef.current?.focus()}
            />

            <AppTextInput
              ref={ageRef}
              label={`${t('patient.age', { defaultValue: 'Age (Years) / वय' })} *`}
              value={age}
              onChangeText={(text) => {
                setAge(text.replace(/[^0-9]/g, ''));
                if (errors.age) setErrors((prev) => ({ ...prev, age: '' }));
              }}
              placeholder="e.g. 42"
              keyboardType="numeric"
              maxLength={3}
              error={errors.age}
              returnKeyType="done"
              onSubmitEditing={handleNextToStep2}
            />

            {/* Gender Selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                {t('patient.gender', { defaultValue: 'Gender / लिंग' })} *
              </Text>
              <View style={styles.genderRow}>
                {(['female', 'male', 'other'] as const).map((g) => {
                  const isSelected = gender === g;
                  const labelMap: Record<string, string> = {
                    female: 'Female (महिला)',
                    male: 'Male (पुरुष)',
                    other: 'Other (इतर)',
                  };
                  return (
                    <TouchableOpacity
                      key={g}
                      style={[styles.genderButton, isSelected && styles.genderButtonSelected]}
                      onPress={() => setGender(g)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      <Text
                        style={[
                          styles.genderButtonText,
                          isSelected && styles.genderButtonTextSelected,
                        ]}
                      >
                        {labelMap[g]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {/* ========================================================
            STEP 2: CONTACT & MAHARASHTRA GEOGRAPHIC LOCATION
            ======================================================== */}
        {currentStep === 2 && (
          <View style={styles.formContainer}>
            {/* GROUP 1: LOCATION */}
            <View style={styles.groupHeaderRow}>
              <Text style={styles.groupHeaderText}>Location</Text>
            </View>

            {/* District Selector Card */}
            <View style={styles.fieldGroup}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <Text style={styles.fieldLabel}>Maharashtra District *</Text>
                {assignedCatchment ? (
                  <Text style={{ fontSize: 11, color: colors.primaryDark, fontWeight: '600' }}>
                    Prefilled from assignment
                  </Text>
                ) : null}
              </View>
              <View style={styles.dropdownSelector}>
                <View style={styles.dropdownLeft}>
                  <AppIcon name="location" size="xs" color={colors.primary} />
                  <Text style={styles.dropdownValueText}>
                    {selectedDistrict.name} ({selectedDistrict.code})
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setIsDistrictModalVisible(true)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel="Change District"
                >
                  <Text style={styles.dropdownChangeText}>Change</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Taluka Selector */}
            {selectedDistrict.talukas.length > 0 && (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Taluka / Block ({selectedDistrict.name}) *</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsScrollRow}
                >
                  {selectedDistrict.talukas.map((taluka) => {
                    const isSelected = selectedTaluka === taluka;
                    return (
                      <TouchableOpacity
                        key={taluka}
                        style={[styles.chip, isSelected && styles.chipSelected]}
                        onPress={() => setSelectedTaluka(taluka)}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                          {taluka}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Village / Locality Input with Contextual Suggestions */}
            <AppTextInput
              ref={villageRef}
              label={`${t('patient.village', { defaultValue: 'Village / Locality / गाव' })} *`}
              value={village}
              onChangeText={(text) => {
                setVillage(text);
                if (errors.village) setErrors((prev) => ({ ...prev, village: '' }));
              }}
              placeholder="e.g. Shivajinagar / Kashele"
              error={errors.village}
              returnKeyType="next"
              onSubmitEditing={() => contactNumberRef.current?.focus()}
            />

            {/* Contextual Suggested Localities / Villages for selected Taluka */}
            {selectedTaluka && getVillagesForTaluka(selectedDistrict.name, selectedTaluka).length > 0 ? (
              <View style={styles.suggestedVillagesBox}>
                <Text style={styles.suggestedLabel}>Suggested in {selectedTaluka}:</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsScrollRow}
                >
                  {getVillagesForTaluka(selectedDistrict.name, selectedTaluka).map((vName) => {
                    const isSelected = village === vName;
                    return (
                      <TouchableOpacity
                        key={vName}
                        style={[styles.suggestionChip, isSelected && styles.suggestionChipSelected]}
                        onPress={() => {
                          setVillage(vName);
                          if (errors.village) setErrors((prev) => ({ ...prev, village: '' }));
                        }}
                        accessibilityRole="button"
                      >
                        <Text
                          style={[
                            styles.suggestionChipText,
                            isSelected && styles.suggestionChipTextSelected,
                          ]}
                        >
                          {vName}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* GROUP 2: CONTACT DETAILS */}
            <View style={[styles.groupHeaderRow, { marginTop: spacing.md }]}>
              <Text style={styles.groupHeaderText}>Contact Details</Text>
            </View>

            <AppTextInput
              ref={contactNumberRef}
              label={t('patient.contactNumber', { defaultValue: 'Mobile Number (10 Digits)' })}
              value={contactNumber}
              onChangeText={(text) => {
                setContactNumber(text);
                if (errors.contactNumber) setErrors((prev) => ({ ...prev, contactNumber: '' }));
              }}
              placeholder="9876543210"
              keyboardType="phone-pad"
              maxLength={15}
              error={errors.contactNumber}
              hintText="Shared household mobile numbers supported"
              returnKeyType="next"
              onSubmitEditing={() => abhaIdRef.current?.focus()}
            />

            <AppTextInput
              ref={abhaIdRef}
              label={t('patient.abhaId', { defaultValue: 'ABHA Health ID (Optional)' })}
              value={abhaId}
              onChangeText={(text) => {
                setAbhaId(text.replace(/[^0-9]/g, ''));
                if (errors.abhaId) setErrors((prev) => ({ ...prev, abhaId: '' }));
              }}
              placeholder="14-digit ABHA Number"
              keyboardType="numeric"
              maxLength={14}
              error={errors.abhaId}
              returnKeyType="next"
              onSubmitEditing={() => addressRef.current?.focus()}
            />

            {/* GROUP 3: ADDRESS */}
            <View style={[styles.groupHeaderRow, { marginTop: spacing.md }]}>
              <Text style={styles.groupHeaderText}>Address</Text>
            </View>

            <AppTextInput
              ref={addressRef}
              label="House / Landmark / Address (Optional)"
              value={address}
              onChangeText={setAddress}
              placeholder="e.g. Near Zilla Parishad School"
              returnKeyType="done"
              onSubmitEditing={handleNextToStep3}
            />
          </View>
        )}

        {/* ========================================================
            STEP 3: REVIEW, DUPLICATE DETECTION & PIN SETUP
            ======================================================== */}
        {currentStep === 3 && (
          <View style={styles.formContainer}>
            {/* Generated Unique Patient ID Card */}
            <View style={styles.patientSummaryBox}>
              <View style={styles.patientIdBadge}>
                <AppIcon name="shield" size="xs" color={colors.primaryDark} />
                <Text style={styles.patientIdBadgeText}>ASSIGNED PATIENT ID</Text>
              </View>
              <Text style={styles.patientIdDisplay}>{patientId}</Text>
              <Text style={styles.patientMetaText}>
                {firstName} {lastName} · {age} yrs · {gender.charAt(0).toUpperCase() + gender.slice(1)} · {village}, {selectedDistrict.name}
              </Text>
            </View>

            {/* Duplicate Detection Alert Banner */}
            {duplicateMatches.length > 0 && (
              <View style={styles.duplicateWarningCard}>
                <View style={styles.duplicateWarningHeader}>
                  <AppIcon name="warning" size="sm" color={colors.warningText} />
                  <Text style={styles.duplicateWarningTitle}>
                    {duplicateMatches.some((m) => m.patientIdentifier === patientId)
                      ? 'Definite Duplicate Record Detected (EXACT IDENTITY)'
                      : duplicateMatches.some((m) => abhaId && m.demographics.abhaId === abhaId.trim())
                      ? 'Definite Duplicate Record Detected (IDENTITY CONFLICT: Matching ABHA)'
                      : 'Possible Duplicate / Shared Household Match'}
                  </Text>
                </View>
                <Text style={styles.duplicateWarningBody}>
                  {duplicateMatches.some((m) => m.patientIdentifier === patientId)
                    ? 'A patient record with this canonical Patient ID already exists. Do not duplicate:'
                    : duplicateMatches.some((m) => abhaId && m.demographics.abhaId === abhaId.trim())
                    ? 'A registered patient already shares this unique ABHA number. Records cannot be automatically merged:'
                    : `Matching contact number or similar profile in ${village}, ${selectedDistrict.name}. Shared household mobile phones are allowed:`}
                </Text>
                {duplicateMatches.map((match) => {
                  const isIdMatch = match.patientIdentifier === patientId;
                  const isAbhaMatch = abhaId && match.demographics.abhaId === abhaId.trim();
                  const isPhoneMatch = contactNumber && match.demographics.contactNumber === contactNumber.trim();
                  return (
                    <View key={match.id} style={styles.duplicateMatchRow}>
                      <AppIcon name="user" size="xs" color={isIdMatch || isAbhaMatch ? colors.danger : colors.primaryDark} />
                      <View style={{ flex: 1, marginLeft: spacing.xs }}>
                        <Text style={[styles.duplicateMatchText, (isIdMatch || isAbhaMatch) && { color: colors.danger, fontWeight: '700' }]}>
                          {match.demographics.firstName} {match.demographics.lastName} ({match.demographics.age}y, {match.demographics.gender}) · ID: {match.patientIdentifier || "JA-PAT-PENDING"}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                          {isIdMatch
                            ? '🔴 EXACT IDENTITY (Canonical Patient ID) · '
                            : isAbhaMatch
                            ? '⚠️ IDENTITY CONFLICT (Same ABHA) · '
                            : isPhoneMatch
                            ? '📞 POSSIBLE MATCH (Shared Household Phone) · '
                            : '📍 POSSIBLE MATCH · '}
                          {match.demographics.village}, {selectedDistrict.name}
                        </Text>
                      </View>
                    </View>
                  );
                })}
                <TouchableOpacity
                  style={[
                    styles.confirmDuplicateButton,
                    confirmDuplicateAccepted && styles.confirmDuplicateButtonActive,
                  ]}
                  onPress={() => setConfirmDuplicateAccepted((prev) => !prev)}
                  activeOpacity={0.8}
                >
                  <AppIcon
                    name={confirmDuplicateAccepted ? 'check' : 'warning'}
                    size="xs"
                    color={confirmDuplicateAccepted ? colors.success : colors.warningText}
                  />
                  <Text
                    style={[
                      styles.confirmDuplicateText,
                      confirmDuplicateAccepted && styles.confirmDuplicateTextActive,
                    ]}
                  >
                    {confirmDuplicateAccepted
                      ? '✓ Confirmed: Distinct individual / Shared household phone'
                      : 'I confirm this is a distinct new individual (Tap to verify)'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* PIN Creation Section */}
            <View style={styles.pinSectionBox}>
              <Text style={styles.pinSectionTitle}>Create Security PIN</Text>
              <Text style={styles.pinSectionSub}>
                The patient must enter their secret 6-digit PIN. Keep this private.
              </Text>

              <PinInput
                label="Create 6-Digit Security PIN *"
                value={pin}
                onChangeText={(t) => {
                  setPin(t);
                  if (errors.pin) setErrors((prev) => ({ ...prev, pin: '' }));
                }}
                error={errors.pin}
              />

              <PinInput
                label="Confirm 6-Digit Security PIN *"
                value={confirmPin}
                onChangeText={(t) => {
                  setConfirmPin(t);
                  if (errors.confirmPin) setErrors((prev) => ({ ...prev, confirmPin: '' }));
                }}
                error={errors.confirmPin}
                placeholder="Re-enter 6-digit PIN"
              />

              <View style={styles.privacyNoteBox}>
                <AppIcon name="lock" size="xs" color={colors.textMuted} />
                <Text style={styles.privacyNoteText}>
                  Your PIN is encrypted and private. Never share your PIN with anyone.
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* ========================================================
            ENROLLMENT SUCCESS (REGISTRATION COMPLETE)
            ======================================================== */}
        {currentStep === 4 && createdPatient && (
          <View style={styles.successContainer}>
            <View style={styles.successIconCircle}>
              <AppIcon name="check" size="lg" color={colors.textOnPrimary} />
            </View>

            <Text style={styles.successTitle}>
              {t('patient.enrolledSuccess', { defaultValue: '✓ Patient Registered' })}
            </Text>

            {/* Prominent Patient ID Card */}
            <View style={styles.patientSummaryBox}>
              <View style={styles.patientIdBadge}>
                <AppIcon name="shield" size="xs" color={colors.primaryDark} />
                <Text style={styles.patientIdBadgeText}>ASSIGNED JAN-AAROGYA PATIENT ID</Text>
              </View>
              <Text style={styles.patientIdDisplay}>
                {createdPatient.patientIdentifier || patientId}
              </Text>
            </View>

            <View style={styles.successSummaryCard}>
              <Text style={styles.successNameText}>
                {createdPatient.demographics.firstName} {createdPatient.demographics.lastName}
              </Text>
              <Text style={styles.successMetaText}>
                {createdPatient.demographics.age} yrs · {createdPatient.demographics.gender.charAt(0).toUpperCase() + createdPatient.demographics.gender.slice(1)} · {createdPatient.demographics.village}, {selectedDistrict.name}
              </Text>
              <View style={styles.syncStatusNoticeRow}>
                <AppIcon name="synced" size="xs" color={colors.success} />
                <Text style={styles.syncStatusNoticeText}>Saved locally on device · Ready to sync</Text>
              </View>
            </View>

            <View style={styles.successActionsContainer}>
              <AppButton
                title="View Patient Profile"
                variant="primary"
                size="lg"
                onPress={() => {
                  if (onNavigateToProfile) {
                    onNavigateToProfile(createdPatient);
                  } else if (onPatientRegistered) {
                    onPatientRegistered(createdPatient);
                  }
                }}
                style={styles.doneButton}
              />

              <AppButton
                title="+ Register Another Patient"
                variant="outline"
                size="lg"
                onPress={() => {
                  setFirstName('');
                  setLastName('');
                  setAge('');
                  setGender('female');
                  setSelectedTaluka('');
                  setVillage(assignedCatchment || '');
                  setAddress('');
                  setContactNumber('');
                  setAbhaId('');
                  setPatientId(generatePatientIdentifier(selectedDistrict.code));
                  setPin('');
                  setConfirmPin('');
                  setDuplicateMatches([]);
                  setConfirmDuplicateAccepted(false);
                  setCreatedPatient(null);
                  setErrors({});
                  setCurrentStep(1);
                }}
                style={{ marginTop: spacing.sm }}
              />
            </View>
          </View>
        )}
      </KeyboardAwareFormScreen>

      {/* District Selection Modal */}
      <Modal
        visible={isDistrictModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsDistrictModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Maharashtra District</Text>
              <TouchableOpacity onPress={() => setIsDistrictModalVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.modalSearchInput}
              value={districtSearchQuery}
              onChangeText={setDistrictSearchQuery}
              placeholder="Search district name or code..."
              placeholderTextColor={colors.textMuted}
            />

            <FlatList
              data={filteredDistricts}
              keyExtractor={(item) => item.code}
              renderItem={({ item }) => {
                const isSelected = item.code === selectedDistrict.code;
                return (
                  <TouchableOpacity
                    style={[styles.districtListItem, isSelected && styles.districtListItemActive]}
                    onPress={() => {
                      setSelectedDistrict(item);
                      setIsDistrictModalVisible(false);
                    }}
                  >
                    <View>
                      <Text style={[styles.districtName, isSelected && styles.districtNameActive]}>
                        {item.name}
                      </Text>
                      <Text style={styles.districtSubText}>
                        HQ: {item.headquarters} · {item.talukas.length} Talukas
                      </Text>
                    </View>
                    <Text style={styles.districtCodeBadge}>{item.code}</Text>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  formContainer: {
    paddingVertical: spacing.xs,
  },
  groupHeaderRow: {
    paddingBottom: spacing.xxs,
    marginBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  groupHeaderText: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.primaryDark,
    letterSpacing: 0.3,
  },
  fieldGroup: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    ...typography.captionBold,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    fontSize: 13,
  },
  genderRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  genderButton: {
    flex: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  genderButtonSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  genderButtonText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
  },
  genderButtonTextSelected: {
    color: colors.primaryDark,
  },
  dropdownSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 52,
  },
  dropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dropdownValueText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  dropdownChangeText: {
    ...typography.captionBold,
    color: colors.primary,
    fontSize: 13,
  },
  chipsScrollRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  chipText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  chipTextSelected: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  suggestedVillagesBox: {
    marginTop: -spacing.xs,
    marginBottom: spacing.md,
    paddingLeft: spacing.xs,
  },
  suggestedLabel: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 11,
    marginBottom: spacing.xxs,
  },
  suggestionChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginRight: spacing.xxs,
  },
  suggestionChipSelected: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  suggestionChipText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  suggestionChipTextSelected: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  patientSummaryBox: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
  },
  patientIdBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 4,
  },
  patientIdBadgeText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  patientIdDisplay: {
    ...typography.displayHeader,
    fontSize: 22,
    color: colors.primaryDark,
    fontWeight: '900',
  },
  patientMetaText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    fontSize: 12,
  },
  pinSectionBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  pinSectionTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  pinSectionSub: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    fontSize: 12,
  },
  privacyNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  privacyNoteText: {
    ...typography.caption,
    color: colors.textMuted,
    fontSize: 11,
    flex: 1,
  },
  duplicateWarningCard: {
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  duplicateWarningHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 4,
  },
  duplicateWarningTitle: {
    ...typography.captionBold,
    color: colors.warningText,
    fontSize: 13,
  },
  duplicateWarningBody: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  duplicateMatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 2,
  },
  duplicateMatchText: {
    ...typography.captionBold,
    color: colors.textPrimary,
    fontSize: 12,
  },
  confirmDuplicateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs + 2,
    marginTop: spacing.xs,
  },
  confirmDuplicateButtonActive: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  confirmDuplicateText: {
    ...typography.captionBold,
    color: colors.warningText,
    fontSize: 11,
    flex: 1,
  },
  confirmDuplicateTextActive: {
    color: colors.successText,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.dangerBg,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    marginBottom: spacing.md,
  },
  errorBannerText: {
    ...typography.captionBold,
    color: colors.danger,
    flex: 1,
  },
  successContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  successIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  successTitle: {
    ...typography.displayHeader,
    fontSize: 20,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  successSummaryCard: {
    width: '100%',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.md,
    alignItems: 'center',
  },
  successNameText: {
    ...typography.cardHeading,
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  successMetaText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 2,
    textAlign: 'center',
  },
  syncStatusNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.xs + 2,
    backgroundColor: colors.successBg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
  },
  syncStatusNoticeText: {
    ...typography.captionBold,
    color: colors.successText,
    fontSize: 11,
  },
  successActionsContainer: {
    width: '100%',
    marginTop: spacing.xs,
  },
  doneButton: {
    width: '100%',
  },
  bottomButtonsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  backButton: {
    flex: 1,
  },
  nextButton: {
    flex: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    maxHeight: '80%',
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.displayHeader,
    fontSize: 18,
    color: colors.textPrimary,
  },
  modalSearchInput: {
    height: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    fontSize: 14,
    color: colors.textPrimary,
  },
  districtListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  districtListItemActive: {
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    paddingHorizontal: spacing.xs,
  },
  districtName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  districtNameActive: {
    color: colors.primaryDark,
  },
  districtSubText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  districtCodeBadge: {
    ...typography.captionBold,
    color: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
  },
});
