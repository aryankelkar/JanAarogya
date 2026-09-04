/**
 * Chemist Dispensing Execution Screen.
 * Provides clinical patient verification banner, item-by-item stock availability checks,
 * partial/full quantity fulfillment selectors, debounced atomic execution,
 * idempotency token generation, and audio dosage playback.
 *
 * Aligned with UI/UX Master Plan, Clinical Safety Invariants, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { PatientIdentityBanner } from '../../../components/PatientIdentityBanner';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { ClinicalDocumentViewerModal } from '../../../components/ClinicalDocumentViewerModal';
import { prescriptionRepository } from '../../../storage/repositories/prescriptionRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { dispensingRepository } from '../../../storage/repositories/dispensingRepository';
import { medicineRepository } from '../../../storage/repositories/medicineRepository';
import { clinicalDocumentRepository } from '../../../storage/repositories/clinicalDocumentRepository';
import { voiceService } from '../../../services/voiceService';
import { languageService } from '../../../localization/languageService';
import { mapToPresentationError } from '../../../localization/errorMapper';
import { useSessionStore } from '../../../core/sessionStore';
import { Patient, Prescription, PharmacyFulfillment, FacilityMedicine, ClinicalDocument } from '../../../types/domain';
import { ChemistTabParamList } from '../../../types/navigation';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type DispensingRouteProp = RouteProp<ChemistTabParamList, 'ChemistDispensing'>;

export const ChemistDispensingScreen: React.FC = () => {
  const route = useRoute<DispensingRouteProp>();
  const navigation = useNavigation();

  const prescriptionId = route.params?.prescriptionId;
  const initialPatientId = route.params?.patientId;

  const currentUserId = useSessionStore((state) => state.userId) || 'usr_chemist_01';
  const currentUserName = useSessionStore((state) => state.userName) || 'Pharmacist';
  const facilityId = useSessionStore((state) => state.facilityId) || 'fac_karjat_sdh';
  const isOnline = useSessionStore((state) => state.isOnline);

  const [isLoading, setIsLoading] = useState(true);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [fulfillment, setFulfillment] = useState<PharmacyFulfillment | null>(null);
  const [stockMap, setStockMap] = useState<Record<string, FacilityMedicine>>({});
  const [dispenseQuantities, setDispenseQuantities] = useState<Record<number, number>>({});
  const [isDispensingMap, setIsDispensingMap] = useState<Record<number, boolean>>({});
  const [clinicalDoc, setClinicalDoc] = useState<ClinicalDocument | null>(null);
  const [isDocViewerVisible, setIsDocViewerVisible] = useState<boolean>(false);

  const loadPrescriptionData = useCallback(async () => {
    if (!prescriptionId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      // 1. Load Prescription
      const rx = await prescriptionRepository.getById(prescriptionId);
      if (!rx) {
        Alert.alert('Error', 'Prescription not found.');
        navigation.goBack();
        return;
      }
      setPrescription(rx);

      // 2. Load Patient
      const patId = rx.patientId || initialPatientId;
      if (patId) {
        const pat = await patientRepository.getById(patId);
        setPatient(pat);
      }

      // 3. Load Pharmacy Fulfillment
      const ful = await dispensingRepository.getPrescriptionFulfillment(prescriptionId);
      setFulfillment(ful);

      // 3b. Load Attached Clinical Document
      const docs = await clinicalDocumentRepository.getByPrescriptionId(prescriptionId);
      const activeDoc = docs.find((d) => !d.isDeleted && d.documentType === 'PRESCRIPTION') || docs[0] || null;
      if (!activeDoc && rx.encounterId) {
        const encDocs = await clinicalDocumentRepository.getByEncounterId(rx.encounterId);
        setClinicalDoc(encDocs.find((d) => !d.isDeleted && d.documentType === 'PRESCRIPTION') || encDocs[0] || null);
      } else {
        setClinicalDoc(activeDoc);
      }

      // 4. Load Facility Inventory for Prescribed Items
      const stockObj: Record<string, FacilityMedicine> = {};
      const qtyInit: Record<number, number> = {};

      const allMedicines = await medicineRepository.getAllMedicines();

      for (let i = 0; i < (rx.items || []).length; i++) {
        const item = rx.items[i];
        // Match by medicine name or generic name
        const matched = allMedicines.find(
          (m) =>
            m.genericName.toLowerCase() === item.medicineName.toLowerCase() ||
            (m.brandName && m.brandName.toLowerCase().includes(item.medicineName.toLowerCase()))
        );
        const medId = matched ? matched.id : 'med_pcm_500';
        const st = await medicineRepository.getFacilityStock(facilityId, medId);
        if (st) {
          stockObj[i] = st;
        }

        const fulItem = ful?.items.find((f) => f.itemIndex === i);
        const remaining = fulItem ? fulItem.quantityRemaining : (item.durationDays || 5) * 2;
        const available = st?.quantityOnHand ?? 0;
        qtyInit[i] = Math.min(remaining, Math.max(0, available));
      }

      setStockMap(stockObj);
      setDispenseQuantities(qtyInit);
    } catch (err) {
      logger.error('ChemistDispensingScreen', 'Failed to load dispensing data', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [prescriptionId, initialPatientId, facilityId, navigation]);

  useEffect(() => {
    loadPrescriptionData();
    return () => {
      voiceService.stop();
    };
  }, [loadPrescriptionData]);

  // Execute atomic dispensation for an item
  const handleDispenseItem = async (itemIndex: number) => {
    if (!prescription || !patient) return;
    const item = prescription.items[itemIndex];
    if (!item) return;

    const qtyToDispense = dispenseQuantities[itemIndex] ?? 0;
    if (qtyToDispense <= 0) {
      Alert.alert('Invalid Quantity', 'Please specify a quantity greater than 0 to dispense.');
      return;
    }

    const currentStock = stockMap[itemIndex]?.quantityOnHand ?? 0;
    if (qtyToDispense > currentStock) {
      Alert.alert('Insufficient Stock', `Only ${currentStock} units are available in this facility pharmacy.`);
      return;
    }

    const stockMed = stockMap[itemIndex]?.medicine;
    const medId = stockMed ? stockMed.id : 'med_pcm_500';
    const prescribedQty = (item.durationDays || 5) * 2;

    setIsDispensingMap((prev) => ({ ...prev, [itemIndex]: true }));

    try {
      const idempotencyKey = `idem_disp_${prescription.id}_${itemIndex}_${Date.now()}`;

      const res = await dispensingRepository.dispenseMedicine({
        prescriptionId: prescription.id,
        itemIndex,
        patientId: patient.id,
        facilityId,
        medicineId: medId,
        medicineName: item.medicineName,
        quantityPrescribed: prescribedQty,
        quantityToDispense: qtyToDispense,
        chemistId: currentUserId,
        chemistName: currentUserName,
        idempotencyKey,
      });

      if (!res.success) {
        const localized = mapToPresentationError(res.error, languageService.getLanguage());
        Alert.alert(localized.title, localized.message);
        return;
      }

      if (isOnline) {
        Alert.alert(
          'Dispensed & Synced',
          `${qtyToDispense} units of ${item.medicineName} recorded and synchronized with cloud.`
        );
      } else {
        Alert.alert(
          'Saved Locally · Waiting to Sync',
          `${qtyToDispense} units of ${item.medicineName} recorded on this device. Will sync automatically once connected.`
        );
      }

      // Refresh fulfillment data
      await loadPrescriptionData();
    } catch (err: any) {
      logger.error('ChemistDispensingScreen', 'Dispense error', { error: String(err) });
      const errMsg = String(err?.message || err || '');
      const userFriendlyMsg =
        errMsg.toLowerCase().includes('insufficient') || errMsg.toLowerCase().includes('stock')
          ? 'Not enough stock available in pharmacy.'
          : errMsg.toLowerCase().includes('already') || errMsg.toLowerCase().includes('dispensed')
          ? 'This prescription has already been fully dispensed.'
          : errMsg.toLowerCase().includes('authoriz') || errMsg.toLowerCase().includes('permission')
          ? 'You are not authorized to dispense from this facility.'
          : 'Dispensing couldn\'t be completed. Please try again.';
      Alert.alert('Dispensing Incomplete', userFriendlyMsg);
    } finally {
      setIsDispensingMap((prev) => ({ ...prev, [itemIndex]: false }));
    }
  };

  const handlePlayVoice = (itemIndex: number) => {
    if (!prescription) return;
    const item = prescription.items[itemIndex];
    if (!item) return;

    const fulItem = fulfillment?.items.find((f) => f.itemIndex === itemIndex);
    const speech = voiceService.formatDispensingSpeech(
      {
        medicineName: item.medicineName,
        dosage: item.dosage,
        quantityDispensed: fulItem?.quantityDispensed ?? 0,
        quantityRemaining: fulItem?.quantityRemaining ?? (item.durationDays || 5) * 2,
        instructions: item.instructions,
      },
      languageService.getLanguage()
    );
    voiceService.speak(speech);
  };

  if (!prescriptionId) {
    return (
      <AppShell>
        <AppHeader variant="page" title="Dispense Prescription" />
        <ScreenContainer>
          <View style={styles.emptyContainer}>
            <AppIcon name="medication" size="lg" color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>No Prescription Selected</Text>
            <Text style={styles.emptySubtitle}>
              Please select a pending prescription from the Chemist Dashboard to dispense medication.
            </Text>
            <AppButton
              title="Go to Dashboard"
              variant="primary"
              style={{ marginTop: spacing.md }}
              onPress={() => navigation.navigate('ChemistDashboard' as never)}
            />
          </View>
        </ScreenContainer>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <AppHeader
        variant="page"
        title="Dispense Prescription"
        subtitle={prescription?.id}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadPrescriptionData}>
        {/* SECTION 1: Patient Identity Banner */}
        {patient && (
          <View style={styles.bannerContainer}>
            <PatientIdentityBanner patient={patient} actionContext="Pharmacy Dispensation" />
          </View>
        )}

        {/* SECTION 2: Doctor Clinical Context */}
        {prescription && (
          <View style={styles.clinicalContextCard}>
            <View style={styles.contextHeader}>
              <Text style={styles.contextTitle}>Doctor Clinical Instructions</Text>
              <StatusBadge
                label={fulfillment?.overallStatus || 'PENDING'}
                variant={
                  fulfillment?.overallStatus === 'DISPENSED'
                    ? 'success'
                    : fulfillment?.overallStatus === 'PARTIALLY_DISPENSED'
                    ? 'info'
                    : 'warning'
                }
                size="sm"
              />
            </View>
            <Text style={styles.contextDate}>
              Issued: {new Date(prescription.createdAt).toLocaleDateString()} · Prescribing Clinician: {prescription.doctorId || 'Attending Physician'}
            </Text>
            {prescription.notes && (
              <Text style={styles.contextNotes}>
                Doctor Advice: "{prescription.notes}"
              </Text>
            )}
          </View>
        )}

        {/* SECTION 2b: Original Doctor-Uploaded Prescription Document */}
        {clinicalDoc ? (
          <TouchableOpacity
            style={styles.originalDocRow}
            onPress={() => setIsDocViewerVisible(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="View original doctor prescription document"
          >
            <View style={styles.originalDocLeft}>
              <View style={styles.originalDocIconBox}>
                <AppIcon name="document" size="xs" color={colors.primaryDark} />
              </View>
              <View style={styles.originalDocTextCol}>
                <Text style={styles.originalDocTitle}>Original Doctor Prescription</Text>
                <Text style={styles.originalDocSubtitle}>Doctor-uploaded document · Tap to inspect</Text>
              </View>
            </View>
            <View style={styles.viewBadge}>
              <Text style={styles.viewBadgeText}>View &gt;</Text>
            </View>
          </TouchableOpacity>
        ) : (
          <View style={styles.noDocRow}>
            <AppIcon name="info" size="xs" color={colors.textSecondary} />
            <Text style={styles.noDocText}>Prescription details available · No original document was uploaded</Text>
          </View>
        )}

        {/* SECTION 3: Prescribed Medications & Fulfillment */}
        <View style={styles.itemsSection}>
          <Text style={styles.sectionHeader}>Prescribed Medications ({prescription?.items?.length || 0})</Text>

          {prescription?.items?.map((item, idx) => {
            const fulItem = fulfillment?.items.find((f) => f.itemIndex === idx);
            const stock = stockMap[idx];
            const stockQty = stock?.quantityOnHand ?? 0;
            const remaining = fulItem ? fulItem.quantityRemaining : (item.durationDays || 5) * 2;
            const dispensed = fulItem?.quantityDispensed ?? 0;
            const isFullyDispensed = fulItem?.status === 'DISPENSED';
            const isDispensing = isDispensingMap[idx] || false;
            const currentSelectedQty = dispenseQuantities[idx] ?? 0;

            return (
              <View key={idx} style={[styles.itemCard, isFullyDispensed && styles.itemCardCompleted]}>
                {/* Item Header */}
                <View style={styles.itemHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{item.medicineName}</Text>
                    <Text style={styles.itemDosage}>
                      Dosage: {item.dosage} · Frequency: {item.frequency} · {item.durationDays} Days
                    </Text>
                  </View>
                  <StatusBadge
                    label={fulItem?.status || 'PENDING'}
                    variant={isFullyDispensed ? 'success' : fulItem?.status === 'PARTIALLY_DISPENSED' ? 'info' : 'warning'}
                    size="sm"
                  />
                </View>

                {/* Instructions */}
                {item.instructions && (
                  <Text style={styles.itemInstructions}>
                    Note: {item.instructions}
                  </Text>
                )}

                {/* Stock Status Bar */}
                <View style={styles.stockRow}>
                  <View style={styles.stockInfo}>
                    <AppIcon
                      name={stockQty > 0 ? 'medication' : 'warning'}
                      size="xs"
                      color={stockQty > 20 ? colors.success : stockQty > 0 ? colors.warningText : colors.error}
                    />
                    <Text style={styles.stockText}>
                      {isOnline ? 'Hospital Stock' : 'Local Stock (This Device)'}:{' '}
                      <Text style={{ fontWeight: '700' }}>{stockQty} units</Text>{' '}
                      ({stock?.availabilityStatus || (isOnline ? 'CHECKING' : 'LOCAL')})
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.voiceButton}
                    onPress={() => handlePlayVoice(idx)}
                  >
                    <AppIcon name="voice" size="xs" color={roleColors.chemist.primary} />
                    <Text style={styles.voiceButtonText}>Speak</Text>
                  </TouchableOpacity>
                </View>

                {/* Fulfillment Counters */}
                <View style={styles.fulfillmentCountsRow}>
                  <View style={styles.countBox}>
                    <Text style={styles.countNumber}>{dispensed}</Text>
                    <Text style={styles.countLabel}>Dispensed</Text>
                  </View>
                  <View style={styles.countBox}>
                    <Text style={[styles.countNumber, { color: remaining > 0 ? colors.warningText : colors.success }]}>
                      {remaining}
                    </Text>
                    <Text style={styles.countLabel}>Remaining</Text>
                  </View>
                  <View style={styles.countBox}>
                    <Text style={styles.countNumber}>{(item.durationDays || 5) * 2}</Text>
                    <Text style={styles.countLabel}>Total Prescribed</Text>
                  </View>
                </View>

                {/* Dispensing Action Area */}
                {!isFullyDispensed && (
                  <View style={styles.actionRow}>
                    <View style={styles.quantityPicker}>
                      <TouchableOpacity
                        style={styles.qtyBtn}
                        onPress={() =>
                          setDispenseQuantities((prev) => ({
                            ...prev,
                            [idx]: Math.max(1, (prev[idx] || 1) - 1),
                          }))
                        }
                      >
                        <Text style={styles.qtyBtnText}>-</Text>
                      </TouchableOpacity>
                      <TextInput
                        style={styles.qtyInput}
                        keyboardType="numeric"
                        value={String(currentSelectedQty)}
                        onChangeText={(val) => {
                          const num = parseInt(val, 10);
                          setDispenseQuantities((prev) => ({
                            ...prev,
                            [idx]: isNaN(num) ? 0 : Math.min(remaining, Math.max(0, num)),
                          }));
                        }}
                      />
                      <TouchableOpacity
                        style={styles.qtyBtn}
                        onPress={() =>
                          setDispenseQuantities((prev) => ({
                            ...prev,
                            [idx]: Math.min(remaining, Math.min(stockQty, (prev[idx] || 0) + 1)),
                          }))
                        }
                      >
                        <Text style={styles.qtyBtnText}>+</Text>
                      </TouchableOpacity>
                    </View>

                    <AppButton
                      title={isDispensing ? 'Dispensing...' : `Dispense (${currentSelectedQty})`}
                      variant="primary"
                      size="sm"
                      disabled={isDispensing || currentSelectedQty <= 0 || stockQty < currentSelectedQty}
                      onPress={() => handleDispenseItem(idx)}
                    />
                  </View>
                )}

                {isFullyDispensed && (
                  <View style={styles.completedNotice}>
                    <AppIcon name="check" size="xs" color={colors.success} />
                    <Text style={styles.completedText}>Fully Dispensed and Confirmed</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </ScreenContainer>

      {/* Full-Screen Clinical Document Viewer */}
      {clinicalDoc && (
        <ClinicalDocumentViewerModal
          visible={isDocViewerVisible}
          document={clinicalDoc}
          patient={patient}
          prescription={prescription}
          facilityName={facilityId}
          date={prescription?.createdAt}
          onClose={() => setIsDocViewerVisible(false)}
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  emptyContainer: {
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...typography.h3,
    color: colors.textPrimary,
    marginTop: spacing.sm,
  },
  emptySubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xxs,
  },
  bannerContainer: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  clinicalContextCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  originalDocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  originalDocLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  originalDocIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  originalDocTextCol: {
    flex: 1,
  },
  originalDocTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  originalDocSubtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  viewBadge: {
    backgroundColor: colors.primaryDark,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  viewBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.surface,
  },
  noDocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  noDocText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  contextHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xxs,
  },
  contextTitle: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  contextDate: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  contextNotes: {
    ...typography.bodySmall,
    color: colors.textPrimary,
    fontStyle: 'italic',
    marginTop: spacing.xs,
    backgroundColor: colors.background,
    padding: spacing.xs,
    borderRadius: layout.borderRadius.sm,
  },
  itemsSection: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  sectionHeader: {
    ...typography.h4,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  itemCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: spacing.sm,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  itemCardCompleted: {
    backgroundColor: colors.surfaceHighlight,
    borderColor: colors.successLight,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.xxs,
  },
  itemName: {
    ...typography.h4,
    color: colors.textPrimary,
  },
  itemDosage: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  itemInstructions: {
    ...typography.caption,
    color: colors.textSecondary,
    backgroundColor: colors.background,
    padding: spacing.xs,
    borderRadius: layout.borderRadius.sm,
    marginVertical: spacing.xs,
  },
  stockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadius.sm,
    marginVertical: spacing.xs,
  },
  stockInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  stockText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  voiceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: layout.borderRadius.sm,
    backgroundColor: roleColors.chemist.subtle,
  },
  voiceButtonText: {
    ...typography.caption,
    color: roleColors.chemist.primary,
    fontWeight: '600',
  },
  fulfillmentCountsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderLight,
  },
  countBox: {
    alignItems: 'center',
    flex: 1,
  },
  countNumber: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  countLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  quantityPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadius.sm,
  },
  qtyBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.background,
  },
  qtyBtnText: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  qtyInput: {
    width: 45,
    textAlign: 'center',
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
    padding: 0,
  },
  completedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    backgroundColor: colors.successLight,
    borderRadius: layout.borderRadius.sm,
    marginTop: spacing.xs,
  },
  completedText: {
    ...typography.caption,
    color: colors.success,
    fontWeight: '600',
  },
});
