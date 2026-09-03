/**
 * Facility Medicine Inventory & Stock Ledger Screen.
 * Allows pharmacists and administrators to inspect current physical stock levels,
 * record stock receipts/inwards, perform auditable stock adjustments,
 * and view immutable stock movement history.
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
  Modal,
  Alert,
  FlatList,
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
  FacilityMedicine,
  MedicineAvailabilityStatus,
  StockTransactionType,
  MedicineStockTransaction,
} from '../../../types/domain';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export const ChemistInventoryScreen: React.FC = () => {
  const facilityId = useSessionStore((state) => state.facilityId) || 'fac_karjat_sdh';
  const userId = useSessionStore((state) => state.userId) || 'usr_chemist_01';
  const userRole = useSessionStore((state) => state.currentRole) || 'chemist';
  const isOnline = useSessionStore((state) => state.isOnline);

  const [facilityName, setFacilityName] = useState('Hospital Pharmacy');
  const [inventory, setInventory] = useState<FacilityMedicine[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<MedicineAvailabilityStatus | 'ALL'>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // Modal State for Stock Adjustment
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [selectedMedicine, setSelectedMedicine] = useState<FacilityMedicine | null>(null);
  const [adjustmentType, setAdjustmentType] = useState<StockTransactionType>('RECEIPT');
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('');
  const [adjustmentNotes, setAdjustmentNotes] = useState('');
  const [isSubmittingAdjustment, setIsSubmittingAdjustment] = useState(false);

  // Modal State for Transaction History
  const [isLedgerModalOpen, setIsLedgerModalOpen] = useState(false);
  const [ledgerTransactions, setLedgerTransactions] = useState<MedicineStockTransaction[]>([]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const fac = await facilityRepository.getById(facilityId);
      if (fac) setFacilityName(fac.name);

      const items = await medicineRepository.listFacilityInventory(facilityId);
      setInventory(items);
    } catch (err) {
      logger.error('ChemistInventoryScreen', 'Failed to load inventory', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [facilityId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredInventory = inventory.filter((item) => {
    if (statusFilter !== 'ALL' && item.availabilityStatus !== statusFilter) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    const name = item.medicine?.genericName.toLowerCase() || '';
    const brand = item.medicine?.brandName?.toLowerCase() || '';
    const cat = item.medicine?.category.toLowerCase() || '';
    return name.includes(q) || brand.includes(q) || cat.includes(q);
  });

  const openAdjustModal = (item: FacilityMedicine, defaultType: StockTransactionType = 'RECEIPT') => {
    setSelectedMedicine(item);
    setAdjustmentType(defaultType);
    setAdjustmentQuantity('');
    setAdjustmentNotes('');
    setIsAdjustModalOpen(true);
  };

  const handleSaveAdjustment = async () => {
    if (!selectedMedicine) return;
    const qty = parseInt(adjustmentQuantity, 10);
    if (isNaN(qty) || qty <= 0) {
      Alert.alert('Invalid Quantity', 'Please enter a valid positive number of units.');
      return;
    }

    const delta = adjustmentType === 'RECEIPT' || adjustmentType === 'RETURN' || adjustmentType === 'TRANSFER_IN'
      ? qty
      : -qty;

    const currentQty = selectedMedicine.quantityOnHand ?? 0;
    if (delta < 0 && Math.abs(delta) > currentQty) {
      Alert.alert('Excess Deduction', `Cannot deduct ${qty} units. Only ${currentQty} units are in stock.`);
      return;
    }

    setIsSubmittingAdjustment(true);
    try {
      const idempotencyKey = `idem_adj_${selectedMedicine.medicineId}_${Date.now()}`;
      await medicineRepository.adjustFacilityStock({
        facilityId,
        medicineId: selectedMedicine.medicineId,
        adjustmentType,
        quantityDelta: delta,
        actorId: userId,
        actorRole: userRole,
        notes: adjustmentNotes,
        idempotencyKey,
      });

      Alert.alert(
        'Stock Updated',
        `Recorded ${adjustmentType} of ${qty} units for ${selectedMedicine.medicine?.genericName}.`
      );

      setIsAdjustModalOpen(false);
      await loadData();
    } catch (err) {
      logger.error('ChemistInventoryScreen', 'Adjustment error', { error: String(err) });
      Alert.alert('Adjustment Failed', String(err));
    } finally {
      setIsSubmittingAdjustment(false);
    }
  };

  const openLedgerModal = async (med?: FacilityMedicine) => {
    setIsLedgerModalOpen(true);
    try {
      const txs = await medicineRepository.getStockTransactions(facilityId, med?.medicineId);
      setLedgerTransactions(txs);
    } catch (err) {
      logger.error('ChemistInventoryScreen', 'Ledger load error', { error: String(err) });
    }
  };

  return (
    <AppShell>
      <AppHeader
        variant="app"
        title="Medicine Inventory"
        subtitle={isOnline ? facilityName : `${facilityName} · Local Device Snapshot`}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadData}>
        {/* Search and Filters */}
        <View style={styles.topSection}>
          <View style={styles.searchBar}>
            <AppIcon name="search" size="xs" color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search medicine, formula, or brand..."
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

          <View style={styles.filterRow}>
            {(['ALL', 'AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK'] as const).map((st) => {
              const isSelected = statusFilter === st;
              let label = 'All';
              if (st === 'AVAILABLE') label = 'In Stock';
              if (st === 'LOW_STOCK') label = 'Low Stock';
              if (st === 'OUT_OF_STOCK') label = 'Out of Stock';

              return (
                <TouchableOpacity
                  key={st}
                  style={[styles.filterChip, isSelected && styles.filterChipActive]}
                  onPress={() => setStatusFilter(st)}
                >
                  <Text style={[styles.filterChipText, isSelected && styles.filterChipTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Global Action Bar */}
        <View style={styles.actionBar}>
          <Text style={styles.countText}>
            Showing {filteredInventory.length} of {inventory.length} Medicines
          </Text>
          <TouchableOpacity style={styles.ledgerButton} onPress={() => openLedgerModal()}>
            <AppIcon name="document" size="xs" color={roleColors.chemist.primary} />
            <Text style={styles.ledgerButtonText}>View Stock Ledger</Text>
          </TouchableOpacity>
        </View>

        {/* Inventory Cards */}
        {filteredInventory.map((item) => {
          const qty = item.quantityOnHand ?? 0;
          const reorder = item.reorderLevel ?? 20;
          let badgeVariant: 'success' | 'warning' | 'error' = 'success';
          if (item.availabilityStatus === 'LOW_STOCK') badgeVariant = 'warning';
          if (item.availabilityStatus === 'OUT_OF_STOCK') badgeVariant = 'error';

          return (
            <View key={item.medicineId} style={styles.medCard}>
              <View style={styles.medHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.medName}>{item.medicine?.genericName}</Text>
                  {item.medicine?.brandName && (
                    <Text style={styles.brandName}>({item.medicine.brandName})</Text>
                  )}
                  <Text style={styles.medMeta}>
                    {item.medicine?.strength} · {item.medicine?.dosageForm} · {item.medicine?.category}
                  </Text>
                </View>
                <StatusBadge
                  label={item.availabilityStatus.replace('_', ' ')}
                  variant={badgeVariant}
                  size="sm"
                />
              </View>

              <View style={styles.stockDetailsRow}>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>Quantity on Hand</Text>
                  <Text style={[styles.stockStatValue, qty <= 0 && { color: colors.error }]}>
                    {qty} Units
                  </Text>
                </View>
                <View style={styles.stockStat}>
                  <Text style={styles.stockStatLabel}>Reorder Level</Text>
                  <Text style={styles.stockStatValue}>{reorder} Units</Text>
                </View>
              </View>

              <View style={styles.cardActions}>
                <AppButton
                  title="+ Receive Stock"
                  variant="outline"
                  size="sm"
                  onPress={() => openAdjustModal(item, 'RECEIPT')}
                />
                <AppButton
                  title="Adjust / Audit"
                  variant="ghost"
                  size="sm"
                  onPress={() => openAdjustModal(item, 'ADJUSTMENT')}
                />
              </View>
            </View>
          );
        })}

        {/* ADJUST STOCK MODAL */}
        <Modal
          visible={isAdjustModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setIsAdjustModalOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Adjust Medicine Stock</Text>
                <TouchableOpacity onPress={() => setIsAdjustModalOpen(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {selectedMedicine && (
                <View style={styles.modalBody}>
                  <Text style={styles.modalMedName}>{selectedMedicine.medicine?.genericName}</Text>
                  <Text style={styles.modalCurrentBalance}>
                    Current Balance: <Text style={{ fontWeight: '700' }}>{selectedMedicine.quantityOnHand} units</Text>
                  </Text>

                  {/* Transaction Type Selector */}
                  <Text style={styles.inputLabel}>Transaction Type</Text>
                  <View style={styles.txTypeGrid}>
                    {(['RECEIPT', 'ADJUSTMENT', 'RETURN', 'EXPIRED', 'DAMAGED'] as const).map((type) => (
                      <TouchableOpacity
                        key={type}
                        style={[styles.txTypeChip, adjustmentType === type && styles.txTypeChipActive]}
                        onPress={() => setAdjustmentType(type)}
                      >
                        <Text style={[styles.txTypeText, adjustmentType === type && styles.txTypeTextActive]}>
                          {type}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {/* Quantity Input */}
                  <AppTextInput
                    label="Quantity to Add / Deduct"
                    placeholder="e.g. 50"
                    keyboardType="numeric"
                    value={adjustmentQuantity}
                    onChangeText={setAdjustmentQuantity}
                  />

                  {/* Notes / Reason */}
                  <AppTextInput
                    label="Reference / Batch / Notes (Optional)"
                    placeholder="e.g. NHM Supply Batch #4829"
                    value={adjustmentNotes}
                    onChangeText={setAdjustmentNotes}
                  />

                  <View style={styles.modalActions}>
                    <AppButton
                      title="Cancel"
                      variant="outline"
                      size="md"
                      style={{ flex: 1 }}
                      onPress={() => setIsAdjustModalOpen(false)}
                    />
                    <AppButton
                      title={isSubmittingAdjustment ? 'Saving...' : 'Update Balance'}
                      variant="primary"
                      size="md"
                      style={{ flex: 1 }}
                      disabled={isSubmittingAdjustment || !adjustmentQuantity}
                      onPress={handleSaveAdjustment}
                    />
                  </View>
                </View>
              )}
            </View>
          </View>
        </Modal>

        {/* TRANSACTION LEDGER MODAL */}
        <Modal
          visible={isLedgerModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setIsLedgerModalOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalCard, { maxHeight: '80%' }]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Facility Stock Ledger</Text>
                <TouchableOpacity onPress={() => setIsLedgerModalOpen(false)}>
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <FlatList
                data={ledgerTransactions}
                keyExtractor={(item) => item.id}
                ListEmptyComponent={
                  <Text style={styles.emptyLedgerText}>No stock transactions recorded yet.</Text>
                }
                renderItem={({ item }) => (
                  <View style={styles.ledgerRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.ledgerMedName}>{item.medicine?.genericName || item.medicineId}</Text>
                      <Text style={styles.ledgerMeta}>
                        {item.transactionType} · {new Date(item.createdAt).toLocaleString()} · {item.actorRole}
                      </Text>
                      {item.notes && <Text style={styles.ledgerNotes}>"{item.notes}"</Text>}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.ledgerQty,
                          item.quantity > 0 ? { color: colors.success } : { color: colors.error },
                        ]}
                      >
                        {item.quantity > 0 ? `+${item.quantity}` : item.quantity}
                      </Text>
                      <Text style={styles.ledgerBalance}>
                        {item.quantityBefore} ➔ {item.quantityAfter}
                      </Text>
                    </View>
                  </View>
                )}
              />
            </View>
          </View>
        </Modal>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  topSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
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
    marginBottom: spacing.xs,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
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
  actionBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  countText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  ledgerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ledgerButtonText: {
    ...typography.caption,
    color: roleColors.chemist.primary,
    fontWeight: '700',
  },
  medCard: {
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
  medHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  medName: {
    ...typography.h4,
    color: colors.textPrimary,
  },
  brandName: {
    ...typography.caption,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  medMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  stockDetailsRow: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    padding: spacing.sm,
    borderRadius: layout.borderRadius.sm,
    marginVertical: spacing.sm,
    justifyContent: 'space-around',
  },
  stockStat: {
    alignItems: 'center',
  },
  stockStatLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  stockStatValue: {
    ...typography.body,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.xs,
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
  modalBody: {
    gap: spacing.sm,
  },
  modalMedName: {
    ...typography.h4,
    color: colors.textPrimary,
  },
  modalCurrentBalance: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  inputLabel: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  txTypeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  txTypeChip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: layout.borderRadius.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  txTypeChipActive: {
    backgroundColor: roleColors.chemist.primary,
    borderColor: roleColors.chemist.primary,
  },
  txTypeText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  txTypeTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  emptyLedgerText: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    padding: spacing.lg,
  },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  ledgerMedName: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  ledgerMeta: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  ledgerNotes: {
    ...typography.caption,
    color: colors.textPrimary,
    fontStyle: 'italic',
  },
  ledgerQty: {
    ...typography.bodySmall,
    fontWeight: '700',
  },
  ledgerBalance: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
});
