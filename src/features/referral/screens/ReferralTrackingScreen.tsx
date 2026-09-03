/**
 * Referral Tracking & Care Journey Screen for Doctors, ASHA Workers & Patients.
 * Transforms doctor referral view from a generic history list into a structured
 * CARE JOURNEY TRACKING interface categorized into Active Care, Follow-up, and Completed.
 *
 * Aligned with Architecture.md §10, PRD.md §10, and Doctor Referral 4.0 Specs.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
  Modal,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { EmptyState, LoadingSkeleton } from '../../../components/layout/StateViews';
import { SearchBar } from '../../../components/SearchBar';
import { DoctorReferralCard } from '../../../components/DoctorReferralCard';
import { ReferralCard } from '../../../components/ReferralCard';
import { DoctorReferralDetailScreen } from './DoctorReferralDetailScreen';
import { referralRepository, patientRepository, encounterRepository } from '../../../storage';
import { useSessionStore } from '../../../core/sessionStore';
import { Referral, Patient, Vitals } from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface ReferralTrackingScreenProps {
  patientId?: string;
  initialTab?: 'active' | 'follow_up' | 'completed' | 'all';
  onBack?: () => void;
  onNavigateToConsultation?: (referral: Referral, patient: Patient) => void;
  onSelectReferral?: (referralId: string) => void;
}

export const ReferralTrackingScreen: React.FC<ReferralTrackingScreenProps> = ({
  patientId,
  initialTab,
  onBack,
  onNavigateToConsultation,
  onSelectReferral,
}) => {
  const { t } = useTranslation();
  const session = useSessionStore();
  const currentRole = session.currentRole || 'doctor';
  const userId = session.userId || 'doc_local';
  const facilityId = session.facilityId || 'fac_hospital_queue';
  const activePatientId = session.activePatientId;
  const effectivePatientId = patientId || (currentRole === 'patient' ? (activePatientId || userId || undefined) : undefined);

  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [patientsMap, setPatientsMap] = useState<Record<string, Patient>>({});
  const [vitalsMap, setVitalsMap] = useState<Record<string, Vitals>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'active' | 'follow_up' | 'completed' | 'all'>(initialTab || 'active');

  useEffect(() => {
    if (initialTab) {
      setActiveFilter(initialTab);
    }
  }, [initialTab]);

  // Selected Detail Modal State
  const [selectedDetailItem, setSelectedDetailItem] = useState<{ referral: Referral; patient: Patient } | null>(null);

  const loadReferrals = useCallback(async () => {
    try {
      let refList: Referral[] = [];

      if (currentRole === 'patient') {
        if (effectivePatientId) {
          refList = await referralRepository.getByPatientId(effectivePatientId);
        } else {
          refList = [];
        }
      } else if (effectivePatientId) {
        refList = await referralRepository.getByPatientId(effectivePatientId);
      } else if (currentRole === 'doctor' && facilityId) {
        // Enforce doctor facility authorization strictly at the repository level while including completed care journeys
        refList = await referralRepository.getDoctorQueue({
          filter: 'all',
          includeCompleted: true,
          toFacilityId: facilityId,
        });
      } else {
        refList = await referralRepository.getAll();
      }

      const patientList = await patientRepository.getAll();
      const pMap: Record<string, Patient> = {};
      for (const p of patientList) {
        pMap[p.id] = p;
      }

      // Pre-fetch latest physiological vitals for referrals
      const vMap: Record<string, Vitals> = {};
      for (const r of refList.slice(0, 40)) {
        try {
          const vList = await encounterRepository.getVitalsByPatient(r.patientId);
          if (vList.length > 0) {
            vMap[r.patientId] = vList[0];
          }
        } catch {
          // ignore individual vitals load error
        }
      }

      setReferrals(refList);
      setPatientsMap(pMap);
      setVitalsMap(vMap);
    } catch (err) {
      logger.error('ReferralTrackingScreen', 'Failed to load referrals', { error: String(err) });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentRole, effectivePatientId, facilityId]);

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  const triggerDebouncedLoad = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      if (!isFetchingRef.current) {
        isFetchingRef.current = true;
        loadReferrals().finally(() => {
          isFetchingRef.current = false;
        });
      }
    }, 250);
  }, [loadReferrals]);

  useEffect(() => {
    loadReferrals();

    const unsubReferrals = referralRepository.subscribe(() => {
      logger.info('ReferralTrackingScreen', 'Referral change event received, coalescing refresh');
      triggerDebouncedLoad();
    });

    const unsubPatients = patientRepository.subscribe(() => {
      triggerDebouncedLoad();
    });

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      unsubReferrals();
      unsubPatients();
    };
  }, [loadReferrals, triggerDebouncedLoad]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadReferrals();
  };

  // Grouping & Filtering computation
  const { activeList, followUpList, completedList, filteredList } = useMemo(() => {
    let list = referrals;

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((r) => {
        const patient = patientsMap[r.patientId];
        const pName = patient ? `${patient.demographics.firstName} ${patient.demographics.lastName}`.toLowerCase() : '';
        const village = patient?.demographics.village?.toLowerCase() || '';
        return (
          pName.includes(q) ||
          village.includes(q) ||
          r.id.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          r.fromFacility.toLowerCase().includes(q) ||
          r.toFacility.toLowerCase().includes(q)
        );
      });
    }

    const active = list.filter((r) => !['Completed', 'Rejected', 'Cancelled', 'Follow-up'].includes(r.status));
    const followUp = list.filter((r) => r.status === 'Follow-up');
    const completed = list.filter((r) => ['Completed', 'Rejected', 'Cancelled'].includes(r.status));

    let finalFiltered = list;
    if (activeFilter === 'active') {
      finalFiltered = active;
    } else if (activeFilter === 'follow_up') {
      finalFiltered = followUp;
    } else if (activeFilter === 'completed') {
      finalFiltered = completed;
    }

    return {
      activeList: active,
      followUpList: followUp,
      completedList: completed,
      filteredList: finalFiltered,
    };
  }, [referrals, activeFilter, searchQuery, patientsMap]);

  const isDoctor = currentRole === 'doctor';

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.referrals', { defaultValue: 'Referrals' })}
        subtitle={
          isDoctor
            ? 'Track patient care journeys'
            : t('referrals.trackingSubtitle', { defaultValue: 'Closed-loop status progression across facilities' })
        }
        variant={onBack ? 'page' : 'app'}
        onBack={onBack}
        showSyncStatus={!onBack}
        showAccountMenu={!onBack}
        rightAction={
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{filteredList.length}</Text>
          </View>
        }
      />

      {/* Control Bar: Search & Filter Tabs */}
      <View style={styles.filterSection}>
        <SearchBar
          placeholder={t('referrals.searchPlaceholder', { defaultValue: 'Search patient, referral ID, facility...' })}
          value={searchQuery}
          onChangeText={setSearchQuery}
          containerStyle={{ marginBottom: spacing.xs }}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterTabsScroll}
        >
          {[
            { key: 'active', label: `${t('referrals.tabActive', { defaultValue: 'Active' })} (${activeList.length})` },
            { key: 'follow_up', label: `${t('referrals.tabFollowup', { defaultValue: 'Follow-up' })} (${followUpList.length})` },
            { key: 'completed', label: `${t('referrals.tabCompleted', { defaultValue: 'Completed' })} (${completedList.length})` },
            { key: 'all', label: `${t('referrals.tabAll', { defaultValue: 'All' })} (${referrals.length})` },
          ].map((tab) => {
            const isActive = activeFilter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.filterTab, isActive && styles.filterTabActive]}
                onPress={() => setActiveFilter(tab.key as any)}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Referral Care Journey Feed */}
      {isLoading ? (
        <LoadingSkeleton count={3} type="card" />
      ) : (
        <FlatList
          data={filteredList}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const patient = patientsMap[item.patientId];
            const vitals = vitalsMap[item.patientId];
            const pName = patient
              ? `${patient.demographics.firstName} ${patient.demographics.lastName} (${patient.demographics.village})`
              : undefined;

            if (isDoctor) {
              return (
                <View style={styles.cardContainer}>
                  <DoctorReferralCard
                    referral={item}
                    patient={patient}
                    vitals={vitals}
                    currentDoctorId={userId}
                    facilityId={facilityId}
                    onPressCard={() => {
                      if (onSelectReferral) {
                        onSelectReferral(item.id);
                      } else if (patient) {
                        setSelectedDetailItem({ referral: item, patient });
                      }
                    }}
                    onExecuteAction={(actionType) => {
                      if (actionType === 'START_CONSULTATION' || actionType === 'CONTINUE_CONSULTATION') {
                        if (patient && onNavigateToConsultation) {
                          onNavigateToConsultation(item, patient);
                        }
                      } else {
                        if (onSelectReferral) {
                          onSelectReferral(item.id);
                        } else if (patient) {
                          setSelectedDetailItem({ referral: item, patient });
                        }
                      }
                    }}
                  />
                </View>
              );
            }

            return (
              <View style={styles.cardContainer}>
                <ReferralCard
                  referral={item}
                  patientName={pName}
                  userRole={currentRole}
                />
              </View>
            );
          }}
          contentContainerStyle={styles.listContent}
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
              icon="nav-referrals"
              title={
                searchQuery
                  ? 'No matching referrals'
                  : activeFilter === 'completed'
                  ? 'No completed care journeys'
                  : activeFilter === 'follow_up'
                  ? 'No follow-up referrals'
                  : 'No active care journeys'
              }
              description={
                searchQuery
                  ? `No referrals matched "${searchQuery}". Try a different keyword.`
                  : activeFilter === 'active'
                  ? 'No patients are currently in active referral progression.'
                  : 'All tracked referral records will appear here.'
              }
            />
          }
        />
      )}

      {/* Doctor Referral Detail Modal */}
      <Modal visible={!!selectedDetailItem} animationType="slide">
        {selectedDetailItem ? (
          <DoctorReferralDetailScreen
            referral={selectedDetailItem.referral}
            patient={selectedDetailItem.patient}
            onBack={() => {
              setSelectedDetailItem(null);
              loadReferrals();
            }}
            onNavigateToConsultation={(ref, pat) => {
              setSelectedDetailItem(null);
              if (onNavigateToConsultation) {
                onNavigateToConsultation(ref, pat);
              }
            }}
          />
        ) : null}
      </Modal>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  filterSection: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  searchContainer: {
    position: 'relative',
  },
  searchInput: {
    minHeight: 38,
  },
  clearBtn: {
    position: 'absolute',
    right: 12,
    top: 10,
    padding: 4,
  },
  filterTabsScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterTab: {
    minHeight: 34,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterTabActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  filterTabText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  filterTabTextActive: {
    color: colors.textOnPrimary,
  },
  countBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
  },
  countBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
    maxWidth: 1000,
    width: '100%',
    alignSelf: 'center',
    gap: spacing.sm,
  },
  cardContainer: {
    width: '100%',
  },
});
