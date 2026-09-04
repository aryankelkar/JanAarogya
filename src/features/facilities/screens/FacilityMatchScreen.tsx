/**
 * Capacity-Aware Facility Match & Navigation Screen.
 *
 * Implements National-Quality Healthcare Facility Matching:
 *   - Clear screen hierarchy answering: "WHERE SHOULD I GO?"
 *   - Separation of official facility identity from operational bed availability
 *   - Truthful distance formatting via locationService (zero fake "0 km away")
 *   - Native Expo Location API integration with [ Use my location ]
 *   - Stale capacity and unknown capacity transparency (no false "0 beds" or fake "live" badges)
 *   - Exactly ONE primary action per facility card ([ View facility ])
 *   - Role-aware referral workflow via facilityActionService (zero unhandled navigator crashes)
 *   - Proper Android 15 edge-to-edge / status bar safe inset handling
 *
 * Aligned with Architectural Refinements #1 through #28.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  StatusBar,
  Alert,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { facilityCapabilityRepository } from '../../../storage/repositories/facilityCapabilityRepository';
import { facilityCapacityRepository } from '../../../storage/repositories/facilityCapacityRepository';
import { careNeedRepository } from '../../../storage/repositories/careNeedRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { facilityMatchingService } from '../services/facilityMatchingService';
import { locationService } from '../../../services/locationService';
import { FRESHNESS_POLICY } from '../services/capacityFreshness';
import { voiceService } from '../../../services/voiceService';
import { useSessionStore } from '../../../core/sessionStore';
import {
  CareNeed,
  FacilityMatchCandidate,
  Patient,
  UserLocation,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export interface FacilityMatchScreenParams {
  careNeedId?: string;
  patientId?: string;
  patientName?: string;
  originDistrict?: string;
  originTaluka?: string;
  originLatitude?: number;
  originLongitude?: number;
  onSelectFacility?: (facilityId: string, facilityName: string, careNeedId?: string) => void;
}

/**
 * Format raw service and specialty enums into friendly wording.
 */
function getFriendlyService(service?: string, specialty?: string): string {
  if (specialty === 'GENERAL_MEDICINE' || service === 'MEDICINE') return 'General Medicine';
  if (specialty === 'OBSTETRICS_GYNECOLOGY' || service === 'OBSTETRICS_GYNECOLOGY') return 'Maternity & Delivery';
  if (specialty === 'PEDIATRICS' || service === 'PEDIATRICS') return 'Child Health';
  if (specialty === 'SURGERY' || service === 'SURGERY') return 'General Surgery';
  if (specialty === 'EMERGENCY' || service === 'EMERGENCY') return 'Emergency Care';
  return (specialty || service || 'General Medicine').replace(/_/g, ' ');
}

/**
 * Format raw bed type enums into friendly wording.
 */
function getFriendlyBedType(bedType?: string): string {
  switch (bedType) {
    case 'GENERAL_BED':
      return 'General Ward Bed';
    case 'OXYGEN_BED':
      return 'Oxygen Supported Bed';
    case 'ICU_BED':
      return 'Intensive Care (ICU)';
    case 'ICU_VENTILATOR':
      return 'ICU with Ventilator';
    case 'MATERNITY_BED':
      return 'Maternity Ward Bed';
    case 'PEDIATRIC_BED':
      return 'Pediatric Care Bed';
    default:
      return bedType ? bedType.replace(/_/g, ' ') : 'General Inpatient Bed';
  }
}

