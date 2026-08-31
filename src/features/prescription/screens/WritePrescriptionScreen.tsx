/**
 * Digital Prescription Writer Screen for Consulting Physicians.
 * Structured medicine authoring with quick essential drug presets, timing schedules, and Section layout.
 * Aligned with Design.md §8, PRD.md §11, and App Layout & Icon System Specs.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../../../components/layout/AppHeader';
import { KeyboardAwareFormScreen } from '../../../components/layout/KeyboardAwareFormScreen';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { IconButton } from '../../../components/icons/IconButton';
import { prescriptionRepository } from '../../../storage';
import { useSessionStore } from '../../../core/sessionStore';
import { PrescriptionItem, Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface WritePrescriptionScreenProps {
  patient: Patient;
  onSaved: () => void;
  onCancel: () => void;
}

const COMMON_ESSENTIAL_DRUGS = [
  { name: 'Paracetamol', dosage: '500 mg', freq: '1-0-1 (Morning & Night)' },
  { name: 'Amoxicillin', dosage: '500 mg', freq: '1-0-1 (Morning & Night)' },
  { name: 'Amlodipine', dosage: '5 mg', freq: '1-0-0 (Morning)' },
  { name: 'Metformin', dosage: '500 mg', freq: '1-0-1 (After meals)' },
  { name: 'ORS Sachet', dosage: '1 packet', freq: 'In 1L water as needed' },
  { name: 'Iron & Folic Acid', dosage: '1 tab', freq: '0-0-1 (Night)' },
  { name: 'Cetirizine', dosage: '10 mg', freq: '0-0-1 (Night)' },
];

const TIMING_SCHEDULE_PRESETS = [
  '1-0-0 (Morning)',
  '1-0-1 (Morning & Night)',
  '1-1-1 (Thrice Daily)',
  '0-0-1 (Night)',
  'As needed (SOS)',
];

export const WritePrescriptionScreen: React.FC<WritePrescriptionScreenProps> = ({
  patient,
  onSaved,
  onCancel,
}) => {
  const { t } = useTranslation();
  const doctorId = useSessionStore((state) => state.userId) || 'doctor_local_user';

  const [items, setItems] = useState<PrescriptionItem[]>([
    {
      medicineName: 'Paracetamol',
      dosage: '500 mg',
      frequency: '1-0-1 (Morning & Night)',
      durationDays: 5,
      instructions: 'Take after food',
    },
  ]);

  const [adviceNotes, setAdviceNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientSubtitle = `${fullName} (${patient.demographics.age} ${t('common.years', { defaultValue: 'yrs' })}, ${patient.demographics.village})`;

  const handleAddMedicine = () => {
    setItems((prev) => [
      ...prev,
      {
        medicineName: '',
        dosage: '500 mg',
        frequency: '1-0-1 (Morning & Night)',
        durationDays: 5,
        instructions: 'Take after food',
      },
    ]);
  };

  const handleRemoveMedicine = (index: number) => {
    if (items.length <= 1) {
      Alert.alert('Notice', 'A prescription must contain at least one medicine.');
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateItem = (index: number, field: keyof PrescriptionItem, val: any) => {
    setItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: val };
      return copy;
    });
  };

  const handleSelectPreset = (index: number, preset: (typeof COMMON_ESSENTIAL_DRUGS)[0]) => {
    setItems((prev) => {
      const copy = [...prev];
      copy[index] = {
        ...copy[index],
        medicineName: preset.name,
        dosage: preset.dosage,
        frequency: preset.freq,
      };
      return copy;
    });
  };

  const handleSavePrescription = async () => {
    for (let i = 0; i < items.length; i++) {
      if (!items[i].medicineName.trim()) {
        Alert.alert('Missing Name', `Please enter a name for Medicine #${i + 1}.`);
        return;
      }
    }

    setIsSaving(true);
    try {
      logger.info('WritePrescriptionScreen', 'Creating prescription', {
        patientId: patient.id,
        itemsCount: items.length,
      });

      await prescriptionRepository.create({
        patientId: patient.id,
        doctorId,
        items,
        notes: adviceNotes.trim() || undefined,
      });

      Alert.alert(
        t('common.save', { defaultValue: 'Prescription Saved' }),
        t('prescription.savedSuccess', {
          defaultValue: 'Prescription issued and added to patient care journey!',
        }),
        [{ text: 'OK', onPress: onSaved }]
      );
    } catch (err) {
      logger.error('WritePrescriptionScreen', 'Failed to save prescription', {
        error: String(err),
      });
      Alert.alert('Error', 'Could not save prescription. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleBackOrCancel = () => {
    const isDirty = items.some((i) => i.medicineName.trim().length > 0) || adviceNotes.trim().length > 0;
    if (isDirty) {
      Alert.alert(
        'Discard Prescription?',
        'You have unsaved medication orders. Are you sure you want to leave?',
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

  return (
    <KeyboardAwareFormScreen
      header={
        <AppHeader
          title={t('prescription.writeTitle', { defaultValue: 'Issue Digital Prescription' })}
          subtitle={patientSubtitle}
          onBack={handleBackOrCancel}
          backAccessibilityLabel="Cancel prescription and return"
        />
      }
      actionFooter={
        <KeyboardAwareActionFooter>
          <AppButton
            title={t('prescription.issueButton', { defaultValue: 'Sign & Issue Prescription' })}
            onPress={handleSavePrescription}
            isLoading={isSaving}
            size="lg"
          />
        </KeyboardAwareActionFooter>
      }
    >
      {/* Medication Item Cards */}
        {items.map((item, index) => (
          <Section key={index}>
            <SectionHeader
              title={`${t('prescription.medicineHeader', { defaultValue: 'Medicine' })} #${index + 1}`}
              rightElement={
                items.length > 1 ? (
                  <IconButton
                    name="delete"
                    size="sm"
                    color={colors.danger}
                    onPress={() => handleRemoveMedicine(index)}
                    accessibilityLabel={`Remove medicine #${index + 1}`}
                  />
                ) : undefined
              }
            />

            {/* Quick Essential Drug Preset Chips */}
            <Text style={styles.subLabel}>
              {t('prescription.quickPresets', { defaultValue: 'Quick Common Presets:' })}
            </Text>
            <View style={styles.chipRow}>
              {COMMON_ESSENTIAL_DRUGS.map((preset) => {
                const isSelected = item.medicineName === preset.name;
                return (
                  <TouchableOpacity
                    key={preset.name}
                    style={[styles.presetChip, isSelected && styles.presetChipActive]}
                    onPress={() => handleSelectPreset(index, preset)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        isSelected && styles.presetChipTextActive,
                      ]}
                    >
                      {preset.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Medicine Name */}
            <AppTextInput
              label={t('prescription.name', { defaultValue: 'Medicine Name' })}
              placeholder={t('prescription.namePlaceholder', { defaultValue: 'e.g. Amlodipine 5mg' })}
              value={item.medicineName}
              onChangeText={(val) => handleUpdateItem(index, 'medicineName', val)}
            />

            {/* Dosage and Duration Row */}
            <View style={styles.row}>
              <View style={styles.halfWidth}>
                <AppTextInput
                  label={t('prescription.dosage', { defaultValue: 'Dosage' })}
                  placeholder="e.g. 5 mg / 1 tab"
                  value={item.dosage}
                  onChangeText={(val) => handleUpdateItem(index, 'dosage', val)}
                />
              </View>
              <View style={styles.halfWidth}>
                <AppTextInput
                  label={t('prescription.duration', { defaultValue: 'Duration (Days)' })}
                  placeholder="30"
                  value={String(item.durationDays || '')}
                  onChangeText={(val) =>
                    handleUpdateItem(index, 'durationDays', parseInt(val, 10) || 0)
                  }
                  keyboardType="number-pad"
                  unitSuffix={t('common.days', { defaultValue: 'days' })}
                />
              </View>
            </View>

            {/* Frequency Selection */}
            <Text style={styles.subLabel}>{t('prescription.frequency', { defaultValue: 'Timing Schedule' })}</Text>
            <View style={styles.chipRow}>
              {TIMING_SCHEDULE_PRESETS.map((freq) => {
                const isSelected = item.frequency === freq;
                return (
                  <TouchableOpacity
                    key={freq}
                    style={[styles.freqChip, isSelected && styles.freqChipActive]}
                    onPress={() => handleUpdateItem(index, 'frequency', freq)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.freqChipText, isSelected && styles.freqChipTextActive]}>
                      {freq}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Specific Patient Instructions */}
            <AppTextInput
              label={t('prescription.instructions', { defaultValue: 'Patient Instructions (Optional)' })}
              placeholder={t('prescription.instructionsPlaceholder', { defaultValue: 'e.g. Take after breakfast with water' })}
              value={item.instructions || ''}
              onChangeText={(val) => handleUpdateItem(index, 'instructions', val)}
            />
          </Section>
        ))}

        {/* Add Another Medicine Button */}
        <AppButton
          title={`+ ${t('prescription.addMedicine', { defaultValue: 'Add Another Medicine' })}`}
          variant="outline"
          onPress={handleAddMedicine}
          style={styles.addBtn}
        />

        {/* Doctor Advice / Clinical Notes Section */}
        <Section>
          <SectionHeader
            title={t('prescription.adviceNotes', { defaultValue: 'Dietary & Lifestyle Advice' })}
            subtitle="Guidance for patient and ASHA follow-up"
          />
          <AppTextInput
            placeholder={t('prescription.advicePlaceholder', {
              defaultValue: 'e.g. Low salt diet recommended. Monitor blood pressure weekly with local ASHA worker.',
            })}
            value={adviceNotes}
            onChangeText={setAdviceNotes}
            multiline
            numberOfLines={3}
            style={styles.textArea}
          />
        </Section>
    </KeyboardAwareFormScreen>
  );
};

const styles = StyleSheet.create({
  subLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  presetChip: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  presetChipActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primaryDark,
  },
  presetChipText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  presetChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  freqChip: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  freqChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  freqChipText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  freqChipTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfWidth: {
    flex: 1,
  },
  textArea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  addBtn: {
    marginBottom: spacing.md,
  },
});
