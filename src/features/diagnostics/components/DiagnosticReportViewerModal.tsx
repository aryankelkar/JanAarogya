/**
 * Dedicated Clinical Diagnostic Report Viewer Modal.
 *
 * Implements SIH 26133 Clinical Evidence Standards:
 * - Displays the actual attached report image, PDF indicator, or manual text observations.
 * - Zoom, pan, and fit-to-screen for image documents.
 * - Truthful offline handling ("Saved on this device — waiting to sync").
 * - Clear Provenance & Verification separation:
 *   - Uploaded role (Patient / ASHA / Doctor)
 *   - Report date (distinct from upload date)
 *   - Source laboratory/facility (canonical ID or external text)
 *   - Verification status (Not verified / Verified)
 * - Safe Voice TTS: speaks only structured clinical metadata, never technical UUIDs or storage keys.
 * - If Doctor: direct access to [ Enter / Verify Result ] workflow.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AudioGuidanceButton } from '../../../components/AudioGuidanceButton';
import { StatusBadge, StatusVariant } from '../../../components/StatusBadge';
import { AppButton } from '../../../components/AppButton';
import {
  clinicalDocumentRepository,
  DocumentAvailabilityStatus,
  ResolvedDocumentUriResult,
} from '../../../storage/repositories/clinicalDocumentRepository';
import { ClinicalDocument, DiagnosticOrder, Patient } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { formatPatientDate } from '../../../core/dateFormatter';

export interface DiagnosticReportViewerModalProps {
  visible: boolean;
  document: ClinicalDocument | null;
  diagnosticOrder: DiagnosticOrder;
  patient?: Patient | null;
  userRole?: 'patient' | 'asha' | 'doctor' | 'chemist' | 'admin';
  doctorId?: string;
  onClose: () => void;
  onOpenVerification?: (order: DiagnosticOrder, document: ClinicalDocument) => void;
  onDocumentVerified?: (document: ClinicalDocument) => void;
}

export const DiagnosticReportViewerModal: React.FC<DiagnosticReportViewerModalProps> = ({
  visible,
  document,
  diagnosticOrder,
  patient,
  userRole = 'patient',
  doctorId,
  onClose,
  onOpenVerification,
  onDocumentVerified,
}) => {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();

  const [resolvedUri, setResolvedUri] = useState<string | null>(null);
  const [docStatus, setDocStatus] = useState<DocumentAvailabilityStatus>('AVAILABLE');
  const [docStatusLabel, setDocStatusLabel] = useState<string>('Saved on this device');
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(true);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [imageLoadError, setImageLoadError] = useState<boolean>(false);

  // Resolve document file path offline-first
  useEffect(() => {
    if (!visible || !document) {
      setResolvedUri(null);
      setIsLoadingFile(false);
      return;
    }

    let isMounted = true;
    setIsLoadingFile(true);
    setImageLoadError(false);

    // If manual text document
    if (document.localPath.startsWith('text://') || document.mimeType === 'text/plain') {
      setResolvedUri(document.localPath);
      setDocStatus('AVAILABLE');
      setDocStatusLabel('Available locally');
      setIsLoadingFile(false);
      return;
    }

    clinicalDocumentRepository
      .resolveDocumentFileUri(document)
      .then((res: ResolvedDocumentUriResult) => {
        if (!isMounted) return;
        setResolvedUri(res.uri);
        setDocStatus(res.status);
        setDocStatusLabel(res.statusLabel);
      })
      .catch(() => {
        if (!isMounted) return;
        setDocStatus('ERROR');
        setDocStatusLabel('Unable to open document');
      })
      .finally(() => {
        if (isMounted) setIsLoadingFile(false);
      });

    return () => {
      isMounted = false;
    };
  }, [visible, document]);

  if (!document) return null;

  const isDoctor = userRole === 'doctor';
  const isImage = document.mimeType.startsWith('image/');
  const isPdf = document.mimeType === 'application/pdf';
  const isText = document.localPath.startsWith('text://') || document.mimeType === 'text/plain';

  // Format Provenance Labels
  const uploaderRole = document.uploadedRole || 'PATIENT';
  const provenanceLabel =
    uploaderRole === 'DOCTOR'
      ? t('diagnostics.doctorAttached', { defaultValue: 'Doctor-attached' })
      : uploaderRole === 'ASHA'
      ? t('diagnostics.ashaProvided', { defaultValue: 'ASHA-provided' })
      : t('diagnostics.patientProvided', { defaultValue: 'Patient-provided' });

  const [localVerificationStatus, setLocalVerificationStatus] = useState<string | null>(null);
  const [isVerifyingDoc, setIsVerifyingDoc] = useState(false);

  useEffect(() => {
    setLocalVerificationStatus(document?.verificationStatus || null);
  }, [document?.id, document?.verificationStatus]);

  const effectiveVerificationStatus = localVerificationStatus || document.verificationStatus;
  const isDocVerified = effectiveVerificationStatus === 'VERIFIED';
  const verificationLabel = isDocVerified
    ? t('diagnostics.doctorVerified', { defaultValue: 'Doctor verified' })
    : t('diagnostics.notVerified', { defaultValue: 'Not verified' });

  const statusVariant: StatusVariant = isDocVerified ? 'success' : 'warning';

  const handleVerifyDocument = async () => {
    if (!document) return;
    setIsVerifyingDoc(true);
    try {
      await clinicalDocumentRepository.verifyDocument({
        documentId: document.id,
        doctorId: doctorId || 'doc_local',
        doctorRole: 'doctor',
      });
      setLocalVerificationStatus('VERIFIED');
      Alert.alert(
        t('common.success', { defaultValue: 'Success' }),
        t('diagnostics.docVerifiedSuccess', {
          defaultValue: 'This medical report document has been explicitly verified.',
        })
      );
      if (onDocumentVerified) {
        onDocumentVerified({ ...document, verificationStatus: 'VERIFIED' });
      }
    } catch (err: any) {
      Alert.alert(t('common.error', { defaultValue: 'Error' }), err?.message || 'Failed to verify document.');
    } finally {
      setIsVerifyingDoc(false);
    }
  };

  const formattedUploadDate = document.createdAt ? formatPatientDate(document.createdAt) : 'Recently';
  const formattedReportDate = document.reportDate
    ? formatPatientDate(document.reportDate)
    : t('diagnostics.dateNotProvided', { defaultValue: 'Not provided' });

  const sourceFacilityName =
    document.sourceFacilityName || t('diagnostics.labNotSpecified', { defaultValue: 'Not specified' });

  const patientDisplayName = patient
    ? (patient.firstName
        ? `${patient.firstName} ${patient.lastName || ''}`.trim()
        : patient.demographics
        ? `${patient.demographics.firstName} ${patient.demographics.lastName || ''}`.trim()
        : patient.id)
    : null;

  // Safe TTS narration: never speaks UUIDs, storage keys, or raw OCR
  const safeAudioText = `${diagnosticOrder.testName}. ${provenanceLabel}. ${
    isDocVerified ? 'Verified by doctor.' : 'Result is not yet verified.'
  } Report date: ${formattedReportDate}. Source laboratory: ${sourceFacilityName}.`;

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {/* Top Clinical Header Bar */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.navButton}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
          >
            <AppIcon name="close" size="sm" color={colors.textPrimary} />
          </TouchableOpacity>

          <View style={styles.titleContainer}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {diagnosticOrder.testName}
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {patientDisplayName ? `${patientDisplayName} • ` : ''}
              {provenanceLabel} • {verificationLabel}
            </Text>
          </View>

          <View style={styles.headerActions}>
            <AudioGuidanceButton textToSpeak={safeAudioText} compact />
          </View>
        </View>

        {/* Status Banner */}
        <View style={styles.bannerRow}>
          <StatusBadge label={`${provenanceLabel} • ${verificationLabel}`} variant={statusVariant} size="sm" />
          <View style={styles.syncStatusBadge}>
            <AppIcon
              name={document.syncedAt ? 'synced' : 'offline'}
              size="xs"
              color={document.syncedAt ? colors.success : colors.textSecondary}
            />
            <Text style={styles.syncStatusText}>
              {document.syncedAt
                ? t('common.synced', { defaultValue: 'Synced' })
                : t('diagnostics.savedOnDevice', { defaultValue: 'Saved on this device — waiting to sync' })}
            </Text>
          </View>
        </View>

        {/* Main Document Viewer Container */}
        <View style={styles.contentContainer}>
          {isLoadingFile ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.stateText}>
                {t('diagnostics.loadingReport', { defaultValue: 'Loading report document...' })}
              </Text>
            </View>
          ) : isText ? (
            <ScrollView style={styles.textDocumentContainer} contentContainerStyle={styles.textDocumentContent}>
              <View style={styles.textDocHeader}>
                <AppIcon name="document" size="md" color={colors.primaryDark} />
                <Text style={styles.textDocTitle}>
                  {t('diagnostics.patientProvidedObservations', { defaultValue: 'Report Details Provided Manually' })}
                </Text>
              </View>
              <Text style={styles.textDocBody}>{document.notes || 'No text content available.'}</Text>
              <View style={styles.unverifiedNotice}>
                <AppIcon name="info" size="xs" color={colors.warningText} />
                <Text style={styles.unverifiedNoticeText}>
                  {t('diagnostics.unverifiedEvidenceNotice', {
                    defaultValue: 'This text is supporting evidence only and does not constitute a verified result.',
                  })}
                </Text>
              </View>
            </ScrollView>
          ) : isPdf ? (
            <View style={styles.pdfContainer}>
              <AppIcon name="document" size="xl" color={colors.primaryDark} />
              <Text style={styles.pdfTitle}>
                {document.localPath.split('/').pop() || 'Laboratory_Report.pdf'}
              </Text>
              <Text style={styles.pdfSubtitle}>PDF Document • {(document.fileSize / 1024).toFixed(1)} KB</Text>
              <Text style={styles.pdfNotice}>
                {t('diagnostics.pdfAvailableNotice', {
                  defaultValue: 'Digital PDF laboratory report safely preserved in patient clinical record.',
                })}
              </Text>
            </View>
          ) : isImage && resolvedUri && !imageLoadError ? (
            <View style={styles.imageViewerContainer}>
              <ScrollView
                maximumZoomScale={3}
                minimumZoomScale={1}
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.zoomScrollContent}
              >
                <Image
                  source={{ uri: resolvedUri }}
                  style={[styles.documentImage, { width: width - 32, height: height * 0.45 * zoomLevel }]}
                  resizeMode="contain"
                  onError={() => setImageLoadError(true)}
                />
              </ScrollView>

              {/* Zoom Controls */}
              <View style={styles.zoomControlsRow}>
                <TouchableOpacity
                  style={styles.zoomBtn}
                  onPress={() => setZoomLevel((z) => Math.max(1, z - 0.5))}
                  accessibilityRole="button"
                >
                  <Text style={styles.zoomBtnText}>-</Text>
                </TouchableOpacity>
                <Text style={styles.zoomLabel}>{Math.round(zoomLevel * 100)}%</Text>
                <TouchableOpacity
                  style={styles.zoomBtn}
                  onPress={() => setZoomLevel((z) => Math.min(3, z + 0.5))}
                  accessibilityRole="button"
                >
                  <Text style={styles.zoomBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.centerState}>
              <AppIcon name="warning" size="lg" color={colors.warning} />
              <Text style={styles.stateTitle}>{docStatusLabel}</Text>
              <Text style={styles.stateText}>
                {docStatus === 'UNAVAILABLE_OFFLINE'
                  ? t('diagnostics.offlineDocumentGuidance', {
                      defaultValue: 'This document was uploaded remotely and is waiting for connection to download.',
                    })
                  : t('diagnostics.documentPreviewUnavailable', {
                      defaultValue: 'Document preview is currently unavailable.',
                    })}
              </Text>
            </View>
          )}

          {/* Immutable Provenance Metadata Card */}
          <View style={styles.metadataCard}>
            <Text style={styles.metadataHeading}>
              {t('diagnostics.evidenceProvenance', { defaultValue: 'REPORT PROVENANCE & DETAILS' })}
            </Text>

            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>{t('diagnostics.reportDate', { defaultValue: 'Report Date' })}:</Text>
              <Text style={styles.metaVal}>{formattedReportDate}</Text>
            </View>

            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>{t('diagnostics.addedOn', { defaultValue: 'Added to Jan-Aarogya' })}:</Text>
              <Text style={styles.metaVal}>
                {formattedUploadDate} ({provenanceLabel})
              </Text>
            </View>

            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>{t('diagnostics.sourceLab', { defaultValue: 'Source Laboratory' })}:</Text>
              <Text style={styles.metaVal}>{sourceFacilityName}</Text>
            </View>

            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>{t('diagnostics.status', { defaultValue: 'Verification' })}:</Text>
              <Text style={[styles.metaVal, { color: isDocVerified ? colors.successText : colors.warningText, fontWeight: '700' }]}>
                {verificationLabel}
              </Text>
            </View>
          </View>
        </View>

        {/* Doctor Verification Action Bar */}
        {isDoctor && (
          <View style={styles.doctorActionBar}>
            {!isDocVerified && (
              <AppButton
                title={
                  isVerifyingDoc
                    ? t('common.submitting', { defaultValue: 'Verifying...' })
                    : t('diagnostics.verifyThisDocument', { defaultValue: 'Verify Document' })
                }
                variant="outline"
                size="md"
                onPress={handleVerifyDocument}
                disabled={isVerifyingDoc}
                style={styles.verifyDocBtn}
              />
            )}
            {onOpenVerification && (
              <AppButton
                title={
                  diagnosticOrder.status === 'VERIFIED'
                    ? t('diagnostics.updateVerifiedResult', { defaultValue: 'Update Verified Result' })
                    : t('diagnostics.enterAndVerifyResult', { defaultValue: 'Enter / Verify Result' })
                }
                size="md"
                onPress={() => {
                  onClose();
                  onOpenVerification(diagnosticOrder, document);
                }}
                style={styles.verifyOrderBtn}
              />
            )}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  navButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
  },
  titleContainer: {
    flex: 1,
    marginHorizontal: spacing.sm,
  },
  headerTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  headerSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surfaceSubtle,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  syncStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  syncStatusText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  contentContainer: {
    flex: 1,
    padding: spacing.md,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  stateTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  stateText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  imageViewerContainer: {
    flex: 1,
    backgroundColor: '#000',
    borderRadius: layout.borderRadius.md,
    overflow: 'hidden',
  },
  zoomScrollContent: {
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
  },
  documentImage: {
    backgroundColor: '#000',
  },
  zoomControlsRow: {
    position: 'absolute',
    bottom: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderRadius: layout.borderRadius.sm,
    paddingHorizontal: spacing.xs,
    gap: spacing.xs,
  },
  zoomBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: {
    color: colors.surface,
    fontSize: 18,
    fontWeight: '700',
  },
  zoomLabel: {
    color: colors.surface,
    fontSize: 11,
    minWidth: 40,
    textAlign: 'center',
  },
  pdfContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadius.md,
    padding: spacing.xl,
    gap: spacing.xs,
  },
  pdfTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  pdfSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  pdfNotice: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  textDocumentContainer: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  textDocumentContent: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  textDocHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: spacing.sm,
  },
  textDocTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  textDocBody: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
    lineHeight: 22,
  },
  unverifiedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.warningBg,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    marginTop: spacing.md,
  },
  unverifiedNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.warningText,
    flex: 1,
  },
  metadataCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  metadataHeading: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  metaKey: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  metaVal: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    textAlign: 'right',
    flex: 1,
    marginLeft: spacing.md,
  },
  doctorActionBar: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  verifyDocBtn: {
    flex: 1,
  },
  verifyOrderBtn: {
    flex: 1,
  },
});
