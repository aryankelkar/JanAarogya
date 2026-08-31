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
import { DiagnosticOrder, DiagnosticResultItem, Patient } from '../../../types/domain';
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
  onBack,
  onOrderUpdated,
}) => {
  const currentUserId = useSessionStore((state) => state.userId) || 'clinician_local';

  const [currentOrder, setCurrentOrder] = useState<DiagnosticOrder>(initialOrder);
  const [isResultModalVisible, setIsResultModalVisible] = useState(false);
  const [isReviewModalVisible, setIsReviewModalVisible] = useState(false);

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
        subtitle={`Order #${currentOrder.id.substring(0, 12)} · ${currentOrder.urgency.toUpperCase()}`}
        onBack={onBack}
      />

      <ScreenContainer hasStickyBottom>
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
                <Text style={styles.reviewNotes}>{currentOrder.doctorNotes}</Text>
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
});