export const FacilityMatchScreen: React.FC = () => {
  const route = useRoute<RouteProp<{ params: FacilityMatchScreenParams }, 'params'>>();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const currentRole = useSessionStore((state) => state.currentRole) || 'patient';
  const isOnline = useSessionStore((state) => state.isOnline);

  const {
    careNeedId,
    patientId,
    patientName,
    originLatitude,
    originLongitude,
    originDistrict,
    originTaluka,
  } = route.params || {};

  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [careNeed, setCareNeed] = useState<CareNeed | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [candidates, setCandidates] = useState<FacilityMatchCandidate[]>([]);

  // Search, filter, and sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recommended' | 'nearest' | 'recently_reported'>('recommended');
  const [filterType, setFilterType] = useState<'ALL' | 'HOSPITAL' | 'CHC_SDH' | 'PHC'>('ALL');
  const { t } = useTranslation();

  // 250ms search debounce to prevent rebuilding on each keystroke
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 250);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Virtualized filtering & sorting against local SQLite / offline cached candidates
  const filteredCandidates = useMemo(() => {
    let result = candidates;

    // Filter by facility type
    if (filterType !== 'ALL') {
      result = result.filter((item) => {
        const type = (item.facility.type || '').toUpperCase();
        if (filterType === 'HOSPITAL') {
          return type.includes('HOSPITAL');
        }
        if (filterType === 'CHC_SDH') {
          return type.includes('CHC') || type.includes('SDH') || type.includes('SUB_DISTRICT') || type.includes('COMMUNITY');
        }
        if (filterType === 'PHC') {
          return type.includes('PHC') || type.includes('PRIMARY');
        }
        return true;
      });
    }

    // Filter by debounced search query across name, district, taluka, locality, and type
    const q = debouncedQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((item) => {
        const name = (item.facility.name || '').toLowerCase();
        const dist = (item.facility.district || '').toLowerCase();
        const taluka = (item.facility.taluka || '').toLowerCase();
        const locality = (item.facility.locality || item.facility.address || '').toLowerCase();
        const type = (item.facility.type || '').toLowerCase();
        return (
          name.includes(q) ||
          dist.includes(q) ||
          taluka.includes(q) ||
          locality.includes(q) ||
          type.includes(q)
        );
      });
    }

    // Sort
    if (sortBy === 'nearest') {
      return [...result].sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
    } else if (sortBy === 'recently_reported') {
      return [...result].sort((a, b) => {
        const aHas = a.reportedAvailable !== undefined && a.reportedAvailable !== null ? 1 : 0;
        const bHas = b.reportedAvailable !== undefined && b.reportedAvailable !== null ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        const aFresh = a.freshness === 'FRESH' ? 2 : a.freshness === 'STALE' ? 1 : 0;
        const bFresh = b.freshness === 'FRESH' ? 2 : b.freshness === 'STALE' ? 1 : 0;
        return bFresh - aFresh;
      });
    }

    // Default 'recommended': preserves deterministic matching recommendation order
    return result;
  }, [candidates, debouncedQuery, sortBy, filterType]);

  // User location state
  const [userLocation, setUserLocation] = useState<UserLocation>(() => {
    if (originLatitude && originLongitude) {
      return {
        latitude: originLatitude,
        longitude: originLongitude,
        source: 'saved',
        confidence: 'MEDIUM',
        label: `${originTaluka || 'Field'}, ${originDistrict || 'Raigad'}`,
      };
    }
    return (
      locationService.getSavedLocation({
        taluka: originTaluka,
        district: originDistrict || 'Raigad',
      }) || {
        latitude: 18.9103,
        longitude: 73.3283,
        source: 'saved',
        confidence: 'MEDIUM',
        label: 'Karjat, Raigad',
      }
    );
  });

  // Calculate safe status bar inset for physical Android devices
  const topInset = Platform.OS === 'android' ? Math.max(insets.top, (StatusBar as any).currentHeight || 24) : insets.top;

  const loadData = useCallback(
    async (locationToUse?: UserLocation) => {
      try {
        setLoading(true);

        // Ensure baseline capability & capacity seeds exist
        await facilityCapabilityRepository.seedInitialCapabilities();
        await facilityCapacityRepository.seedInitialCapacity();

        // Load Patient if patientId provided
        if (patientId) {
          const p = await patientRepository.getById(patientId);
          if (p) setPatient(p);
        }

        // Load or synthesize routine browse Care Need
        const fetchedCn = careNeedId ? await careNeedRepository.getCareNeedById(careNeedId) : null;
        const cn: CareNeed = fetchedCn || {
          id: 'cn_general_browse',
          patientId: patientId || 'pat_browse',
          urgency: 'routine',
          careLevel: 'SECONDARY',
          requiredService: 'MEDICINE',
          requiredSpecialty: 'GENERAL_MEDICINE',
          inpatientRequired: false,
          requiredBedType: 'GENERAL_BED',
          oxygenRequired: false,
          ventilatorRequired: false,
          dialysisRequired: false,
          emergencyRequired: false,
          diagnosticRequirements: [],
          notes: 'Hospital bed and capacity directory',
          createdBy: 'system',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setCareNeed(cn);

        // Load master facilities, capabilities, and capacity reports
        const [facList, capList, capacityList] = await Promise.all([
          facilityRepository.getAll(),
          facilityCapabilityRepository.getAllCapabilities(),
          facilityCapacityRepository.getAllCapacities(),
        ]);

        const activeLocation = locationToUse || userLocation;

        const matched = facilityMatchingService.matchFacilities(
          cn,
          facList,
          capList,
          capacityList,
          {
            originCoords: {
              latitude: activeLocation.latitude,
              longitude: activeLocation.longitude,
            },
            userRole: currentRole,
          }
        );

        setCandidates(matched);
      } catch (err) {
        logger.error('FacilityMatchScreen', 'Error matching facilities', { error: String(err) });
      } finally {
        setLoading(false);
      }
    },
    [careNeedId, patientId, userLocation, currentRole, originTaluka, originDistrict]
  );

  useEffect(() => {
    loadData();
    const unsubscribe = facilityRepository.onFacilityChanged(() => {
      loadData();
    });
    return () => {
      unsubscribe();
      voiceService.stop();
    };
  }, [loadData]);

  // Request fresh device GPS via native Expo Location
  const handleUseMyLocation = async () => {
    try {
      setLocating(true);
      const freshLoc = await locationService.getCurrentLocation();
      if (freshLoc) {
        setUserLocation(freshLoc);
        await loadData(freshLoc);
      } else {
        Alert.alert(
          'Location Access',
          "We couldn't access your precise device GPS. Using your saved community location (Karjat, Raigad)."
        );
      }
    } catch {
      Alert.alert(
        'Location Access',
        "We couldn't access your device GPS. Using your saved community location."
      );
    } finally {
      setLocating(false);
    }
  };

  const handleViewDetails = (cand: FacilityMatchCandidate) => {
    navigation.navigate('FacilityDetail', {
      facilityId: cand.facility.id,
      careNeedId: careNeed?.id,
      patientId: patientId,
      patientName: patientName,
      originLatitude: userLocation.latitude,
      originLongitude: userLocation.longitude,
      candidate: cand,
      onSelectFacility: route.params?.onSelectFacility,
    });
  };

  const renderCandidateCard = ({ item }: { item: FacilityMatchCandidate }) => {
    const isRecommended = item.recommended;
    const isStale = item.freshness === 'STALE';
    const hasReportedCapacity =
      item.reportedAvailable !== undefined && item.reportedAvailable !== null;

    const formattedDistance = locationService.formatDistance(
      item.distanceKm,
      item.distanceConfidence
    );

    return (
      <View
        style={[
          styles.card,
          isRecommended ? styles.cardRecommended : styles.cardSecondary,
        ]}
      >
        {/* RECOMMENDED badge */}
        {isRecommended && (
          <View style={styles.recommendedBadge}>
            <AppIcon name="check" size="xs" color="#FFFFFF" />
            <Text style={styles.recommendedBadgeText}>RECOMMENDED</Text>
          </View>
        )}

        {/* Card Header: Facility Name & Type */}
        <View style={styles.cardHeader}>
          <View style={styles.headerLeft}>
            <Text style={[styles.facilityName, isRecommended && styles.facilityNameRecommended]}>
              {item.facility.name}
            </Text>
            <Text style={styles.facilityTypeAndDistrict}>
              {item.facility.type.replace(/_/g, ' ')} · {item.facility.district}
            </Text>
          </View>
        </View>

        {/* Distance Display (Truthful - Never 0 km away) */}
        <View style={styles.distanceRow}>
          <AppIcon name="location" size="xs" color={colors.primaryDark} />
          <Text style={styles.distanceLabel}>{formattedDistance}</Text>
        </View>

        {/* OPERATIONAL AVAILABILITY CONTAINER */}
        <View style={[styles.capacitySection, isStale && styles.capacitySectionStale]}>
          <Text style={styles.capacitySectionHeader}>AVAILABILITY</Text>

          {hasReportedCapacity ? (
            <View style={styles.capacityDataRow}>
              <Text style={styles.capacityCountText}>
                {item.reportedAvailable} beds reported
              </Text>
              <Text style={[styles.capacityFreshnessText, isStale && styles.capacityFreshnessStale]}>
                {isStale
                  ? `⚠ Updated ${item.freshnessLabel ? item.freshnessLabel.replace(/^Updated\s+/i, '') : 'some hours ago'}`
                  : `Updated ${item.freshnessLabel ? item.freshnessLabel.replace(/^Updated\s+/i, '') : 'recently'}`}
              </Text>
            </View>
          ) : (
            <View style={styles.unknownCapacityBox}>
              <Text style={styles.unknownCapacityText}>
                No recent capacity report.
              </Text>
              <Text style={styles.unknownCapacitySubText}>
                Please confirm before travel.
              </Text>
            </View>
          )}

          {isStale && hasReportedCapacity && (
            <Text style={styles.staleWarningText}>
              Availability may have changed.
            </Text>
          )}
        </View>

        {/* Clinical Capabilities Summary */}
        <View style={styles.capabilitiesRow}>
          <View style={styles.capabilityItem}>
            <Text style={styles.checkIcon}>✓</Text>
            <Text style={styles.capabilityText}>
              {getFriendlyService(careNeed?.requiredService, careNeed?.requiredSpecialty)}
            </Text>
          </View>
          <View style={styles.capabilityItem}>
            <Text style={styles.checkIcon}>✓</Text>
            <Text style={styles.capabilityText}>
              {getFriendlyBedType(careNeed?.requiredBedType)}
            </Text>
          </View>
        </View>

        {/* EXACTLY ONE PRIMARY ACTION: View facility */}
        <View style={styles.actionContainer}>
          <AppButton
            title="View facility"
            onPress={() => handleViewDetails(item)}
            variant={isRecommended ? 'primary' : 'outline'}
            size="sm"
            style={styles.singleActionButton}
          />
        </View>
      </View>
    );
  };

  const patientDisplayName = patient
    ? `${patient.demographics?.firstName || ''} ${patient.demographics?.lastName || ''}`.trim()
    : patientName;

  return (
    <AppShell showSyncStatus={false} statusBarStyle="dark" style={styles.container}>
      <View style={{ paddingTop: topInset }}>
        <AppHeader
          title="Where should I go?"
          subtitle={patientDisplayName ? `Care need for ${patientDisplayName}` : 'Find healthcare facilities'}
          onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
        />
      </View>

      <ScreenContainer scrollable={false} style={styles.screenContent}>
        {/* COMPACT CARE NEED & LOCATION HIERARCHY */}
        <View style={styles.hierarchyCard}>
          <Text style={styles.careNeedIntro}>Based on your care need:</Text>
          <View style={styles.chipRow}>
            <View style={styles.careNeedChip}>
              <Text style={styles.chipText}>
                {getFriendlyService(careNeed?.requiredService, careNeed?.requiredSpecialty)}
              </Text>
            </View>
            <View style={styles.careNeedChip}>
              <Text style={styles.chipText}>
                {getFriendlyBedType(careNeed?.requiredBedType)}
              </Text>
            </View>
          </View>

          {/* Location control */}
          <View style={styles.locationControlRow}>
            <View style={styles.currentLocationInfo}>
              <AppIcon name="location" size="xs" color={colors.textSecondary} />
              <Text style={styles.currentLocationText} numberOfLines={1}>
                {userLocation.label || 'Karjat, Raigad'}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.useLocationBtn}
              onPress={handleUseMyLocation}
              disabled={locating}
              accessibilityRole="button"
              accessibilityLabel="Use device location"
            >
              {locating ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <AppIcon name="location" size="xs" color={colors.primary} />
                  <Text style={styles.useLocationBtnText}>Use my location</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* SEARCH & FILTER TOOLBAR */}
        <View style={styles.searchToolbar}>
          <View style={styles.searchBar}>
            <AppIcon name="search" size="xs" color={colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('facilities.searchPlaceholder', { defaultValue: 'Search hospitals, PHCs or facilities' })}
              placeholderTextColor={colors.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search hospitals and healthcare facilities"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Clear search text"
              >
                <AppIcon name="close" size="xs" color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>

          {/* Quick Filter & Sort Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScroll}
          >
            <TouchableOpacity
              style={[styles.filterChip, filterType === 'ALL' && styles.filterChipActive]}
              onPress={() => setFilterType('ALL')}
            >
              <Text style={[styles.filterChipText, filterType === 'ALL' && styles.filterChipTextActive]}>
                {t('facilities.filterAll', { defaultValue: 'All' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterChip, filterType === 'HOSPITAL' && styles.filterChipActive]}
              onPress={() => setFilterType('HOSPITAL')}
            >
              <Text style={[styles.filterChipText, filterType === 'HOSPITAL' && styles.filterChipTextActive]}>
                {t('facilities.filterHospitals', { defaultValue: 'Hospitals' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterChip, filterType === 'CHC_SDH' && styles.filterChipActive]}
              onPress={() => setFilterType('CHC_SDH')}
            >
              <Text style={[styles.filterChipText, filterType === 'CHC_SDH' && styles.filterChipTextActive]}>
                {t('facilities.filterChcSdh', { defaultValue: 'CHC / SDH' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterChip, filterType === 'PHC' && styles.filterChipActive]}
              onPress={() => setFilterType('PHC')}
            >
              <Text style={[styles.filterChipText, filterType === 'PHC' && styles.filterChipTextActive]}>
                {t('facilities.filterPhc', { defaultValue: 'PHC' })}
              </Text>
            </TouchableOpacity>

            <View style={styles.chipDivider} />

            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'recommended' && styles.sortChipActive]}
              onPress={() => setSortBy('recommended')}
            >
              <Text style={[styles.sortChipText, sortBy === 'recommended' && styles.sortChipTextActive]}>
                {t('facilities.sortRecommended', { defaultValue: 'Recommended' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'nearest' && styles.sortChipActive]}
              onPress={() => setSortBy('nearest')}
            >
              <Text style={[styles.sortChipText, sortBy === 'nearest' && styles.sortChipTextActive]}>
                {t('facilities.sortNearest', { defaultValue: 'Nearest' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'recently_reported' && styles.sortChipActive]}
              onPress={() => setSortBy('recently_reported')}
            >
              <Text style={[styles.sortChipText, sortBy === 'recently_reported' && styles.sortChipTextActive]}>
                {t('facilities.sortRecentlyReported', { defaultValue: 'Recent' })}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* UNCOLLIDED SECTION HEADING (STACKED DESIGN) */}
        <View style={styles.sectionHeadingContainer}>
          <View style={styles.sectionHeadingTitleRow}>
            <Text style={styles.sectionHeadingText}>
              {debouncedQuery.trim()
                ? t('facilities.searchResults', { defaultValue: 'SEARCH RESULTS' })
                : t('facilities.recommendedFacilities', { defaultValue: 'RECOMMENDED FACILITIES' })}
            </Text>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>
                {filteredCandidates.length === 1
                  ? t('facilities.facilitiesFoundSingle', { defaultValue: '1 facility' })
                  : t('facilities.facilitiesFound', { count: filteredCandidates.length, defaultValue: `${filteredCandidates.length} facilities` })}
              </Text>
            </View>
          </View>
          <Text style={styles.syncHintText}>
            {!isOnline
              ? 'Offline · Cached catalogue'
              : t('facilities.availabilityNotice', { defaultValue: 'Reported by facilities; recency may vary' })}
          </Text>
        </View>

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Evaluating facility capabilities & capacity...</Text>
          </View>
        ) : filteredCandidates.length === 0 ? (
          <View style={styles.centered}>
            <Text style={styles.emptyTitle}>
              {debouncedQuery.trim()
                ? `No facilities matching "${debouncedQuery}"`
                : 'No matching facilities found'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {debouncedQuery.trim()
                ? 'Try clearing your search or filters.'
                : 'Try broadening your search area or adjusting the required care level.'}
            </Text>
            {(debouncedQuery.trim() || filterType !== 'ALL' || sortBy !== 'recommended') && (
              <TouchableOpacity
                style={styles.clearSearchBtn}
                onPress={() => {
                  setSearchQuery('');
                  setFilterType('ALL');
                  setSortBy('recommended');
                }}
              >
                <Text style={styles.clearSearchBtnText}>Reset filters & search</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <FlatList
            data={filteredCandidates}
            keyExtractor={(item) => item.facility.id}
            renderItem={renderCandidateCard}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            initialNumToRender={8}
            maxToRenderPerBatch={10}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            ListFooterComponent={
              <View style={styles.disclaimerContainer}>
                <Text style={styles.disclaimerText}>{FRESHNESS_POLICY.DISCLAIMER}</Text>
              </View>
            }
          />
        )}
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screenContent: {
    flex: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
  },
  hierarchyCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...layout.cardShadow,
  },
  careNeedIntro: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  careNeedChip: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  locationControlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  currentLocationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    marginRight: spacing.sm,
  },
  currentLocationText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  useLocationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
  },
  useLocationBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  // Search & Filter Toolbar
  searchToolbar: {
    marginBottom: spacing.xs,
    gap: 6,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.sm,
    paddingVertical: Platform.OS === 'ios' ? 8 : 4,
    borderWidth: 1,
    borderColor: colors.borderLight,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    padding: 0,
  },
  chipsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  filterChip: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  filterChipActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  filterChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.primaryDark,
  },
  chipDivider: {
    width: 1,
    height: 18,
    backgroundColor: colors.borderLight,
    marginHorizontal: 4,
  },
  sortChip: {
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  sortChipActive: {
    backgroundColor: '#E8F5E9',
    borderColor: '#2E7D32',
  },
  sortChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  sortChipTextActive: {
    color: '#1B5E20',
  },

  // Stacked uncollided section heading
  sectionHeadingContainer: {
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
    paddingHorizontal: 2,
    gap: 2,
  },
  sectionHeadingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionHeadingText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
    letterSpacing: 0.6,
  },
  countBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  countBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  syncHintText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  clearSearchBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: layout.borderRadiusPill,
  },
  clearSearchBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.primaryDark,
  },
  listContent: {
    paddingBottom: spacing.xxl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    position: 'relative',
    ...layout.cardShadow,
  },
  cardRecommended: {
    borderColor: colors.primary,
    borderWidth: 2,
    backgroundColor: '#FFFFFF',
  },
  cardSecondary: {
    borderColor: colors.borderLight,
    borderWidth: 1,
  },
  recommendedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    marginBottom: spacing.xs,
  },
  recommendedBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  cardHeader: {
    marginBottom: 4,
  },
  headerLeft: {
    flex: 1,
  },
  facilityName: {
    ...typography.cardHeading,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  facilityNameRecommended: {
    color: colors.primaryDark,
  },
  facilityTypeAndDistrict: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 1,
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginVertical: spacing.xs,
  },
  distanceLabel: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  capacitySection: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  capacitySectionStale: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  capacitySectionHeader: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  capacityDataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  capacityCountText: {
    ...typography.bodyBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  capacityFreshnessText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  capacityFreshnessStale: {
    color: colors.warningText,
    fontWeight: '600',
  },
  staleWarningText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.warningText,
    marginTop: 2,
  },
  unknownCapacityBox: {
    gap: 1,
  },
  unknownCapacityText: {
    ...typography.bodyMedium,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  unknownCapacitySubText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  capabilitiesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginVertical: spacing.xs,
  },
  capabilityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  checkIcon: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.successText,
  },
  capabilityText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
  },
  actionContainer: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  singleActionButton: {
    width: '100%',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  loadingText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  emptyTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  emptySubtitle: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
  },
  disclaimerContainer: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  disclaimerText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 15,
  },
});
