/**
 * Diagnostic Order Detail, Lab Results & Clinician Review Screen — Version 5.0.
 *
 * Implements the full closed-loop diagnostic lifecycle:
 * Status progression, sample collection, structured laboratory results table,
 * abnormal flag alerts, and doctor review sign-off.
 *
 * Aligned with Design.md §14, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Modal,
} from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { diagnosticService } from '../services/diagnosticService';
import { diagnosticRepository } from '../../../storage/repositories/diagnosticRepository';
import { clinicalDocumentRepository } from '../../../storage/repositories/clinicalDocumentRepository';
import { DiagnosticOrder, DiagnosticResultItem, Patient, ClinicalDocument } from '../../../types/domain';
import { DiagnosticReportAttachmentModal } from '../components/DiagnosticReportAttachmentModal';
import { DiagnosticReportViewerModal } from '../components/DiagnosticReportViewerModal';
import { DoctorResultVerificationModal } from '../components/DoctorResultVerificationModal';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface DiagnosticOrderDetailScreenProps {
  order: DiagnosticOrder;
  patient?: Patient;
  onBack: () => void;
  onOrderUpdated?: () => void;
}

const ORDER_STEPS = [
  { key: 'ORDERED', label: 'Ordered' },
  { key: 'SAMPLE_COLLECTED', label: 'Sample' },
  { key: 'RESULT_AVAILABLE', label: 'Result' },
  { key: 'REVIEWED', label: 'Reviewed' },
];

export const DiagnosticOrderDetailScreen: React.FC<DiagnosticOrderDetailScreenProps> = ({
  order: initialOrder,
  patient,
  onBack,
  onOrderUpdated,
}) => {
  const currentUserId = useSessionStore((state) => state.userId) || 'clinician_local';
  const currentRole = useSessionStore((state) => state.currentRole) || 'doctor';

  const [currentOrder, setCurrentOrder] = useState<DiagnosticOrder>(initialOrder);
  const [isResultModalVisible, setIsResultModalVisible] = useState(false);
  const [isReviewModalVisible, setIsReviewModalVisible] = useState(false);

  // Supporting Report Attachments & Modals State
  const [attachments, setAttachments] = useState<ClinicalDocument[]>([]);
  const [isAttachModalVisible, setIsAttachModalVisible] = useState(false);
  const [selectedDocForView, setSelectedDocForView] = useState<ClinicalDocument | null>(null);
  const [isViewerModalVisible, setIsViewerModalVisible] = useState(false);
  const [isVerifyModalVisible, setIsVerifyModalVisible] = useState(false);

  const loadAttachments = async () => {
    try {
      const docs = await clinicalDocumentRepository.getDocumentsByDiagnosticOrder(currentOrder.id);
      setAttachments(docs);
    } catch (err) {
      logger.error('DiagnosticOrderDetailScreen', 'Failed to load attachments', { error: String(err) });
    }
  };

  useEffect(() => {
    loadAttachments();
  }, [currentOrder.id]);

  const reloadOrderData = async () => {
    try {
      const enriched = await diagnosticRepository.getOrderWithAttachments(currentOrder.id);
      if (enriched) {
        setCurrentOrder(enriched);
        setAttachments(enriched.attachments || []);
        if (enriched.results) {
          setResultsList(enriched.results);
        }
      }
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      logger.error('DiagnosticOrderDetailScreen', 'Failed to reload order data', { error: String(err) });
    }
  };

  // Results Input Form State
  const [paramName, setParamName] = useState('');
  const [paramValue, setParamValue] = useState('');
  const [paramUnit, setParamUnit] = useState('');
  const [paramRefRange, setParamRefRange] = useState('');
  const [paramFlag, setParamFlag] = useState<'NORMAL' | 'HIGH' | 'LOW' | 'CRITICAL'>('NORMAL');
  const [resultsList, setResultsList] = useState<DiagnosticResultItem[]>([]);
  const [resultSummary, setResultSummary] = useState('');

  // Doctor Review Form State
  const [doctorNotes, setDoctorNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialOrder.results) {
      setResultsList(initialOrder.results);
    }
  }, [initialOrder]);

  const handleCollectSample = async () => {
    setIsSubmitting(true);
    try {
      await diagnosticService.recordSampleCollection(currentOrder.id, currentUserId);
      setCurrentOrder((prev) => ({
        ...prev,
        status: 'SAMPLE_COLLECTED',
        sampleCollectedAt: new Date().toISOString(),
      }));
      Alert.alert('Sample Collected', 'Specimen collection timestamp recorded and queued for laboratory analysis.');
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      logger.error('DiagnosticOrderDetailScreen', 'Failed to collect sample', { error: String(err) });
      Alert.alert('Error', 'Could not record sample collection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddResultItem = () => {
    if (!paramName.trim() || !paramValue.trim()) {
      Alert.alert('Incomplete Parameter', 'Please enter both parameter name and value.');
      return;
    }

    const newItem: DiagnosticResultItem = {
      parameterName: paramName.trim(),
      value: paramValue.trim(),
      unit: paramUnit.trim() || undefined,
      referenceRange: paramRefRange.trim() || undefined,
      isAbnormal: paramFlag !== 'NORMAL',
      flag: paramFlag,
    };

    setResultsList((prev) => [...prev, newItem]);
    setParamName('');
    setParamValue('');
    setParamUnit('');
    setParamRefRange('');
    setParamFlag('NORMAL');
  };

  const handleSaveResults = async () => {
    if (resultsList.length === 0 && !resultSummary.trim()) {
      Alert.alert('No Results', 'Please add at least one test parameter or diagnostic summary.');
      return;
    }

    setIsSubmitting(true);
    try {
      await diagnosticService.attachResults({
        orderId: currentOrder.id,
        results: resultsList,
        resultSummary: resultSummary.trim() || 'Laboratory examination completed.',
        reportedBy: currentUserId,
      });

      setCurrentOrder((prev) => ({
        ...prev,
        status: 'RESULT_AVAILABLE',
        results: resultsList,
        resultSummary: resultSummary.trim() || 'Laboratory examination completed.',
        reportedAt: new Date().toISOString(),
      }));

      setIsResultModalVisible(false);
      Alert.alert('Results Attached', 'Diagnostic results successfully saved to patient longitudinal record.');
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      logger.error('DiagnosticOrderDetailScreen', 'Failed to save results', { error: String(err) });
      Alert.alert('Error', 'Could not save laboratory results.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveReview = async () => {
    if (!doctorNotes.trim()) {
      Alert.alert('Review Notes Required', 'Please enter clinician evaluation or follow-up instructions.');
      return;
    }

    setIsSubmitting(true);
    try {
      await diagnosticService.reviewResults({
        orderId: currentOrder.id,
        doctorId: currentUserId,
        doctorNotes: doctorNotes.trim(),
      });

      setCurrentOrder((prev) => ({
        ...prev,
        status: 'REVIEWED',
        reviewedBy: currentUserId,
        reviewedAt: new Date().toISOString(),
        doctorNotes: doctorNotes.trim(),
      }));

      setIsReviewModalVisible(false);
      Alert.alert('Review Recorded', 'Diagnostic investigation closed and signed off by clinician.');
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      logger.error('DiagnosticOrderDetailScreen', 'Failed to save review', { error: String(err) });
      Alert.alert('Error', 'Could not save doctor review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStepIndex = (status: string) => {
    switch (status) {
      case 'ORDERED':
      case 'SCHEDULED':
      case 'SAMPLE_PENDING':
        return 0;
      case 'SAMPLE_COLLECTED':
      case 'PROCESSING':
        return 1;
      case 'RESULT_AVAILABLE':
        return 2;
      case 'REVIEWED':
        return 3;
      default:
        return 0;
    }
  };

  const currentStep = getStepIndex(currentOrder.status);

  return (
    <AppShell>
      <AppHeader
        title={currentOrder.testName}
        subtitle={
          currentRole === 'patient'
            ? `Ordered by your doctor · ${currentOrder.urgency.toUpperCase()}`
            : `Order #${currentOrder.id.substring(0, 12)} · ${currentOrder.urgency.toUpperCase()}`
        }
        onBack={onBack}
      />

      <ScreenContainer scrollable={false} hasStickyBottom style={{ flex: 1 }}>
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
          {/* 1. Status Stepper Pipeline */}
          <View style={styles.stepperCard}>
            <Text style={styles.cardTitle}>Diagnostic Investigation Pipeline</Text>
            <View style={styles.stepperRow}>
              {ORDER_STEPS.map((step, idx) => {
                const isPassed = currentStep >= idx;
                const isCurrent = currentStep === idx;
                return (
                  <React.Fragment key={step.key}>
                    <View style={styles.stepItem}>
                      <View
                        style={[
                          styles.stepDot,
                          isPassed && styles.stepDotPassed,
                          isCurrent && styles.stepDotCurrent,
                        ]}
                      >
                        {isPassed ? (
                          <AppIcon name="check" size="xs" color={colors.surface} />
                        ) : (
                          <Text style={styles.stepNum}>{idx + 1}</Text>
                        )}
                      </View>
                      <Text style={[styles.stepLabel, isPassed && styles.stepLabelPassed]}>
                        {step.label}
                      </Text>
                    </View>
                    {idx < ORDER_STEPS.length - 1 ? (
                      <View style={[styles.stepLine, isPassed && styles.stepLinePassed]} />
                    ) : null}
                  </React.Fragment>
                );
              })}
            </View>
          </View>

          {/* 2. Order Metadata Card */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Investigation Details</Text>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Clinical Indication:</Text>
              <Text style={styles.metaVal}>{currentOrder.clinicalIndication}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Ordered On:</Text>
              <Text style={styles.metaVal}>
                {new Date(currentOrder.createdAt).toLocaleDateString()} at{' '}
                {new Date(currentOrder.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>Destination Facility:</Text>
              <Text style={styles.metaVal}>{currentOrder.destinationFacilityId}</Text>
            </View>
            {currentOrder.sampleCollectedAt ? (
              <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>Sample Collected:</Text>
                <Text style={styles.metaVal}>
                  {new Date(currentOrder.sampleCollectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
            ) : null}
          </View>

          {/* 2.5 Supporting External Medical Reports Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                <AppIcon name="document" size="xs" color={colors.primaryDark} />
                <Text style={styles.cardTitle}>Supporting Medical Reports ({attachments.length})</Text>
              </View>
              {currentOrder.status !== 'CANCELLED' && (
                <TouchableOpacity
                  style={styles.actionBtnSmall}
                  onPress={() => setIsAttachModalVisible(true)}
                >
                  <AppIcon name="add" size="xs" color={colors.primaryDark} />
                  <Text style={styles.actionBtnSmallText}>+ Attach Report</Text>
                </TouchableOpacity>
              )}
            </View>

            {attachments.length > 0 ? (
              <View style={styles.attachmentsList}>
                {attachments.map((doc) => {
                  const isDocVerified = doc.verificationStatus === 'VERIFIED';
                  const provenanceLabel = isDocVerified
                    ? 'Doctor verified'
                    : doc.uploadedRole === 'PATIENT'
                    ? 'Patient-provided · Not verified'
                    : doc.uploadedRole === 'ASHA'
                    ? 'ASHA-uploaded · Not verified'
                    : 'Doctor-attached · Not verified';

                  const isTextReport = doc.mimeType === 'text/plain';

                  return (
                    <View key={doc.id} style={styles.attachmentItemRow}>
                      <View style={styles.attachmentIconBox}>
                        <AppIcon
                          name={isTextReport ? 'document' : 'camera'}
                          size="xs"
                          color={colors.primaryDark}
                        />
                      </View>
                      <View style={styles.attachmentInfoCol}>
                        <View style={styles.attachmentTitleRow}>
                          <Text style={styles.attachmentTitleText} numberOfLines={1}>
                            {isTextReport
                              ? 'Patient Manual Entry'
                              : doc.localPath.split('/').pop() || 'Medical Report'}
                          </Text>
                          <View
                            style={[
                              styles.provenanceBadge,
                              isDocVerified ? styles.provenanceBadgeVerified : styles.provenanceBadgeNotVerified,
                            ]}
                          >
                            <Text
                              style={[
                                styles.provenanceBadgeText,
                                isDocVerified ? styles.provenanceBadgeTextVerified : styles.provenanceBadgeTextNotVerified,
                              ]}
                            >
                              {provenanceLabel}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.attachmentMetaText}>
                          {doc.reportDate ? `Date: ${doc.reportDate} · ` : ''}
                          {doc.sourceFacilityName ? `${doc.sourceFacilityName} · ` : ''}
                          Uploaded on {new Date(doc.createdAt).toLocaleDateString()}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.viewDocBtn}
                        onPress={() => {
                          setSelectedDocForView(doc);
                          setIsViewerModalVisible(true);
                        }}
                      >
                        <Text style={styles.viewDocBtnText}>
                          {currentOrder.status === 'VERIFIED' ? 'View Original' : 'View'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.noResultsBox}>
                <AppIcon name="info" size="sm" color={colors.textSecondary} />
                <Text style={styles.noResultsText}>
                  No external test reports attached yet. Tap "+ Attach Report" to attach photos, PDFs, or patient-provided text.
                </Text>
              </View>
            )}

            {currentRole === 'doctor' &&
              currentOrder.status !== 'VERIFIED' && (
                <View style={styles.doctorVerifyRow}>
                  <TouchableOpacity
                    style={styles.doctorVerifyBtn}
                    onPress={() => setIsVerifyModalVisible(true)}
                  >
                    <AppIcon name="check" size="xs" color={colors.surface} />
                    <Text style={styles.doctorVerifyBtnText}>Confirm & Verify Result as Doctor</Text>
                  </TouchableOpacity>
                </View>
              )}
          </View>

          {/* 3. Structured Laboratory Results Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Structured Laboratory Findings</Text>
              {currentOrder.status === 'SAMPLE_COLLECTED' || currentOrder.status === 'PROCESSING' ? (
                <TouchableOpacity
                  style={styles.actionBtnSmall}
                  onPress={() => setIsResultModalVisible(true)}
                >
                  <AppIcon name="prescription" size="xs" color={colors.primaryDark} />
                  <Text style={styles.actionBtnSmallText}>Enter Results</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {currentOrder.results && currentOrder.results.length > 0 ? (
              <View style={styles.resultsTable}>
                <View style={styles.tableHeader}>
                  <Text style={[styles.th, { flex: 2 }]}>Parameter</Text>
                  <Text style={[styles.th, { flex: 1.2 }]}>Value</Text>
                  <Text style={[styles.th, { flex: 1.5 }]}>Ref Range</Text>
                  <Text style={[styles.th, { flex: 1, textAlign: 'right' }]}>Flag</Text>
                </View>

                {currentOrder.results.map((item, idx) => (
                  <View key={idx} style={[styles.tableRow, idx % 2 === 1 && { backgroundColor: colors.surfaceSubtle }]}>
                    <Text style={[styles.td, { flex: 2, fontWeight: '600' }]}>{item.parameterName}</Text>
                    <Text style={[styles.td, { flex: 1.2 }]}>
                      {item.value} {item.unit || ''}
                    </Text>
                    <Text style={[styles.td, { flex: 1.5, color: colors.textSecondary, fontSize: 11 }]}>
                      {item.referenceRange || 'N/A'}
                    </Text>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                      <View
                        style={[
                          styles.flagBadge,
                          item.flag === 'CRITICAL' && { backgroundColor: colors.dangerBg },
                          item.flag === 'HIGH' && { backgroundColor: colors.warningBg },
                          item.flag === 'LOW' && { backgroundColor: colors.warningBg },
                          item.flag === 'NORMAL' && { backgroundColor: colors.successBg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.flagText,
                            item.flag === 'CRITICAL' && { color: colors.dangerText },
                            item.flag === 'HIGH' && { color: colors.warningText },
                            item.flag === 'LOW' && { color: colors.warningText },
                            item.flag === 'NORMAL' && { color: colors.successText },
                          ]}
                        >
                          {item.flag}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}

                {currentOrder.resultSummary ? (
                  <View style={styles.summaryBox}>
                    <Text style={styles.summaryLabel}>Summary / Diagnostic Impression:</Text>
                    <Text style={styles.summaryText}>{currentOrder.resultSummary}</Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.noResultsBox}>
                <AppIcon name="info" size="sm" color={colors.textSecondary} />
                <Text style={styles.noResultsText}>
                  {currentOrder.status === 'ORDERED'
                    ? 'Specimen collection pending at destination facility.'
                    : 'Sample collected · Awaiting laboratory processing.'}
                </Text>
              </View>
            )}
          </View>

          {/* 4. Doctor Review & Sign-Off Section */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Clinician Review & Sign-Off</Text>
              {currentOrder.status === 'RESULT_AVAILABLE' ? (
                <TouchableOpacity
                  style={styles.actionBtnSmall}
                  onPress={() => setIsReviewModalVisible(true)}
                >
                  <AppIcon name="check" size="xs" color={colors.primaryDark} />
                  <Text style={styles.actionBtnSmallText}>Review & Sign-Off</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {currentOrder.doctorNotes ? (
              <View style={styles.reviewBox}>
                <Text style={styles.reviewNotes}>
                  {currentRole === 'patient'
                    ? 'Your doctor has reviewed and confirmed this result.'
                    : currentOrder.doctorNotes}
                </Text>
                <Text style={styles.reviewMeta}>
                  Reviewed by {currentOrder.reviewedBy} on{' '}
                  {currentOrder.reviewedAt ? new Date(currentOrder.reviewedAt).toLocaleDateString() : ''}
                </Text>
              </View>
            ) : (
              <Text style={styles.pendingReviewText}>
                {currentOrder.status === 'RESULT_AVAILABLE'
                  ? 'Results ready for clinical evaluation and diagnosis integration.'
                  : 'Pending laboratory results before physician review.'}
              </Text>
            )}
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>

        {/* Sticky Action Footer */}
        {currentOrder.status === 'ORDERED' ? (
          <View style={styles.footer}>
            <AppButton
              title="Record Sample Collected"
              size="lg"
              isLoading={isSubmitting}
              onPress={handleCollectSample}
            />
          </View>
        ) : null}
      </ScreenContainer>

      {/* Enter Lab Results Modal */}
      <Modal
        visible={isResultModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsResultModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Enter Laboratory Results</Text>

            <ScrollView style={{ maxHeight: 360 }}>
              <Text style={styles.inputLabel}>Parameter Name *</Text>
              <AppTextInput value={paramName} onChangeText={setParamName} placeholder="e.g. Hemoglobin, Platelets" />

              <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Value *</Text>
                  <AppTextInput value={paramValue} onChangeText={setParamValue} placeholder="e.g. 13.5" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Unit</Text>
                  <AppTextInput value={paramUnit} onChangeText={setParamUnit} placeholder="e.g. g/dL" />
                </View>
              </View>

              <Text style={styles.inputLabel}>Reference Range</Text>
              <AppTextInput value={paramRefRange} onChangeText={setParamRefRange} placeholder="e.g. 12.0 - 15.5 g/dL" />

              <Text style={styles.inputLabel}>Clinical Flag</Text>
              <View style={styles.flagSelectorRow}>
                {(['NORMAL', 'HIGH', 'LOW', 'CRITICAL'] as const).map((f) => (
                  <TouchableOpacity
                    key={f}
                    style={[styles.flagBtn, paramFlag === f && styles.flagBtnActive]}
                    onPress={() => setParamFlag(f)}
                  >
                    <Text style={[styles.flagBtnText, paramFlag === f && styles.flagBtnTextActive]}>{f}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <AppButton
                title="+ Add Parameter to Report"
                variant="outline"
                size="sm"
                onPress={handleAddResultItem}
                style={{ marginTop: spacing.sm }}
              />

              {resultsList.length > 0 ? (
                <View style={{ marginTop: spacing.md, gap: 4 }}>
                  <Text style={styles.inputLabel}>Parameters Added ({resultsList.length}):</Text>
                  {resultsList.map((r, i) => (
                    <Text key={i} style={styles.paramListItem}>
                      • {r.parameterName}: {r.value} {r.unit || ''} ({r.flag})
                    </Text>
                  ))}
                </View>
              ) : null}

              <Text style={[styles.inputLabel, { marginTop: spacing.md }]}>Diagnostic Summary</Text>
              <AppTextInput
                value={resultSummary}
                onChangeText={setResultSummary}
                placeholder="e.g. Microcytic hypochromic anemia with moderate iron deficiency..."
                multiline
                numberOfLines={2}
              />
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md }}>
              <AppButton title="Cancel" variant="outline" size="md" onPress={() => setIsResultModalVisible(false)} style={{ flex: 1 }} />
              <AppButton title="Save Results" size="md" isLoading={isSubmitting} onPress={handleSaveResults} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Doctor Review Modal */}
      <Modal
        visible={isReviewModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsReviewModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Physician Review & Clinical Sign-Off</Text>
            <Text style={styles.inputLabel}>Clinical Review & Action Plan *</Text>
            <AppTextInput
              value={doctorNotes}
              onChangeText={setDoctorNotes}
              placeholder="e.g. Confirms mild anemia. Prescribe Oral Iron & Folic Acid tabs for 30 days. Repeat CBC in 4 weeks."
              multiline
              numberOfLines={4}
              style={{ height: 100, textAlignVertical: 'top' }}
            />
            <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md }}>
              <AppButton title="Cancel" variant="outline" size="md" onPress={() => setIsReviewModalVisible(false)} style={{ flex: 1 }} />
              <AppButton title="Sign-Off Review" size="md" isLoading={isSubmitting} onPress={handleSaveReview} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Supporting Report Modals */}
      <DiagnosticReportAttachmentModal
        visible={isAttachModalVisible}
        diagnosticOrder={currentOrder}
        patient={
          patient ||
          (({
            id: currentOrder.patientId,
            fullName: 'Patient',
            age: 0,
            gender: 'other',
            phone: '',
          } as unknown) as Patient)
        }
        careEpisodeId={currentOrder.careEpisodeId}
        encounterId={currentOrder.encounterId}
        actorId={currentUserId}
        actorRole={currentRole === 'patient' ? 'patient' : currentRole === 'asha' ? 'asha' : 'doctor'}
        onClose={() => setIsAttachModalVisible(false)}
        onReportAttached={async () => {
          setIsAttachModalVisible(false);
          await reloadOrderData();
        }}
      />

      {selectedDocForView && (
        <DiagnosticReportViewerModal
          visible={isViewerModalVisible}
          document={selectedDocForView}
          diagnosticOrder={currentOrder}
          patient={patient}
          userRole={currentRole === 'patient' ? 'patient' : currentRole === 'asha' ? 'asha' : 'doctor'}
          doctorId={currentUserId}
          onClose={() => {
            setIsViewerModalVisible(false);
            setSelectedDocForView(null);
          }}
          onDocumentVerified={async () => {
            await reloadOrderData();
          }}
          onOpenVerification={() => {
            setIsViewerModalVisible(false);
            setIsVerifyModalVisible(true);
          }}
        />
      )}

      <DoctorResultVerificationModal
        visible={isVerifyModalVisible}
        diagnosticOrder={currentOrder}
        patient={
          patient ||
          (({
            id: currentOrder.patientId,
            fullName: 'Patient',
            age: 0,
            gender: 'other',
            phone: '',
          } as unknown) as Patient)
        }
        supportingDoc={selectedDocForView || (attachments.length > 0 ? attachments[0] : null)}
        doctorId={currentUserId}
        doctorRole={currentRole}
        onClose={() => setIsVerifyModalVisible(false)}
        onVerified={async () => {
          setIsVerifyModalVisible(false);
          await reloadOrderData();
        }}
      />
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  stepperCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    marginBottom: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepDotPassed: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  stepDotCurrent: {
    borderColor: colors.primaryDark,
    borderWidth: 2,
  },
  stepNum: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  stepLabel: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  stepLabelPassed: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: colors.borderSubtle,
    marginHorizontal: 4,
    marginBottom: 14,
  },
  stepLinePassed: {
    backgroundColor: colors.primaryDark,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  metaLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  metaVal: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    flex: 2,
    textAlign: 'right',
  },
  actionBtnSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  actionBtnSmallText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  resultsTable: {
    marginTop: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  th: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  td: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
  },
  flagBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
  },
  flagText: {
    ...typography.captionBold,
    fontSize: 9,
  },
  summaryBox: {
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  summaryLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  summaryText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    marginTop: 2,
  },
  noResultsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
  },
  noResultsText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  reviewBox: {
    padding: spacing.sm,
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  reviewNotes: {
    ...typography.body,
    fontSize: 13,
    color: colors.primaryText,
  },
  reviewMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 4,
  },
  pendingReviewText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  footer: {
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 500,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.xs,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  inputLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  flagSelectorRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 4,
  },
  flagBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceSubtle,
  },
  flagBtnActive: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
  },
  flagBtnText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  flagBtnTextActive: {
    color: colors.primaryDark,
  },
  paramListItem: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
  },
  attachmentsList: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  attachmentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  attachmentIconBox: {
    width: 30,
    height: 30,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  attachmentInfoCol: {
    flex: 1,
  },
  attachmentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  attachmentTitleText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
    maxWidth: 150,
  },
  provenanceBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  provenanceBadgeVerified: {
    backgroundColor: colors.successBg,
  },
  provenanceBadgeNotVerified: {
    backgroundColor: colors.borderSubtle,
  },
  provenanceBadgeText: {
    ...typography.captionBold,
    fontSize: 9,
  },
  provenanceBadgeTextVerified: {
    color: colors.successText,
  },
  provenanceBadgeTextNotVerified: {
    color: colors.textSecondary,
  },
  attachmentMetaText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  viewDocBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: colors.primarySubtle,
    borderRadius: 4,
    marginLeft: spacing.xs,
  },
  viewDocBtnText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  doctorVerifyRow: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  doctorVerifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: layout.borderRadiusSm,
  },
  doctorVerifyBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.surface,
  },
});
