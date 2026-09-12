/**
 * Chemist Operations & Dispensing Console — Dashboard Screen.
 * Displays authoritative facility prescription queue, low-stock inventory alerts,
 * partial dispensations requiring fulfillment, and quick-dispense workflows.
 *
 * Aligned with UI/UX Master Plan, Pharmacy Operations, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppButton } from '../../../components/AppButton';
import { useSessionStore } from '../../../core/sessionStore';
import { dispensingRepository } from '../../../storage/repositories/dispensingRepository';
import { prescriptionRepository } from '../../../storage/repositories/prescriptionRepository';
import { medicineRepository } from '../../../storage/repositories/medicineRepository';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { ChemistTabParamList } from '../../../types/navigation';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { useTranslation } from 'react-i18next';
import { logger } from '../../../core/logger';

type ChemistNavProp = BottomTabNavigationProp<ChemistTabParamList, 'ChemistDashboard'>;

export const ChemistDashboardScreen: React.FC = () => {
  const navigation = useNavigation<ChemistNavProp>();
  const { t } = useTranslation();

  const userName = useSessionStore((state) => state.userName) || 'Pharmacist';
  const facilityId = useSessionStore((state) => state.facilityId) || 'fac_karjat_sdh';

  const [facilityName, setFacilityName] = useState('Healthcare Facility');
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [outOfStockCount, setOutOfStockCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'PENDING' | 'PARTIALLY_DISPENSED' | 'DISPENSED'>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      // 1. Fetch Facility Details
      const fac = await facilityRepository.getById(facilityId);
      if (fac) {
        setFacilityName(fac.name);
      }

      // 2. Fetch Prescriptions for Facility
      const rxList = await dispensingRepository.getPrescriptionsForFacility(facilityId);
      setPrescriptions(rxList);

      // 3. Fetch Stock Counts
      const inventory = await medicineRepository.listFacilityInventory(facilityId);
      const low = inventory.filter((i) => i.availabilityStatus === 'LOW_STOCK').length;
      const out = inventory.filter((i) => i.availabilityStatus === 'OUT_OF_STOCK').length;
      setLowStockCount(low);
      setOutOfStockCount(out);
    } catch (err) {
      logger.error('ChemistDashboardScreen', 'Failed to load dashboard data', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [facilityId]);

  useEffect(() => {
    loadData();
    const unsubDisp = dispensingRepository.subscribe(() => {
      loadData();
    });
    const unsubRx = prescriptionRepository.subscribe(() => {
      loadData();
    });
    const unsubscribeFocus = navigation.addListener('focus', () => {
      loadData();
    });
    return () => {
      unsubDisp();
      unsubRx();
      unsubscribeFocus();
    };
  }, [loadData, navigation]);

  // Derived Metrics
  const pendingCount = prescriptions.filter((p) => p.fulfillment?.overallStatus === 'PENDING').length;
  const partialCount = prescriptions.filter((p) => p.fulfillment?.overallStatus === 'PARTIALLY_DISPENSED').length;

  // Filtered Queue
  const filteredPrescriptions = prescriptions.filter((p) => {
    const status = p.fulfillment?.overallStatus || 'PENDING';
    if (activeFilter !== 'ALL' && status !== activeFilter) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    const patientName = `${p.patient?.demographics?.firstName || ''} ${p.patient?.demographics?.lastName || ''}`.toLowerCase();
    const patientId = (p.patient?.patientIdentifier || p.patient?.id || '').toLowerCase();
    const village = (p.patient?.demographics?.village || '').toLowerCase();
    return patientName.includes(q) || patientId.includes(q) || village.includes(q);
  });

  return (
    <AppShell>
      <AppHeader
        variant="app"
        title="Pharmacy & Dispensing"
        subtitle={`${userName} · ${facilityName}`}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadData}>
        {/* SECTION 1: Metrics Overview Grid */}
        <View style={styles.metricsContainer}>
          <View style={styles.metricsRow}>
            <View style={[styles.metricCard, { borderLeftColor: colors.warning }]}>
              <Text style={styles.metricValue}>{pendingCount}</Text>
              <Text style={styles.metricLabel}>{t('pharmacy.pendingPrescriptions') || 'Pending Rx'}</Text>
            </View>
            <View style={[styles.metricCard, { borderLeftColor: colors.info }]}>
              <Text style={styles.metricValue}>{partialCount}</Text>
              <Text style={styles.metricLabel}>{t('pharmacy.partialFulfillments') || 'Partial Dispenses'}</Text>
            </View>
          </View>
          <View style={styles.metricsRow}>
            <TouchableOpacity
              style={[styles.metricCard, { borderLeftColor: colors.warningText }]}
              onPress={() => navigation.navigate('ChemistInventory')}
            >
              <Text style={styles.metricValue}>{lowStockCount}</Text>
              <Text style={styles.metricLabel}>{t('pharmacy.lowStockMedicines') || 'Low Stock Alerts'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.metricCard, { borderLeftColor: colors.error }]}
              onPress={() => navigation.navigate('ChemistInventory')}
            >
              <Text style={[styles.metricValue, { color: colors.error }]}>{outOfStockCount}</Text>
              <Text style={styles.metricLabel}>{t('pharmacy.outOfStockMedicines') || 'Out of Stock'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* SECTION 2: Queue Filter & Search */}
        <View style={styles.queueHeaderSection}>
          <View style={styles.titleRow}>
            <Text style={styles.sectionTitle}>{t('pharmacy.queueTitle') || "Today's Prescription Queue"}</Text>
            <StatusBadge label={`${filteredPrescriptions.length} Records`} variant="neutral" size="sm" />
          </View>

          <View style={styles.searchBar}>
            <AppIcon name="search" size="xs" color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search patient, ID, or village..."
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <AppIcon name="close" size="xs" color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          {/* Filter Chips */}
          <View style={styles.filterRow}>
            {(['ALL', 'PENDING', 'PARTIALLY_DISPENSED', 'DISPENSED'] as const).map((filter) => {
              const isSelected = activeFilter === filter;
              let label = 'All';
              if (filter === 'PENDING') label = 'Pending';
              if (filter === 'PARTIALLY_DISPENSED') label = 'Partial';
              if (filter === 'DISPENSED') label = 'Dispensed';

              return (
                <TouchableOpacity
                  key={filter}
                  style={[styles.filterChip, isSelected && styles.filterChipActive]}
                  onPress={() => setActiveFilter(filter)}
                >
                  <Text style={[styles.filterChipText, isSelected && styles.filterChipTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* SECTION 3: Prescriptions List */}
        {filteredPrescriptions.length === 0 ? (
          <View style={styles.emptyCard}>
            <AppIcon name="medical" size="lg" color={colors.textSecondary} />
            <Text style={styles.emptyTitle}>No prescriptions found</Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery ? 'No records match your search query.' : 'All prescriptions for this hospital have been fulfilled.'}
            </Text>
          </View>
        ) : (
          filteredPrescriptions.map((rx) => {
            const overallStatus = rx.fulfillment?.overallStatus || 'PENDING';
            let badgeVariant: 'warning' | 'info' | 'success' = 'warning';
            let statusLabel = 'Pending Dispense';
            if (overallStatus === 'PARTIALLY_DISPENSED') {
              badgeVariant = 'info';
              statusLabel = 'Partially Dispensed';
            } else if (overallStatus === 'DISPENSED') {
              badgeVariant = 'success';
              statusLabel = 'Fully Dispensed';
            }

            const pName = `${rx.patient?.demographics?.firstName || ''} ${rx.patient?.demographics?.lastName || ''}`.trim() || 'Patient';
            const pId = rx.patient?.patientIdentifier || rx.patientId;
            const village = rx.patient?.demographics?.village || 'Village';
            const age = rx.patient?.demographics?.age;
            const gender = rx.patient?.demographics?.gender;
            const itemsCount = rx.items?.length || 0;

            return (
              <View key={rx.id} style={styles.prescriptionCard}>
                <View style={styles.cardHeader}>
                  <View>
                    <Text style={styles.patientName}>{pName}</Text>
                    <Text style={styles.patientMeta}>
                      {pId} · {age ? `${age}y` : ''} {gender ? `· ${gender}` : ''} · {village}
                    </Text>
                  </View>
                  <StatusBadge label={statusLabel} variant={badgeVariant} size="sm" />
                </View>

                {/* Medication summary */}
                <View style={styles.medicineSummary}>
                  <Text style={styles.medicineCountText}>
                    {itemsCount} Prescribed Medicine{itemsCount !== 1 ? 's' : ''}:
                  </Text>
                  {rx.items?.map((item: any, idx: number) => (
                    <Text key={idx} style={styles.medicineItemText}>
                      • {item.medicineName} ({item.dosage}) — {item.frequency}, {item.durationDays} days
                    </Text>
                  ))}
                </View>

                {/* Actions */}
                <View style={styles.cardFooter}>
                  <AppButton
                    title={overallStatus === 'DISPENSED' ? 'View Record' : 'Dispense Medication'}
                    variant={overallStatus === 'DISPENSED' ? 'outline' : 'primary'}
                    size="sm"
                    onPress={() =>
                      navigation.navigate('ChemistDispensing', {
                        prescriptionId: rx.id,
                        patientId: rx.patientId,
                      })
                    }
                  />
                </View>
              </View>
            );
          })
        )}
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  metricsContainer: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  metricValue: {
    ...typography.h2,
    color: colors.textPrimary,
  },
  metricLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.xxs,
  },
  queueHeaderSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: layout.borderRadius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    color: colors.textPrimary,
    padding: 0,
  },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: layout.borderRadius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  filterChipActive: {
    backgroundColor: roleColors.chemist.primary,
    borderColor: roleColors.chemist.primary,
  },
  filterChipText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  emptyCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginVertical: spacing.lg,
    padding: spacing.xl,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    ...typography.h4,
    color: colors.textPrimary,
    marginTop: spacing.sm,
  },
  emptySubtitle: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xxs,
  },
  prescriptionCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    paddingBottom: spacing.sm,
  },
  patientName: {
    ...typography.h4,
    color: colors.textPrimary,
  },
  patientMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  medicineSummary: {
    paddingVertical: spacing.sm,
  },
  medicineCountText: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: spacing.xxs,
  },
  medicineItemText: {
    ...typography.caption,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.sm,
    alignItems: 'flex-end',
  },
});
