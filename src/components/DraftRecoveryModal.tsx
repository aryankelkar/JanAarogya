/**
 * Trilingual Draft Recovery Modal (English, Hindi, Marathi).
 *
 * Prompts healthcare workers and patients when saved, uncompleted clinical
 * or operational drafts are detected after restart or abnormal termination.
 * Strictly adheres to healthcare privacy standards: Zero UUIDs or technical diagnostics.
 */

import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { colors, spacing, typography, layout } from '../core/theme';
import { AppIcon } from './icons/AppIcon';
import { WorkflowDraft } from '../storage/repositories/workflowDraftRepository';

interface DraftRecoveryModalProps {
  visible: boolean;
  draft: WorkflowDraft | null;
  language?: string;
  onRestore: () => void;
  onDiscard: () => void;
}

const LOCALIZED_STRINGS: Record<string, {
  title: string;
  subtitle: string;
  continueBtn: string;
  discardBtn: string;
  workflowNames: Record<string, string>;
}> = {
  en: {
    title: 'Unsaved Work Found',
    subtitle: 'Your previous form entries were safely preserved on this device.',
    continueBtn: 'Continue Where You Left Off',
    discardBtn: 'Discard Draft',
    workflowNames: {
      PATIENT_REGISTRATION: 'Patient Registration',
      REFERRAL_CREATION: 'Referral Creation',
      CHEMIST_DISPENSING: 'Medicine Dispensing',
      DOCTOR_ASSESSMENT: 'Clinical Consultation',
    },
  },
  hi: {
    title: 'सहेजा गया कार्य मिला',
    subtitle: 'आपके पिछले प्रपत्र की प्रविष्टियां इस डिवाइस पर सुरक्षित रखी गई हैं।',
    continueBtn: 'वहीं से जारी रखें जहां छोड़ा था',
    discardBtn: 'ड्राफ्ट हटाएं',
    workflowNames: {
      PATIENT_REGISTRATION: 'मरीज़ पंजीकरण',
      REFERRAL_CREATION: 'रेफरल निर्माण',
      CHEMIST_DISPENSING: 'दवा वितरण',
      DOCTOR_ASSESSMENT: 'चिकित्सकीय परामर्श',
    },
  },
  mr: {
    title: 'जतन केलेले काम सापडले',
    subtitle: 'आपल्या मागील अर्जातील नोंदी या डिव्हाइसवर सुरक्षित ठेवल्या आहेत.',
    continueBtn: 'जिथे सोडले होते तेथून पुढे सुरू ठेवा',
    discardBtn: 'मसुदा रद्द करा',
    workflowNames: {
      PATIENT_REGISTRATION: 'रुग्ण नोंदणी',
      REFERRAL_CREATION: 'संदर्भ (रेफरल) तयार करणे',
      CHEMIST_DISPENSING: 'औषध वाटप',
      DOCTOR_ASSESSMENT: 'वैद्यकीय सल्लामसलत',
    },
  },
};

export const DraftRecoveryModal: React.FC<DraftRecoveryModalProps> = ({
  visible,
  draft,
  language = 'en',
  onRestore,
  onDiscard,
}) => {
  if (!visible || !draft) return null;

  const langKey = LOCALIZED_STRINGS[language] ? language : 'en';
  const strings = LOCALIZED_STRINGS[langKey];
  const workflowName = strings.workflowNames[draft.workflowType] || strings.workflowNames.PATIENT_REGISTRATION;

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={onDiscard}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconCircle}>
            <AppIcon name="shield" size="lg" color={colors.primary} />
          </View>

          <Text style={styles.title}>{strings.title}</Text>
          <Text style={styles.workflowTag}>{workflowName}</Text>
          <Text style={styles.subtitle}>{strings.subtitle}</Text>

          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={styles.continueButton}
              onPress={onRestore}
              activeOpacity={0.8}
            >
              <Text style={styles.continueButtonText}>{strings.continueBtn}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.discardButton}
              onPress={onDiscard}
              activeOpacity={0.8}
            >
              <Text style={styles.discardButtonText}>{strings.discardBtn}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.titleLarge,
    color: colors.textPrimary,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  workflowTag: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '600',
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: spacing.sm,
  },
  subtitle: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xl,
    lineHeight: 20,
  },
  buttonContainer: {
    width: '100%',
    gap: spacing.sm,
  },
  continueButton: {
    backgroundColor: colors.primary,
    borderRadius: layout.borderRadiusSm,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  continueButtonText: {
    ...typography.buttonText,
    color: colors.textOnPrimary,
    fontWeight: '600',
  },
  discardButton: {
    backgroundColor: 'transparent',
    borderRadius: layout.borderRadiusSm,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  discardButtonText: {
    ...typography.bodySecondary,
    fontWeight: '500',
    color: colors.textSecondary,
  },
});
