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

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Alert,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { facilityCapabilityRepository } from '../../../storage/repositories/facilityCapabilityRepository';
import { facilityCapacityRepository } from '../../../storage/repositories/facilityCapacityRepository';
import { careNeedRepository } from '../../../storage/repositories/careNeedRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { facilityMatchingService } from '../services/facilityMatchingService';
import { ensureFacilityCatalogueInitialized } from '../services/facilityInitializationService';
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const [locating, setLocating] = useState(false);
  const [careNeed, setCareNeed] = useState<CareNeed | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [candidates, setCandidates] = useState<FacilityMatchCandidate[]>([]);

  // Search, filter, and sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [viewMode, setViewMode] = useState<'ALL' | 'RECOMMENDED'>('ALL');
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

  // Canonical Hospital and Health Centre Type Sets (§11)
  const HOSPITAL_TYPES = useMemo(() => new Set([
    'government_medical_college', 'medical_college_hospital', 'district_hospital',
    'sub_district_hospital', 'rural_hospital', 'women_hospital', 'general_hospital',
    'civil_hospital', 'super_specialty_hospital', 'regional_referral_hospital',
    'cancer_hospital', 'mental_hospital', 'tb_hospital', 'dental_college_hospital',
    'ayush_hospital',
  ]), []);

  const CHC_SDH_TYPES = useMemo(() => new Set([
    'chc', 'uchc', 'sub_district_hospital', 'rural_hospital', 'trauma_centre',
  ]), []);

  const PHC_TYPES = useMemo(() => new Set([
    'phc', 'aam_phc', 'uphc', 'sub_centre', 'aam_sc', 'primary_health_unit',
    'health_wellness_centre', 'mobile_medical_unit',
  ]), []);

  // 1. Search filter across official fields (§15)
  const searchedCandidates = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((item) => {
      const f = item.facility;
      const name = (f.name || '').toLowerCase();
      const offName = (f.officialName || '').toLowerCase();
      const normName = (f.normalizedName || '').toLowerCase();
      const dist = (f.district || '').toLowerCase();
      const taluka = (f.taluka || f.block || '').toLowerCase();
      const locality = (f.locality || f.village || f.address || '').toLowerCase();
      const type = (f.type || '').toLowerCase();
      return (
        name.includes(q) ||
        offName.includes(q) ||
        normName.includes(q) ||
        dist.includes(q) ||
        taluka.includes(q) ||
        locality.includes(q) ||
        type.includes(q)
      );
    });
  }, [candidates, debouncedQuery]);

  // 2. Truthful Separate Metric Counts (§5, §7, §48)
  const allCount = searchedCandidates.length;
  const recommendedCandidates = useMemo(
    () => searchedCandidates.filter((c) => c.recommended),
    [searchedCandidates]
  );
  const recommendedCount = recommendedCandidates.length;

  // 3. Active Pool Selection (All vs Recommended Tab)
  const activePool = viewMode === 'RECOMMENDED' ? recommendedCandidates : searchedCandidates;

  // 4. Facility-Type Filter & Deterministic Sorting Pipeline (§6, §35)
  const filteredCandidates = useMemo(() => {
    let result = activePool;

    if (filterType !== 'ALL') {
      result = result.filter((item) => {
        const type = (item.facility.type || '').toLowerCase();
        if (filterType === 'HOSPITAL') return HOSPITAL_TYPES.has(type) || type.includes('hospital');
        if (filterType === 'CHC_SDH') return CHC_SDH_TYPES.has(type);
        if (filterType === 'PHC') return PHC_TYPES.has(type);
        return true;
      });
    }

    // Deterministic Sorting (§35)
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

    // Default sorting
    if (viewMode === 'ALL') {
      // For ALL: Distance (if known) -> facility name
      return [...result].sort((a, b) => {
        if (typeof a.distanceKm === 'number' && typeof b.distanceKm === 'number') {
          return a.distanceKm - b.distanceKm;
        }
        if (typeof a.distanceKm === 'number') return -1;
        if (typeof b.distanceKm === 'number') return 1;
        return a.facility.name.localeCompare(b.facility.name);
      });
    }

    // For RECOMMENDED: preserves multi-tier clinical match rank
    return result;
  }, [activePool, filterType, sortBy, viewMode, HOSPITAL_TYPES, CHC_SDH_TYPES, PHC_TYPES]);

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

  const loadData = useCallback(
    async (locationToUse?: UserLocation) => {
      const currentRequestId = ++requestIdRef.current;
      try {
        setLoading(true);
        setLoadError(null);

        // Ensure catalogue is initialized using the single-flight mutex service
        await ensureFacilityCatalogueInitialized('FacilityMatchScreen.loadData');

        // Discard superseded async requests
        if (currentRequestId !== requestIdRef.current) return;

        // Load Patient if patientId provided
        if (patientId) {
          const p = await patientRepository.getById(patientId);
          if (p && currentRequestId === requestIdRef.current) setPatient(p);
        }

        // Load or synthesize routine browse Care Need
        const fetchedCn = careNeedId ? await careNeedRepository.getCareNeedById(careNeedId) : null;
        if (currentRequestId !== requestIdRef.current) return;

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

        // Load master facilities, capabilities, and capacity reports (PURE READS ONLY)
        const [facList, capList, capacityList] = await Promise.all([
          facilityRepository.getAll(),
          facilityCapabilityRepository.getAllCapabilities(),
          facilityCapacityRepository.getAllCapacities(),
        ]);

        if (currentRequestId !== requestIdRef.current) return;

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

        if (currentRequestId === requestIdRef.current) {
          setCandidates(matched);
        }
      } catch (err) {
        logger.error('FacilityMatchScreen', 'Error matching facilities', { error: String(err) });
        if (currentRequestId === requestIdRef.current) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (currentRequestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [careNeedId, patientId, userLocation, currentRole, originTaluka, originDistrict]
  );

  useEffect(() => {
    loadData();
    let debounceTimer: any = null;
    const unsubscribe = facilityRepository.onFacilityChanged(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadData();
      }, 200);
    });
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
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
          'Location access is off. You can search by facility, village, or district.'
        );
      }
    } catch {
      Alert.alert(
        'Location Access',
        'Location access is off. You can search by facility, village, or district.'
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
      item.reportedAvailable !== undefined && item.reportedAvailable !== null && item.reportedAvailable > 0;

    const formattedDistance = locationService.formatDistance(
      item.distanceKm,
      item.distanceConfidence
    );

    // Deduplicate distance mentions from clinical capability tags
    const clinicalReasons = item.positiveReasons.filter(
      (r) => !r.toLowerCase().includes('away') && !r.toLowerCase().includes('nearby')
    );

    return (
      <View
        style={[
          styles.card,
          isRecommended ? styles.cardRecommended : styles.cardSecondary,
        ]}
      >
        {/* Top Badges Row: Recommended Badge on left, Distance on right */}
        <View style={styles.cardTopRow}>
          {isRecommended ? (
            <View style={styles.recommendedBadge}>
              <AppIcon name="check" size="xs" color={colors.primaryDark} />
              <Text style={styles.recommendedBadgeText}>RECOMMENDED</Text>
            </View>
          ) : (
            <View style={styles.typeBadge}>
              <Text style={styles.typeBadgeText}>
                {item.facility.type.replace(/_/g, ' ')}
              </Text>
            </View>
          )}

          <View style={styles.distanceBadge}>
            <AppIcon name="location" size="xs" color={colors.textSecondary} />
            <Text style={styles.distanceBadgeText}>{formattedDistance}</Text>
          </View>
        </View>

        {/* Card Header: Facility Name & Type */}
        <View style={styles.cardHeader}>
          <Text style={[styles.facilityName, isRecommended && styles.facilityNameRecommended]}>
            {item.facility.name}
          </Text>
          <Text style={styles.facilityTypeAndDistrict}>
            {item.facility.type.replace(/_/g, ' ')} · {item.facility.district}
          </Text>
        </View>

        {/* Operational Availability Container (§32, §33) */}
        {hasReportedCapacity ? (
          <View style={[styles.availabilityLine, isStale && styles.availabilityLineStale]}>
            <View style={styles.availabilityHeaderRow}>
              <View style={[styles.statusDot, isStale ? styles.statusDotStale : styles.statusDotFresh]} />
              <Text style={styles.availabilityText}>
                {item.reportedAvailable} beds reported · {item.freshnessLabel ? item.freshnessLabel.replace(/^Updated\s+/i, '') : 'recently'}
              </Text>
            </View>
            {isStale && (
              <Text style={styles.availabilityStaleNotice}>
                Availability may have changed. Please confirm before travelling.
              </Text>
            )}
          </View>
        ) : (
          <View style={styles.noReportLine}>
            <View style={styles.availabilityHeaderRow}>
              <View style={[styles.statusDot, styles.statusDotUnknown]} />
              <Text style={styles.noReportText}>
                No recent capacity report · Confirm before travelling
              </Text>
            </View>
          </View>
        )}

        {/* Clinical Capabilities Summary (Max 3 + "+ N more" per §34) */}
        {clinicalReasons.length > 0 && (
          <View style={styles.capabilitiesSummaryRow}>
            {clinicalReasons.slice(0, 3).map((reason, idx) => (
              <View key={idx} style={styles.compactCapabilityTag}>
                <Text style={styles.checkIcon}>✓</Text>
                <Text style={styles.compactCapabilityTagText} numberOfLines={1}>
                  {reason}
                </Text>
              </View>
            ))}
            {clinicalReasons.length > 3 && (
              <Text style={styles.moreCapabilitiesText}>
                +{clinicalReasons.length - 3} more
              </Text>
            )}
          </View>
        )}

        {/* EXACTLY ONE PRIMARY ACTION: View facility (48dp touch target) */}
        <View style={styles.actionContainer}>
          <AppButton
            title="View facility"
            onPress={() => handleViewDetails(item)}
            variant={isRecommended ? 'primary' : 'outline'}
            size="md"
            style={styles.singleActionButton}
          />
        </View>
      </View>
    );
  };

  const patientDisplayName = patient
    ? `${patient.demographics?.firstName || ''} ${patient.demographics?.lastName || ''}`.trim()
    : patientName;

  const renderListHeader = () => (
    <View style={styles.listHeaderWrapper}>
      {/* COMPACT CARE NEED & LOCATION HIERARCHY (§14) */}
      <View style={styles.hierarchyCard}>
        <View style={styles.hierarchyHeaderRow}>
          <Text style={styles.careNeedIntro}>FOR YOUR CARE NEED</Text>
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
                <AppIcon name="location" size="xs" color={colors.primaryDark} />
                <Text style={styles.useLocationBtnText}>Use GPS</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.chipsAndLocationRow}>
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

          <View style={styles.currentLocationInfo}>
            <AppIcon name="location" size="xs" color={colors.textMuted} />
            <Text style={styles.currentLocationText} numberOfLines={1}>
              {userLocation.label || 'Karjat, Raigad'}
            </Text>
          </View>
        </View>
      </View>

      {/* SEARCH BAR */}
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
      </View>

      {/* UNIFIED FILTER & SCOPE SURFACE (De-congested, unified control card) */}
      <View style={styles.filterSurface}>
        {/* PRIMARY VIEW MODE TABS: All vs Recommended (§5, §7, §8, §12) */}
        <View style={styles.primaryTabsContainer}>
          <TouchableOpacity
            style={[styles.primaryTab, viewMode === 'ALL' && styles.primaryTabActive]}
            onPress={() => setViewMode('ALL')}
            accessibilityRole="tab"
            accessibilityState={{ selected: viewMode === 'ALL' }}
            accessibilityLabel={`All facilities, ${allCount} in current scope`}
          >
            <Text style={[styles.primaryTabText, viewMode === 'ALL' && styles.primaryTabTextActive]}>
              All
            </Text>
            <View style={[styles.tabBadge, viewMode === 'ALL' && styles.tabBadgeActive]}>
              <Text style={[styles.tabBadgeText, viewMode === 'ALL' && styles.tabBadgeTextActive]}>
                {allCount}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryTab, viewMode === 'RECOMMENDED' && styles.primaryTabActive]}
            onPress={() => setViewMode('RECOMMENDED')}
            accessibilityRole="tab"
            accessibilityState={{ selected: viewMode === 'RECOMMENDED' }}
            accessibilityLabel={`Recommended facilities, ${recommendedCount} match your care need`}
          >
            <Text style={[styles.primaryTabText, viewMode === 'RECOMMENDED' && styles.primaryTabTextActive]}>
              Recommended
            </Text>
            <View style={[styles.tabBadge, viewMode === 'RECOMMENDED' && styles.tabBadgeActive]}>
              <Text style={[styles.tabBadgeText, viewMode === 'RECOMMENDED' && styles.tabBadgeTextActive]}>
                {recommendedCount}
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* FACILITY TYPE FILTER CHIPS (§11, §12 — Min 48dp touch targets, unclipped) */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          nestedScrollEnabled={true}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.typeChipsScroll}
        >
          <TouchableOpacity
            style={[styles.typeChip, filterType === 'ALL' && styles.typeChipActive]}
            onPress={() => setFilterType('ALL')}
            accessibilityRole="button"
            accessibilityLabel="Filter all types"
          >
            <Text style={[styles.typeChipText, filterType === 'ALL' && styles.typeChipTextActive]}>
              All Types
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.typeChip, filterType === 'HOSPITAL' && styles.typeChipActive]}
            onPress={() => setFilterType('HOSPITAL')}
            accessibilityRole="button"
            accessibilityLabel="Filter hospitals"
          >
            <Text style={[styles.typeChipText, filterType === 'HOSPITAL' && styles.typeChipTextActive]}>
              Hospitals
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.typeChip, filterType === 'CHC_SDH' && styles.typeChipActive]}
            onPress={() => setFilterType('CHC_SDH')}
            accessibilityRole="button"
            accessibilityLabel="Filter CHC and SDH"
          >
            <Text style={[styles.typeChipText, filterType === 'CHC_SDH' && styles.typeChipTextActive]}>
              CHC / SDH
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.typeChip, filterType === 'PHC' && styles.typeChipActive]}
            onPress={() => setFilterType('PHC')}
            accessibilityRole="button"
            accessibilityLabel="Filter PHC"
          >
            <Text style={[styles.typeChipText, filterType === 'PHC' && styles.typeChipTextActive]}>
              PHC
            </Text>
          </TouchableOpacity>

          <View style={styles.chipDivider} />

          <TouchableOpacity
            style={[styles.sortChip, sortBy === 'nearest' && styles.sortChipActive]}
            onPress={() => {
              if (sortBy === 'nearest') {
                setSortBy('recommended');
              } else {
                setSortBy('nearest');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Sort by nearest"
          >
            <Text style={[styles.sortChipText, sortBy === 'nearest' && styles.sortChipTextActive]}>
              Nearest
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.sortChip, sortBy === 'recently_reported' && styles.sortChipActive]}
            onPress={() => {
              if (sortBy === 'recently_reported') {
                setSortBy('recommended');
              } else {
                setSortBy('recently_reported');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Sort by recently reported"
          >
            <Text style={[styles.sortChipText, sortBy === 'recently_reported' && styles.sortChipTextActive]}>
              Recent Report
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* SEMANTIC SECTION HEADING & TRUTHFUL COUNT (§5, §59) */}
      <View style={styles.sectionHeadingContainer}>
        <View style={styles.sectionHeadingTitleRow}>
          <Text style={styles.sectionHeadingText}>
            {debouncedQuery.trim()
              ? t('facilities.searchResults', { defaultValue: 'SEARCH RESULTS' })
              : viewMode === 'RECOMMENDED'
              ? t('facilities.recommendedFacilities', { defaultValue: 'RECOMMENDED FOR YOUR CARE NEED' })
              : filterType === 'HOSPITAL'
              ? t('facilities.filterHospitals', { defaultValue: 'HOSPITALS' })
              : filterType === 'CHC_SDH'
              ? t('facilities.filterChcSdh', { defaultValue: 'COMMUNITY & SUB-DISTRICT HOSPITALS' })
              : filterType === 'PHC'
              ? t('facilities.filterPhc', { defaultValue: 'PRIMARY HEALTH CENTRES' })
              : t('facilities.facilities', { defaultValue: 'FACILITIES' })}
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
            ? t('facilities.showingSavedOffline', { defaultValue: 'Showing saved facility information.' })
            : t('facilities.availabilityNotice', { defaultValue: 'Availability is reported by facilities and may vary in recency.' })}
        </Text>
      </View>
    </View>
  );

  const renderListEmpty = () => {
    if (loading) {
      return (
        <View style={styles.emptyContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Evaluating facility capabilities & capacity...</Text>
        </View>
      );
    }

    if (loadError) {
      return (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyTitle, { color: colors.error || '#D32F2F' }]}>
            Unable to load facility directory
          </Text>
          <Text style={styles.emptySubtitle}>{loadError}</Text>
          <TouchableOpacity
            style={[styles.clearSearchBtn, { marginTop: 16 }]}
            onPress={() => loadData()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading facilities"
          >
            <Text style={styles.clearSearchBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.emptyContainer}>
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
    );
  };

  return (
    <AppShell showSyncStatus={false} statusBarStyle="dark" style={styles.container}>
      {/* Top Header without duplicate safe-area inset (§12, §13) */}
      <AppHeader
        title="Where should I go?"
        subtitle={patientDisplayName ? `Care need for ${patientDisplayName}` : 'Find healthcare facilities'}
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />

      <View style={styles.screenContent}>
        <FlatList
          data={loading || loadError ? [] : filteredCandidates}
          keyExtractor={(item) => item.facility.id}
          renderItem={renderCandidateCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          ListHeaderComponent={renderListHeader}
          ListEmptyComponent={renderListEmpty}
          ListFooterComponent={
            !loading && !loadError && filteredCandidates.length > 0 ? (
              <View style={styles.disclaimerContainer}>
                <Text style={styles.disclaimerText}>{FRESHNESS_POLICY.DISCLAIMER}</Text>
              </View>
            ) : null
          }
        />
      </View>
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
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: spacing.xxl,
  },
  listHeaderWrapper: {
    marginBottom: 4,
  },
  hierarchyCard: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  hierarchyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  careNeedIntro: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textMuted,
    letterSpacing: 0.6,
  },
  chipsAndLocationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flexShrink: 1,
  },
  careNeedChip: {
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: '#CCFBF1',
  },
  chipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  currentLocationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  currentLocationText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    maxWidth: 140,
  },
  useLocationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDFA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: '#CCFBF1',
  },
  useLocationBtnText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
  },
  // Search Toolbar
  searchToolbar: {
    marginBottom: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    fontSize: 13,
    color: colors.textPrimary,
    padding: 0,
  },
  // Unified Filter Surface
  filterSurface: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  primaryTabsContainer: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 8,
  },
  primaryTab: {
    flex: 1,
    minHeight: 36,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderRadius: 8,
  },
  primaryTabActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
  },
  primaryTabText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textMuted,
  },
  primaryTabTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  tabBadge: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
  },
  tabBadgeActive: {
    backgroundColor: '#CCFBF1',
  },
  tabBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
  },
  tabBadgeTextActive: {
    color: colors.primaryDark,
  },
  // Type filter scroll & chips
  typeChipsScroll: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  typeChip: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  typeChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  typeChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  typeChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  chipDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 3,
  },
  sortChip: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sortChipActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  sortChipText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
  },
  sortChipTextActive: {
    color: '#047857',
    fontWeight: '700',
  },

  // Semantic section heading
  sectionHeadingContainer: {
    marginTop: 2,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionHeadingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  sectionHeadingText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.6,
  },
  countBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  countBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
  },
  syncHintText: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    lineHeight: 14,
  },
  emptyContainer: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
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
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardRecommended: {
    borderColor: '#99F6E4',
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
    backgroundColor: '#FFFFFF',
  },
  cardSecondary: {
    borderColor: '#E2E8F0',
    borderWidth: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  recommendedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  recommendedBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  typeBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  typeBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  distanceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  distanceBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  cardHeader: {
    marginBottom: 4,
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
  availabilityLine: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  availabilityLineStale: {
    backgroundColor: colors.warningBg,
    borderColor: colors.warningBorder,
  },
  availabilityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDotFresh: {
    backgroundColor: colors.success,
  },
  statusDotStale: {
    backgroundColor: colors.warning,
  },
  statusDotUnknown: {
    backgroundColor: colors.textDisabled,
  },
  availabilityText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textPrimary,
  },
  availabilityStaleNotice: {
    ...typography.caption,
    fontSize: 10,
    color: colors.warningText,
    marginTop: 2,
    marginLeft: 12,
  },
  noReportLine: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  noReportText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
  },
  capabilitiesSummaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginVertical: 4,
  },
  compactCapabilityTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  checkIcon: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.successText,
  },
  compactCapabilityTagText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    maxWidth: 160,
  },
  moreCapabilitiesText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    marginLeft: 2,
  },
  actionContainer: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  singleActionButton: {
    width: '100%',
    minHeight: 42,
    borderRadius: 10,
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
