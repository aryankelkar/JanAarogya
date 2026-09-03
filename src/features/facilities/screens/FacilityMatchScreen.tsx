/**
 * Capacity-Aware Facility Match & Navigation Screen.
 *
 * Evaluates patient clinical Care Need against verified facility capabilities,
 * reported operational bed capacity, freshness timestamps, and distance.
 * Presents explainable checkmarks, transparent warnings, and one-tap referral routing.
 *
 * Aligned with Design.md, Architecture.md §15, PRD.md §10, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { facilityCapabilityRepository } from '../../../storage/repositories/facilityCapabilityRepository';
import { facilityCapacityRepository } from '../../../storage/repositories/facilityCapacityRepository';
import { careNeedRepository } from '../../../storage/repositories/careNeedRepository';
import { facilityMatchingService } from '../services/facilityMatchingService';
import { FRESHNESS_POLICY } from '../services/capacityFreshness';
import { voiceService } from '../../../services/voiceService';
import { CareNeed, FacilityMatchCandidate } from '../../../types/domain';
import { colors, spacing, typography } from '../../../core/theme';
const borderRadius = { sm: 4, md: 8, lg: 12 };
import { logger } from '../../../core/logger';

export interface FacilityMatchScreenParams {
  careNeedId: string;
  patientId: string;
  patientName?: string;
  originDistrict?: string;
  originTaluka?: string;
  originLatitude?: number;
  originLongitude?: number;
  onSelectFacility?: (facilityId: string, facilityName: string, careNeedId: string) => void;
}

export const FacilityMatchScreen: React.FC = () => {
  const route = useRoute<RouteProp<{ params: FacilityMatchScreenParams }, 'params'>>();
  const navigation = useNavigation<any>();

  const {
    careNeedId,
    patientId,
    patientName,
    originLatitude,
    originLongitude,
  } = route.params || {};

  const [loading, setLoading] = useState(true);
  const [careNeed, setCareNeed] = useState<CareNeed | null>(null);
  const [candidates, setCandidates] = useState<FacilityMatchCandidate[]>([]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      // Ensure seed data exists
      await facilityCapabilityRepository.seedInitialCapabilities();
      await facilityCapacityRepository.seedInitialCapacity();

      // Load Care Need or synthesize general browse care need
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

      // Load facilities, capabilities, capacities
      const [facList, capList, capacityList] = await Promise.all([
        facilityRepository.getAll(),
        facilityCapabilityRepository.getAllCapabilities(),
        facilityCapacityRepository.getFacilityCapacity('fac_karjat_sdh').then(async (karjat) => {
          const alibag = await facilityCapacityRepository.getFacilityCapacity('fac_alibag_dh');
          return [...karjat, ...alibag];
        }),
      ]);

      const originCoords =
        originLatitude && originLongitude
          ? { latitude: originLatitude, longitude: originLongitude }
          : { latitude: 18.9103, longitude: 73.3283 }; // Default Karjat/Shivajinagar field coordinates

      const matched = facilityMatchingService.matchFacilities(
        cn,
        facList,
        capList,
        capacityList,
        { originCoords }
      );

      setCandidates(matched);

      // Voice narration for top recommendation
      if (matched.length > 0 && matched[0].recommended) {
        const top = matched[0];
        voiceService.speak(
          `Top recommended facility is ${top.facility.name}. ${top.positiveReasons.slice(0, 2).join('. ')}.`
        );
      }
    } catch (err) {
      logger.error('FacilityMatchScreen', 'Error matching facilities', { error: String(err) });
    } finally {
      setLoading(false);
    }
  }, [careNeedId, originLatitude, originLongitude]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectFacility = (cand: FacilityMatchCandidate) => {
    if (route.params?.onSelectFacility) {
      route.params.onSelectFacility(cand.facility.id, cand.facility.name, careNeedId);
      navigation.goBack();
    } else {
      // Navigate to CreateReferral or ReferralDetail with pre-filled destination
      navigation.navigate('CreateReferral', {
        patientId: careNeed?.patientId,
        destinationFacilityId: cand.facility.id,
        destinationFacilityName: cand.facility.name,
        careNeedId: careNeedId,
      });
    }
  };

  const handleViewDetails = (cand: FacilityMatchCandidate) => {
    navigation.navigate('FacilityDetail', {
      facilityId: cand.facility.id,
      careNeedId,
    });
  };

  const renderCandidateCard = ({ item }: { item: FacilityMatchCandidate }) => {
    const isRecommended = item.recommended;

    return (
      <View style={[styles.card, isRecommended && styles.cardRecommended]}>
        {isRecommended && (
          <View style={styles.recommendedBadge}>
            <AppIcon name="check" size={14} color="#FFFFFF" />
            <Text style={styles.recommendedText}>Top recommended match</Text>
          </View>
        )}

        {/* Header */}
        <View style={styles.cardHeader}>
          <View style={styles.headerLeft}>
            <Text style={styles.facilityName}>{item.facility.name}</Text>
            <Text style={styles.facilityMeta}>
              {item.facility.type.replace('_', ' ')} · {item.facility.district}
              {item.distanceKm !== null && item.distanceKm !== undefined ? ` · ${item.distanceKm} km away` : ''}
            </Text>
          </View>
          <StatusBadge
            label={item.suitability.replace('_', ' ')}
            variant={
              item.suitability === 'EXACT_MATCH'
                ? 'success'
                : item.suitability === 'SUITABLE'
                ? 'info'
                : item.suitability === 'PARTIAL'
                ? 'warning'
                : 'neutral'
            }
          />
        </View>

        {/* Reported Capacity & Freshness */}
        <View style={styles.capacityRow}>
          <View style={styles.capacityChip}>
            <AppIcon name="medical" size={14} color={colors.primary} />
            <Text style={styles.capacityText}>
              {item.reportedAvailable !== undefined
                ? `${item.reportedAvailable} beds reported available`
                : 'Availability unavailable'}
            </Text>
          </View>
          <Text
            style={[
              styles.freshnessText,
              item.freshness === 'FRESH'
                ? styles.freshnessFresh
                : item.freshness === 'AGING'
                ? styles.freshnessAging
                : styles.freshnessStale,
            ]}
          >
            {item.freshnessLabel}
          </Text>
        </View>

        {/* Explainable Positive Reasons */}
        <View style={styles.reasonsList}>
          {item.positiveReasons.map((reason, idx) => (
            <View key={idx} style={styles.reasonRow}>
              <Text style={styles.checkIcon}>✓</Text>
              <Text style={styles.reasonText}>{reason}</Text>
            </View>
          ))}
        </View>

        {/* Transparent Explainability & Warnings */}
        {(!isRecommended && item.warnings.length === 0) ? (
          <View style={styles.warningsList}>
            <View style={styles.warningRow}>
              <Text style={styles.warnIcon}>ℹ</Text>
              <Text style={styles.warningText}>Not recommended for this specific clinical care need</Text>
            </View>
          </View>
        ) : null}

        {/* Transparent Warnings */}
        {item.warnings.length > 0 && (
          <View style={styles.warningsList}>
            {item.warnings.map((warn, idx) => (
              <View key={idx} style={styles.warningRow}>
                <Text style={styles.warnIcon}>⚠</Text>
                <Text style={styles.warningText}>{warn}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Action Buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.detailsButton}
            onPress={() => handleViewDetails(item)}
          >
            <Text style={styles.detailsButtonText}>View details</Text>
          </TouchableOpacity>
          {careNeedId && careNeedId !== 'cn_general_browse' ? (
            <AppButton
              title="Route referral"
              onPress={() => handleSelectFacility(item)}
              variant={isRecommended ? 'primary' : 'secondary'}
              size="sm"
              style={styles.routeButton}
            />
          ) : (
            <AppButton
              title="View details"
              onPress={() => handleViewDetails(item)}
              variant={isRecommended ? 'primary' : 'outline'}
              size="sm"
              style={styles.routeButton}
            />
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title={careNeedId && careNeedId !== 'cn_general_browse' ? 'Suitable facilities' : 'Hospital Bed Availability'}
        subtitle={patientName ? `Care need for ${patientName}` : 'Reported bed availability'}
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
      />

      <ScreenContainer scrollable={false} style={styles.screenContent}>
        {/* Care Need Summary Card */}
        {careNeed && (
          <View style={styles.summaryCard}>
            <View style={styles.summaryTop}>
              <Text style={styles.summaryTitle}>Structured care need</Text>
              <StatusBadge
                label={careNeed.urgency.toUpperCase()}
                variant={careNeed.urgency === 'emergency' ? 'error' : 'warning'}
              />
            </View>
            <Text style={styles.summaryDetail}>
              Level: {careNeed.careLevel} · Service: {careNeed.requiredService.replace('_', ' ')} · Specialty: {careNeed.requiredSpecialty}
            </Text>
            {careNeed.requiredBedType !== 'NONE' && (
              <Text style={styles.summarySub}>
                Required bed: {careNeed.requiredBedType.replace('_', ' ')}
                {careNeed.oxygenRequired ? ' · Oxygen required' : ''}
              </Text>
            )}
          </View>
        )}

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Evaluating facility capabilities & capacity...</Text>
          </View>
        ) : candidates.length === 0 ? (
          <View style={styles.centered}>
            <Text style={styles.emptyTitle}>No matching facilities found</Text>
            <Text style={styles.emptySubtitle}>
              Try broadening your catchment area or adjusting the required care level.
            </Text>
          </View>
        ) : (
          <FlatList
            data={candidates}
            keyExtractor={item => item.facility.id}
            renderItem={renderCandidateCard}
            contentContainerStyle={styles.listContent}
            ListFooterComponent={
              <View style={styles.disclaimerContainer}>
                <Text style={styles.disclaimerText}>{FRESHNESS_POLICY.DISCLAIMER}</Text>
              </View>
            }
          />
        )}
      </ScreenContainer>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  screenContent: { flex: 1, paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  summaryCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: colors.primary,
  },
  summaryTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  summaryTitle: { fontSize: typography.bodyBold.fontSize, fontWeight: '700', color: colors.textPrimary },
  summaryDetail: { fontSize: typography.caption.fontSize, color: colors.textSecondary, marginTop: 2 },
  summarySub: { fontSize: typography.caption.fontSize, color: colors.textSecondary, marginTop: 2 },
  listContent: { paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  cardRecommended: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  recommendedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
    marginBottom: spacing.sm,
  },
  recommendedText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', marginLeft: 4 },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  headerLeft: { flex: 1, paddingRight: spacing.sm },
  facilityName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  facilityMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  capacityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  capacityChip: { flexDirection: 'row', alignItems: 'center' },
  capacityText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary, marginLeft: spacing.xs },
  freshnessText: { fontSize: 11, fontWeight: '500' },
  freshnessFresh: { color: '#2E7D32' },
  freshnessAging: { color: '#ED6C02' },
  freshnessStale: { color: '#D32F2F' },
  reasonsList: { marginTop: spacing.sm },
  reasonRow: { flexDirection: 'row', alignItems: 'flex-start', marginVertical: 2 },
  checkIcon: { color: '#2E7D32', fontSize: 13, fontWeight: '700', marginRight: 6 },
  reasonText: { fontSize: 12, color: colors.textPrimary, flex: 1 },
  warningsList: { marginTop: spacing.xs, backgroundColor: '#FFF8E1', padding: spacing.xs, borderRadius: borderRadius.sm },
  warningRow: { flexDirection: 'row', alignItems: 'flex-start', marginVertical: 1 },
  warnIcon: { color: '#ED6C02', fontSize: 12, fontWeight: '700', marginRight: 6 },
  warningText: { fontSize: 11, color: '#795548', flex: 1 },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: spacing.md,
    paddingTop: spacing.xs,
  },
  detailsButton: { marginRight: spacing.md, paddingVertical: spacing.xs },
  detailsButtonText: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  routeButton: { minWidth: 120 },
  disclaimerContainer: {
    padding: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: '#F5F5F5',
    borderRadius: borderRadius.sm,
  },
  disclaimerText: { fontSize: 11, color: colors.textSecondary, textAlign: 'center', fontStyle: 'italic' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  loadingText: { marginTop: spacing.md, fontSize: 13, color: colors.textSecondary },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  emptySubtitle: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xs },
});
