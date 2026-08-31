/**
 * Record Patient Visit & Vitals Screen with Transparent Clinical Decision Support.
 * Guided clinical workflow:
 * 1. Vital Signs & Parameters (2-Column Grid)
 * 2. Reported Symptoms & Notes
 * 3. Symptom Severity
 * 4. Clinical Decision Support (Advisory / Not a Diagnosis)
 * 5. Save Visit with Local-First Offline Reassurance
 * Aligned with Design.md §6, §8, PRD.md §9, and ASHA Field UX Standards.
 */

import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../../../components/layout/AppHeader';
import { KeyboardAwareFormScreen } from '../../../components/layout/KeyboardAwareFormScreen';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { encounterRepository } from '../../../storage';
import { evaluateRisk } from '../../triage';
import { useSessionStore } from '../../../core/sessionStore';
import { vitalsEntrySchema, VitalsEntryInput } from '../validation/patientSchemas';
import { Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface RecordVitalsScreenProps {
  patient: Patient;
  onSaved: () => void;
  onCancel: () => void;
}

const COMMON_SYMPTOM_CHIPS = [
  'Fever',
  'Severe Headache',
  'Chest Pain',
  'Breathlessness',
  'Dizziness',
  'Cough >2 Weeks',
  'Swelling of Feet',
  'Vomiting / Diarrhea',
  'High Blood Sugar Symptoms',
  'Excess Fatigue',
];

export const RecordVitalsScreen: React.FC<RecordVitalsScreenProps> = ({
  patient,
  onSaved,
  onCancel,
}) => {
  const { t } = useTranslation();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const assignedFacility = useSessionStore((state) => state.facilityId) || 'fac_shivajinagar_sc';
  const isOnline = useSessionStore((state) => state.isOnline);

  const [systolicBp, setSystolicBp] = useState('');
  const [diastolicBp, setDiastolicBp] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [spO2, setSpO2] = useState('');
  const [temperature, setTemperature] = useState('');
  const [bloodGlucose, setBloodGlucose] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [severity, setSeverity] = useState<'mild' | 'moderate' | 'severe'>('mild');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientSubtitle = `${fullName} (${patient.demographics.age} ${t('common.years', { defaultValue: 'yrs' })}, ${patient.demographics.village})`;

  const combinedSymptomText = useMemo(() => {
    const list = [...selectedSymptoms];
    if (additionalNotes.trim()) {
      list.push(additionalNotes.trim());
    }
    return list.join(', ');
  }, [selectedSymptoms, additionalNotes]);

  // Live real-time risk assessment calculation
  const triageAssessment = useMemo(() => {
    return evaluateRisk({
      vitals: {
        systolicBp: systolicBp ? parseInt(systolicBp, 10) : undefined,
        diastolicBp: diastolicBp ? parseInt(diastolicBp, 10) : undefined,
        heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
        spO2: spO2 ? parseInt(spO2, 10) : undefined,
        temperatureFahrenheit: temperature ? parseFloat(temperature) : undefined,
        bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      },
      symptoms: combinedSymptomText
        ? [{ description: combinedSymptomText, severity }]
        : undefined,
      age: patient.demographics.age,
    });
  }, [systolicBp, diastolicBp, heartRate, spO2, temperature, bloodGlucose, combinedSymptomText, severity, patient.demographics.age]);

  const handleToggleSymptom = (term: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(term) ? prev.filter((s) => s !== term) : [...prev, term]
    );
  };

  const handleSave = async () => {
    setErrors({});
    const input: VitalsEntryInput = {
      systolicBp: systolicBp ? parseInt(systolicBp, 10) : undefined,
      diastolicBp: diastolicBp ? parseInt(diastolicBp, 10) : undefined,
      heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
      spO2: spO2 ? parseInt(spO2, 10) : undefined,
      temperatureFahrenheit: temperature ? parseFloat(temperature) : undefined,
      bloodGlucoseMgDl: bloodGlucose ? parseInt(bloodGlucose, 10) : undefined,
      symptomDescription: combinedSymptomText.trim() || undefined,
      symptomSeverity: severity,
    };

    const validation = vitalsEntrySchema.safeParse(input);
    if (!validation.success) {
      const fieldErrors: Record<string, string> = {};
      for (const err of validation.error.errors) {
        if (err.path[0]) {
          fieldErrors[err.path[0].toString()] = err.message;
        }
      }
      setErrors(fieldErrors);
      return;
    }

    setIsSaving(true);
    try {
      logger.info('RecordVitalsScreen', 'Saving visit and vitals locally', {
        patientId: patient.id,
        tier: triageAssessment.tier,
      });

      const vitalsData = {
        systolicBp: input.systolicBp,
        diastolicBp: input.diastolicBp,
        heartRate: input.heartRate,
        spO2: input.spO2,
        temperatureFahrenheit: input.temperatureFahrenheit,
        bloodGlucoseMgDl: input.bloodGlucoseMgDl,
      };

      const symptomsData = input.symptomDescription
        ? [
            {
              description: input.symptomDescription,
              severity: input.symptomSeverity,
            },
          ]
        : undefined;

      // 1. Create Encounter with Vitals, Symptoms, and Triage Risk Assessment atomically
      await encounterRepository.createEncounter({
        patientId: patient.id,
        type: 'triage',
        performedBy: currentUserId,
        facilityId: assignedFacility,
        actorType: 'asha',
        provenance: 'asha_entered',
        vitals: Object.values(vitalsData).some((v) => v !== undefined) ? vitalsData : undefined,
        symptoms: symptomsData,
        triageAssessment: {
          tier: triageAssessment.tier,
          triggeredRules: triageAssessment.triggeredRules,
          explanation: triageAssessment.explanation,
        },
      });

      Alert.alert(
        '✓ Visit Saved Successfully',
        `Vitals & clinical observations recorded locally for ${fullName}.\n\n🟢 Saved on device.\n${isOnline ? '✓ Syncing in background.' : '🟠 Will sync when internet is available.'}`,
        [{ text: 'Done', onPress: onSaved }]
      );
    } catch (err) {
      logger.error('RecordVitalsScreen', 'Failed to save visit', { error: String(err) });
      Alert.alert('Error', 'Could not save record. Please check the entered values.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleBackOrCancel = () => {
    const isDirty =
      systolicBp.length > 0 ||
      diastolicBp.length > 0 ||
      heartRate.length > 0 ||
      spO2.length > 0 ||
      temperature.length > 0 ||
      bloodGlucose.length > 0 ||
      selectedSymptoms.length > 0 ||
      additionalNotes.trim().length > 0;

    if (isDirty) {
      Alert.alert(
        'Discard Vitals Entry?',
        'You have entered physiological measurements. Are you sure you want to leave without saving?',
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

  const isHighRisk = triageAssessment.tier === 'emergency' || triageAssessment.tier === 'high';
  const isModerateRisk = triageAssessment.tier === 'medium';

  return (
    <KeyboardAwareFormScreen
      header={
        <AppHeader
          title="Record Patient Visit"
          subtitle={patientSubtitle}
          onBack={handleBackOrCancel}
          backAccessibilityLabel="Cancel and return to patient profile"
        />
      }
      actionFooter={
        <KeyboardAwareActionFooter>
          <AppButton
            title="Save Visit & Vitals"
            size="lg"
            onPress={handleSave}
            isLoading={isSaving}
            disabled={isSaving}
            style={{ width: '100%' }}
          />
        </KeyboardAwareActionFooter>
      }
    >
      <View style={styles.formContainer}>
        {/* SECTION 1: Vital Signs & Parameters */}
        <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="vitals" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>1. Vital Signs & Parameters</Text>
                <Text style={styles.sectionSub}>Enter measured physiological parameters</Text>
              </View>
            </View>

            <View style={styles.vitalsGrid}>
              {/* Blood Pressure Row */}
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Systolic BP"
                    placeholder="e.g. 120"
                    value={systolicBp}
                    onChangeText={(t) => {
                      setSystolicBp(t.replace(/\D/g, '').slice(0, 3));
                      if (errors.systolicBp) setErrors((e) => ({ ...e, systolicBp: '' }));
                    }}
                    keyboardType="numeric"
                    maxLength={3}
                    unitSuffix="mmHg"
                    error={errors.systolicBp}
                    hintText="Normal: 90 - 139"
                  />
                </View>

                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Diastolic BP"
                    placeholder="e.g. 80"
                    value={diastolicBp}
                    onChangeText={(t) => {
                      setDiastolicBp(t.replace(/\D/g, '').slice(0, 3));
                      if (errors.diastolicBp) setErrors((e) => ({ ...e, diastolicBp: '' }));
                    }}
                    keyboardType="numeric"
                    maxLength={3}
                    unitSuffix="mmHg"
                    error={errors.diastolicBp}
                    hintText="Normal: 60 - 89"
                  />
                </View>
              </View>

              {/* Heart Rate & SpO2 */}
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Heart Rate / Pulse"
                    placeholder="e.g. 72"
                    value={heartRate}
                    onChangeText={(t) => {
                      setHeartRate(t.replace(/\D/g, '').slice(0, 3));
                      if (errors.heartRate) setErrors((e) => ({ ...e, heartRate: '' }));
                    }}
                    keyboardType="numeric"
                    maxLength={3}
                    unitSuffix="bpm"
                    error={errors.heartRate}
                    hintText="Normal: 60 - 100"
                  />
                </View>

                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Oxygen Saturation (SpO₂)"
                    placeholder="e.g. 98"
                    value={spO2}
                    onChangeText={(t) => {
                      setSpO2(t.replace(/\D/g, '').slice(0, 3));
                      if (errors.spO2) setErrors((e) => ({ ...e, spO2: '' }));
                    }}
                    keyboardType="numeric"
                    maxLength={3}
                    unitSuffix="%"
                    error={errors.spO2}
                    hintText="Normal: 95 - 100%"
                  />
                </View>
              </View>

              {/* Temperature & Blood Glucose */}
              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Body Temperature"
                    placeholder="e.g. 98.6"
                    value={temperature}
                    onChangeText={(t) => {
                      setTemperature(t);
                      if (errors.temperatureFahrenheit) setErrors((e) => ({ ...e, temperatureFahrenheit: '' }));
                    }}
                    keyboardType="decimal-pad"
                    maxLength={5}
                    unitSuffix="°F"
                    error={errors.temperatureFahrenheit}
                    hintText="Normal: 97 - 99°F"
                  />
                </View>

                <View style={styles.gridCol}>
                  <AppTextInput
                    label="Random Blood Sugar"
                    placeholder="e.g. 110"
                    value={bloodGlucose}
                    onChangeText={(t) => {
                      setBloodGlucose(t.replace(/\D/g, '').slice(0, 3));
                      if (errors.bloodGlucoseMgDl) setErrors((e) => ({ ...e, bloodGlucoseMgDl: '' }));
                    }}
                    keyboardType="numeric"
                    maxLength={3}
                    unitSuffix="mg/dL"
                    error={errors.bloodGlucoseMgDl}
                    hintText="Normal: 70 - 140"
                  />
                </View>
              </View>
            </View>
          </View>

          {/* SECTION 2: Reported Symptoms */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="pulse" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>2. Reported Symptoms</Text>
                <Text style={styles.sectionSub}>Select all symptoms reported by patient</Text>
              </View>
            </View>

            <View style={styles.symptomChipsWrap}>
              {COMMON_SYMPTOM_CHIPS.map((chip) => {
                const isSelected = selectedSymptoms.includes(chip);
                return (
                  <TouchableOpacity
                    key={chip}
                    style={[styles.symptomChip, isSelected && styles.symptomChipSelected]}
                    onPress={() => handleToggleSymptom(chip)}
                    activeOpacity={0.7}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                  >
                    <AppIcon
                      name={isSelected ? 'check' : 'add'}
                      size="xs"
                      color={isSelected ? colors.textOnPrimary : colors.textSecondary}
                    />
                    <Text style={[styles.symptomChipText, isSelected && styles.symptomChipTextSelected]}>
                      {chip}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Additional Clinical Notes */}
            <View style={{ marginTop: spacing.md }}>
              <AppTextInput
                label="Additional Clinical Observations / Notes"
                placeholder="e.g. Patient feels weak for 3 days, mild cough without blood"
                value={additionalNotes}
                onChangeText={setAdditionalNotes}
                multiline
                numberOfLines={3}
                style={{ minHeight: 70, textAlignVertical: 'top' }}
              />
            </View>

            {/* Severity Level */}
            <Text style={styles.severityLabel}>Overall Symptom Severity</Text>
            <View style={styles.severityRow}>
              {(['mild', 'moderate', 'severe'] as const).map((lvl) => {
                const isSelected = severity === lvl;
                return (
                  <TouchableOpacity
                    key={lvl}
                    style={[
                      styles.severityChip,
                      isSelected &&
                        (lvl === 'severe'
                          ? styles.severityChipSevere
                          : lvl === 'moderate'
                          ? styles.severityChipModerate
                          : styles.severityChipMild),
                    ]}
                    onPress={() => setSeverity(lvl)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.severityText,
                        isSelected && styles.severityTextActive,
                      ]}
                    >
                      {lvl.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* SECTION 3: Clinical Decision Support (Advisory) */}
          <View
            style={[
              styles.cdssCard,
              isHighRisk
                ? styles.cdssCardDanger
                : isModerateRisk
                ? styles.cdssCardWarning
                : styles.cdssCardSuccess,
            ]}
          >
            <View style={styles.cdssHeaderRow}>
              <View style={styles.cdssTitleBadge}>
                <AppIcon
                  name={isHighRisk ? 'danger' : isModerateRisk ? 'warning' : 'check'}
                  size="sm"
                  color={
                    isHighRisk
                      ? colors.dangerText
                      : isModerateRisk
                      ? colors.warningText
                      : colors.successText
                  }
                />
                <View>
                  <Text style={styles.cdssPreLabel}>CLINICAL DECISION SUPPORT (ADVISORY)</Text>
                  <Text style={styles.cdssNotice}>NOT A DIAGNOSIS • PROTOCOL GUIDANCE</Text>
                </View>
              </View>

              <View
                style={[
                  styles.riskPill,
                  isHighRisk
                    ? styles.riskPillDanger
                    : isModerateRisk
                    ? styles.riskPillWarning
                    : styles.riskPillSuccess,
                ]}
              >
                <Text style={styles.riskPillText}>{triageAssessment.tier.toUpperCase()} RISK</Text>
              </View>
            </View>

            {/* Explanation & Reason Checklist */}
            <View style={styles.cdssReasonBox}>
              <Text style={styles.cdssReasonTitle}>Observation Summary & Reasoning:</Text>
              {triageAssessment.explanation ? (
                <Text style={styles.cdssReasonText}>{triageAssessment.explanation}</Text>
              ) : (
                <Text style={styles.cdssReasonText}>
                  ✓ Blood pressure and physiological vitals within standard protocol thresholds.
                  {'\n'}✓ No selected emergency red-flag symptoms.
                </Text>
              )}
            </View>

            {/* Recommended Protocol */}
            <View style={styles.protocolBox}>
              <Text style={styles.protocolTitle}>Recommended Protocol Action:</Text>
              <Text style={styles.protocolText}>
                {isHighRisk
                  ? '⚠️ Immediate clinical assessment recommended. Route patient to primary/referral facility.'
                  : isModerateRisk
                  ? '🟡 Monitor patient closely. Schedule follow-up visit within 3-5 days or refer if symptoms worsen.'
                  : '🟢 Continue routine community health monitoring according to standard schedule.'}
              </Text>
            </View>
        </View>
      </View>
    </KeyboardAwareFormScreen>
  );
};

const styles = StyleSheet.create({
  formContainer: {
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sectionTitle: {
    ...typography.sectionTitle,
    fontSize: 16,
    color: colors.textPrimary,
  },
  sectionSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  vitalsGrid: {
    gap: spacing.xs,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  gridCol: {
    flex: 1,
    minWidth: 160,
  },
  symptomChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  symptomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  symptomChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  symptomChipText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  symptomChipTextSelected: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  severityLabel: {
    ...typography.label,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: spacing.md,
    marginBottom: 6,
  },
  severityRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  severityChip: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  severityChipMild: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  severityChipModerate: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  severityChipSevere: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
  },
  severityText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  severityTextActive: {
    color: colors.textPrimary,
    fontWeight: '800',
  },
  cdssCard: {
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    borderWidth: 1.5,
    gap: spacing.md,
  },
  cdssCardSuccess: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
  },
  cdssCardWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  cdssCardDanger: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  cdssHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cdssTitleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  cdssPreLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  cdssNotice: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  riskPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
  },
  riskPillSuccess: {
    backgroundColor: colors.success,
  },
  riskPillWarning: {
    backgroundColor: colors.warning,
  },
  riskPillDanger: {
    backgroundColor: colors.danger,
  },
  riskPillText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textOnPrimary,
  },
  cdssReasonBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  cdssReasonTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  cdssReasonText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  protocolBox: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  protocolTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  protocolText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '500',
    lineHeight: 18,
  },
});
