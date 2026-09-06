/**
 * Clinical Diagnostic Report Attachment Modal (Patient, ASHA & Doctor).
 *
 * Implements SIH 26133 Diagnostic Closed-Loop Workflow:
 * - 4 Supported Inputs: Take Photo, Choose Photo, Attach PDF/Document, Enter Report Details.
 * - Quality Check & Preview Step: Visual preview, report date, source lab, and explicit test/patient confirmation.
 * - Exact Linkage Guard: Strictly links to exact diagnostic_order_id, care_episode_id, patient_id.
 * - Strict Separation: Uploading does NOT alter diagnostic status (never auto-verified).
 * - Truthful Offline Notice: "Saved on this device — waiting to sync".
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import {
  documentCaptureService,
  DocumentCaptureResult,
} from '../../../services/documentCaptureService';
import { diagnosticService } from '../services/diagnosticService';
import { DiagnosticOrder, Patient, ClinicalDocument } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export interface DiagnosticReportAttachmentModalProps {
  visible: boolean;
  diagnosticOrder: DiagnosticOrder;
  patient: Patient;
  careEpisodeId?: string;
  encounterId?: string;
  actorId: string;
  actorRole: 'patient' | 'asha' | 'doctor';
  onClose: () => void;
  onReportAttached: (doc: ClinicalDocument) => void;
}

export const DiagnosticReportAttachmentModal: React.FC<DiagnosticReportAttachmentModalProps> = ({
  visible,
  diagnosticOrder,
  patient,
  careEpisodeId,
  encounterId,
  actorId,
  actorRole,
  onClose,
  onReportAttached,
}) => {
  const { t } = useTranslation();

  const [step, setStep] = useState<'SELECT' | 'PREVIEW' | 'MANUAL_ENTRY'>('SELECT');
  const [capturedDoc, setCapturedDoc] = useState<DocumentCaptureResult | null>(null);
  const [reportDate, setReportDate] = useState('');
  const [sourceLab, setSourceLab] = useState('');
  const [manualReportText, setManualReportText] = useState('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [isAttaching, setIsAttaching] = useState(false);

  const resetState = () => {
    setStep('SELECT');
    setCapturedDoc(null);
    setReportDate('');
    setSourceLab('');
    setManualReportText('');
    setIsCapturing(false);
    setIsAttaching(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  // 1. Take Photo via Camera
  const handleTakePhoto = async () => {
    setIsCapturing(true);
    try {
      const doc = await documentCaptureService.captureDiagnosticReportPhoto();
      setCapturedDoc(doc);
      setStep('PREVIEW');
    } catch (err: any) {
      if (err?.name !== 'CameraCancelledError') {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          err?.message || t('diagnostics.cameraError', { defaultValue: 'Could not photograph report.' })
        );
      }
    } finally {
      setIsCapturing(false);
    }
  };

  // 2. Choose Photo from Gallery
  const handleChoosePhoto = async () => {
    setIsCapturing(true);
    try {
      const doc = await documentCaptureService.pickPhotoFromLibrary();
      setCapturedDoc(doc);
      setStep('PREVIEW');
    } catch (err: any) {
      if (err?.name !== 'CameraCancelledError') {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          err?.message || t('diagnostics.galleryError', { defaultValue: 'Could not select report image.' })
        );
      }
    } finally {
      setIsCapturing(false);
    }
  };

  // 3. Attach PDF / Document
  const handleAttachDocument = async () => {
    setIsCapturing(true);
    try {
      const doc = await documentCaptureService.pickDiagnosticReportDocument();
      setCapturedDoc(doc);
      setStep('PREVIEW');
    } catch (err: any) {
      if (err?.name !== 'CameraCancelledError') {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          err?.message || t('diagnostics.documentError', { defaultValue: 'Could not select document.' })
        );
      }
    } finally {
      setIsCapturing(false);
    }
  };

  // 4. Enter Report Details Manually
  const handleStartManualEntry = () => {
    setStep('MANUAL_ENTRY');
  };

  const handleConfirmManualEntry = () => {
    if (!manualReportText.trim()) {
      Alert.alert(
        t('common.validation', { defaultValue: 'Validation' }),
        t('diagnostics.enterReportDetailsNotice', { defaultValue: 'Please enter report observations or text details.' })
      );
      return;
    }

    try {
      const doc = documentCaptureService.createManualTextReport(manualReportText.trim());
      setCapturedDoc(doc);
      setStep('PREVIEW');
    } catch (err: any) {
      Alert.alert(t('common.error', { defaultValue: 'Error' }), err?.message);
    }
  };

  // Final Attach Action
  const handleAttachReport = async () => {
    if (!capturedDoc) return;

    setIsAttaching(true);
    try {
      const normalizedUploadedRole: 'PATIENT' | 'ASHA' | 'DOCTOR' =
        actorRole === 'doctor' ? 'DOCTOR' : actorRole === 'asha' ? 'ASHA' : 'PATIENT';

      const rawEpisodeId = careEpisodeId || diagnosticOrder.careEpisodeId;
      const effectiveCareEpisodeId =
        rawEpisodeId && rawEpisodeId !== 'legacy_records' ? rawEpisodeId : undefined;
      const effectiveEncounterId = encounterId || diagnosticOrder.encounterId;

      logger.info('DiagnosticReportAttachmentModal', 'Persisting diagnostic report attachment', {
        diagnosticOrderId: diagnosticOrder.id,
        patientId: patient.id,
        careEpisodeId: effectiveCareEpisodeId,
        encounterId: effectiveEncounterId,
        uploadedRole: normalizedUploadedRole,
      });

      const attachedDoc = await diagnosticService.attachReport({
        diagnosticOrderId: diagnosticOrder.id,
        patientId: patient.id,
        careEpisodeId: effectiveCareEpisodeId,
        encounterId: effectiveEncounterId,
        uploadedBy: actorId,
        uploadedRole: normalizedUploadedRole,
        localPath: capturedDoc.localPath,
        mimeType: capturedDoc.mimeType,
        fileSize: capturedDoc.fileSize,
        checksum: capturedDoc.checksum,
        reportDate: reportDate.trim() || undefined,
        sourceFacilityName: sourceLab.trim() || undefined,
        notes: manualReportText.trim() || undefined,
      });

      Alert.alert(
        t('diagnostics.reportAttachedSuccess', { defaultValue: 'Report Attached' }),
        t('diagnostics.savedOnDeviceWaitingSync', {
          defaultValue: 'Saved on this device — waiting to sync. Attached as unverified supporting evidence.',
        }),
        [
          {
            text: t('common.ok', { defaultValue: 'OK' }),
            onPress: () => {
              onReportAttached(attachedDoc);
              handleClose();
            },
          },
        ]
      );
    } catch (err: any) {
      logger.error('DiagnosticReportAttachmentModal', 'Failed to attach report', { error: String(err) });
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.message || t('diagnostics.attachFailed', { defaultValue: 'Could not attach report.' })
      );
    } finally {
      setIsAttaching(false);
    }
  };

  const patientFullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`.trim();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>
                {t('diagnostics.attachReport', { defaultValue: 'Attach Medical Report' })}
              </Text>
              <Text style={styles.modalSubtitle}>
                {diagnosticOrder.testName} • {patientFullName}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
            >
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Body Content by Step */}
          {step === 'SELECT' && (
            <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
              <Text style={styles.sectionNotice}>
                {t('diagnostics.attachReportExplanation', {
                  defaultValue:
                    'Attach an externally received laboratory or test report as supporting clinical evidence for this investigation.',
                })}
              </Text>

              {isCapturing ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={styles.loadingText}>
                    {t('common.processing', { defaultValue: 'Preparing document...' })}
                  </Text>
                </View>
              ) : (
                <View style={styles.optionsList}>
                  {/* Option 1: Take Photo */}
                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={handleTakePhoto}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionIconBox}>
                      <AppIcon name="camera" size="md" color={colors.primaryDark} />
                    </View>
                    <View style={styles.optionTextBox}>
                      <Text style={styles.optionTitle}>
                        {t('diagnostics.takePhoto', { defaultValue: 'Take Photo' })}
                      </Text>
                      <Text style={styles.optionDesc}>
                        {t('diagnostics.takePhotoDesc', { defaultValue: 'Photograph paper report with camera' })}
                      </Text>
                    </View>
                    <AppIcon name="chevron-forward" size="sm" color={colors.textSecondary} />
                  </TouchableOpacity>

                  {/* Option 2: Choose Photo */}
                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={handleChoosePhoto}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionIconBox}>
                      <AppIcon name="document" size="md" color={colors.primaryDark} />
                    </View>
                    <View style={styles.optionTextBox}>
                      <Text style={styles.optionTitle}>
                        {t('diagnostics.choosePhoto', { defaultValue: 'Choose Photo' })}
                      </Text>
                      <Text style={styles.optionDesc}>
                        {t('diagnostics.choosePhotoDesc', { defaultValue: 'Select photo from device gallery' })}
                      </Text>
                    </View>
                    <AppIcon name="chevron-forward" size="sm" color={colors.textSecondary} />
                  </TouchableOpacity>

                  {/* Option 3: Attach PDF */}
                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={handleAttachDocument}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionIconBox}>
                      <AppIcon name="prescription" size="md" color={colors.primaryDark} />
                    </View>
                    <View style={styles.optionTextBox}>
                      <Text style={styles.optionTitle}>
                        {t('diagnostics.attachPdf', { defaultValue: 'Attach PDF / Document' })}
                      </Text>
                      <Text style={styles.optionDesc}>
                        {t('diagnostics.attachPdfDesc', { defaultValue: 'Select digital PDF laboratory report' })}
                      </Text>
                    </View>
                    <AppIcon name="chevron-forward" size="sm" color={colors.textSecondary} />
                  </TouchableOpacity>

                  {/* Option 4: Manual Text Details */}
                  <TouchableOpacity
                    style={styles.optionCard}
                    onPress={handleStartManualEntry}
                    accessibilityRole="button"
                  >
                    <View style={styles.optionIconBox}>
                      <AppIcon name="edit" size="md" color={colors.primaryDark} />
                    </View>
                    <View style={styles.optionTextBox}>
                      <Text style={styles.optionTitle}>
                        {t('diagnostics.enterResultDetails', { defaultValue: 'Enter Report Details' })}
                      </Text>
                      <Text style={styles.optionDesc}>
                        {t('diagnostics.enterResultDetailsDesc', {
                          defaultValue: 'Type report values or summary manually',
                        })}
                      </Text>
                    </View>
                    <AppIcon name="chevron-forward" size="sm" color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          )}

          {step === 'MANUAL_ENTRY' && (
            <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
              <Text style={styles.sectionNotice}>
                {t('diagnostics.manualEntryNotice', {
                  defaultValue:
                    'Enter findings or values from your paper report. This text remains unverified supporting evidence until reviewed by a clinician.',
                })}
              </Text>

              <Text style={styles.fieldLabel}>
                {t('diagnostics.reportObservations', { defaultValue: 'Report Observations / Values *' })}
              </Text>
              <AppTextInput
                value={manualReportText}
                onChangeText={setManualReportText}
                placeholder={t('diagnostics.manualTextPlaceholder', {
                  defaultValue: 'e.g. HbA1c 7.8% reported on 04 Sep from District Hospital.',
                })}
                multiline
                numberOfLines={4}
                style={styles.manualTextInput}
              />

              <View style={styles.actionButtonsRow}>
                <AppButton
                  title={t('common.back', { defaultValue: 'Back' })}
                  variant="outline"
                  size="md"
                  onPress={() => setStep('SELECT')}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={t('common.continue', { defaultValue: 'Review Attachment' })}
                  size="md"
                  onPress={handleConfirmManualEntry}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          )}

          {step === 'PREVIEW' && capturedDoc && (
            <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
              {/* Preview Box */}
              <View style={styles.previewBox}>
                {capturedDoc.mimeType.startsWith('image/') ? (
                  <Image
                    source={{ uri: capturedDoc.localPath }}
                    style={styles.previewImage}
                    resizeMode="contain"
                  />
                ) : capturedDoc.mimeType === 'text/plain' ? (
                  <View style={styles.previewTextBox}>
                    <AppIcon name="document" size="md" color={colors.primaryDark} />
                    <Text style={styles.previewTextHeading}>
                      {t('diagnostics.manualTextTitle', { defaultValue: 'Report Details (Manual Entry)' })}
                    </Text>
                    <Text style={styles.previewTextBody}>{manualReportText}</Text>
                  </View>
                ) : (
                  <View style={styles.previewPdfBox}>
                    <AppIcon name="document" size="lg" color={colors.primaryDark} />
                    <Text style={styles.previewPdfTitle}>
                      {capturedDoc.fileName || 'Diagnostic_Report.pdf'}
                    </Text>
                    <Text style={styles.previewPdfSize}>
                      {(capturedDoc.fileSize / 1024).toFixed(1)} KB • PDF Document
                    </Text>
                  </View>
                )}
              </View>

              {/* Exact Relational Target Box */}
              <View style={styles.targetConfirmBox}>
                <Text style={styles.targetConfirmLabel}>
                  {t('diagnostics.attachingTo', { defaultValue: 'ATTACHING AS SUPPORTING EVIDENCE TO:' })}
                </Text>
                <Text style={styles.targetOrderName}>{diagnosticOrder.testName}</Text>
                <Text style={styles.targetPatientName}>
                  Patient: <Text style={{ fontWeight: '700' }}>{patientFullName}</Text>
                </Text>
              </View>

              {/* Optional Provenance Fields */}
              <View style={styles.formFieldsBox}>
                <Text style={styles.fieldLabel}>
                  {t('diagnostics.reportDateLabel', {
                    defaultValue: 'Report Date (printed on report, if known):',
                  })}
                </Text>
                <AppTextInput
                  value={reportDate}
                  onChangeText={setReportDate}
                  placeholder="e.g. 04/09/2026 or 2026-09-04"
                />

                <Text style={[styles.fieldLabel, { marginTop: spacing.sm }]}>
                  {t('diagnostics.sourceLabLabel', {
                    defaultValue: 'Source Laboratory / Facility (if known):',
                  })}
                </Text>
                <AppTextInput
                  value={sourceLab}
                  onChangeText={setSourceLab}
                  placeholder="e.g. District Hospital, Metropolis Lab, PHC"
                />
              </View>

              {/* Truthful Offline Notice */}
              <View style={styles.offlineNoticeBox}>
                <AppIcon name="offline" size="xs" color={colors.textSecondary} />
                <Text style={styles.offlineNoticeText}>
                  {t('diagnostics.savedOnDeviceNotice', {
                    defaultValue:
                      'Saved on this device first. Will synchronize automatically when network is available.',
                  })}
                </Text>
              </View>

              {/* Action Buttons */}
              <View style={styles.actionButtonsRow}>
                <AppButton
                  title={t('common.retakeOrReplace', { defaultValue: 'Replace' })}
                  variant="outline"
                  size="md"
                  onPress={() => setStep('SELECT')}
                  disabled={isAttaching}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={t('diagnostics.confirmAttach', { defaultValue: 'Attach Report' })}
                  size="md"
                  isLoading={isAttaching}
                  onPress={handleAttachReport}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadius.lg,
    borderTopRightRadius: layout.borderRadius.lg,
    maxHeight: '90%',
    paddingBottom: spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  modalTitle: {
    ...typography.h3,
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: spacing.xs,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyScroll: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  sectionNotice: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: spacing.md,
    lineHeight: 20,
  },
  loadingContainer: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  optionsList: {
    gap: spacing.sm,
    paddingBottom: spacing.lg,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: layout.borderRadius.md,
    padding: spacing.md,
    minHeight: 56,
  },
  optionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  optionTextBox: {
    flex: 1,
  },
  optionTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  optionDesc: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  fieldLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  manualTextInput: {
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
  previewBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 180,
    marginBottom: spacing.md,
  },
  previewImage: {
    width: '100%',
    height: 220,
  },
  previewPdfBox: {
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.xs,
  },
  previewPdfTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  previewPdfSize: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  previewTextBox: {
    padding: spacing.md,
    gap: spacing.xs,
    width: '100%',
  },
  previewTextHeading: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  previewTextBody: {
    ...typography.body,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  targetConfirmBox: {
    backgroundColor: colors.primarySubtle,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    marginBottom: spacing.md,
  },
  targetConfirmLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  targetOrderName: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  targetPatientName: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  formFieldsBox: {
    marginBottom: spacing.md,
  },
  offlineNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    marginBottom: spacing.lg,
  },
  offlineNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
});
