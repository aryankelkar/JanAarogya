/**
 * Prescription Document Capture & Thumbnail Component.
 *
 * Implements Phase 3 & 4 Workflow from Jan-Aarogya 9.1:
 * - Allows Medical Officers to optionally attach a photographed physical prescription.
 * - Non-blocking: doctors can complete structured prescriptions with or without an image.
 * - Provides immediate visual feedback, readability checks, retake, and preview options.
 *
 * Aligned with Design.md §4, §8, PRD.md §10, and Doctor Experience Specs.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppButton } from './AppButton';
import { AppIcon } from './icons/AppIcon';
import {
  documentCaptureService,
  DocumentCaptureResult,
  CameraCancelledError,
  CameraPermissionDeniedError,
} from '../services/documentCaptureService';
import { ClinicalDocumentViewerModal } from './ClinicalDocumentViewerModal';
import { Patient } from '../types/domain';
import { colors, spacing, typography, layout } from '../core/theme';

interface PrescriptionDocumentCaptureProps {
  attachedDocument: DocumentCaptureResult | null;
  patient?: Patient;
  facilityName?: string;
  onDocumentCaptured: (doc: DocumentCaptureResult) => void;
  onDocumentRemoved: () => void;
  readOnly?: boolean;
}

export const PrescriptionDocumentCapture: React.FC<PrescriptionDocumentCaptureProps> = ({
  attachedDocument,
  patient,
  facilityName,
  onDocumentCaptured,
  onDocumentRemoved,
  readOnly = false,
}) => {
  const { t } = useTranslation();
  const [isCapturing, setIsCapturing] = useState(false);
  const [isViewerVisible, setIsViewerVisible] = useState(false);

  const handleCapture = async () => {
    setIsCapturing(true);
    try {
      const doc = await documentCaptureService.capturePrescriptionDocument();
      onDocumentCaptured(doc);
    } catch (err: any) {
      if (err instanceof CameraCancelledError || err.name === 'CameraCancelledError') {
        return;
      }
      if (err instanceof CameraPermissionDeniedError || err.name === 'CameraPermissionDeniedError') {
        Alert.alert(
          t('documents.permissionRequired', { defaultValue: 'Camera Access Required' }),
          t('documents.permissionDesc', {
            defaultValue: 'Camera access is needed to photograph the prescription. Please allow camera permissions in device settings.',
          }),
          [{ text: t('common.ok', { defaultValue: 'OK' }) }]
        );
        return;
      }
      Alert.alert(
        t('documents.captureFailed', { defaultValue: 'Capture Error' }),
        err.message || 'Unable to capture prescription document. You can continue with structured prescription.',
        [{ text: t('common.ok', { defaultValue: 'OK' }) }]
      );
    } finally {
      setIsCapturing(false);
    }
  };

  const handleRetake = async () => {
    setIsCapturing(true);
    try {
      const newDoc = await documentCaptureService.capturePrescriptionDocument();
      // Only delete old document after new capture succeeds
      if (attachedDocument?.localPath && attachedDocument.localPath !== newDoc.localPath) {
        await documentCaptureService.deleteLocalDocument(attachedDocument.localPath);
      }
      onDocumentCaptured(newDoc);
    } catch (err: any) {
      if (err instanceof CameraCancelledError || err.name === 'CameraCancelledError') {
        return;
      }
      if (err instanceof CameraPermissionDeniedError || err.name === 'CameraPermissionDeniedError') {
        Alert.alert(
          t('documents.permissionRequired', { defaultValue: 'Camera Access Required' }),
          t('documents.permissionDesc', {
            defaultValue: 'Camera access is needed to photograph the prescription. Please allow camera permissions in device settings.',
          }),
          [{ text: t('common.ok', { defaultValue: 'OK' }) }]
        );
        return;
      }
      Alert.alert(
        t('documents.captureFailed', { defaultValue: 'Capture Error' }),
        err.message || 'Unable to retake document.',
        [{ text: t('common.ok', { defaultValue: 'OK' }) }]
      );
    } finally {
      setIsCapturing(false);
    }
  };

  const handleRemove = () => {
    Alert.alert(
      t('documents.removeDoc', { defaultValue: 'Remove Document' }),
      t('documents.removeDocConfirm', { defaultValue: 'Are you sure you want to remove this attached prescription photo?' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('common.remove', { defaultValue: 'Remove' }),
          style: 'destructive',
          onPress: async () => {
            if (attachedDocument?.localPath) {
              await documentCaptureService.deleteLocalDocument(attachedDocument.localPath);
            }
            onDocumentRemoved();
          },
        },
      ]
    );
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.round(bytes / 1024)} KB`;
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <Text style={styles.sectionTitle}>
            {t('documents.prescriptionDoc', { defaultValue: 'Prescription Document' })}
          </Text>
          <Text style={styles.optionalBadge}>
            {t('common.optional', { defaultValue: 'OPTIONAL' })}
          </Text>
        </View>
        <Text style={styles.sectionSub}>
          {t('documents.captureSubtitle', { defaultValue: 'Attach handwritten Rx or external report for patient reference' })}
        </Text>
      </View>

      {!attachedDocument ? (
        <View style={styles.emptyCaptureCard}>
          <View style={styles.emptyIconBox}>
            <AppIcon name="camera" size="md" color={colors.primaryDark} />
          </View>
          <View style={styles.emptyTextGroup}>
            <Text style={styles.emptyTitle}>
              {t('documents.attachHandwrittenRx', { defaultValue: 'Attach Prescription Photograph' })}
            </Text>
            <Text style={styles.emptyDesc}>
              {t('documents.attachDesc', { defaultValue: 'Capture physical prescription paper to help patient retain digital record.' })}
            </Text>
          </View>

          {!readOnly && (
            <AppButton
              title={isCapturing ? t('documents.capturing', { defaultValue: 'Opening camera...' }) : t('documents.captureBtn', { defaultValue: 'Capture Document' })}
              variant="outline"
              size="md"
              onPress={handleCapture}
              disabled={isCapturing}
              style={{ marginTop: spacing.sm }}
            />
          )}
        </View>
      ) : (
        <View style={styles.attachedCard}>
          <TouchableOpacity
            style={styles.thumbnailBox}
            onPress={() => setIsViewerVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Preview attached prescription document"
          >
            {attachedDocument.localPath ? (
              <Image
                source={{ uri: attachedDocument.localPath }}
                style={styles.thumbnailImage}
                resizeMode="cover"
              />
            ) : (
              <AppIcon name="document" size="lg" color={colors.primary} />
            )}
            <View style={styles.zoomBadge}>
              <AppIcon name="search" size="xs" color={colors.surface} />
            </View>
          </TouchableOpacity>

          <View style={styles.docDetails}>
            <View style={styles.verifiedRow}>
              <AppIcon name="check" size="xs" color={colors.successText} />
              <Text style={styles.verifiedText}>
                {t('documents.readyToSave', { defaultValue: 'Prescription Photo Attached' })}
              </Text>
            </View>
            <Text style={styles.docMeta}>
              {formatFileSize(attachedDocument.fileSize)} · {attachedDocument.mimeType.replace('image/', '').toUpperCase()}
            </Text>
            <Text style={styles.reassuranceText}>
              ✓ {attachedDocument.remoteStorageKey
                ? t('documents.synced', { defaultValue: 'Synced' })
                : t('documents.savedLocallyWaiting', { defaultValue: 'Saved on this device · Waiting to sync' })}
            </Text>

            <View style={styles.actionBtnRow}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => setIsViewerVisible(true)}
              >
                <AppIcon name="search" size="xs" color={colors.primaryDark} />
                <Text style={styles.actionBtnText}>{t('documents.preview', { defaultValue: 'Preview' })}</Text>
              </TouchableOpacity>

              {!readOnly && (
                <>
                  <TouchableOpacity
                    style={styles.actionBtn}
                    onPress={handleRetake}
                    disabled={isCapturing}
                  >
                    <AppIcon name="camera" size="xs" color={colors.textSecondary} />
                    <Text style={styles.actionBtnText}>{t('documents.retake', { defaultValue: 'Retake' })}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtn, styles.removeBtn]}
                    onPress={handleRemove}
                  >
                    <AppIcon name="close" size="xs" color={colors.danger} />
                    <Text style={[styles.actionBtnText, styles.removeBtnText]}>{t('common.remove', { defaultValue: 'Remove' })}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        </View>
      )}

      {/* Fullscreen Document Viewer */}
      {attachedDocument && (
        <ClinicalDocumentViewerModal
          visible={isViewerVisible}
          document={{
            id: 'temp_doc',
            patientId: patient?.id || 'pat_current',
            encounterId: 'enc_current',
            documentType: 'PRESCRIPTION',
            localPath: attachedDocument.localPath,
            mimeType: attachedDocument.mimeType,
            fileSize: attachedDocument.fileSize,
            checksum: attachedDocument.checksum,
            capturedBy: 'doctor',
            version: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }}
          patient={patient}
          facilityName={facilityName}
          onClose={() => setIsViewerVisible(false)}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  headerRow: {
    marginBottom: spacing.sm,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  optionalBadge: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    backgroundColor: colors.background,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  emptyCaptureCard: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
  },
  emptyIconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTextGroup: {
    alignItems: 'center',
  },
  emptyTitle: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  emptyDesc: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 280,
    marginTop: 2,
  },
  attachedCard: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  thumbnailBox: {
    width: 68,
    height: 84,
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
    borderRadius: layout.borderRadiusSm,
  },
  zoomBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: colors.primaryDark,
    borderRadius: 8,
    padding: 3,
  },
  docDetails: {
    flex: 1,
    justifyContent: 'center',
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  verifiedText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  docMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  reassuranceText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.successText,
    fontWeight: '600',
    marginTop: 2,
  },
  actionBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  removeBtn: {
    borderColor: colors.dangerBg,
  },
  removeBtnText: {
    color: colors.danger,
  },
});
