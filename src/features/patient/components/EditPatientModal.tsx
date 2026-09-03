/**
 * Accessible Patient Demographics Edit Screen/Modal.
 * Renders full-screen on mobile and centered modal container on desktop (maxWidth: 600px).
 * Allows authorized ASHA / Doctor to update verified patient demographic information.
 * Enforces strict role editing boundaries:
 *   - SYSTEM-GENERATED: Patient ID (JA-PAT-XXXXXX), internal UUID (Read-Only).
 *   - ASHA/STAFF-MANAGED: Verified demographics (Name, Age, Gender, Village, Phone, ABHA ID).
 * Aligned with PRD.md §4, §8, Rules.md §2, and ASHA Field UX Standards.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { KeyboardAwareModal } from '../../../components/layout/KeyboardAwareModal';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface EditPatientModalProps {
  visible: boolean;
  patient: Patient;
  onClose: () => void;
  onSaved?: (updatedPatient: Patient) => void;
}

const COMMON_VILLAGES = [
  'Khandas',
  'Shivajinagar',
  'Kashele',
  'Bhivpuri',
  'Tiware',
  'Karjat Town',
];

export const EditPatientModal: React.FC<EditPatientModalProps> = ({
  visible,
  patient,
  onClose,
  onSaved,
}) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('female');
  const [village, setVillage] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [abhaId, setAbhaId] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Initialize form fields when modal opens
  useEffect(() => {
    if (visible && patient) {
      const d = patient.demographics;
      setFirstName(d.firstName || '');
      setLastName(d.lastName || '');
      setAge(d.age ? String(d.age) : '');
      setGender(d.gender || 'female');
      setVillage(d.village || '');
      setContactNumber(d.contactNumber ? d.contactNumber.replace(/\D/g, '').slice(-10) : '');
      setAbhaId(d.abhaId || '');
      setErrors({});
    }
  }, [visible, patient]);

  const handleSave = async () => {
    setErrors({});
    const fieldErrors: Record<string, string> = {};

    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const cleanVillage = village.trim();
    const cleanPhone = contactNumber.trim().replace(/\D/g, '');

    if (!cleanFirst || cleanFirst.length < 2) {
      fieldErrors.firstName = 'First name must be at least 2 characters';
    }
    if (!cleanLast) {
      fieldErrors.lastName = 'Last name is required';
    }
    if (!age || isNaN(Number(age)) || Number(age) < 0 || Number(age) > 130) {
      fieldErrors.age = 'Enter a valid age between 0 and 130';
    }
    if (!cleanVillage) {
      fieldErrors.village = 'Village / locality is required';
    }
    if (cleanPhone && cleanPhone.length !== 10) {
      fieldErrors.contactNumber = 'Mobile number must be exactly 10 digits';
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setIsSaving(true);
    try {
      const formattedPhone = cleanPhone ? `+91${cleanPhone}` : undefined;
      const updatedData: Partial<Patient> = {
        demographics: {
          ...patient.demographics,
          firstName: cleanFirst,
          lastName: cleanLast,
          age: Number(age),
          gender,
          village: cleanVillage,
          contactNumber: formattedPhone || patient.demographics.contactNumber,
          abhaId: abhaId.trim() || undefined,
        },
      };

      logger.info('EditPatientModal', 'Updating patient demographics locally', { patientId: patient.id });
      const updated = await patientRepository.update(patient.id, updatedData);

      if (onSaved && updated) {
        onSaved(updated);
      }
      onClose();
    } catch (err) {
      logger.error('EditPatientModal', 'Failed to update demographics', { error: String(err) });
      setErrors({ global: 'Failed to save changes. Please try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  const patientIdentifier = patient?.patientIdentifier || (patient?.id?.startsWith('pat_') ? 'JA-PAT-' + patient.id.replace('pat_', '').substring(0, 6).toUpperCase() : 'JA-PAT-PENDING');

  return (
    <KeyboardAwareModal
      visible={visible}
      onClose={onClose}
      title="Edit Patient Profile"
      subtitle="Update verified demographic records"
      icon="edit"
      maxWidth={600}
      actions={
        <View style={styles.actionBar}>
          <AppButton
            title="Cancel"
            variant="outline"
            size="md"
            onPress={onClose}
            disabled={isSaving}
            style={{ flex: 1 }}
          />
          <AppButton
            title="Save Changes"
            size="md"
            onPress={handleSave}
            isLoading={isSaving}
            disabled={isSaving}
            style={{ flex: 1.5 }}
          />
        </View>
      }
    >
      {/* Global Error Banner */}
            {errors.global ? (
              <View style={styles.errorBanner}>
                <AppIcon name="warning" size="xs" color={colors.danger} />
                <Text style={styles.errorBannerText}>{errors.global}</Text>
              </View>
            ) : null}

            {/* Section 1: Immutable System Identifier */}
            <View style={styles.sectionBox}>
              <Text style={styles.sectionBoxTitle}>SYSTEM IDENTIFIER</Text>
              <View style={styles.idBox}>
                <AppIcon name="shield" size="xs" color={colors.primaryDark} />
                <Text style={styles.idText}>{patientIdentifier}</Text>
                <Text style={styles.readOnlyTag}>(Read-Only)</Text>
              </View>
            </View>

            {/* Section 2: Personal Details */}
            <View style={styles.sectionBox}>
              <Text style={styles.sectionBoxTitle}>PERSONAL DETAILS</Text>

              <AppTextInput
                label="First Name *"
                placeholder="e.g. Sunita"
                value={firstName}
                onChangeText={(t) => {
                  setFirstName(t);
                  if (errors.firstName) setErrors((e) => ({ ...e, firstName: '' }));
                }}
                error={errors.firstName}
                leftIcon="user"
              />

              <AppTextInput
                label="Last Name *"
                placeholder="e.g. Patil"
                value={lastName}
                onChangeText={(t) => {
                  setLastName(t);
                  if (errors.lastName) setErrors((e) => ({ ...e, lastName: '' }));
                }}
                error={errors.lastName}
                leftIcon="user"
              />

              <AppTextInput
                label="Age (Years) *"
                placeholder="e.g. 42"
                value={age}
                onChangeText={(t) => {
                  setAge(t.replace(/\D/g, '').slice(0, 3));
                  if (errors.age) setErrors((e) => ({ ...e, age: '' }));
                }}
                keyboardType="numeric"
                maxLength={3}
                error={errors.age}
              />

              {/* Gender Selector */}
              <Text style={styles.fieldLabel}>Gender *</Text>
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
                      style={[styles.genderChip, isSelected && styles.genderChipActive]}
                      onPress={() => setGender(g)}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.genderChipText, isSelected && styles.genderChipTextActive]}>
                        {labelMap[g]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Section 3: Location & Contact */}
            <View style={styles.sectionBox}>
              <Text style={styles.sectionBoxTitle}>LOCATION & CONTACT</Text>

              {/* Quick Village Chips */}
              <Text style={styles.fieldLabel}>Suggested Villages</Text>
              <View style={styles.villageChipRow}>
                {COMMON_VILLAGES.map((v) => {
                  const isSelected = village === v;
                  return (
                    <TouchableOpacity
                      key={v}
                      style={[styles.villageChip, isSelected && styles.villageChipActive]}
                      onPress={() => {
                        setVillage(v);
                        if (errors.village) setErrors((e) => ({ ...e, village: '' }));
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.villageChipText, isSelected && styles.villageChipTextActive]}>
                        {v}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <AppTextInput
                label="Village / Locality *"
                placeholder="e.g. Shivajinagar"
                value={village}
                onChangeText={(t) => {
                  setVillage(t);
                  if (errors.village) setErrors((e) => ({ ...e, village: '' }));
                }}
                error={errors.village}
                leftIcon="location"
              />

              <AppTextInput
                label="10-Digit Mobile Number"
                placeholder="e.g. 9876543210"
                value={contactNumber}
                onChangeText={(t) => {
                  setContactNumber(t.replace(/\D/g, '').slice(0, 10));
                  if (errors.contactNumber) setErrors((e) => ({ ...e, contactNumber: '' }));
                }}
                keyboardType="phone-pad"
                maxLength={10}
                error={errors.contactNumber}
                leftIcon="call"
                hintText="Used for SMS alerts and family account login"
              />

              <AppTextInput
                label="ABHA Health ID (Optional)"
                placeholder="14-digit ABHA number"
                value={abhaId}
                onChangeText={(t) => setAbhaId(t.replace(/\D/g, '').slice(0, 14))}
                keyboardType="numeric"
                maxLength={14}
              />
            </View>
    </KeyboardAwareModal>
  );
};

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  fullScreenBackdrop: {
    padding: 0,
    backgroundColor: colors.background,
  },
  modalCard: {
    width: '100%',
    maxWidth: 600,
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    overflow: 'hidden',
    ...layout.cardShadow,
  },
  fullScreenCard: {
    maxHeight: '100%',
    height: '100%',
    borderRadius: 0,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  headerSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    padding: 6,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  sectionBoxTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: spacing.xs,
  },
  idBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  idText: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.primaryDark,
  },
  readOnlyTag: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  fieldLabel: {
    ...typography.label,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: spacing.xs,
    marginBottom: 4,
  },
  genderRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  genderChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  genderChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  genderChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  genderChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  villageChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  villageChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  villageChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  villageChipText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  villageChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  actionBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.dangerBg,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  errorBannerText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.dangerText,
    flex: 1,
  },
});
