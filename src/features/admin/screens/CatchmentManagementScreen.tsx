/**
 * ASHA Catchment & Operational Jurisdiction Management Screen.
 * Manage village allocations, taluka boundaries, and ASHA workforce distributions across Maharashtra.
 * Aligned with Architecture.md §3, §7, PRD.md §8, and Maharashtra-Wide Geographic Architecture.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  TextInput,
  Alert,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { profileRepository } from '../../../storage/repositories/profileRepository';
import { adminService } from '../../../services/adminService';
import { MAHARASHTRA_DISTRICTS, DistrictReference } from '../../../core/geographicData';
import { useSessionStore } from '../../../core/sessionStore';
import { Profile } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'CatchmentManagement'>;

export const CatchmentManagementScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();
  const isOnline = useSessionStore((state) => state.isOnline);

  const [selectedDistrict, setSelectedDistrict] = useState<DistrictReference>(MAHARASHTRA_DISTRICTS[0]);
  const [selectedTaluka, setSelectedTaluka] = useState<string>(MAHARASHTRA_DISTRICTS[0].talukas[0] || 'All');
  const [ashaWorkers, setAshaWorkers] = useState<Profile[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Reassignment Modal State
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingAsha, setEditingAsha] = useState<Profile | null>(null);
  const [newVillage, setNewVillage] = useState('');
  const [newBlock, setNewBlock] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadWorkers = useCallback(async () => {
    setIsLoading(true);
    try {
      const allAshas = await profileRepository.getByRole('asha');
      setAshaWorkers(allAshas);
    } catch (err) {
      logger.error('CatchmentManagementScreen', 'Failed to load ASHA workers', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkers();
  }, [loadWorkers]);

  const handleSaveCatchment = async () => {
    if (!editingAsha) return;
    if (!newVillage.trim()) {
      Alert.alert('Required', 'Catchment village name is required.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await adminService.assignCatchment(
        editingAsha.id,
        newVillage.trim(),
        newBlock.trim() || undefined
      );

      if (res.success) {
        setIsModalVisible(false);
        setEditingAsha(null);
        await loadWorkers();
        Alert.alert('Success', 'Catchment jurisdiction updated.');
      } else {
        Alert.alert('Failed', res.error || 'Could not update catchment.');
      }
    } catch (err) {
      Alert.alert('Error', String(err));
    } finally {
      setIsSaving(false);
    }
  };

  // Filter ASHA workers by active district/taluka
  const filteredAshas = ashaWorkers.filter((asha) => {
    const catchmentStr = `${asha.assignedCatchment || ''} ${asha.assignedBlock || ''}`.toLowerCase();
    const matchesDistrict = catchmentStr.includes(selectedDistrict.name.toLowerCase()) || ashaWorkers.length <= 5;
    return matchesDistrict;
  });

  return (
    <AppShell>
      <AppHeader
        title="ASHA Catchment Management"
        subtitle={`Operational village jurisdictions in ${selectedDistrict.name}`}
        onBack={() => navigation.goBack()}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadWorkers}>
        {/* District Selector Carousel */}
        <Section>
          <SectionHeader
            title="Maharashtra District Jurisdiction"
            subtitle="Select administrative district to inspect workforce coverage"
          />

          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={MAHARASHTRA_DISTRICTS}
            keyExtractor={(d) => d.code}
            style={{ marginBottom: spacing.sm }}
            renderItem={({ item }) => {
              const isSelected = selectedDistrict.code === item.code;
              return (
                <TouchableOpacity
                  style={[styles.districtChip, isSelected && styles.districtChipSelected]}
                  onPress={() => {
                    setSelectedDistrict(item);
                    if (item.talukas.length > 0) {
                      setSelectedTaluka(item.talukas[0]);
                    }
                  }}
                >
                  <Text style={[styles.districtChipText, isSelected && styles.districtChipTextSelected]}>
                    {item.name}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />

          {/* Taluka Selector */}
          <View style={styles.talukasRow}>
            {selectedDistrict.talukas.slice(0, 6).map((taluka) => {
              const isSelected = selectedTaluka === taluka;
              return (
                <TouchableOpacity
                  key={taluka}
                  style={[styles.talukaChip, isSelected && styles.talukaChipSelected]}
                  onPress={() => setSelectedTaluka(taluka)}
                >
                  <Text style={[styles.talukaChipText, isSelected && styles.talukaChipTextSelected]}>
                    {taluka}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Section>

        {/* Catchment Workforce Allocation List */}
        <Section>
          <SectionHeader
            title="Allocated Catchment Areas"
            subtitle={`${filteredAshas.length} ASHA workers deployed in this jurisdiction`}
          />

          <FlatList
            data={filteredAshas}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
            renderItem={({ item }) => (
              <View style={styles.workerCard}>
                <View style={styles.workerCardLeft}>
                  <View style={styles.workerIconCircle}>
                    <AppIcon name="users" size="sm" color={colors.primaryDark} />
                  </View>
                  <View style={styles.workerDetails}>
                    <View style={styles.workerNameRow}>
                      <Text style={styles.workerName}>{item.name}</Text>
                      <StatusBadge
                        label={(item.status || 'active').toUpperCase()}
                        variant={item.status === 'active' ? 'success' : 'warning'}
                        size="sm"
                      />
                    </View>
                    <Text style={styles.workerIdText}>
                      {item.staffIdentifier || `ID: ${item.id.slice(0, 6)}`} · {item.phone || 'No phone'}
                    </Text>
                    <View style={styles.catchmentBadge}>
                      <AppIcon name="location" size="xs" color={colors.primaryDark} />
                      <Text style={styles.catchmentBadgeText}>
                        Catchment: {item.assignedCatchment || 'Unallocated Field Area'}
                      </Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.reassignButton}
                  onPress={() => {
                    setEditingAsha(item);
                    setNewVillage(item.assignedCatchment || '');
                    setNewBlock(item.assignedBlock || `${selectedTaluka}, ${selectedDistrict.name}`);
                    setIsModalVisible(true);
                  }}
                  disabled={!isOnline}
                >
                  <Text style={styles.reassignButtonText}>Reassign</Text>
                </TouchableOpacity>
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <AppIcon name="location" size="lg" color={colors.textMuted} />
                <Text style={styles.emptyTitle}>No ASHA workers assigned</Text>
                <Text style={styles.emptySub}>
                  No active ASHA workers currently deployed to {selectedDistrict.name}. Use "Add ASHA" from the dashboard to provision staff.
                </Text>
              </View>
            }
          />
        </Section>
      </ScreenContainer>

      {/* Catchment Reassignment Modal */}
      <Modal
        visible={isModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Reassign ASHA Catchment</Text>
              <TouchableOpacity onPress={() => setIsModalVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {editingAsha && (
              <View style={styles.modalWorkerBanner}>
                <Text style={styles.modalWorkerName}>{editingAsha.name}</Text>
                <Text style={styles.modalWorkerId}>{editingAsha.staffIdentifier}</Text>
              </View>
            )}

            <Text style={styles.modalFieldLabel}>Assigned Catchment Village / Locality *</Text>
            <TextInput
              style={styles.modalInput}
              value={newVillage}
              onChangeText={setNewVillage}
              placeholder="e.g. Kashele / Shivajinagar"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.modalFieldLabel}>Taluka & District Scope</Text>
            <TextInput
              style={styles.modalInput}
              value={newBlock}
              onChangeText={setNewBlock}
              placeholder="e.g. Karjat, Raigad"
              placeholderTextColor={colors.textMuted}
            />

            <AppButton
              title="Confirm Reassignment"
              variant="primary"
              size="lg"
              onPress={handleSaveCatchment}
              isLoading={isSaving}
              style={{ marginTop: spacing.md }}
            />
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  districtChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    marginRight: spacing.xs,
  },
  districtChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySubtle,
  },
  districtChipText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
  },
  districtChipTextSelected: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  talukasRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  talukaChip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  talukaChipSelected: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  talukaChipText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  talukaChipTextSelected: {
    ...typography.captionBold,
    color: colors.primaryDark,
  },
  workerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  workerCardLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    flex: 1,
  },
  workerIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  workerDetails: {
    flex: 1,
  },
  workerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  workerName: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  workerIdText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  catchmentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusSm,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  catchmentBadgeText: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 11,
  },
  reassignButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
    marginLeft: spacing.sm,
  },
  reassignButtonText: {
    ...typography.captionBold,
    color: colors.primary,
    fontSize: 11,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
  },
  emptyTitle: {
    ...typography.displayHeader,
    fontSize: 16,
    color: colors.textPrimary,
    marginTop: spacing.md,
  },
  emptySub: {
    ...typography.caption,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xl,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    ...typography.displayHeader,
    fontSize: 18,
    color: colors.textPrimary,
  },
  modalWorkerBanner: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    marginBottom: spacing.md,
  },
  modalWorkerName: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalWorkerId: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  modalFieldLabel: {
    ...typography.captionBold,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    fontSize: 13,
  },
  modalInput: {
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
});
