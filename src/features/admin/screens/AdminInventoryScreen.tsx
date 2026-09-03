/**
 * Administrator Medicine Inventory Console.
 * Enables health administrators to inspect facility stock levels, perform cross-facility
 * inventory audits, and monitor medicine availability across Maharashtra public health network.
 *
 * Aligned with UI/UX Master Plan, Admin Console §9, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  FlatList,
  Alert,
} from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { medicineRepository } from '../../../storage/repositories/medicineRepository';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { useSessionStore } from '../../../core/sessionStore';
import {
  Facility,
  FacilityMedicine,
  MedicineAvailabilityStatus,
  StockTransactionType,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export const AdminInventoryScreen: React.FC = () => {
  const adminId = useSessionStore((state) => state.userId) || 'admin_user';

  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [inventory, setInventory] = useState<FacilityMedicine[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<MedicineAvailabilityStatus | 'ALL'>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // Facility picker modal
  const [isFacilityModalOpen, setIsFacilityModalOpen] = useState(false);
  const [facilitySearchQuery, setFacilitySearchQuery] = useState('');

  // Stock adjustment modal
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [selectedMedicine, setSelectedMedicine] = useState<FacilityMedicine | null>(null);
  const [adjustmentType, setAdjustmentType] = useState<StockTransactionType>('RECEIPT');
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('');
  const [adjustmentNotes, setAdjustmentNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadFacilities = useCallback(async () => {
    setIsLoading(true);
    try {
      const facList = await facilityRepository.getAll();
      setFacilities(facList);
      if (facList.length > 0 && !selectedFacility) {
        setSelectedFacility(facList[0]);
      }
    } catch (err) {
      logger.error('AdminInventoryScreen', 'Failed to load facilities', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [selectedFacility]);

  const loadFacilityInventory = useCallback(async () => {
    if (!selectedFacility) return;
    try {
      const items = await medicineRepository.listFacilityInventory(selectedFacility.id);
      setInventory(items);
    } catch (err) {
      logger.error('AdminInventoryScreen', 'Failed to load inventory for facility', { error: String(err) });
    }
  }, [selectedFacility]);

  useEffect(() => {
    loadFacilities();
  }, [loadFacilities]);

  useEffect(() => {
    if (selectedFacility) {
      loadFacilityInventory();
    }
  }, [selectedFacility, loadFacilityInventory]);

  const filteredInventory = inventory.filter((item) => {
    if (statusFilter !== 'ALL' && item.availabilityStatus !== statusFilter) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    const name = item.medicine?.genericName.toLowerCase() || '';
    const brand = item.medicine?.brandName?.toLowerCase() || '';
    return name.includes(q) || brand.includes(q);
  });

  const handleSaveAdjustment = async () => {
    if (!selectedFacility || !selectedMedicine) return;
    const qty = parseInt(adjustmentQuantity, 10);
    if (isNaN(qty) || qty <= 0) {
      Alert.alert('Invalid Quantity', 'Please enter a valid positive number of units.');
      return;
    }

    const delta = adjustmentType === 'RECEIPT' || adjustmentType === 'RETURN' || adjustmentType === 'TRANSFER_IN'
      ? qty
      : -qty;

    setIsSubmitting(true);
    try {
      await medicineRepository.adjustFacilityStock({
        facilityId: selectedFacility.id,
        medicineId: selectedMedicine.medicineId,
        adjustmentType,
        quantityDelta: delta,
        actorId: adminId,
        actorRole: 'admin',
        notes: adjustmentNotes,
      });

      Alert.alert('Stock Updated', `Successfully recorded ${adjustmentType} of ${qty} units.`);
      setIsAdjustModalOpen(false);
      await loadFacilityInventory();
    } catch (err) {
      logger.error('AdminInventoryScreen', 'Adjustment error', { error: String(err) });
      Alert.alert('Adjustment Failed', String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AppShell>
      <AppHeader variant="page" title="Facility Pharmacy Inventory" />

      <ScreenContainer refreshing={isLoading} onRefresh={loadFacilityInventory}>
        {/* Facility Selector Header */}
        <View style={styles.facilitySelectorCard}>
          <Text style={styles.selectorLabel}>Select Facility for Inventory Audit</Text>
          <TouchableOpacity style={styles.facilityButton} onPress={() => setIsFacilityModalOpen(true)}>
            <View>
              <Text style={styles.facilityButtonTitle}>{selectedFacility?.name || 'Select Facility'}</Text>
              <Text style={styles.facilityButtonSubtitle}>
                {selectedFacility?.type.toUpperCase()} · {selectedFacility?.block}, {selectedFacility?.district}
              </Text>
            </View>
            <AppIcon name="chevron-down" size="xs" color={colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Search & Status Filters */}
        <View style={styles.filterSection}>
          <View style={styles.searchBar}>
            <AppIcon name="search" size="xs" color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search medicine catalog..."
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <View style={styles.chipRow}>
            {(['ALL', 'AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'] as const).map((st) => (
              <TouchableOpacity
                key={st}
                style={[styles.filterChip, statusFilter === st && styles.filterChipActive]}
                onPress={() => setStatusFilter(st)}
              >
                <Text style={[styles.filterChipText, statusFilter === st && styles.filterChipTextActive]}>
                  {st.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Stock List */}
        <View style={styles.listContainer}>
          {filteredInventory.map((item) => {
            const qty = item.quantityOnHand ?? 0;
            let badgeVariant: 'success' | 'warning' | 'error' = 'success';
            if (item.availabilityStatus === 'LOW_STOCK') badgeVariant = 'warning';
            if (item.availabilityStatus === 'OUT_OF_STOCK') badgeVariant = 'error';

            return (
              <View key={item.medicineId} style={styles.medCard}>
                <View style={styles.medHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.medName}>{item.medicine?.genericName}</Text>
                    <Text style={styles.medMeta}>
                      {item.medicine?.strength} · {item.medicine?.dosageForm} · {item.medicine?.category}
                    </Text>
                  </View>
                  <StatusBadge label={item.availabilityStatus.replace('_', ' ')} variant={badgeVariant} size="sm" />
                </View>

                <View style={styles.statRow}>
                  <Text style={styles.statText}>
                    On Hand: <Text style={{ fontWeight: '700' }}>{qty} Units</Text>
                  </Text>
                  <Text style={styles.statText}>Reorder Level: {item.reorderLevel ?? 20} Units</Text>
                </View>

                <View style={styles.cardActions}>
                  <AppButton
                    title="Audit / Add Stock"
                    variant="outline"
                    size="sm"
                    onPress={() => {
                      setSelectedMedicine(item);
                      setAdjustmentType('RECEIPT');
                      setAdjustmentQuantity('');
                      setAdjustmentNotes('');
                      setIsAdjustModalOpen(true);
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>

        {/* Facility Modal */}
        <Modal visible={isFacilityModalOpen} transparent animationType="slide" onRequestClose={() => setIsFacilityModalOpen(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Choose Facility</Text>
                <TouchableOpacity onPress={() => setIsFacilityModalOpen(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <TextInput
                style={styles.modalSearch}
                placeholder="Filter by facility name or taluka..."
                value={facilitySearchQuery}
                onChangeText={setFacilitySearchQuery}
              />

              <FlatList
                data={facilities.filter(
                  (f) =>
                    !facilitySearchQuery ||
                    f.name.toLowerCase().includes(facilitySearchQuery.toLowerCase()) ||
                    f.block.toLowerCase().includes(facilitySearchQuery.toLowerCase())
                )}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[styles.facilityItem, selectedFacility?.id === item.id && styles.facilityItemActive]}
                    onPress={() => {
                      setSelectedFacility(item);
                      setIsFacilityModalOpen(false);
                    }}
                  >
                    <Text style={styles.facilityItemName}>{item.name}</Text>
                    <Text style={styles.facilityItemMeta}>
                      {item.type.toUpperCase()} · {item.block}
                    </Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          </View>
        </Modal>

        {/* Adjust Stock Modal */}
        <Modal visible={isAdjustModalOpen} transparent animationType="fade" onRequestClose={() => setIsAdjustModalOpen(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Admin Stock Adjustment</Text>
                <TouchableOpacity onPress={() => setIsAdjustModalOpen(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {selectedMedicine && (
                <View style={{ gap: spacing.sm }}>
                  <Text style={styles.medName}>{selectedMedicine.medicine?.genericName}</Text>
                  <Text style={styles.statText}>Facility: {selectedFacility?.name}</Text>
                  <Text style={styles.statText}>Current Stock: {selectedMedicine.quantityOnHand} units</Text>

                  <AppTextInput
                    label="Units to Add / Deduct"
                    keyboardType="numeric"
                    placeholder="e.g. 100"
                    value={adjustmentQuantity}
                    onChangeText={setAdjustmentQuantity}
                  />

                  <AppTextInput
                    label="Administrative Audit Notes"
                    placeholder="e.g. District Warehouse replenishment allocation"
                    value={adjustmentNotes}
                    onChangeText={setAdjustmentNotes}
                  />

                  <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                    <AppButton title="Cancel" variant="outline" size="md" style={{ flex: 1 }} onPress={() => setIsAdjustModalOpen(false)} />
                    <AppButton
                      title={isSubmitting ? 'Updating...' : 'Commit Stock'}
                      variant="primary"
                      size="md"
                      style={{ flex: 1 }}
                      disabled={isSubmitting || !adjustmentQuantity}
                      onPress={handleSaveAdjustment}
                    />
                  </View>
                </View>
              )}
            </View>
          </View>
        </Modal>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  facilitySelectorCard: {
    backgroundColor: colors.surface,
    margin: spacing.md,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  selectorLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  facilityButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  facilityButtonTitle: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  facilityButtonSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  filterSection: {
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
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
    marginBottom: spacing.xs,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    color: colors.textPrimary,
    padding: 0,
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  filterChip: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: layout.borderRadius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  listContainer: {
    paddingHorizontal: spacing.md,
  },
  medCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: spacing.sm,
  },
  medHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  medName: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  medMeta: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: spacing.xs,
  },
  statText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  cardActions: {
    alignItems: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.xs,
    marginTop: spacing.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadius.lg,
    padding: spacing.lg,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.textPrimary,
  },
  modalSearch: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  facilityItem: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  facilityItemActive: {
    backgroundColor: colors.surfaceHighlight,
  },
  facilityItemName: {
    ...typography.body,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  facilityItemMeta: {
    ...typography.caption,
    color: colors.textSecondary,
  },
});
