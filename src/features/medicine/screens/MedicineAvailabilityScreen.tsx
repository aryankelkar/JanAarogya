/**
 * Medicine Availability & Facility Inventory Screen — Version 5.0.
 *
 * Provides real-time and offline cached visibility into facility-level medicine availability,
 * explicit data freshness indicators ("Updated 2 hr ago"), and alternative facility discovery.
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
  RefreshControl,
  Modal,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { SearchBar } from '../../../components/SearchBar';
import { AppIcon } from '../../../components/icons/AppIcon';
import { AppButton } from '../../../components/AppButton';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { medicineAvailabilityService } from '../services/medicineAvailabilityService';
import { MedicineAvailabilitySearchResult } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface MedicineAvailabilityScreenProps {
  onBack?: () => void;
  initialMedicineName?: string;
  initialFacilityId?: string;
}

const CATEGORIES = ['All', 'Hypertension', 'Diabetes', 'Antibiotic', 'Analgesic', 'Maternal'];

export const MedicineAvailabilityScreen: React.FC<MedicineAvailabilityScreenProps> = ({
  onBack,
  initialMedicineName = '',
  initialFacilityId,
}) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState(initialMedicineName);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [results, setResults] = useState<MedicineAvailabilitySearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Alternative Facility Modal State
  const [selectedAlternativeMedicine, setSelectedAlternativeMedicine] = useState<MedicineAvailabilitySearchResult | null>(null);
  const [alternativesList, setAlternativesList] = useState<MedicineAvailabilitySearchResult[]>([]);
  const [isLoadingAlternatives, setIsLoadingAlternatives] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const data = await medicineAvailabilityService.searchMedicines({
        query: searchQuery,
        category: selectedCategory,
        facilityId: initialFacilityId,
      });
      setResults(data);
    } catch (err) {
      logger.error('MedicineAvailabilityScreen', 'Failed to load medicine availability', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [searchQuery, selectedCategory, initialFacilityId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const handleOpenAlternatives = async (item: MedicineAvailabilitySearchResult) => {
    setSelectedAlternativeMedicine(item);
    setIsLoadingAlternatives(true);
    try {
      const alts = await medicineAvailabilityService.findAlternatives(item.medicine.id, item.facilityId);
      setAlternativesList(alts);
    } catch (err) {
      logger.error('MedicineAvailabilityScreen', 'Failed to load alternative facilities', { error: String(err) });
    } finally {
      setIsLoadingAlternatives(false);
    }
  };

  const getStatusBadge = (status: string, isStale: boolean) => {
    let bg = colors.surfaceSubtle;
    let text = colors.textSecondary;
    let label = 'Unknown';

    if (status === 'AVAILABLE') {
      bg = colors.successBg;
      text = colors.successText;
      label = 'In Stock';
    } else if (status === 'LOW_STOCK') {
      bg = colors.warningBg;
      text = colors.warningText;
      label = 'Low Stock';
    } else if (status === 'OUT_OF_STOCK') {
      bg = colors.dangerBg;
      text = colors.dangerText;
      label = 'Out of Stock';
    } else if (status === 'STALE' || isStale) {
      bg = colors.warningBg;
      text = colors.warningText;
      label = 'Stale · Unverified';
    }

    return (
      <View style={[styles.statusBadge, { backgroundColor: bg }]}>
        <Text style={[styles.statusBadgeText, { color: text }]}>{label}</Text>
      </View>
    );
  };

  return (
    <AppShell>
      <AppHeader
        title={t('medicine.availabilityTitle', { defaultValue: 'Medicine Availability' })}
        subtitle="Facility-Level Stock & Dispensary Coordination"
        onBack={onBack}
      />

      <ScreenContainer>
        <View style={styles.container}>
          {/* 1. Search Bar */}
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search generic name (e.g. Amlodipine, Paracetamol)..."
            accessibilityLabel="Search medicines"
          />

          {/* 2. Category Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsContainer}
          >
            {CATEGORIES.map((cat) => {
              const isSelected = selectedCategory === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[styles.chip, isSelected && styles.chipSelected]}
                  onPress={() => setSelectedCategory(cat)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* 3. Availability Results Feed */}
          {isLoading ? (
            <LoadingSkeleton count={4} />
          ) : results.length === 0 ? (
            <EmptyState
              icon="prescription"
              title="No Medicines Found"
              description="No medicine inventory matching your search criteria in registered public health facilities."
            />
          ) : (
            <ScrollView
              showsVerticalScrollIndicator={false}
              refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
              contentContainerStyle={styles.listContent}
            >
              {results.map((item, idx) => (
                <View key={`${item.medicine.id}_${item.facilityId}_${idx}`} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.medName}>
                        {item.medicine.genericName}{' '}
                        <Text style={styles.strengthText}>({item.medicine.strength})</Text>
                      </Text>
                      {item.medicine.brandName ? (
                        <Text style={styles.brandText}>Brand: {item.medicine.brandName}</Text>
                      ) : null}
                    </View>
                    {getStatusBadge(item.status, item.isStale)}
                  </View>

                  <View style={styles.facilityRow}>
                    <AppIcon name="hospital" size="xs" color={colors.primaryDark} />
                    <Text style={styles.facilityName} numberOfLines={1}>
                      {item.facilityName} ({item.facilityBlock})
                    </Text>
                  </View>

                  <View style={styles.footerRow}>
                    <View style={styles.freshnessContainer}>
                      <AppIcon
                        name={item.isStale ? 'warning' : 'check'}
                        size="xs"
                        color={item.isStale ? colors.warningText : colors.textMuted}
                      />
                      <Text style={[styles.freshnessText, item.isStale && { color: colors.warningText }]}>
                        {item.freshnessText}
                      </Text>
                    </View>

                    {item.status === 'OUT_OF_STOCK' || item.status === 'LOW_STOCK' ? (
                      <TouchableOpacity
                        style={styles.altBtn}
                        onPress={() => handleOpenAlternatives(item)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.altBtnText}>Find Alternatives</Text>
                        <AppIcon name="chevron-forward" size="xs" color={colors.primaryDark} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </ScreenContainer>

      {/* Alternative Facilities Modal */}
      <Modal
        visible={Boolean(selectedAlternativeMedicine)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedAlternativeMedicine(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Alternative In-Stock Facilities</Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {selectedAlternativeMedicine?.medicine.genericName} ({selectedAlternativeMedicine?.medicine.strength})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedAlternativeMedicine(null)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {isLoadingAlternatives ? (
              <LoadingSkeleton count={2} />
            ) : alternativesList.length === 0 ? (
              <View style={styles.noAltBox}>
                <AppIcon name="warning" size="md" color={colors.warningText} />
                <Text style={styles.noAltText}>
                  No other registered facilities in this block have confirmed stock for this medicine.
                </Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {alternativesList.map((alt, idx) => (
                  <View key={`alt_${alt.facilityId}_${idx}`} style={styles.altItemCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.altFacName}>{alt.facilityName}</Text>
                      <Text style={styles.altFacMeta}>
                        {alt.facilityBlock}, {alt.facilityDistrict} · {alt.freshnessText}
                      </Text>
                    </View>
                    {getStatusBadge(alt.status, alt.isStale)}
                  </View>
                ))}
              </ScrollView>
            )}

            <AppButton
              title="Close"
              variant="outline"
              size="md"
              onPress={() => setSelectedAlternativeMedicine(null)}
              style={{ marginTop: spacing.md }}
            />
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: spacing.sm,
  },
  chipsContainer: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: 4,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipSelected: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  chipText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  chipTextSelected: {
    color: colors.surface,
  },
  listContent: {
    gap: spacing.sm,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  medName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  strengthText: {
    fontWeight: 'normal',
    color: colors.textSecondary,
    fontSize: 13,
  },
  brandText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
  },
  statusBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
  },
  facilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  facilityName: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
    flex: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.xs,
    marginTop: 4,
  },
  freshnessContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  freshnessText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  altBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  altBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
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
    gap: spacing.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: spacing.sm,
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  noAltBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.xs,
  },
  noAltText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  altItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  altFacName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  altFacMeta: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
});
