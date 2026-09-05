/**
 * Doctor Diagnostic Result Verification Modal.
 *
 * Implements SIH 26133 Diagnostic Closed-Loop Workflow:
 * - Exclusive to Doctor / Medical Officer roles.
 * - Allows clinician to review external supporting report and explicitly record structured verified results.
 * - Transitions order status to 'VERIFIED' and updates all linked external documents to 'VERIFIED'.
 * - Relational integrity: strictly linked to diagnosticOrderId, patientId, careEpisodeId.
 * - Explicit clinical responsibility confirmation banner.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Alert,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { diagnosticService } from '../services/diagnosticService';
import {
  DiagnosticOrder,
  Patient,
  ClinicalDocument,
  DiagnosticResultItem,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export interface DoctorResultVerificationModalProps {
  visible: boolean;
  diagnosticOrder: DiagnosticOrder;
  patient: Patient;
  supportingDoc?: ClinicalDocument | null;
  doctorId: string;
  doctorRole: string;
  onClose: () => void;
  onVerified: () => void;
}

export const DoctorResultVerificationModal: React.FC<DoctorResultVerificationModalProps> = ({
  visible,
  diagnosticOrder,
  patient,
  supportingDoc,
  doctorId,
  doctorRole,
  onClose,
  onVerified,
}) => {
  const { t } = useTranslation();

  const [parameterValue, setParameterValue] = useState('');
  const [unit, setUnit] = useState('');
  const [referenceRange, setReferenceRange] = useState('');
  const [abnormalFlag, setAbnormalFlag] = useState<'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL' | 'ABNORMAL'>('NORMAL');
  const [sourceLab, setSourceLab] = useState(
    supportingDoc?.sourceFacilityName || ''
  );
  const [reportDate, setReportDate] = useState(
    supportingDoc?.reportDate || new Date().toISOString().slice(0, 10)
  );
  const [doctorNotes, setDoctorNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset form when modal becomes visible or resets
  const resetForm = () => {
    setParameterValue('');
    setUnit('');
    setReferenceRange('');
    setAbnormalFlag('NORMAL');
    setSourceLab(supportingDoc?.sourceFacilityName || '');
    setReportDate(supportingDoc?.reportDate || new Date().toISOString().slice(0, 10));
    setDoctorNotes('');
    setIsSubmitting(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleConfirmVerify = async () => {
    if (!parameterValue.trim()) {
      Alert.alert(
        t('common.required', { defaultValue: 'Required Field' }),
        t('diagnostics.valueRequired', { defaultValue: 'Please enter the observed test result value.' })
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const resultItem: DiagnosticResultItem = {
        parameterName: diagnosticOrder.testName,
        value: parameterValue.trim(),
        unit: unit.trim() || 'qualitative',
        referenceRange: referenceRange.trim() || undefined,
        isAbnormal: abnormalFlag !== 'NORMAL',
        flag: abnormalFlag === 'ABNORMAL' ? 'CRITICAL' : abnormalFlag,
      };

      const resultSummary = `${diagnosticOrder.testName}: ${parameterValue.trim()} ${unit.trim()} (${abnormalFlag})`;

      await diagnosticService.verifyResult({
        orderId: diagnosticOrder.id,
        doctorId,
        doctorRole,
        results: [resultItem],
        resultSummary,
        resultSource: sourceLab.trim() ? `EXTERNAL_REPORT (${sourceLab.trim()})` : 'EXTERNAL_REPORT',
        doctorNotes: doctorNotes.trim()
          ? `${doctorNotes.trim()}${reportDate ? ` [Report Date: ${reportDate}]` : ''}`
          : reportDate ? `Report Date: ${reportDate}` : undefined,
      });

      logger.info('DoctorResultVerificationModal', 'Result successfully verified by doctor', {
        orderId: diagnosticOrder.id,
        doctorId,
      });

      Alert.alert(
        t('common.success', { defaultValue: 'Result Verified' }),
        t('diagnostics.verifiedSuccess', {
          defaultValue: 'Diagnostic result has been verified and recorded on this episode.',
        }),
        [{ text: t('common.ok', { defaultValue: 'OK' }), onPress: () => {
          handleClose();
          onVerified();
        }}]
      );
    } catch (err: any) {
      logger.error('DoctorResultVerificationModal', 'Failed to verify result', err);
      Alert.alert(
        t('common.error', { defaultValue: 'Verification Failed' }),
        err?.message || t('diagnostics.verifyError', { defaultValue: 'Could not record verified result.' })
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const patientDisplayName =
    (patient.firstName
      ? `${patient.firstName} ${patient.lastName || ''}`.trim()
      : patient.demographics
      ? `${patient.demographics.firstName} ${patient.demographics.lastName || ''}`.trim()
      : null) ||
    patient.id ||
    'Patient';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconCircle}>
                <AppIcon name="check" size="md" color={colors.primary} />
              </View>
              <View>
                <Text style={styles.headerTitle}>
                  {t('diagnostics.verifyResultTitle', { defaultValue: 'Verify Diagnostic Result' })}
                </Text>
                <Text style={styles.headerSubtitle}>
                  {patientDisplayName} · {diagnosticOrder.testName}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={handleClose} style={styles.closeBtn} accessibilityLabel="Close">
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} contentContainerStyle={styles.scrollInner}>
            {/* Supporting Document Context Banner */}
            {supportingDoc && (
              <View style={styles.supportingDocBanner}>
                <AppIcon name="document" size="sm" color={colors.primary} />
                <View style={styles.supportingDocInfo}>
                  <Text style={styles.supportingDocTitle}>
                    {t('diagnostics.verifyingAttachedDoc', { defaultValue: 'Verifying Attached Report' })}
                  </Text>
                  <Text style={styles.supportingDocMeta}>
                    {supportingDoc.uploadedRole || 'PATIENT'} report
                    {supportingDoc.reportDate ? ` · Date: ${supportingDoc.reportDate}` : ''}
                    {supportingDoc.sourceFacilityName ? ` · ${supportingDoc.sourceFacilityName}` : ''}
                  </Text>
                </View>
              </View>
            )}

            {/* Test Details (Read-only) */}
            <View style={styles.readOnlyCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardLabel}>{t('diagnostics.testOrdered', { defaultValue: 'Test Ordered' })}</Text>
                <Text style={styles.cardValBold}>{diagnosticOrder.testName}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.cardLabel}>{t('diagnostics.orderStatus', { defaultValue: 'Current Status' })}</Text>
                <Text style={styles.cardVal}>{diagnosticOrder.status}</Text>
              </View>
              {diagnosticOrder.clinicalIndication ? (
                <View style={styles.indicationRow}>
                  <Text style={styles.cardLabel}>{t('diagnostics.indication', { defaultValue: 'Indication' })}:</Text>
                  <Text style={styles.indicationVal}>{diagnosticOrder.clinicalIndication}</Text>
                </View>
              ) : null}
            </View>

            {/* Structured Result Entry Form */}
            <View style={styles.formSection}>
              <Text style={styles.sectionHeader}>
                {t('diagnostics.enterObservedResult', { defaultValue: 'Clinical Result Entry' })}
              </Text>

              {/* Value & Unit Row */}
              <View style={styles.rowInputs}>
                <View style={[styles.flex2, { marginRight: spacing.sm }]}>
                  <AppTextInput
                    label={t('diagnostics.resultValue', { defaultValue: 'Observed Value *' })}
                    placeholder="e.g. 12.8 or Negative"
                    value={parameterValue}
                    onChangeText={setParameterValue}
                  />
                </View>
                <View style={styles.flex1}>
                  <AppTextInput
                    label={t('diagnostics.unit', { defaultValue: 'Unit' })}
                    placeholder="e.g. g/dL, mg/dL"
                    value={unit}
                    onChangeText={setUnit}
                  />
                </View>
              </View>

              {/* Reference Range */}
              <AppTextInput
                label={t('diagnostics.referenceRange', { defaultValue: 'Normal Reference Range (Optional)' })}
                placeholder="e.g. 12.0 - 15.5 g/dL"
                value={referenceRange}
                onChangeText={setReferenceRange}
              />

              {/* Abnormal Flag Selector */}
              <Text style={styles.inputLabel}>
                {t('diagnostics.clinicalImpression', { defaultValue: 'Clinical Range Finding' })}
              </Text>
              <View style={styles.flagChipRow}>
                {(['NORMAL', 'HIGH', 'LOW', 'ABNORMAL', 'CRITICAL'] as const).map((flag) => {
                  const isSelected = abnormalFlag === flag;
                  return (
                    <TouchableOpacity
                      key={flag}
                      style={[
                        styles.flagChip,
                        isSelected && styles.flagChipActive,
                        flag === 'CRITICAL' && isSelected && styles.flagChipCritical,
                        (flag === 'HIGH' || flag === 'LOW' || flag === 'ABNORMAL') &&
                          isSelected &&
                          styles.flagChipWarning,
                      ]}
                      onPress={() => setAbnormalFlag(flag)}
                    >
                      <Text
                        style={[
                          styles.flagChipText,
                          isSelected && styles.flagChipTextActive,
                        ]}
                      >
                        {flag}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Facility & Report Date Row */}
              <View style={styles.rowInputs}>
                <View style={[styles.flex2, { marginRight: spacing.sm }]}>
                  <AppTextInput
                    label={t('diagnostics.sourceLab', { defaultValue: 'Laboratory / Facility' })}
                    placeholder="e.g. Apex Diagnostics"
                    value={sourceLab}
                    onChangeText={setSourceLab}
                  />
                </View>
                <View style={styles.flex1}>
                  <AppTextInput
                    label={t('diagnostics.reportDate', { defaultValue: 'Report Date' })}
                    placeholder="YYYY-MM-DD"
                    value={reportDate}
                    onChangeText={setReportDate}
                  />
                </View>
              </View>

              {/* Doctor Clinical Notes */}
              <AppTextInput
                label={t('diagnostics.doctorNotes', { defaultValue: 'Doctor Clinical Impression / Remarks' })}
                placeholder={t('diagnostics.doctorNotesPlaceholder', {
                  defaultValue: 'Add clinical notes, medication adjustment rationale, or follow-up plan...',
                })}
                value={doctorNotes}
                onChangeText={setDoctorNotes}
                multiline
                numberOfLines={3}
              />
            </View>

            {/* Legal / Clinical Responsibility Disclaimer */}
            <View style={styles.legalDisclaimer}>
              <AppIcon name="shield" size="sm" color={colors.primary} />
              <Text style={styles.legalText}>
                {t('diagnostics.verificationDisclaimer', {
                  defaultValue:
                    'By verifying, you confirm that you have reviewed the diagnostic report and take clinical responsibility for accepting these values into the patient’s care episode.',
                })}
              </Text>
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.footer}>
            <AppButton
              title={t('common.cancel', { defaultValue: 'Cancel' })}
              variant="outline"
              onPress={handleClose}
              style={styles.cancelBtn}
              disabled={isSubmitting}
            />
            <AppButton
              title={
                isSubmitting
                  ? t('common.submitting', { defaultValue: 'Verifying...' })
                  : t('diagnostics.confirmVerify', { defaultValue: 'Confirm & Verify Result' })
              }
              variant="primary"
              onPress={handleConfirmVerify}
              disabled={isSubmitting || !parameterValue.trim()}
              style={styles.verifyBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadius.lg,
    borderTopRightRadius: layout.borderRadius.lg,
    maxHeight: '90%',
    paddingBottom: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight + '20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  content: {
    maxHeight: 520,
  },
  scrollInner: {
    padding: spacing.md,
  },
  supportingDocBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight + '15',
    padding: spacing.sm,
    borderRadius: layout.borderRadius.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  supportingDocInfo: {
    flex: 1,
  },
  supportingDocTitle: {
    ...typography.bodyBold,
    color: colors.primary,
  },
  supportingDocMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  readOnlyCard: {
    backgroundColor: colors.background,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  cardLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  cardVal: {
    ...typography.body,
    color: colors.textPrimary,
  },
  cardValBold: {
    ...typography.bodyBold,
    color: colors.textPrimary,
  },
  indicationRow: {
    marginTop: spacing.xs,
  },
  indicationVal: {
    ...typography.caption,
    color: colors.textPrimary,
    fontStyle: 'italic',
    marginTop: 2,
  },
  formSection: {
    marginBottom: spacing.md,
  },
  sectionHeader: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  rowInputs: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex1: {
    flex: 1,
  },
  flex2: {
    flex: 2,
  },
  inputLabel: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  flagChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  flagChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  flagChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  flagChipWarning: {
    borderColor: colors.warning,
    backgroundColor: colors.warning,
  },
  flagChipCritical: {
    borderColor: colors.error,
    backgroundColor: colors.error,
  },
  flagChipText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  flagChipTextActive: {
    color: colors.surface,
  },
  legalDisclaimer: {
    flexDirection: 'row',
    backgroundColor: colors.primaryLight + '10',
    padding: spacing.sm,
    borderRadius: layout.borderRadius.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    gap: spacing.xs,
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  legalText: {
    ...typography.caption,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    gap: spacing.sm,
  },
  cancelBtn: {
    flex: 1,
  },
  verifyBtn: {
    flex: 2,
  },
});
