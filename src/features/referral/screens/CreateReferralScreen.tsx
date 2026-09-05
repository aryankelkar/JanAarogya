/**
 * Guided Health Referral Creation Workflow.
 * Converts referral creation into a clean, guided 5-step process:
 * 1. Patient Summary
 * 2. Destination Facility
 * 3. Clinical Urgency (Routine, Urgent, Emergency)
 * 4. Clinical Indication & Notes
 * 5. Structured Referral Summary & Routing
 * Aligned with Design.md §8, PRD.md §10, and ASHA Field UX Standards.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  BackHandler,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  FlatList,
  TextInput,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { AppHeader } from '../../../components/layout/AppHeader';
import { KeyboardAwareFormScreen } from '../../../components/layout/KeyboardAwareFormScreen';
import { KeyboardAwareActionFooter } from '../../../components/layout/KeyboardAwareActionFooter';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { referralRepository } from '../../../storage';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { riskAssessmentRepository } from '../../../storage/repositories/riskAssessmentRepository';
import { useSessionStore } from '../../../core/sessionStore';
import { referralCreationSchema } from '../validation/referralSchemas';
import { Patient, Facility, RiskAssessment } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface CreateReferralScreenProps {
  patient: Patient;
  initialFacilityId?: string;
  initialFacilityName?: string;
  careNeedId?: string;
  encounterId?: string;
  careEpisodeId?: string;
  visitFocus?: string;
  onCreated: () => void;
  onCancel: () => void;
}

const COMMON_REFERRAL_REASONS = [
  'Hypertensive Crisis (>160/100 mmHg)',
  'Severe Breathlessness / Low SpO2',
  'High Persistent Fever >3 Days',
  'High Blood Sugar (>250 mg/dL)',
  'Specialist Obstetric / ANC Evaluation',
  'Suspected Acute Cardiac Episode',
  'Pediatric Severe Acute Malnutrition (SAM)',
  'Suspected Fracture / Orthopedic Trauma',
];

export const CreateReferralScreen: React.FC<CreateReferralScreenProps> = ({
  patient,
  initialFacilityId,
  initialFacilityName,
  careNeedId: _careNeedId,
  encounterId,
  careEpisodeId,
  visitFocus,
  onCreated,
  onCancel,
}) => {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const currentUserId = useSessionStore((state) => state.userId) || 'asha_local_user';
  const currentRole = useSessionStore((state) => state.currentRole) || 'asha';
  const sourceFacilityId = useSessionStore((state) => state.facilityId) || 'fac_local_sc';
  const isOnline = useSessionStore((state) => state.isOnline);

  const [fromFacility] = useState(
    `${patient.demographics.village} Sub-Centre`
  );
  const [availableFacilities, setAvailableFacilities] = useState<Facility[]>([]);
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [isFacilityModalVisible, setIsFacilityModalVisible] = useState(false);
  const [facilitySearchQuery, setFacilitySearchQuery] = useState('');

  const [latestTriage, setLatestTriage] = useState<RiskAssessment | null>(null);
  const [selectedReasons, setSelectedReasons] = useState<string[]>([]);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [urgency, setUrgency] = useState<'routine' | 'urgent' | 'emergency'>('urgent');
  const [escalationJustification, setEscalationJustification] = useState('');
  const [isEscalationModalVisible, setIsEscalationModalVisible] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  const fullName = `${patient.demographics.firstName} ${patient.demographics.lastName}`;
  const patientLocation = patient.demographics.district
    ? `${patient.demographics.village}, ${patient.demographics.district}`
    : patient.demographics.village;
  const patientSubtitle = `${fullName} (${patient.demographics.age} ${t('common.years', { defaultValue: 'yrs' })}, ${patientLocation})`;

  useEffect(() => {
    async function loadData() {
      try {
        const dests = await facilityRepository.getReferralDestinations(
          patient.demographics.district,
          sourceFacilityId
        );
        setAvailableFacilities(dests);
        if (initialFacilityId) {
          const matched = dests.find((f) => f.id === initialFacilityId);
          if (matched) {
            setSelectedFacility(matched);
          } else if (initialFacilityName) {
            setSelectedFacility({
              id: initialFacilityId,
              name: initialFacilityName,
              type: 'SUB_DISTRICT_HOSPITAL' as any,
              district: patient.demographics.district || 'Raigad',
              block: 'Karjat',
              taluka: 'Karjat',
              address: 'Official Health Facility',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          } else if (dests.length > 0) {
            setSelectedFacility(dests[0]);
          }
        } else if (dests.length > 0) {
          setSelectedFacility((current) => current || dests[0]);
        }

        const assessments = await riskAssessmentRepository.getByPatientId(patient.id);
        if (assessments.length > 0) {
          setLatestTriage(assessments[0]);
          if (assessments[0].tier === 'emergency') {
            setUrgency('emergency');
          } else if (assessments[0].tier === 'high') {
            setUrgency('urgent');
          }
        }
      } catch (err) {
        logger.error('CreateReferralScreen', 'Failed to load destinations or triage data', { error: String(err) });
      }
    }
    loadData();
  }, [patient.id, patient.demographics.district, sourceFacilityId, initialFacilityId, initialFacilityName]);

  const handleToggleReasonChip = (chip: string) => {
    setSelectedReasons((prev) =>
      prev.includes(chip) ? prev.filter((r) => r !== chip) : [...prev, chip]
    );
  };

  const combinedReasonText = [
    ...selectedReasons,
    clinicalNotes.trim(),
  ].filter(Boolean).join('; ');

  const isLowRiskTriage = !latestTriage || latestTriage.tier === 'low';
  const isEscalationConflict = (urgency === 'urgent' || urgency === 'emergency') && isLowRiskTriage;

  const handleCreateReferral = async (bypassModal = false) => {
    setErrors({});

    if (!selectedFacility) {
      setErrors({ facility: 'Please select a destination healthcare facility' });
      return;
    }

    if (!combinedReasonText.trim()) {
      setErrors({ reason: 'Please select a clinical indication or enter clinical notes' });
      return;
    }

    // Low-risk triage with Urgent/Emergency referral requires justification
    if (isEscalationConflict && !escalationJustification.trim() && !bypassModal) {
      setIsEscalationModalVisible(true);
      return;
    }

    // Strict Invariant Assertions before writing
    if (!patient.id || !selectedFacility.id || !selectedFacility.name) {
      setErrors({ facility: 'Invalid patient or destination facility identity.' });
      return;
    }

    const destinationName = selectedFacility.name;
    const destinationId = selectedFacility.id;

    let finalReason = combinedReasonText.trim();
    if (escalationJustification.trim()) {
      finalReason += ` [Escalation Justification: ${escalationJustification.trim()}]`;
    }

    const input = {
      patientId: patient.id,
      fromFacility: fromFacility.trim(),
      toFacility: destinationName.trim(),
      urgency,
      reason: finalReason,
    };

    const validation = referralCreationSchema.safeParse(input);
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
      const displayedPatientId = patient.id;
      const displayedFacilityId = destinationId;
      const displayedUrgency = urgency;
      const displayedIndications = finalReason;
      const displayedFromFacility = fromFacility.trim();

      logger.info('CreateReferralScreen', 'Routing referral with verified invariants', {
        displayedPatientId,
        displayedFacilityId,
        displayedUrgency,
      });

      const referral = await referralRepository.create({
        patientId: displayedPatientId,
        careEpisodeId: careEpisodeId,
        encounterId: encounterId,
        visitFocus: visitFocus,
        createdBy: currentUserId,
        role: currentRole as any,
        fromFacility: displayedFromFacility,
        toFacility: destinationName.trim(),
        fromFacilityId: sourceFacilityId,
        toFacilityId: destinationId,
        urgency: displayedUrgency,
        reason: displayedIndications,
        initialNotes: `Referred by ${currentRole.toUpperCase()}: ${currentUserId}`,
      });

      // Strict Post-Persistence Invariant Verification:
      // 1. displayedPatientId === persisted.patient_id
      // 2. displayedFacilityId === persisted.to_facility_id
      // 3. displayedUrgency === persisted.urgency
      // 4. displayedIndications === persisted.reasons
      // 5. displayedFromFacility === persisted.from_facility
      if (
        referral.patientId !== displayedPatientId ||
        referral.toFacilityId !== displayedFacilityId ||
        referral.urgency !== displayedUrgency ||
        referral.reason !== displayedIndications ||
        referral.fromFacility !== displayedFromFacility
      ) {
        logger.error('CreateReferralScreen', 'Post-persistence invariant mismatch detected', {
          displayedPatientId,
          persistedPatientId: referral.patientId,
          displayedFacilityId,
          persistedFacilityId: referral.toFacilityId,
          displayedUrgency,
          persistedUrgency: referral.urgency,
        });
        throw new Error('Data integrity assertion failed: persisted referral did not match displayed form data.');
      }

      // Verification Invariant: Confirm dialog derives strictly from the persisted referral record
      const persistedFacility = referral.toFacility || destinationName;
      const persistedUrgency = (referral.urgency || displayedUrgency).toUpperCase();
      const referralFormattedId = referral.id.startsWith("ref_")
        ? "REF-" + referral.id.replace("ref_", "").substring(0, 6).toUpperCase()
        : "REF-" + referral.id.substring(0, 6).toUpperCase();

      Alert.alert(
        '✓ Referral Created & Routed',
        `Destination: ${persistedFacility}\nPriority: ${persistedUrgency}\nReferral ID: ${referralFormattedId}\n\n🟢 Saved on device.\n${isOnline ? '✓ Syncing with hospital queue.' : '🟠 Will sync when connection is available.'}`,
        [{ text: 'Done', onPress: onCreated }]
      );
    } catch (err) {
      logger.error('CreateReferralScreen', 'Failed to create referral', { error: String(err) });
      Alert.alert('Error', 'Could not route referral. Please check facility connection.');
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    const onBackPress = () => {
      handleBackOrCancel();
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [selectedFacility, urgency, clinicalNotes, selectedReasons]);

  const handleBackOrCancel = () => {
    const isDirty = selectedReasons.length > 0 || clinicalNotes.trim().length > 0;
    if (isDirty) {
      Alert.alert(
        'Discard Referral?',
        'You have unsaved referral notes. Are you sure you want to leave without routing?',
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

  const filteredFacilities = availableFacilities.filter((f) =>
    f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase()) ||
    f.district.toLowerCase().includes(facilitySearchQuery.toLowerCase())
  );

  return (
    <>
      <KeyboardAwareFormScreen
        header={
          <AppHeader
            title="Create Health Referral"
            subtitle={patientSubtitle}
            onBack={handleBackOrCancel}
            backAccessibilityLabel="Cancel and return to patient profile"
          />
        }
        actionFooter={
          <KeyboardAwareActionFooter>
            <AppButton
              title="Submit & Route Referral"
              size="lg"
              onPress={() => handleCreateReferral(false)}
              isLoading={isSaving}
              disabled={isSaving}
              style={{ width: '100%' }}
            />
          </KeyboardAwareActionFooter>
        }
      >
        <View style={styles.formContainer}>
          {/* Patient Summary Header Card */}
          <View style={styles.patientSummaryCard}>
            <View style={styles.patientAvatar}>
              <Text style={styles.patientAvatarText}>
                {patient.demographics.firstName[0]}
                {patient.demographics.lastName[0]}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.patientNameText}>{fullName}</Text>
              <Text style={styles.patientMetaText}>
                {patient.demographics.age} yrs · {patient.demographics.gender} · {patientLocation}
              </Text>
              <Text style={styles.patientIdText}>
                ID: {patient.patientIdentifier || "JA-PAT-PENDING"}
              </Text>
            </View>
          </View>

          {/* STEP 1: Destination Facility */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="hospital" size="sm" color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>1. Destination Healthcare Facility</Text>
                <Text style={styles.sectionSub}>Recommended tiered hospital based on patient catchment</Text>
              </View>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primarySubtle, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.primary }}
                onPress={() => {
                  navigation.navigate('FacilityMatch', {
                    careNeedId: 'care_need_urgent',
                    patientId: patient.id,
                    patientName: `${patient.demographics.firstName} ${patient.demographics.lastName}`,
                    onSelectFacility: (facId: string, facName: string) => {
                      const found = availableFacilities.find((f) => f.id === facId);
                      if (found) setSelectedFacility(found);
                      else setSelectedFacility({ id: facId, name: facName, type: 'SUB_DISTRICT_HOSPITAL', district: patient.demographics.district, taluka: patient.demographics.taluka } as any);
                    },
                  });
                }}
              >
                <AppIcon name="medical" size="xs" color={colors.primary} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary, marginLeft: 4 }}>Check Beds</Text>
              </TouchableOpacity>
            </View>

            {/* Selected Facility Card */}
            <TouchableOpacity
              style={styles.facilitySelectorCard}
              onPress={() => setIsFacilityModalVisible(true)}
              activeOpacity={0.8}
            >
              <View style={styles.facilityCardLeft}>
                <View style={styles.facilityIconCircle}>
                  <AppIcon name="hospital" size="sm" color={colors.primaryDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.facilityNameText}>
                    {selectedFacility ? selectedFacility.name : 'Select Destination Facility'}
                  </Text>
                  {selectedFacility && (
                    <Text style={styles.facilityMetaText}>
                      {selectedFacility.district} District · {selectedFacility.type.toUpperCase()}
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.changeFacilityBtn}>
                <Text style={styles.changeFacilityText}>Change</Text>
                <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
              </View>
            </TouchableOpacity>

            {errors.facility ? (
              <Text style={styles.fieldErrorText}>{errors.facility}</Text>
            ) : null}
          </View>

          {/* STEP 2: Clinical Urgency Tier */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="time" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>2. Clinical Urgency</Text>
                <Text style={styles.sectionSub}>Select priority tier for clinical triage</Text>
              </View>
            </View>

            <View style={styles.urgencyRow}>
              <TouchableOpacity
                style={[styles.urgencyCard, urgency === 'routine' && styles.urgencyCardRoutine]}
                onPress={() => setUrgency('routine')}
                activeOpacity={0.7}
              >
                <AppIcon
                  name="check"
                  size="sm"
                  color={urgency === 'routine' ? colors.success : colors.textSecondary}
                />
                <Text style={[styles.urgencyTitle, urgency === 'routine' && styles.urgencyTitleRoutine]}>
                  Routine
                </Text>
                <Text style={styles.urgencyDesc}>Non-urgent specialist review (3-7 days)</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.urgencyCard, urgency === 'urgent' && styles.urgencyCardUrgent]}
                onPress={() => setUrgency('urgent')}
                activeOpacity={0.7}
              >
                <AppIcon
                  name="warning"
                  size="sm"
                  color={urgency === 'urgent' ? colors.warningText : colors.textSecondary}
                />
                <Text style={[styles.urgencyTitle, urgency === 'urgent' && styles.urgencyTitleUrgent]}>
                  Urgent
                </Text>
                <Text style={styles.urgencyDesc}>Evaluate within 24-48 hours</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.urgencyCard, urgency === 'emergency' && styles.urgencyCardEmergency]}
                onPress={() => setUrgency('emergency')}
                activeOpacity={0.7}
              >
                <AppIcon
                  name="danger"
                  size="sm"
                  color={urgency === 'emergency' ? colors.danger : colors.textSecondary}
                />
                <Text style={[styles.urgencyTitle, urgency === 'emergency' && styles.urgencyTitleEmergency]}>
                  Emergency
                </Text>
                <Text style={styles.urgencyDesc}>Immediate casualty referral</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* STEP 3: Clinical Indication (Preset Reasons) */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="referral" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>3. Clinical Indication</Text>
                <Text style={styles.sectionSub}>Select primary clinical reasons for referral</Text>
              </View>
            </View>

            <View style={styles.reasonChipsWrap}>
              {COMMON_REFERRAL_REASONS.map((chip) => {
                const isSelected = selectedReasons.includes(chip);
                return (
                  <TouchableOpacity
                    key={chip}
                    style={[styles.reasonChip, isSelected && styles.reasonChipSelected]}
                    onPress={() => handleToggleReasonChip(chip)}
                    activeOpacity={0.7}
                  >
                    <AppIcon
                      name={isSelected ? 'check' : 'add'}
                      size="xs"
                      color={isSelected ? colors.textOnPrimary : colors.textSecondary}
                    />
                    <Text style={[styles.reasonChipText, isSelected && styles.reasonChipTextSelected]}>
                      {chip}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {errors.reason ? (
              <Text style={styles.fieldErrorText}>{errors.reason}</Text>
            ) : null}
          </View>

          {/* STEP 4: Additional Clinical Notes */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <AppIcon name="edit" size="sm" color={colors.primary} />
              <View>
                <Text style={styles.sectionTitle}>4. Additional Clinical Notes</Text>
                <Text style={styles.sectionSub}>Provide symptoms, onset duration, and field observations</Text>
              </View>
            </View>

            <AppTextInput
              placeholder="e.g. Patient BP elevated to 165/105 mmHg on 2 repeat readings with headache. Advised urgent hospital review."
              value={clinicalNotes}
              onChangeText={setClinicalNotes}
              multiline
              numberOfLines={3}
              style={{ minHeight: 70, textAlignVertical: 'top' }}
            />
          </View>

          {/* STEP 5: Referral Summary Card */}
          <View style={styles.summaryCard}>
            <Text style={styles.summaryCardHeader}>REFERRAL SUMMARY</Text>
            <View style={styles.summaryGrid}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Patient:</Text>
                <Text style={styles.summaryValue}>{fullName} ({patient.patientIdentifier || 'ID Pending'})</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Destination:</Text>
                <Text style={styles.summaryValueHighlight}>{selectedFacility?.name || 'Pending Selection'}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Urgency:</Text>
                <Text
                  style={[
                    styles.summaryValue,
                    urgency === 'emergency'
                      ? { color: colors.danger, fontWeight: '800' }
                      : urgency === 'urgent'
                      ? { color: colors.warningText, fontWeight: '800' }
                      : { color: colors.success, fontWeight: '800' },
                  ]}
                >
                  {urgency.toUpperCase()}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Indication:</Text>
                <Text style={styles.summaryValue} numberOfLines={2}>
                  {combinedReasonText || 'Select reason above'}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </KeyboardAwareFormScreen>

      {/* Facility Picker Modal */}
      <Modal visible={isFacilityModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.facilityModalCard}>
            <Text style={styles.modalTitle}>Select Destination Healthcare Facility</Text>
            <TextInput
              style={styles.modalSearchInput}
              placeholder="Search facility name or district..."
              value={facilitySearchQuery}
              onChangeText={setFacilitySearchQuery}
            />
            <FlatList
              data={filteredFacilities}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.facilityListItem}
                  onPress={() => {
                    setSelectedFacility(item);
                    setIsFacilityModalVisible(false);
                    setFacilitySearchQuery('');
                  }}
                >
                  <Text style={styles.facilityListTitle}>{item.name}</Text>
                  <Text style={styles.facilityListSub}>{item.district} · {item.type.toUpperCase()}</Text>
                </TouchableOpacity>
              )}
              style={{ maxHeight: 300 }}
            />
            <AppButton
              title="Cancel"
              variant="outline"
              size="sm"
              onPress={() => setIsFacilityModalVisible(false)}
              style={{ marginTop: spacing.sm }}
            />
          </View>
        </View>
      </Modal>

      {/* Escalation Justification Modal */}
      <Modal visible={isEscalationModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.escalationModalCard}>
            <View style={styles.escalationHeader}>
              <AppIcon name="warning" size="sm" color={colors.warningText} />
              <Text style={styles.escalationTitle}>Clinical Escalation Rationale</Text>
            </View>
            <Text style={styles.escalationBody}>
              The patient's recorded triage status is LOW RISK, but an {urgency.toUpperCase()} referral is being routed. Please provide brief clinical rationale.
            </Text>
            <TextInput
              style={styles.escalationInput}
              placeholder="e.g. Acute clinical deterioration observed after vitals check..."
              value={escalationJustification}
              onChangeText={setEscalationJustification}
              multiline
              numberOfLines={3}
            />
            <View style={styles.escalationBtnRow}>
              <AppButton
                title="Cancel"
                variant="outline"
                size="md"
                onPress={() => setIsEscalationModalVisible(false)}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Confirm & Route"
                size="md"
                onPress={() => {
                  setIsEscalationModalVisible(false);
                  handleCreateReferral(true);
                }}
                disabled={!escalationJustification.trim()}
                style={{ flex: 1.5 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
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
  patientSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.md,
    ...layout.cardShadow,
  },
  patientAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  patientAvatarText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  patientNameText: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  patientMetaText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  patientIdText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
    marginTop: 2,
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
  facilitySelectorCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  facilityCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  facilityIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primarySubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  facilityNameText: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
  },
  facilityMetaText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  changeFacilityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  changeFacilityText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  urgencyRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  urgencyCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    gap: 4,
  },
  urgencyCardRoutine: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },
  urgencyCardUrgent: {
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  urgencyCardEmergency: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  urgencyTitle: {
    ...typography.cardHeading,
    fontSize: 13,
    color: colors.textSecondary,
  },
  urgencyTitleRoutine: {
    color: colors.success,
    fontWeight: '800',
  },
  urgencyTitleUrgent: {
    color: colors.warningText,
    fontWeight: '800',
  },
  urgencyTitleEmergency: {
    color: colors.dangerText,
    fontWeight: '800',
  },
  urgencyDesc: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    textAlign: 'center',
  },
  reasonChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  reasonChip: {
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
  reasonChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  reasonChipText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  reasonChipTextSelected: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  summaryCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  summaryCardHeader: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  summaryGrid: {
    gap: 6,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  summaryValue: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  summaryValueHighlight: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  fieldErrorText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.danger,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  facilityModalCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  modalSearchInput: {
    minHeight: 40,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    fontSize: 14,
    marginBottom: spacing.sm,
  },
  facilityListItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  facilityListTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  facilityListSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  escalationModalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    gap: spacing.sm,
  },
  escalationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  escalationTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  escalationBody: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  escalationInput: {
    minHeight: 70,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  escalationBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
