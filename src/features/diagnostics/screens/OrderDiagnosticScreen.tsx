/**
 * Order Diagnostic Test Screen — Version 5.0.
 *
 * Allows clinicians and frontline ASHA workers to search diagnostic tests,
 * discover capable facilities, and route orders with clinical indications.
 *
 * Aligned with Design.md §14, PRD.md §14, and Functional Completion 6.1 Specs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
} from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { SearchBar } from '../../../components/SearchBar';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { LoadingSkeleton } from '../../../components/layout/StateViews';
import { diagnosticService } from '../services/diagnosticService';
import { DiagnosticTest, FacilityDiagnostic, Patient } from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface OrderDiagnosticScreenProps {
  patient: Patient;
  encounterId?: string;
  referralId?: string;
  onBack: () => void;
  onOrderCreated?: () => void;
}

const CATEGORIES = ['All', 'laboratory', 'radiology', 'cardiology', 'point_of_care'];

export const OrderDiagnosticScreen: React.FC<OrderDiagnosticScreenProps> = ({
  patient,
  encounterId,
  referralId,
  onBack,
  onOrderCreated,
}) => {
  const userId = useSessionStore((state) => state.userId) || 'clinician_local';
  const userFacility = useSessionStore((state) => state.facilityId) || 'fac_khandas_phc';

  const [tests, setTests] = useState<DiagnosticTest[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  // Selected Test & Destination Facility State
  const [selectedTest, setSelectedTest] = useState<DiagnosticTest | null>(null);
  const [capableFacilities, setCapableFacilities] = useState<FacilityDiagnostic[]>([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('');
  const [clinicalIndication, setClinicalIndication] = useState('');
  const [urgency, setUrgency] = useState<'routine' | 'urgent' | 'emergency'>('routine');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadTests = useCallback(async () => {
    try {
      const all = await diagnosticService.getCatalog();
      setTests(all);
    } catch (err) {
      logger.error('OrderDiagnosticScreen', 'Failed to load catalog', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTests();
  }, [loadTests]);

  const handleSelectTest = async (test: DiagnosticTest) => {
    setSelectedTest(test);
    try {
      const facs = await diagnosticService.findCapableFacilities(test.id);
      setCapableFacilities(facs);
      if (facs.length > 0) {
        setSelectedFacilityId(facs[0].facilityId);
      } else {
        setSelectedFacilityId('fac_karjat_sdh'); // Default referral hospital
      }
    } catch (err) {
      logger.error('OrderDiagnosticScreen', 'Failed to fetch capable facilities', { error: String(err) });
      setSelectedFacilityId('fac_karjat_sdh');
    }
  };

  const handleCreateOrder = async () => {
    if (!selectedTest) {
      Alert.alert('Selection Required', 'Please select a diagnostic test to order.');
      return;
    }
    if (!clinicalIndication.trim()) {
      Alert.alert('Clinical Indication Required', 'Please enter a clinical reason / indication for this test.');
      return;
    }

    setIsSubmitting(true);
    try {
      await diagnosticService.orderTest({
        patientId: patient.id,
        encounterId,
        referralId,
        testId: selectedTest.id,
        testName: selectedTest.name,
        orderedBy: userId,
        orderingFacilityId: userFacility,
        destinationFacilityId: selectedFacilityId || 'fac_karjat_sdh',
        clinicalIndication: clinicalIndication.trim(),
        urgency,
      });

      Alert.alert(
        'Diagnostic Test Ordered',
        `Successfully scheduled ${selectedTest.name} for ${patient.demographics.firstName}. Order has been attached to the longitudinal record and queued for synchronization.`,
        [{ text: 'OK', onPress: onOrderCreated || onBack }]
      );
    } catch (err) {
      logger.error('OrderDiagnosticScreen', 'Order creation failed', { error: String(err) });
      Alert.alert('Error', 'Could not create diagnostic order. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredTests = tests.filter((t) => {
    const matchesCat = selectedCategory === 'All' || t.category.toLowerCase() === selectedCategory.toLowerCase();
    const matchesSearch = !searchQuery || t.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <AppShell>
      <AppHeader
        title="Order Diagnostic Test"
        subtitle={`Patient: ${patient.demographics.firstName} ${patient.demographics.lastName} (${patient.patientIdentifier || 'ID Pending'})`}
        onBack={onBack}
      />

      <ScreenContainer scrollable={false} hasStickyBottom style={{ flex: 1 }}>
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
          {/* Step 1: Test Selection */}
          <Text style={styles.sectionTitle}>1. Select Diagnostic Test</Text>

          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search test name (e.g. CBC, HbA1c, Ultrasound)..."
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat}
                style={[styles.chip, selectedCategory === cat && styles.chipActive]}
                onPress={() => setSelectedCategory(cat)}
              >
                <Text style={[styles.chipText, selectedCategory === cat && styles.chipTextActive]}>
                  {cat.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {isLoading ? (
            <LoadingSkeleton count={3} />
          ) : (
            <View style={styles.testsGrid}>
              {filteredTests.map((test) => {
                const isSelected = selectedTest?.id === test.id;
                return (
                  <TouchableOpacity
                    key={test.id}
                    style={[styles.testCard, isSelected && styles.testCardSelected]}
                    onPress={() => handleSelectTest(test)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={styles.testCardLeft}>
                      <View style={[styles.iconBox, isSelected && { backgroundColor: colors.primaryDark }]}>
                        <AppIcon
                          name={test.category === 'radiology' ? 'hospital' : 'medical'}
                          size="xs"
                          color={isSelected ? colors.surface : colors.primaryDark}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.testName, isSelected && styles.testNameSelected]}>
                          {test.name}
                        </Text>
                        <Text style={styles.testMeta}>
                          {test.category.toUpperCase()} · SLA: {test.standardTurnaroundHours}h · {test.sampleType ? `Sample: ${test.sampleType}` : 'Non-invasive'}
                        </Text>
                      </View>
                    </View>
                    {isSelected ? <AppIcon name="check" size="xs" color={colors.primaryDark} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Step 2: Order Configuration (If Test Selected) */}
          {selectedTest ? (
            <View style={styles.configSection}>
              <Text style={styles.sectionTitle}>2. Diagnostic Routing & Indication</Text>

              <Text style={styles.inputLabel}>Destination Laboratory / Hospital</Text>
              <View style={styles.facilitySelectContainer}>
                {capableFacilities.length > 0 ? (
                  capableFacilities.map((f) => (
                    <TouchableOpacity
                      key={f.facilityId}
                      style={[
                        styles.facOption,
                        selectedFacilityId === f.facilityId && styles.facOptionSelected,
                      ]}
                      onPress={() => setSelectedFacilityId(f.facilityId)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.facName}>{f.facilityName || f.facilityId}</Text>
                        <Text style={styles.facDetails}>
                          Estimated Turnaround: {f.estimatedTurnaroundHours}h · {f.priceInr === 0 ? 'Free (Govt)' : `₹${f.priceInr}`}
                        </Text>
                      </View>
                      {selectedFacilityId === f.facilityId ? (
                        <AppIcon name="check" size="xs" color={colors.primaryDark} />
                      ) : null}
                    </TouchableOpacity>
                  ))
                ) : (
                  <View style={styles.defaultFacCard}>
                    <Text style={styles.facName}>Karjat Sub-District Hospital (SDH)</Text>
                    <Text style={styles.facDetails}>Government Sub-District Diagnostic Centre · Free Public Health Service</Text>
                  </View>
                )}
              </View>

              <Text style={styles.inputLabel}>Clinical Indication / Reason for Investigation *</Text>
              <AppTextInput
                value={clinicalIndication}
                onChangeText={setClinicalIndication}
                placeholder="e.g. Severe fatigue and pallor, suspected microcytic hypochromic anemia..."
                multiline
                numberOfLines={3}
                style={{ height: 75, textAlignVertical: 'top' }}
              />

              <Text style={styles.inputLabel}>Investigation Urgency</Text>
              <View style={styles.urgencyRow}>
                {(['routine', 'urgent', 'emergency'] as const).map((u) => (
                  <TouchableOpacity
                    key={u}
                    style={[
                      styles.urgencyBtn,
                      urgency === u && styles.urgencyBtnActive,
                      u === 'emergency' && urgency === u && { backgroundColor: colors.dangerBg, borderColor: colors.danger },
                    ]}
                    onPress={() => setUrgency(u)}
                  >
                    <Text
                      style={[
                        styles.urgencyBtnText,
                        urgency === u && styles.urgencyBtnTextActive,
                        u === 'emergency' && urgency === u && { color: colors.dangerText },
                      ]}
                    >
                      {u.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}

          <View style={{ height: 40 }} />
        </ScrollView>

        <View style={styles.footer}>
          <AppButton
            title={isSubmitting ? 'Placing Order...' : 'Confirm Diagnostic Order'}
            size="lg"
            disabled={!selectedTest || isSubmitting}
            isLoading={isSubmitting}
            onPress={handleCreateOrder}
          />
        </View>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.md,
  },
  sectionTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  chipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.surface,
  },
  testsGrid: {
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  testCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  testCardSelected: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
  },
  testCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  testName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  testNameSelected: {
    color: colors.primaryDark,
  },
  testMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  configSection: {
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs,
  },
  inputLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
  facilitySelectContainer: {
    gap: 6,
  },
  facOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  facOptionSelected: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
  },
  defaultFacCard: {
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  facName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  facDetails: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  urgencyRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  urgencyBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceSubtle,
  },
  urgencyBtnActive: {
    borderColor: colors.primaryDark,
    backgroundColor: colors.primarySubtle,
  },
  urgencyBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  urgencyBtnTextActive: {
    color: colors.primaryDark,
  },
  footer: {
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
});
