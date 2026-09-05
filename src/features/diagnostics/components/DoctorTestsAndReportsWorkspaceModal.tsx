/**
 * Doctor Tests & Reports Operational Workspace Modal — Version 6.0.
 *
 * Implements the decoupled diagnostic operational workspace:
 * - Test Consideration Workflow (Clinical Indication, Patient Preference, Doctor Ordering Decision)
 * - Patient Preference != Doctor Decision (Declined tests create ZERO orders)
 * - Canonical Lifecycle: ORDERED -> SCHEDULED -> SAMPLE_COLLECTED -> PROCESSING -> RESULT_AVAILABLE -> VERIFIED -> REVIEWED -> ACTIONED
 * - Report Attachment (decoupled: Report Attached != Result Verified)
 * - Structured Result Verification (clinician authorized)
 * - Closed-loop Review & Resulting Action
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Master Remediation Specification.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Modal,
} from 'react-native';
import { AppHeader } from '../../../components/layout/AppHeader';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { diagnosticService } from '../services/diagnosticService';
import {
  DiagnosticOrder,
  DiagnosticTest,
  Patient,
  ClinicalDocument,
} from '../../../types/domain';
import { DiagnosticReportAttachmentModal } from './DiagnosticReportAttachmentModal';
import { DiagnosticReportViewerModal } from './DiagnosticReportViewerModal';
import { DoctorResultVerificationModal } from './DoctorResultVerificationModal';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export type PatientPreferenceType =
  | 'Agrees'
  | 'Wants to discuss'
  | 'Declines for now'
  | 'Unable to complete now';

export type DoctorOrderDecisionType = 'Order' | 'Do not order';

interface DoctorTestsAndReportsWorkspaceModalProps {
  visible: boolean;
  patient: Patient;
  careEpisodeId?: string;
  encounterId?: string;
  doctorId: string;
  facilityId: string;
  onClose: () => void;
  onOrdersUpdated: () => void;
}

export const DoctorTestsAndReportsWorkspaceModal: React.FC<DoctorTestsAndReportsWorkspaceModalProps> = ({
  visible,
  patient,
  careEpisodeId,
  encounterId,
  doctorId,
  facilityId,
  onClose,
  onOrdersUpdated,
}) => {
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'NEEDS_ACTION' | 'PENDING' | 'COMPLETED'>('ALL');
  const [orders, setOrders] = useState<DiagnosticOrder[]>([]);
  const [availableTests, setAvailableTests] = useState<DiagnosticTest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Consider / Order Test Modal State
  const [isConsiderModalVisible, setIsConsiderModalVisible] = useState(false);
  const [selectedTestId, setSelectedTestId] = useState('');
  const [clinicalIndication, setClinicalIndication] = useState('');
  const [patientPreference, setPatientPreference] = useState<PatientPreferenceType>('Agrees');
  const [doctorDecision, setDoctorDecision] = useState<DoctorOrderDecisionType>('Order');
  const [urgency, setUrgency] = useState<'routine' | 'urgent' | 'emergency'>('routine');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // Attachment & Verification Sub-modals State
  const [selectedOrderForAttach, setSelectedOrderForAttach] = useState<DiagnosticOrder | null>(null);
  const [isAttachModalVisible, setIsAttachModalVisible] = useState(false);

  const [selectedDocForView, setSelectedDocForView] = useState<ClinicalDocument | null>(null);
  const [selectedOrderForView, setSelectedOrderForView] = useState<DiagnosticOrder | null>(null);
  const [isViewerModalVisible, setIsViewerModalVisible] = useState(false);

  const [selectedOrderForVerify, setSelectedOrderForVerify] = useState<DiagnosticOrder | null>(null);
  const [selectedDocForVerify, setSelectedDocForVerify] = useState<ClinicalDocument | null>(null);
  const [isVerifyModalVisible, setIsVerifyModalVisible] = useState(false);

  // Review / Action Modal State
  const [selectedOrderForReview, setSelectedOrderForReview] = useState<DiagnosticOrder | null>(null);
  const [isReviewModalVisible, setIsReviewModalVisible] = useState(false);
  const [doctorReviewNotes, setDoctorReviewNotes] = useState('');

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [allTests, patientOrders] = await Promise.all([
        diagnosticService.getCatalog(),
        diagnosticService.getPatientOrders(patient.id),
      ]);
      setAvailableTests(allTests);
      setOrders(patientOrders);
    } catch (err) {
      logger.error('DoctorTestsAndReportsWorkspaceModal', 'Failed to load diagnostic orders', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [patient.id]);

  useEffect(() => {
    if (visible) {
      loadData();
    }
  }, [visible, loadData]);

  // Filter orders according to canonical clinical operational groups (Section 33-36)
  const filteredOrders = orders.filter((ord) => {
    if (activeFilter === 'ALL') return true;
    if (activeFilter === 'NEEDS_ACTION') {
      const hasUnverifiedDocs = ord.attachments?.some((d) => d.verificationStatus !== 'VERIFIED');
      return ord.status === 'RESULT_AVAILABLE' || (ord.status === 'VERIFIED' && !ord.reviewedBy) || Boolean(hasUnverifiedDocs);
    }
    if (activeFilter === 'PENDING') {
      const isProgressing =
        ord.status === 'ORDERED' ||
        ord.status === 'SCHEDULED' ||
        ord.status === 'SAMPLE_PENDING' ||
        ord.status === 'SAMPLE_COLLECTED' ||
        ord.status === 'PROCESSING';
      const hasUnverifiedDocs = ord.attachments?.some((d) => d.verificationStatus !== 'VERIFIED');
      return isProgressing && !hasUnverifiedDocs && ord.status !== 'RESULT_AVAILABLE';
    }
    if (activeFilter === 'COMPLETED') {
      return (
        ord.status === 'REVIEWED' ||
        ord.status === 'ACTIONED' ||
        ord.status === 'CANCELLED' ||
        ord.status === 'UNABLE_TO_COMPLETE'
      );
    }
    return true;
  });

  // Handle Test Consideration & Ordering Decision
  const handleConfirmConsideration = async () => {
    if (!selectedTestId) {
      Alert.alert('Validation', 'Please select a diagnostic test.');
      return;
    }

    const test = availableTests.find((t) => t.id === selectedTestId);
    if (!test) return;

    // Rule 12 & 16: Patient Preference is distinct from Doctor Decision.
    // If patient declines OR doctor decides "Do not order", test is NOT ordered.
    if (patientPreference === 'Declines for now' || doctorDecision === 'Do not order') {
      Alert.alert(
        'Test Not Dispatched',
        patientPreference === 'Declines for now'
          ? `Patient preference recorded: Declines for now. No laboratory order dispatched for ${test.name}.`
          : `Doctor decision recorded: Do not order. ${test.name} will not be dispatched to the lab queue.`
      );
      setIsConsiderModalVisible(false);
      setSelectedTestId('');
      setClinicalIndication('');
      setPatientPreference('Agrees');
      setDoctorDecision('Order');
      return;
    }

    // Doctor decided to order and patient agreed / wants to discuss
    setIsSubmittingOrder(true);
    try {
      const order = await diagnosticService.orderTest({
        patientId: patient.id,
        careEpisodeId,
        encounterId,
        testId: test.id,
        testName: test.name,
        orderedBy: doctorId,
        orderingFacilityId: facilityId,
        destinationFacilityId: facilityId,
        clinicalIndication: clinicalIndication.trim() || 'Clinical investigation',
        urgency,
      });

      setOrders((prev) => [order, ...prev]);
      setIsConsiderModalVisible(false);
      setSelectedTestId('');
      setClinicalIndication('');
      setPatientPreference('Agrees');
      setDoctorDecision('Order');
      onOrdersUpdated();
      Alert.alert('Test ordered', `${test.name} dispatched to lab queue. Note: Pending lab orders do not block consultation sign-off.`);
    } catch (err) {
      logger.error('DoctorTestsAndReportsWorkspaceModal', 'Order creation failed', { error: String(err) });
      Alert.alert('Order Failed', 'Could not create diagnostic order. Please try again.');
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // Handle Review & Resulting Clinical Action
  const handleConfirmReview = async () => {
    if (!selectedOrderForReview) return;
    try {
      await diagnosticService.reviewResults({
        orderId: selectedOrderForReview.id,
        doctorId,
        doctorNotes: doctorReviewNotes.trim() || 'Clinical review completed by physician',
      });
      setIsReviewModalVisible(false);
      setSelectedOrderForReview(null);
      setDoctorReviewNotes('');
      await loadData();
      onOrdersUpdated();
      Alert.alert('Investigation Reviewed', 'Result has been signed off and recorded in the clinical record.');
    } catch (err) {
      logger.error('DoctorTestsAndReportsWorkspaceModal', 'Failed to review order', { error: String(err) });
      Alert.alert('Error', 'Failed to complete review sign-off.');
    }
  };

  const getStatusBadgeVariant = (status: string): 'neutral' | 'info' | 'warning' | 'success' | 'error' => {
    switch (status) {
      case 'VERIFIED':
      case 'REVIEWED':
      case 'ACTIONED':
        return 'success';
      case 'RESULT_AVAILABLE':
        return 'info';
      case 'SAMPLE_COLLECTED':
      case 'PROCESSING':
      case 'SCHEDULED':
        return 'warning';
      case 'CANCELLED':
      case 'DECLINED':
      case 'UNABLE_TO_COMPLETE':
        return 'error';
      default:
        return 'neutral';
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <AppHeader
          title="Tests & Reports Workspace"
          subtitle={`${fullName} · Operational Diagnostic Subsystem`}
          onBack={onClose}
          variant="page"
        />

        <View style={styles.body}>
          {/* Top Controls & Filters */}
          <View style={styles.topRibbon}>
            <View style={styles.filterTabsRow}>
              {(['ALL', 'NEEDS_ACTION', 'PENDING', 'COMPLETED'] as const).map((filterKey) => {
                const isActive = activeFilter === filterKey;
                const label =
                  filterKey === 'ALL'
                    ? 'All'
                    : filterKey === 'NEEDS_ACTION'
                    ? 'Needs Action'
                    : filterKey === 'PENDING'
                    ? 'Pending'
                    : 'Completed';
                return (
                  <TouchableOpacity
                    key={filterKey}
                    style={[styles.filterTab, isActive && styles.filterTabActive]}
                    onPress={() => setActiveFilter(filterKey)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <AppButton
              title="+ Consider / Order Test"
              size="sm"
              variant="primary"
              onPress={() => setIsConsiderModalVisible(true)}
              style={styles.addTestBtn}
            />
          </View>

          {/* Orders List */}
          {isLoading ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptySub}>Loading investigations...</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {filteredOrders.length > 0 ? (
              filteredOrders.map((ord) => {
                const attachments = ord.attachments || [];
                const isVerified = ord.status === 'VERIFIED' || ord.status === 'REVIEWED' || ord.status === 'ACTIONED';
                const hasResults = Boolean(ord.resultSummary || (ord.results && ord.results.length > 0));
                const isPending =
                  ord.status === 'ORDERED' ||
                  ord.status === 'SCHEDULED' ||
                  ord.status === 'SAMPLE_COLLECTED' ||
                  ord.status === 'PROCESSING';

                return (
                  <View key={ord.id} style={styles.orderCard}>
                    {/* Order Header */}
                    <View style={styles.orderHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.testTitle}>{ord.testName}</Text>
                        <Text style={styles.testMeta}>
                          {ord.clinicalIndication} · Ordered on {new Date(ord.createdAt).toLocaleDateString()}
                        </Text>
                      </View>
                      <View style={styles.statusCol}>
                        {isPending && (
                          <View style={styles.nonBlockingPill}>
                            <Text style={styles.nonBlockingPillText}>Non-blocking</Text>
                          </View>
                        )}
                        <StatusBadge
                          label={ord.status.replace(/_/g, ' ')}
                          variant={getStatusBadgeVariant(ord.status)}
                          size="sm"
                        />
                      </View>
                    </View>

                    {/* Structured Result Section if available */}
                    {hasResults && (
                      <View style={styles.resultBox}>
                        <View style={styles.resultHeader}>
                          <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                          <Text style={styles.resultHeaderTitle}>STRUCTURED RESULT</Text>
                        </View>
                        {ord.resultSummary ? (
                          <Text style={styles.resultSummaryText}>{ord.resultSummary}</Text>
                        ) : null}
                        {ord.results && ord.results.length > 0 && (
                          <View style={styles.resultValuesList}>
                            {ord.results.map((r, idx) => (
                              <View key={idx} style={styles.resultValueRow}>
                                <Text style={styles.resultParamName}>{r.parameterName}:</Text>
                                <Text style={styles.resultParamVal}>
                                  {r.value} {r.unit || ''}
                                </Text>
                                {r.isAbnormal && (
                                  <Text style={styles.resultParamAbnormal}>⚠ Abnormal</Text>
                                )}
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    )}

                    {/* Attached Supporting Reports */}
                    {attachments.length > 0 && (
                      <View style={styles.attachmentsSection}>
                        <Text style={styles.attachmentsSectionTitle}>
                          Supporting Reports ({attachments.length}):
                        </Text>
                        {attachments.map((doc) => (
                          <View key={doc.id} style={styles.docRow}>
                            <AppIcon name="prescription" size="xs" color={colors.textSecondary} />
                            <Text style={styles.docName} numberOfLines={1}>
                              {doc.mimeType === 'text/plain' ? 'Clinical Document' : doc.localPath.split('/').pop() || 'Medical Report'}
                            </Text>
                            <StatusBadge
                              label={
                                doc.verificationStatus === 'VERIFIED'
                                  ? 'Doctor verified'
                                  : doc.uploadedRole === 'PATIENT'
                                  ? 'Patient-provided · Not verified'
                                  : 'ASHA-uploaded · Not verified'
                              }
                              variant={doc.verificationStatus === 'VERIFIED' ? 'success' : 'neutral'}
                              size="sm"
                            />
                            <TouchableOpacity
                              style={styles.viewDocBtn}
                              onPress={() => {
                                setSelectedDocForView(doc);
                                setSelectedOrderForView(ord);
                                setIsViewerModalVisible(true);
                              }}
                            >
                              <Text style={styles.viewDocBtnText}>View</Text>
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Operational Action Controls */}
                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={styles.actionBtnOutline}
                        onPress={() => {
                          setSelectedOrderForAttach(ord);
                          setIsAttachModalVisible(true);
                        }}
                      >
                        <AppIcon name="add" size="xs" color={colors.primaryDark} />
                        <Text style={styles.actionBtnOutlineText}>
                          {attachments.length > 0 ? '+ Add Report' : '+ Attach Report'}
                        </Text>
                      </TouchableOpacity>

                      {!isVerified && (
                        <TouchableOpacity
                          style={styles.actionBtnPrimary}
                          onPress={() => {
                            setSelectedOrderForVerify(ord);
                            setSelectedDocForVerify(attachments.length > 0 ? attachments[0] : null);
                            setIsVerifyModalVisible(true);
                          }}
                        >
                          <AppIcon name="check" size="xs" color={colors.surface} />
                          <Text style={styles.actionBtnPrimaryText}>Enter / Verify Result</Text>
                        </TouchableOpacity>
                      )}

                      {ord.status === 'VERIFIED' && (
                        <TouchableOpacity
                          style={styles.actionBtnPrimary}
                          onPress={() => {
                            setSelectedOrderForReview(ord);
                            setIsReviewModalVisible(true);
                          }}
                        >
                          <AppIcon name="check" size="xs" color={colors.surface} />
                          <Text style={styles.actionBtnPrimaryText}>Review & Action</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            ) : (
              <View style={styles.emptyContainer}>
                <AppIcon name="medical" size="lg" color={colors.textMuted} />
                <Text style={styles.emptyTitle}>
                  {activeFilter === 'ALL'
                    ? 'No investigations ordered for this patient.'
                    : activeFilter === 'NEEDS_ACTION'
                    ? 'No tests currently need action.'
                    : activeFilter === 'PENDING'
                    ? 'No pending diagnostic orders.'
                    : 'No completed investigations.'}
                </Text>
                <Text style={styles.emptySub}>
                  Tap "+ Consider / Order Test" to formulate an investigation with clinical indication and patient preference.
                </Text>
              </View>
            )}
          </ScrollView>
        )}

          {/* Bottom Return Bar */}
          <View style={styles.bottomBar}>
            <AppButton
              title="Return to Consultation Workspace"
              variant="primary"
              size="md"
              onPress={onClose}
              style={{ width: '100%' }}
            />
          </View>
        </View>

        {/* ========================================================= */}
        {/* CONSIDER / ORDER TEST MODAL                               */}
        {/* ========================================================= */}
        <Modal visible={isConsiderModalVisible} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Consider Diagnostic Investigation</Text>
                <TouchableOpacity onPress={() => setIsConsiderModalVisible(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.modalSubtitle}>
                Review why test is being considered, record patient preference, and formulate clinician order decision.
              </Text>

              <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
                {/* 1. Test Selection */}
                <Text style={styles.fieldLabel}>1. SELECT INVESTIGATION *</Text>
                <ScrollView style={styles.catalogList} nestedScrollEnabled>
                  {availableTests.map((t) => {
                    const isSelected = selectedTestId === t.id;
                    return (
                      <TouchableOpacity
                        key={t.id}
                        style={[styles.catalogItem, isSelected && styles.catalogItemActive]}
                        onPress={() => setSelectedTestId(t.id)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.catalogName, isSelected && styles.catalogNameActive]}>
                            {t.name}
                          </Text>
                          <Text style={styles.catalogDesc}>{t.category} · {t.description || ''}</Text>
                        </View>
                        {isSelected && <AppIcon name="check" size="xs" color={colors.primaryDark} />}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {/* 2. Clinical Indication */}
                <AppTextInput
                  label="2. Clinical Indication (Why considered) *"
                  placeholder="e.g. Baseline Complete Blood Count to evaluate pallor and fatigue"
                  value={clinicalIndication}
                  onChangeText={setClinicalIndication}
                  multiline
                  numberOfLines={2}
                />

                {/* 3. Patient Preference */}
                <Text style={styles.fieldLabel}>3. PATIENT PREFERENCE</Text>
                <View style={styles.preferenceGrid}>
                  {(['Agrees', 'Wants to discuss', 'Declines for now', 'Unable to complete now'] as PatientPreferenceType[]).map((pref) => {
                    const isSelected = patientPreference === pref;
                    return (
                      <TouchableOpacity
                        key={pref}
                        style={[styles.preferenceChip, isSelected && styles.preferenceChipActive]}
                        onPress={() => setPatientPreference(pref)}
                      >
                        <Text style={[styles.preferenceChipText, isSelected && styles.preferenceChipTextActive]}>
                          {pref}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* 4. Doctor Ordering Decision */}
                <Text style={styles.fieldLabel}>4. DOCTOR ORDERING DECISION</Text>
                <View style={styles.decisionRow}>
                  {(['Order', 'Do not order'] as DoctorOrderDecisionType[]).map((dec) => {
                    const isSelected = doctorDecision === dec;
                    return (
                      <TouchableOpacity
                        key={dec}
                        style={[styles.decisionChip, isSelected && styles.decisionChipActive]}
                        onPress={() => setDoctorDecision(dec)}
                      >
                        <Text style={[styles.decisionChipText, isSelected && styles.decisionChipTextActive]}>
                          {dec}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {patientPreference === 'Declines for now' && (
                  <View style={styles.declineNoticeBox}>
                    <Text style={styles.declineNoticeText}>
                      Notice: Patient has declined this test. Recording this preference will NOT create a laboratory order.
                    </Text>
                  </View>
                )}

                {/* 5. Clinical Urgency */}
                <Text style={styles.fieldLabel}>5. CLINICAL URGENCY</Text>
                <View style={styles.decisionRow}>
                  {(['routine', 'urgent', 'emergency'] as const).map((u) => {
                    const isSelected = urgency === u;
                    return (
                      <TouchableOpacity
                        key={u}
                        style={[styles.decisionChip, isSelected && styles.decisionChipActive]}
                        onPress={() => setUrgency(u)}
                      >
                        <Text style={[styles.decisionChipText, isSelected && styles.decisionChipTextActive]}>
                          {u.toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              <View style={styles.modalActionsRow}>
                <AppButton
                  title="Cancel"
                  variant="outline"
                  size="md"
                  onPress={() => setIsConsiderModalVisible(false)}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={doctorDecision === 'Order' && patientPreference !== 'Declines for now' ? 'Confirm & Order' : 'Record Preference'}
                  variant="primary"
                  size="md"
                  onPress={handleConfirmConsideration}
                  isLoading={isSubmittingOrder}
                  style={{ flex: 1.5 }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* ========================================================= */}
        {/* REVIEW & ACTION MODAL                                     */}
        {/* ========================================================= */}
        <Modal visible={isReviewModalVisible} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Review & Clinical Action</Text>
              <Text style={styles.modalSubtitle}>
                Document clinical review findings and resulting management action for {selectedOrderForReview?.testName}.
              </Text>

              <AppTextInput
                label="Doctor Review & Action Notes *"
                placeholder="e.g. Findings reviewed. No signs of infection. Continue current antihypertensive regimen."
                value={doctorReviewNotes}
                onChangeText={setDoctorReviewNotes}
                multiline
                numberOfLines={3}
                style={{ minHeight: 75 }}
              />

              <View style={styles.modalActionsRow}>
                <AppButton
                  title="Cancel"
                  variant="outline"
                  size="md"
                  onPress={() => {
                    setIsReviewModalVisible(false);
                    setSelectedOrderForReview(null);
                  }}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title="Confirm Review"
                  variant="primary"
                  size="md"
                  onPress={handleConfirmReview}
                  style={{ flex: 1.5 }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Sub-modals for Attach, View, Verify */}
        {selectedOrderForAttach && (
          <DiagnosticReportAttachmentModal
            visible={isAttachModalVisible}
            diagnosticOrder={selectedOrderForAttach}
            patient={patient}
            careEpisodeId={careEpisodeId}
            encounterId={encounterId}
            actorId={doctorId}
            actorRole="doctor"
            onClose={() => {
              setIsAttachModalVisible(false);
              setSelectedOrderForAttach(null);
            }}
            onReportAttached={async () => {
              setIsAttachModalVisible(false);
              setSelectedOrderForAttach(null);
              await loadData();
              onOrdersUpdated();
            }}
          />
        )}

        {selectedOrderForView && selectedDocForView && (
          <DiagnosticReportViewerModal
            visible={isViewerModalVisible}
            document={selectedDocForView}
            diagnosticOrder={selectedOrderForView}
            patient={patient}
            userRole="doctor"
            onClose={() => {
              setIsViewerModalVisible(false);
              setSelectedDocForView(null);
              setSelectedOrderForView(null);
            }}
            onOpenVerification={(order, doc) => {
              setIsViewerModalVisible(false);
              setSelectedDocForView(null);
              setSelectedOrderForView(null);
              setSelectedOrderForVerify(order);
              setSelectedDocForVerify(doc);
              setIsVerifyModalVisible(true);
            }}
          />
        )}

        {selectedOrderForVerify && (
          <DoctorResultVerificationModal
            visible={isVerifyModalVisible}
            diagnosticOrder={selectedOrderForVerify}
            patient={patient}
            supportingDoc={selectedDocForVerify}
            doctorId={doctorId}
            doctorRole="doctor"
            onClose={() => {
              setIsVerifyModalVisible(false);
              setSelectedOrderForVerify(null);
              setSelectedDocForVerify(null);
            }}
            onVerified={async () => {
              setIsVerifyModalVisible(false);
              setSelectedOrderForVerify(null);
              setSelectedDocForVerify(null);
              await loadData();
              onOrdersUpdated();
            }}
          />
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    flex: 1,
  },
  topRibbon: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  filterTabsRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    padding: 3,
    gap: 3,
  },
  filterTab: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
  },
  filterTabActive: {
    backgroundColor: colors.primaryDark,
  },
  filterTabText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  filterTabTextActive: {
    color: colors.textOnPrimary,
  },
  addTestBtn: {
    height: 38,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  orderCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
    ...layout.cardShadow,
  },
  orderHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  testTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  testMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  nonBlockingPill: {
    backgroundColor: colors.infoBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.info,
  },
  nonBlockingPillText: {
    ...typography.captionBold,
    fontSize: 9,
    color: colors.infoText,
  },
  resultBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  resultHeaderTitle: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  resultSummaryText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
  },
  resultValuesList: {
    gap: 2,
    marginTop: 2,
  },
  resultValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resultParamName: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  resultParamVal: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  resultParamAbnormal: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.danger,
  },
  attachmentsSection: {
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: 4,
  },
  attachmentsSectionTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    gap: 6,
  },
  docName: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    flex: 1,
  },
  viewDocBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: colors.primarySubtle,
    borderRadius: 4,
  },
  viewDocBtnText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  actionBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: colors.primarySubtle,
  },
  actionBtnOutlineText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  actionBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  actionBtnPrimaryText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.surface,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    gap: spacing.xs,
  },
  emptyTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptySub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 320,
  },
  bottomBar: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  modalSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  fieldLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginTop: spacing.xs,
    marginBottom: 4,
  },
  catalogList: {
    maxHeight: 120,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: 4,
    marginBottom: spacing.xs,
  },
  catalogItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.xs + 2,
    borderRadius: 4,
  },
  catalogItemActive: {
    backgroundColor: colors.primarySubtle,
  },
  catalogName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  catalogNameActive: {
    color: colors.primaryDark,
  },
  catalogDesc: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  preferenceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  preferenceChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  preferenceChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  preferenceChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  preferenceChipTextActive: {
    color: colors.textOnPrimary,
  },
  decisionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  decisionChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  decisionChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  decisionChipText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  decisionChipTextActive: {
    color: colors.textOnPrimary,
  },
  declineNoticeBox: {
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  declineNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.warningText,
    lineHeight: 15,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
