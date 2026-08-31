/**
 * Searchable Patient Registry List Screen for ASHA Field Operations.
 * Displays compact, highly scannable patient rows with quick search, village filter chips, care gap indicators, and one-tap registration CTA.
 * Aligned with Design.md §4, PRD.md §9, and ASHA Field UX Standards.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { PatientCard } from '../../../components/PatientCard';
import { SearchBar } from '../../../components/SearchBar';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { patientRepository, careGapRepository } from '../../../storage';
import { Patient, CareGap } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface PatientListScreenProps {
  onSelectPatient: (patient: Patient) => void;
  onNavigateToRegister: () => void;
}

export const PatientListScreen: React.FC<PatientListScreenProps> = ({
  onSelectPatient,
  onNavigateToRegister,
}) => {
  const { t } = useTranslation();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [careGaps, setCareGaps] = useState<CareGap[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVillage, setSelectedVillage] = useState<string>('All');
  const [activeCohortFilter, setActiveCohortFilter] = useState<'all' | 'needs_attention' | 'recent'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [list, gaps] = await Promise.all([
        patientRepository.getAll(),
        careGapRepository.getActiveGaps().catch(() => []),
      ]);
      setPatients(list);
      setCareGaps(gaps);
    } catch (err) {
      logger.error('PatientListScreen', 'Failed to load patients', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    const unsubscribe = patientRepository.subscribe(() => {
      logger.info('PatientListScreen', 'Received patient change event, refreshing list');
      loadData();
    });

    return () => {
      unsubscribe();
    };
  }, [loadData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  // Map patient IDs to active care gap type
  const patientGapMap = useMemo(() => {
    const map = new Map<string, 'missed_followup' | 'stalled_referral' | 'high_risk'>();
    for (const g of careGaps) {
      if (g.type === 'missed_followup') {
        map.set(g.patientId, 'missed_followup');
      } else if (g.type === 'stalled_referral' && !map.has(g.patientId)) {
        map.set(g.patientId, 'stalled_referral');
      } else if (g.type === 'overdue_triage' && !map.has(g.patientId)) {
        map.set(g.patientId, 'high_risk');
      }
    }
    return map;
  }, [careGaps]);

  // Extract unique villages for quick filter chips
  const villageList = useMemo(() => {
    const set = new Set<string>();
    patients.forEach((p) => {
      if (p.demographics.village) {
        set.add(p.demographics.village.trim());
      }
    });
    return ['All', ...Array.from(set)];
  }, [patients]);

  const filteredPatients = useMemo(() => {
    const now = Date.now();
    const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;

    return patients.filter((p) => {
      // 1. Cohort Filter
      if (activeCohortFilter === 'needs_attention') {
        if (!patientGapMap.has(p.id)) return false;
      } else if (activeCohortFilter === 'recent') {
        const created = p.createdAt ? new Date(p.createdAt).getTime() : 0;
        const updated = p.updatedAt ? new Date(p.updatedAt).getTime() : 0;
        if (created < sevenDaysAgo && updated < sevenDaysAgo) return false;
      }

      // 2. Village Filter
      const matchesVillage =
        selectedVillage === 'All' || p.demographics.village?.trim() === selectedVillage;
      if (!matchesVillage) return false;

      // 3. Search Query
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;

      const fullName = `${p.demographics.firstName} ${p.demographics.lastName}`.toLowerCase();
      const village = p.demographics.village?.toLowerCase() || '';
      const phone = p.demographics.contactNumber?.toLowerCase() || '';
      const abha = p.demographics.abhaId?.toLowerCase() || '';
      const pid = (p.patientIdentifier || p.id).toLowerCase();

      return (
        fullName.includes(q) ||
        village.includes(q) ||
        phone.includes(q) ||
        abha.includes(q) ||
        pid.includes(q)
      );
    });
  }, [patients, searchQuery, selectedVillage, activeCohortFilter, patientGapMap]);

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.patientsList', { defaultValue: 'Patient Registry' })}
        subtitle={`${patients.length} ${t('patients.registeredPatients', { defaultValue: 'patients registered' })}`}
        rightAction={
          <AppButton
            title={`+ ${t('patient.newButton', { defaultValue: 'Register' })}`}
            size="sm"
            onPress={onNavigateToRegister}
          />
        }
      />

      <View style={styles.searchSection}>
        <View style={styles.constrainedWidth}>
          {/* Search Bar */}
          <SearchBar
            placeholder={t('patients.searchPlaceholder', { defaultValue: 'Search by name, patient ID, village or phone' })}
            value={searchQuery}
            onChangeText={setSearchQuery}
            containerStyle={styles.searchContainer}
          />

          {/* Primary Filter Tabs: All / Needs Attention / Recent */}
          <View style={styles.cohortFilterRow}>
            <TouchableOpacity
              style={[styles.cohortPill, activeCohortFilter === 'all' && styles.cohortPillActive]}
              onPress={() => setActiveCohortFilter('all')}
              accessibilityRole="tab"
            >
              <Text style={[styles.cohortText, activeCohortFilter === 'all' && styles.cohortTextActive]}>
                All ({patients.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.cohortPill,
                activeCohortFilter === 'needs_attention' && styles.cohortPillActiveWarning,
              ]}
              onPress={() => setActiveCohortFilter('needs_attention')}
              accessibilityRole="tab"
            >
              <AppIcon
                name="warning"
                size="xs"
                color={activeCohortFilter === 'needs_attention' ? colors.warningText : colors.textSecondary}
              />
              <Text
                style={[
                  styles.cohortText,
                  activeCohortFilter === 'needs_attention' && styles.cohortTextWarningActive,
                ]}
              >
                Needs Attention ({patientGapMap.size})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.cohortPill, activeCohortFilter === 'recent' && styles.cohortPillActive]}
              onPress={() => setActiveCohortFilter('recent')}
              accessibilityRole="tab"
            >
              <Text style={[styles.cohortText, activeCohortFilter === 'recent' && styles.cohortTextActive]}>
                Recent
              </Text>
            </TouchableOpacity>
          </View>

          {/* Village Filter Chips (if multiple villages) */}
          {villageList.length > 2 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterScroll}
            >
              {villageList.map((village) => {
                const isSelected = selectedVillage === village;
                return (
                  <TouchableOpacity
                    key={village}
                    style={[styles.filterChip, isSelected && styles.filterChipActive]}
                    onPress={() => setSelectedVillage(village)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.filterText, isSelected && styles.filterTextActive]}>
                      {village === 'All' ? t('common.allVillages', { defaultValue: 'All Villages' }) : village}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </View>
      </View>

      {/* Patient List Body */}
      {isLoading ? (
        <LoadingSkeleton count={3} type="card" />
      ) : (
        <FlatList
          data={filteredPatients}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <PatientCard
              patient={item}
              onPress={onSelectPatient}
              isSynced={Boolean(item.updatedAt)}
              careStatus={patientGapMap.get(item.id) || 'up_to_date'}
            />
          )}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              colors={[colors.primaryDark]}
              tintColor={colors.primaryDark}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon={searchQuery ? 'search' : 'nav-patients'}
              title={
                searchQuery
                  ? t('patients.noSearchResults', { defaultValue: 'No matching patients found' })
                  : activeCohortFilter === 'needs_attention'
                  ? 'All patients are up to date!'
                  : t('patients.noPatients', { defaultValue: 'No patients in registry yet' })
              }
              description={
                searchQuery
                  ? t('patients.tryDifferentQuery', { defaultValue: 'Try searching by patient ID, name, or phone number.' })
                  : activeCohortFilter === 'needs_attention'
                  ? 'No overdue visits or stalled referrals found.'
                  : t('patients.noPatientsSub', { defaultValue: 'Tap below to register a patient.' })
              }
              actionTitle={!searchQuery && activeCohortFilter === 'all' ? t('navigation.registerPatient', { defaultValue: 'Register New Patient' }) : undefined}
              onAction={!searchQuery && activeCohortFilter === 'all' ? onNavigateToRegister : undefined}
            />
          }
        />
      )}
    </AppShell>
  );
};

const styles = StyleSheet.create({
  searchSection: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    backgroundColor: colors.surface,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.borderSubtle,
    alignItems: 'center',
  },
  constrainedWidth: {
    width: '100%',
    maxWidth: 1200,
  },
  searchContainer: {
    marginBottom: spacing.xs,
  },
  cohortFilterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginVertical: spacing.xs,
  },
  cohortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  cohortPillActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  cohortPillActiveWarning: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
  },
  cohortText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 12,
  },
  cohortTextActive: {
    color: colors.textOnPrimary,
  },
  cohortTextWarningActive: {
    color: colors.warningText,
  },
  filterScroll: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryDark,
  },
  filterText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  filterTextActive: {
    color: colors.textOnPrimary,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 1200,
    width: '100%',
    alignSelf: 'center',
  },
});
