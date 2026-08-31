/**
 * Master Facility Network Management Screen for Administrators.
 * View, filter, search, activate/deactivate, and inspect healthcare facilities across all 36 Maharashtra districts.
 * Aligned with Architecture.md §15, PRD.md, and Production Healthcare Facility Specs.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  FlatList,
  ScrollView,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppButton } from '../../../components/AppButton';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppIcon } from '../../../components/icons/AppIcon';
import { IconButton } from '../../../components/icons/IconButton';
import { StatusBadge } from '../../../components/StatusBadge';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { auditEventRepository } from '../../../storage/repositories/auditEventRepository';
import { MAHARASHTRA_DISTRICTS, DistrictReference } from '../../../core/geographicData';
import { useSessionStore } from '../../../core/sessionStore';
import { Facility, FacilityType, FacilityOwnership, FacilityStatus } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'FacilityManagement'>;

export const FacilityManagementScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();
  const currentAdminId = useSessionStore((state) => state.userId) || 'admin_user';

  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [selectedDistrict, setSelectedDistrict] = useState<string>('All');
  const [selectedOwnership, setSelectedOwnership] = useState<FacilityOwnership | 'all'>('all');
  const [selectedStatus, setSelectedStatus] = useState<FacilityStatus | 'all'>('all');
  const [selectedTier, setSelectedTier] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Selected Facility Detail & Status Change Modal
  const [selectedFacility, setSelectedFacility] = useState<Facility | null>(null);
  const [isDetailModalVisible, setIsDetailModalVisible] = useState<boolean>(false);
  const [isStatusChanging, setIsStatusChanging] = useState<boolean>(false);

  // Add Facility Modal State
  const [isAddModalVisible, setIsAddModalVisible] = useState<boolean>(false);
  const [newName, setNewName] = useState<string>('');
  const [newType, setNewType] = useState<FacilityType>('sub_centre');
  const [newOwnership, setNewOwnership] = useState<FacilityOwnership>('government');
  const [newDistrict, setNewDistrict] = useState<DistrictReference>(MAHARASHTRA_DISTRICTS[0]);
  const [newTaluka, setNewTaluka] = useState<string>(MAHARASHTRA_DISTRICTS[0].talukas[0] || 'Default');
  const [newBedCapacity, setNewBedCapacity] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // District Picker Modal
  const [isDistrictPickerVisible, setIsDistrictPickerVisible] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      let [data, liveStats] = await Promise.all([
        facilityRepository.searchFacilities({
          query: searchQuery.trim() || undefined,
          district: selectedDistrict !== 'All' ? selectedDistrict : undefined,
          ownership: selectedOwnership !== 'all' ? selectedOwnership : undefined,
          status: selectedStatus !== 'all' ? selectedStatus : undefined,
          limit: 100,
        }),
        facilityRepository.getStatistics(),
      ]);

      // If local database has only baseline facilities, proactively seed the full 36-district registry
      if (liveStats.total < 105 && searchQuery === '' && selectedDistrict === 'All') {
        logger.info('FacilityManagementScreen', 'Proactively ingesting complete Maharashtra 36-district facility network');
        await facilityRepository.seedDefaultFacilities();
        [data, liveStats] = await Promise.all([
          facilityRepository.searchFacilities({
            query: searchQuery.trim() || undefined,
            district: selectedDistrict !== 'All' ? selectedDistrict : undefined,
            ownership: selectedOwnership !== 'all' ? selectedOwnership : undefined,
            status: selectedStatus !== 'all' ? selectedStatus : undefined,
            limit: 100,
          }),
          facilityRepository.getStatistics(),
        ]);
      }

      let filtered = data;
      if (selectedTier === 'gmc') {
        filtered = data.filter((f) => f.type === 'government_medical_college' || f.type === 'super_specialty_hospital');
      } else if (selectedTier === 'dh') {
        filtered = data.filter((f) => f.type === 'district_hospital' || f.type === 'general_hospital');
      } else if (selectedTier === 'sdh') {
        filtered = data.filter((f) => f.type === 'sub_district_hospital' || f.type === 'chc' || f.type === 'rural_hospital');
      } else if (selectedTier === 'phc') {
        filtered = data.filter((f) => f.type === 'phc' || f.type === 'sub_centre');
      }

      setFacilities(filtered);
      setStats(liveStats);
    } catch (err) {
      logger.error('FacilityManagementScreen', 'Failed to load facilities', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, selectedDistrict, selectedOwnership, selectedStatus, selectedTier]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleStatus = async (facility: Facility) => {
    const nextStatus: FacilityStatus = facility.status === 'active' ? 'temporarily_closed' : 'active';
    setIsStatusChanging(true);
    try {
      const updated: Facility = {
        ...facility,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      };
      await facilityRepository.upsert(updated);

      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_UPDATED_FACILITY_STATUS',
        entityType: 'facilities',
        entityId: facility.id,
        facilityId: facility.id,
        metadata: {
          facilityName: facility.name,
          previousStatus: facility.status,
          newStatus: nextStatus,
        },
      });

      setSelectedFacility(updated);
      await loadData();
      Alert.alert('Status Updated', `${facility.name} operational status updated to: ${nextStatus.replace(/_/g, ' ').toUpperCase()}`);
    } catch (err) {
      Alert.alert('Error', 'Failed to update facility status.');
    } finally {
      setIsStatusChanging(false);
    }
  };

  const handleAddFacility = async () => {
    if (!newName.trim()) {
      Alert.alert('Required', 'Facility name is required.');
      return;
    }

    setIsSaving(true);
    try {
      const slug = newName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 15);
      const id = `fac_${newDistrict.code.toLowerCase()}_${slug}_${Math.floor(1000 + Math.random() * 9000)}`;

      const newFac: Facility = {
        id,
        name: newName.trim(),
        type: newType,
        ownership: newOwnership,
        status: 'active',
        state: 'Maharashtra',
        district: newDistrict.name,
        districtCode: newDistrict.code,
        taluka: newTaluka,
        block: newTaluka,
        address: `${newName.trim()}, ${newTaluka}, ${newDistrict.name}`,
        bedCapacity: newBedCapacity ? parseInt(newBedCapacity, 10) : null,
        sourceName: 'Admin Manual Entry (Zilla Parishad)',
        importedAt: new Date().toISOString(),
        verifiedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await facilityRepository.upsert(newFac);

      await auditEventRepository.logEvent({
        actorId: currentAdminId,
        actorRole: 'admin',
        eventType: 'ADMIN_CREATED_FACILITY',
        entityType: 'facilities',
        entityId: id,
        facilityId: id,
        metadata: {
          facilityName: newFac.name,
          type: newFac.type,
          district: newFac.district,
          taluka: newFac.taluka,
        },
      });

      setIsAddModalVisible(false);
      setNewName('');
      setNewBedCapacity('');
      await loadData();
      Alert.alert('Success', `Facility "${newFac.name}" added to master network.`);
    } catch (err) {
      logger.error('FacilityManagementScreen', 'Failed to add facility', { error: String(err) });
      Alert.alert('Error', 'Could not register facility.');
    } finally {
      setIsSaving(false);
    }
  };

  const getTierVariant = (type: FacilityType): { label: string; variant: 'success' | 'info' | 'warning' | 'neutral' } => {
    switch (type) {
      case 'government_medical_college':
      case 'super_specialty_hospital':
        return { label: 'Tertiary / GMC', variant: 'success' };
      case 'district_hospital':
      case 'general_hospital':
      case 'women_hospital':
        return { label: 'District Hospital', variant: 'info' };
      case 'sub_district_hospital':
      case 'chc':
      case 'rural_hospital':
        return { label: 'Sub-District / CHC', variant: 'warning' };
      default:
        return { label: 'Primary Care / PHC', variant: 'neutral' };
    }
  };

  return (
    <AppShell>
      <AppHeader
        title="Facility Network"
        subtitle="Maharashtra Statewide 36-District Registry"
        onBack={() => navigation.goBack()}
        rightAction={
          <IconButton
            name="add"
            onPress={() => setIsAddModalVisible(true)}
            accessibilityLabel="Add Facility"
          />
        }
      />

      <ScreenContainer scrollable={false}>
        {/* Metric Overview Cards */}
        {stats && (
          <View style={styles.metricsRow}>
            <View style={styles.metricCard}>
              <Text style={styles.metricNumber}>{stats.total}</Text>
              <Text style={styles.metricLabel}>Total Facilities</Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={[styles.metricNumber, { color: colors.success }]}>{stats.activeCount}</Text>
              <Text style={styles.metricLabel}>Active</Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={[styles.metricNumber, { color: colors.primary }]}>{Object.keys(stats.byDistrict).length}</Text>
              <Text style={styles.metricLabel}>Districts Active</Text>
            </View>
            <View style={styles.metricCard}>
              <Text style={[styles.metricNumber, { color: colors.info }]}>
                {(stats.byType['government_medical_college'] || 0) + (stats.byType['super_specialty_hospital'] || 0)}
              </Text>
              <Text style={styles.metricLabel}>Tertiary / GMC</Text>
            </View>
          </View>
        )}

        {/* Filter Controls */}
        <View style={styles.filterContainer}>
          <AppTextInput
            placeholder="Search facility name, code, district..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />

          <View style={styles.controlsRow}>
            {/* District Selector Button */}
            <TouchableOpacity
              style={styles.pickerBtn}
              onPress={() => setIsDistrictPickerVisible(true)}
            >
              <AppIcon name="location" size="xs" color={colors.primary} />
              <Text style={styles.pickerBtnText} numberOfLines={1}>
                {selectedDistrict === 'All' ? 'All Districts' : selectedDistrict}
              </Text>
              <AppIcon name="chevron-down" size="xs" color={colors.textMuted} />
            </TouchableOpacity>

            {/* Ownership Selector */}
            <View style={styles.ownershipToggle}>
              {(['all', 'government', 'private'] as const).map((own) => {
                const active = selectedOwnership === own;
                return (
                  <TouchableOpacity
                    key={own}
                    style={[styles.ownBtn, active && styles.ownBtnActive]}
                    onPress={() => setSelectedOwnership(own)}
                  >
                    <Text style={[styles.ownText, active && styles.ownTextActive]}>
                      {own === 'all' ? 'All' : own === 'government' ? 'Govt' : 'Pvt'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Tier Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tierScroll}>
            {[
              { id: 'all', label: 'All Tiers' },
              { id: 'gmc', label: 'GMC / Super Specialty' },
              { id: 'dh', label: 'District Hospitals' },
              { id: 'sdh', label: 'Sub-District / CHC' },
              { id: 'phc', label: 'PHCs & Sub-Centres' },
            ].map((t) => {
              const active = selectedTier === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.tierPill, active && styles.tierPillActive]}
                  onPress={() => setSelectedTier(t.id)}
                >
                  <Text style={[styles.tierText, active && styles.tierTextActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Status Pills */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tierScroll}>
            {[
              { id: 'all', label: 'All Status' },
              { id: 'active', label: 'Active Only' },
              { id: 'temporarily_closed', label: 'Temporarily Closed' },
            ].map((s) => {
              const active = selectedStatus === s.id;
              return (
                <TouchableOpacity
                  key={s.id}
                  style={[styles.tierPill, active && styles.tierPillActive]}
                  onPress={() => setSelectedStatus(s.id as any)}
                >
                  <Text style={[styles.tierText, active && styles.tierTextActive]}>
                    {s.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Facilities FlatList */}
        {isLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : facilities.length === 0 ? (
          <View style={styles.emptyContainer}>
            <AppIcon name="hospital" size="xl" color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No facilities found</Text>
            <Text style={styles.emptySubtitle}>No records match your search criteria.</Text>
          </View>
        ) : (
          <FlatList
            data={facilities}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const tier = getTierVariant(item.type);
              const isActive = item.status === 'active';
              return (
                <TouchableOpacity
                  style={styles.facilityCard}
                  onPress={() => {
                    setSelectedFacility(item);
                    setIsDetailModalVisible(true);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.cardHeader}>
                    <StatusBadge label={tier.label} variant={tier.variant} />
                    <StatusBadge
                      label={isActive ? 'Active' : 'Unavailable'}
                      variant={isActive ? 'success' : 'error'}
                    />
                  </View>

                  <Text style={styles.facName}>{item.name}</Text>
                  <Text style={styles.facLocation}>
                    {item.taluka ? `${item.taluka} Taluka, ` : ''}{item.district}
                  </Text>

                  <View style={styles.cardFooter}>
                    <Text style={styles.sourceTag}>
                      {item.sourceName?.slice(0, 32) || 'Official Public Health Registry'}
                    </Text>
                    <AppIcon name="chevron-forward" size="sm" color={colors.textMuted} />
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}
      </ScreenContainer>

      {/* Facility Detail & Status Management Modal */}
      <Modal
        visible={isDetailModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsDetailModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            {selectedFacility && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.modalTitle}>Facility Specifications</Text>
                  <TouchableOpacity onPress={() => setIsDetailModalVisible(false)}>
                    <AppIcon name="close" size="sm" color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.detailTitle}>{selectedFacility.name}</Text>
                <Text style={styles.detailSub}>{selectedFacility.address}</Text>

                <View style={styles.detailMetaGrid}>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Facility ID:</Text>
                    <Text style={styles.metaValue}>{selectedFacility.id}</Text>
                  </View>
                  {selectedFacility.facilityCode && (
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Official Code:</Text>
                      <Text style={styles.metaValue}>{selectedFacility.facilityCode}</Text>
                    </View>
                  )}
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Ownership:</Text>
                    <Text style={styles.metaValue}>{selectedFacility.ownership?.toUpperCase()}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Operational Status:</Text>
                    <Text style={[styles.metaValue, { color: selectedFacility.status === 'active' ? colors.success : colors.danger }]}>
                      {selectedFacility.status?.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Bed Capacity:</Text>
                    <Text style={styles.metaValue}>
                      {selectedFacility.bedCapacity ? `${selectedFacility.bedCapacity} sanctioned beds` : 'Not reported'}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Data Source:</Text>
                    <Text style={styles.metaValue}>{selectedFacility.sourceName}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Verification Date:</Text>
                    <Text style={styles.metaValue}>{selectedFacility.verifiedAt?.slice(0, 10) || '2026-08-28'}</Text>
                  </View>
                </View>

                {/* Status Toggle Button */}
                <AppButton
                  title={selectedFacility.status === 'active' ? 'Mark as Temporarily Unavailable' : 'Reactivate Facility'}
                  variant={selectedFacility.status === 'active' ? 'danger' : 'primary'}
                  onPress={() => handleToggleStatus(selectedFacility)}
                  isLoading={isStatusChanging}
                  style={styles.statusToggleBtn}
                />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Add Facility Modal */}
      <Modal
        visible={isAddModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsAddModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Add Healthcare Facility</Text>
              <TouchableOpacity onPress={() => setIsAddModalVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <AppTextInput
                label="Facility Name"
                placeholder="e.g. Karjat Primary Health Centre"
                value={newName}
                onChangeText={setNewName}
              />

              <Text style={styles.fieldLabel}>Facility Tier</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontalSelector}>
                {(['sub_centre', 'phc', 'chc', 'sub_district_hospital', 'district_hospital', 'government_medical_college'] as FacilityType[]).map((t) => (
                  <TouchableOpacity
                    key={t}
                    style={[styles.typeOption, newType === t && styles.typeOptionActive]}
                    onPress={() => setNewType(t)}
                  >
                    <Text style={[styles.typeOptionText, newType === t && styles.typeOptionTextActive]}>
                      {t.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.fieldLabel}>Ownership</Text>
              <View style={styles.ownershipRow}>
                {(['government', 'local_body', 'trust', 'private'] as FacilityOwnership[]).map((own) => (
                  <TouchableOpacity
                    key={own}
                    style={[styles.ownOption, newOwnership === own && styles.ownOptionActive]}
                    onPress={() => setNewOwnership(own)}
                  >
                    <Text style={[styles.ownOptionText, newOwnership === own && styles.ownOptionTextActive]}>
                      {own.replace(/_/g, ' ')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <AppTextInput
                label="Sanctioned Bed Capacity (Optional)"
                placeholder="e.g. 50"
                value={newBedCapacity}
                onChangeText={setNewBedCapacity}
                keyboardType="numeric"
              />

              <AppButton
                title={isSaving ? 'Saving...' : 'Register Facility'}
                onPress={handleAddFacility}
                isLoading={isSaving}
                style={styles.saveBtn}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* District Picker Modal */}
      <Modal
        visible={isDistrictPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsDistrictPickerVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Select District</Text>
              <TouchableOpacity onPress={() => setIsDistrictPickerVisible(false)}>
                <AppIcon name="close" size="sm" color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                style={[styles.districtListItem, selectedDistrict === 'All' && styles.districtListItemActive]}
                onPress={() => {
                  setSelectedDistrict('All');
                  setIsDistrictPickerVisible(false);
                }}
              >
                <Text style={[styles.districtListText, selectedDistrict === 'All' && styles.districtListTextActive]}>
                  All 36 Districts (Statewide)
                </Text>
              </TouchableOpacity>

              {MAHARASHTRA_DISTRICTS.map((d) => (
                <TouchableOpacity
                  key={d.code}
                  style={[styles.districtListItem, selectedDistrict === d.name && styles.districtListItemActive]}
                  onPress={() => {
                    setSelectedDistrict(d.name);
                    setNewDistrict(d);
                    setNewTaluka(d.talukas[0] || 'Default');
                    setIsDistrictPickerVisible(false);
                  }}
                >
                  <Text style={[styles.districtListText, selectedDistrict === d.name && styles.districtListTextActive]}>
                    {d.name} ({d.code}) • {d.divisionId.toUpperCase()} Division
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  metricsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  metricNumber: {
    ...typography.cardHeading,
    fontSize: 18,
    color: colors.textPrimary,
  },
  metricLabel: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  filterContainer: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: '55%',
  },
  pickerBtnText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textPrimary,
    marginHorizontal: 4,
  },
  ownershipToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ownBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
  },
  ownBtnActive: {
    backgroundColor: colors.primary,
  },
  ownText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  ownTextActive: {
    color: colors.surface,
    fontWeight: '700',
  },
  tierScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  tierPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tierPillActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  tierText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  tierTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  emptyTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
    marginTop: spacing.md,
  },
  emptySubtitle: {
    ...typography.bodySecondary,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  listContent: {
    padding: spacing.md,
  },
  facilityCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    ...layout.cardShadow,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  facName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    marginBottom: 2,
  },
  facLocation: {
    ...typography.bodySecondary,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.xs,
  },
  sourceTag: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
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
    maxHeight: '85%',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.sm,
  },
  modalTitle: {
    ...typography.cardHeading,
    color: colors.textPrimary,
  },
  detailTitle: {
    ...typography.displayHeader,
    fontSize: 18,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  detailSub: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  detailMetaGrid: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaLabel: {
    ...typography.caption,
    color: colors.textMuted,
  },
  metaValue: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statusToggleBtn: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  horizontalSelector: {
    marginBottom: spacing.sm,
  },
  typeOption: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    marginRight: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  typeOptionActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  typeOptionText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
  },
  typeOptionTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  ownershipRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  ownOption: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    paddingVertical: spacing.xs,
    alignItems: 'center',
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ownOptionActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  ownOptionText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'capitalize',
  },
  ownOptionTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  saveBtn: {
    marginTop: spacing.md,
  },
  districtListItem: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  districtListItemActive: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.xs,
    borderRadius: layout.borderRadiusSm,
  },
  districtListText: {
    ...typography.bodyMedium,
    color: colors.textPrimary,
  },
  districtListTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
});
