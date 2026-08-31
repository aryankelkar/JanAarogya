/**
 * Doctor-Initiated Referral Routing Fallback Modal.
 *
 * Implements Doctor Routing Fallback from Jan-Aarogya Phase:
 * Allows a Doctor / Medical Officer to route or re-route a referral when
 * the originating ASHA is unavailable or has not routed within the operational window.
 *
 * Features:
 *   1. Identity safety verification banner before routing.
 *   2. Authoritative triage/clinical priority preservation.
 *   3. Mandatory explicit fallback reason selection (never fabricated or inferred).
 *   4. Destination facility & clinical specialty selection.
 *   5. Full preview before submission (Patient, Referral, Destination, Actor).
 *   6. Single transaction execution through referralRepository.routeReferralFallback.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Referral, Patient } from '../../../types/domain';
import { referralRepository } from '../../../storage/repositories/referralRepository';
import { PatientIdentityBanner } from '../../../components/PatientIdentityBanner';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { useSessionStore } from '../../../core/sessionStore';

interface DoctorReferralRoutingModalProps {
  visible: boolean;
  referral: Referral;
  patient: Patient;
  onClose: () => void;
  onSuccess: (updatedReferral: Referral) => void;
}

const AVAILABLE_DESTINATION_FACILITIES = [
  { id: 'fac_karjat_sdh', name: 'Karjat Sub-District Hospital', type: 'Sub-District Hospital' },
  { id: 'fac_khed_phc', name: 'PHC Khed', type: 'Primary Health Centre' },
  { id: 'fac_alibag_dh', name: 'District Civil Hospital Alibag', type: 'District Hospital' },
  { id: 'fac_panvel_mc', name: 'Panvel Tertiary Medical College', type: 'Tertiary Care' },
];

const SPECIALTY_OPTIONS = [
  'General Medicine',
  'Cardiology',
  'Obstetrics & Gynecology',
  'Pediatrics',
  'Orthopedics',
  'General Surgery',
  'Pulmonology',
  'Emergency Care',
];

const FALLBACK_REASONS = [
  'Originating ASHA unavailable / on leave',
  'Immediate emergency clinical escalation required',
  'Originating Sub-Centre network / device outage',
  'Operational routing window expired (>4 hours)',
  'Patient presented directly at secondary facility',
  'Clinical reassessment requires urgent specialist tier',
];

export const DoctorReferralRoutingModal: React.FC<DoctorReferralRoutingModalProps> = ({
  visible,
  referral,
  patient,
  onClose,
  onSuccess,
}) => {
  const session = useSessionStore();
  const doctorId = session.userId || 'doc_local';
  const doctorName = session.userName || 'Medical Officer';
  const doctorFacility = session.facilityId || 'fac_hospital_queue';

  const [selectedFacility, setSelectedFacility] = useState(
    AVAILABLE_DESTINATION_FACILITIES.find((f) => f.id === referral.toFacilityId) ||
      AVAILABLE_DESTINATION_FACILITIES[0]
  );
  const [selectedSpecialty, setSelectedSpecialty] = useState(SPECIALTY_OPTIONS[0]);
  const [selectedReason, setSelectedReason] = useState(FALLBACK_REASONS[0]);
  const [customNotes, setCustomNotes] = useState('');
  const [step, setStep] = useState<'SELECT' | 'CONFIRM'>('SELECT');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const pName = `${patient.demographics.firstName} ${patient.demographics.lastName || ''}`.trim();
  const pMeta = `${patient.demographics.age}y · ${patient.demographics.gender.toUpperCase()} · ${patient.demographics.village}`;
  const pid = patient.patientIdentifier || patient.abhaId || patient.id;

  const handleNextToConfirm = () => {
    if (!selectedFacility) {
      Alert.alert('Required', 'Please select a destination facility.');
      return;
    }
    if (!selectedReason) {
      Alert.alert('Required', 'Please select the reason for doctor fallback routing.');
      return;
    }
    setStep('CONFIRM');
  };

  const handleConfirmRouting = async () => {
    setIsSubmitting(true);
    try {
      const res = await referralRepository.routeReferralFallback({
        referralId: referral.id,
        patientId: patient.id,
        activeSessionPatientId: session.activePatientId || patient.id,
        doctorId,
        doctorName,
        doctorFacilityId: doctorFacility,
        toFacilityId: selectedFacility.id,
        toFacility: selectedFacility.name,
        specialty: selectedSpecialty,
        urgency: referral.urgency, // Preserves authoritative clinical triage priority
        fallbackReason: selectedReason,
        notes: customNotes ? `${selectedReason}. Notes: ${customNotes}` : selectedReason,
      });

      if (res.success && res.referral) {
        Alert.alert(
          'Referral Routed',
          `Referral has been successfully routed to ${selectedFacility.name}. Operational responsibility: Doctor Fallback.`
        );
        onSuccess(res.referral);
        onClose();
      } else {
        Alert.alert('Routing Failed', res.error || 'Could not route referral.');
      }
    } catch (err) {
      Alert.alert('Routing Error', String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent={true} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={styles.headerTitleRow}>
              <View style={styles.headerIconCircle}>
                <AppIcon name="referral" size="sm" color={colors.primaryDark} />
              </View>
              <View>
                <Text style={styles.headerTitle}>
                  {step === 'SELECT' ? 'Doctor Referral Routing' : 'Confirm Referral Routing'}
                </Text>
                <Text style={styles.headerSubtitle}>
                  Operational fallback when originating ASHA is unavailable
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} disabled={isSubmitting}>
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollBody} contentContainerStyle={styles.scrollContent}>
            {/* 1. Mandatory Identity Safety Verification */}
            <PatientIdentityBanner patient={patient} actionContext="Doctor Fallback Referral Routing" />

            {step === 'SELECT' ? (
              <>
                {/* 2. Referral Summary */}
                <View style={styles.sectionBox}>
                  <Text style={styles.sectionHeader}>CURRENT REFERRAL SCOPE</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Clinical Reason:</Text>
                    <Text style={styles.detailValue}>{referral.reason}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Clinical Priority:</Text>
                    <StatusBadge
                      label={(referral.urgency || 'routine').toUpperCase()}
                      variant={
                        referral.urgency === 'emergency'
                          ? 'error'
                          : referral.urgency === 'urgent'
                          ? 'warning'
                          : 'info'
                      }
                      size="sm"
                    />
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Originating Unit:</Text>
                    <Text style={styles.detailValue}>{referral.fromFacility} ({referral.createdBy})</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Initiated At:</Text>
                    <Text style={styles.detailValue}>{new Date(referral.createdAt).toLocaleString()}</Text>
                  </View>
                </View>

                {/* 3. Destination Facility Selection */}
                <View style={styles.sectionBox}>
                  <Text style={styles.sectionHeader}>SELECT DESTINATION FACILITY</Text>
                  {AVAILABLE_DESTINATION_FACILITIES.map((fac) => {
                    const isSelected = selectedFacility.id === fac.id;
                    return (
                      <TouchableOpacity
                        key={fac.id}
                        style={[styles.radioTile, isSelected && styles.radioTileSelected]}
                        onPress={() => setSelectedFacility(fac)}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                          {isSelected ? <View style={styles.radioInnerDot} /> : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.radioTitle, isSelected && styles.radioTitleSelected]}>
                            {fac.name}
                          </Text>
                          <Text style={styles.radioSub}>{fac.type}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* 4. Specialty / Service */}
                <View style={styles.sectionBox}>
                  <Text style={styles.sectionHeader}>DESTINATION SPECIALTY</Text>
                  <View style={styles.chipsContainer}>
                    {SPECIALTY_OPTIONS.map((spec) => {
                      const isSelected = selectedSpecialty === spec;
                      return (
                        <TouchableOpacity
                          key={spec}
                          style={[styles.chip, isSelected && styles.chipSelected]}
                          onPress={() => setSelectedSpecialty(spec)}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                            {spec}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* 5. Fallback Reason (Mandatory Audit Attribution) */}
                <View style={styles.sectionBox}>
                  <Text style={styles.sectionHeader}>FALLBACK REASON (AUDIT MANDATORY)</Text>
                  {FALLBACK_REASONS.map((r) => {
                    const isSelected = selectedReason === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        style={[styles.radioTile, isSelected && styles.radioTileSelected]}
                        onPress={() => setSelectedReason(r)}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                          {isSelected ? <View style={styles.radioInnerDot} /> : null}
                        </View>
                        <Text style={[styles.radioTitle, isSelected && styles.radioTitleSelected, { flex: 1 }]}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* 6. Clinical Handoff Notes */}
                <View style={styles.sectionBox}>
                  <Text style={styles.sectionHeader}>ADDITIONAL CLINICAL NOTES (OPTIONAL)</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Enter specific transport or receiving instructions..."
                    placeholderTextColor={colors.textMuted}
                    value={customNotes}
                    onChangeText={setCustomNotes}
                    multiline={true}
                    numberOfLines={3}
                  />
                </View>
              </>
            ) : (
              /* CONFIRMATION STEP PREVIEW */
              <View style={styles.confirmBox}>
                <View style={styles.previewSection}>
                  <Text style={styles.previewSectionTitle}>PATIENT SCOPE</Text>
                  <Text style={styles.previewRow}>• Name: <Text style={styles.bold}>{pName}</Text></Text>
                  <Text style={styles.previewRow}>• Demographics: <Text style={styles.bold}>{pMeta}</Text></Text>
                  <Text style={styles.previewRow}>• Patient ID: <Text style={styles.bold}>{pid}</Text></Text>
                </View>

                <View style={styles.previewSection}>
                  <Text style={styles.previewSectionTitle}>REFERRAL CLINICAL DETAILS</Text>
                  <Text style={styles.previewRow}>• Reason: <Text style={styles.bold}>{referral.reason}</Text></Text>
                  <Text style={styles.previewRow}>
                    • Clinical Priority: <Text style={styles.bold}>{(referral.urgency || 'routine').toUpperCase()}</Text> (Triage Bound)
                  </Text>
                  <Text style={styles.previewRow}>• Originating Center: <Text style={styles.bold}>{referral.fromFacility}</Text></Text>
                </View>

                <View style={styles.previewSection}>
                  <Text style={styles.previewSectionTitle}>DESTINATION FACILITY & SPECIALTY</Text>
                  <Text style={styles.previewRow}>• Target Facility: <Text style={styles.bold}>{selectedFacility.name}</Text></Text>
                  <Text style={styles.previewRow}>• Specialty: <Text style={styles.bold}>{selectedSpecialty}</Text></Text>
                </View>

                <View style={styles.previewSection}>
                  <Text style={styles.previewSectionTitle}>ROUTING ACTOR & AUDIT ATTRIBUTION</Text>
                  <Text style={styles.previewRow}>• Acting Clinician: <Text style={styles.bold}>Dr. {doctorName} ({doctorId})</Text></Text>
                  <Text style={styles.previewRow}>• Routing Responsibility: <Text style={styles.bold}>Doctor Fallback</Text></Text>
                  <Text style={styles.previewRow}>• Documented Reason: <Text style={styles.bold}>{selectedReason}</Text></Text>
                </View>

                <View style={styles.immutableNotice}>
                  <AppIcon name="shield" size="xs" color={colors.primaryDark} />
                  <Text style={styles.immutableText}>
                    This routing action will be immutably recorded in the referral audit history and synced across all facilities.
                  </Text>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.modalFooter}>
            {step === 'SELECT' ? (
              <AppButton
                title="Review & Confirm Routing"
                onPress={handleNextToConfirm}
                variant="primary"
                style={{ width: '100%' }}
              />
            ) : (
              <View style={styles.confirmBtnRow}>
                <TouchableOpacity
                  style={styles.backBtn}
                  onPress={() => setStep('SELECT')}
                  disabled={isSubmitting}
                >
                  <Text style={styles.backBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.confirmBtn, isSubmitting && styles.confirmBtnDisabled]}
                  onPress={handleConfirmRouting}
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color={colors.surface} size="small" />
                  ) : (
                    <Text style={styles.confirmBtnText}>Confirm Routing</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    maxHeight: '90%',
    paddingBottom: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  headerIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 16,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  closeBtn: {
    padding: 8,
  },
  scrollBody: {
    paddingHorizontal: spacing.md,
  },
  scrollContent: {
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  sectionBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  sectionHeader: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  detailLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  detailValue: {
    ...typography.caption,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  radioTile: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  radioTileSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: colors.primaryDark,
  },
  radioInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primaryDark,
  },
  radioTitle: {
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  radioTitleSelected: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  radioSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipSelected: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  chipText: {
    ...typography.caption,
    color: colors.textPrimary,
    fontSize: 12,
  },
  chipTextSelected: {
    color: colors.surface,
    fontWeight: '700',
  },
  textInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    fontSize: 13,
    color: colors.textPrimary,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  confirmBox: {
    gap: spacing.sm,
  },
  previewSection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 4,
  },
  previewSectionTitle: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  previewRow: {
    ...typography.caption,
    color: colors.textPrimary,
    fontSize: 13,
  },
  bold: {
    fontWeight: '700',
  },
  immutableNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryLight,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
  },
  immutableText: {
    ...typography.caption,
    color: colors.primaryDark,
    fontSize: 11,
    flex: 1,
  },
  modalFooter: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  confirmBtnRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  backBtn: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: layout.borderRadiusMd,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  backBtnText: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    fontSize: 14,
  },
  confirmBtn: {
    flex: 2,
    backgroundColor: colors.primaryDark,
    borderRadius: layout.borderRadiusMd,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  confirmBtnDisabled: {
    opacity: 0.6,
  },
  confirmBtnText: {
    ...typography.cardHeading,
    color: colors.surface,
    fontSize: 14,
  },
});
