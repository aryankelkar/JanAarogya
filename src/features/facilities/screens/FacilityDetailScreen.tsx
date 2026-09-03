/**
 * Comprehensive Facility Detail Screen.
 *
 * Presents verified facility identity, geographical coordinates,
 * normalized capability breakdown, reported operational capacity metrics,
 * freshness indicators, and government data provenance.
 *
 * Aligned with Architecture.md §15, PRD.md §10, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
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
import {
  formatFreshnessLabel,
  formatReportedAvailability,
  FRESHNESS_POLICY,
} from '../services/capacityFreshness';
import { Facility, FacilityCapability, FacilityCapacity } from '../../../types/domain';
import { colors, spacing } from '../../../core/theme';
const borderRadius = { sm: 4, md: 8, lg: 12 };
import { logger } from '../../../core/logger';

export interface FacilityDetailScreenParams {
  facilityId: string;
  careNeedId?: string;
  onSelectFacility?: (facilityId: string, facilityName: string) => void;
}

export const FacilityDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<{ params: FacilityDetailScreenParams }, 'params'>>();
  const navigation = useNavigation<any>();

  const { facilityId, careNeedId } = route.params || {};

  const [loading, setLoading] = useState(true);
  const [facility, setFacility] = useState<Facility | null>(null);
  const [capabilities, setCapabilities] = useState<FacilityCapability[]>([]);
  const [capacities, setCapacities] = useState<FacilityCapacity[]>([]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [fac, caps, capsList] = await Promise.all([
        facilityRepository.getById(facilityId),
        facilityCapabilityRepository.getFacilityCapabilities(facilityId),
        facilityCapacityRepository.getFacilityCapacity(facilityId),
      ]);
      setFacility(fac);
      setCapabilities(caps);
      setCapacities(capsList);
    } catch (err) {
      logger.error('FacilityDetailScreen', 'Error loading facility detail', { error: String(err) });
    } finally {
      setLoading(false);
    }
  }, [facilityId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelect = () => {
    if (facility) {
      if (route.params?.onSelectFacility) {
        route.params.onSelectFacility(facility.id, facility.name);
      }
      navigation.goBack();
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Facility details" onBack={() => navigation.goBack()} />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading facility profile...</Text>
        </View>
      </View>
    );
  }

  if (!facility) {
    return (
      <View style={styles.container}>
        <AppHeader title="Facility details" onBack={() => navigation.goBack()} />
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Facility not found</Text>
        </View>
      </View>
    );
  }

  const services = capabilities.filter(c => c.capabilityType === 'SERVICE' && c.available);
  const specialties = capabilities.filter(c => c.capabilityType === 'SPECIALTY' && c.available);
  const resources = capabilities.filter(c => c.capabilityType === 'RESOURCE' && c.available);
  const diagnostics = capabilities.filter(c => c.capabilityType === 'DIAGNOSTIC' && c.available);

  return (
    <View style={styles.container}>
      <AppHeader
        title={facility.name}
        subtitle={`${facility.type.replace('_', ' ')} · ${facility.district}`}
        onBack={() => navigation.goBack()}
      />

      <ScreenContainer scrollable={true} style={styles.scrollContent}>
        <ScrollView contentContainerStyle={styles.innerContent}>
          {/* Main Info Card */}
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.headerLeft}>
                <Text style={styles.title}>{facility.name}</Text>
                <Text style={styles.subtext}>
                  {facility.ownership} · Tier {facility.referralLevel || 2}
                </Text>
              </View>
              <StatusBadge label={facility.status || 'active'} variant="success" />
            </View>

            {facility.address && (
              <View style={styles.infoRow}>
                <AppIcon name="location" size={16} color={colors.textSecondary} />
                <Text style={styles.infoText}>{facility.address}, {facility.taluka || facility.block}, {facility.district}</Text>
              </View>
            )}

            {facility.phone && (
              <View style={styles.infoRow}>
                <AppIcon name="phone" size={16} color={colors.textSecondary} />
                <Text style={styles.infoText}>{facility.phone}</Text>
              </View>
            )}

            {facility.latitude !== null && facility.longitude !== null && (
              <View style={styles.infoRow}>
                <AppIcon name="info" size={16} color={colors.textSecondary} />
                <Text style={styles.infoText}>Verified GPS: {facility.latitude?.toFixed(4)}, {facility.longitude?.toFixed(4)}</Text>
              </View>
            )}
          </View>

          {/* Operational Capacity Section */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Reported bed capacity</Text>
            {capacities.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.emptyCapacity}>Operational capacity report unavailable for this facility.</Text>
              </View>
            ) : (
              capacities.map(cap => (
                <View key={cap.id} style={styles.capacityCard}>
                  <View style={styles.capacityHeader}>
                    <Text style={styles.capacityType}>{cap.capacityType.replace('_', ' ')}</Text>
                    <Text style={styles.capacityFreshness}>{formatFreshnessLabel(cap.reportedAt)}</Text>
                  </View>
                  <Text style={styles.capacityMain}>
                    {formatReportedAvailability(cap.reportedAvailable, cap.status)}
                  </Text>
                  <View style={styles.capacityMetaRow}>
                    <Text style={styles.capacityMeta}>Total: {cap.total}</Text>
                    <Text style={styles.capacityMeta}>Occupied: {cap.occupied}</Text>
                    <Text style={styles.capacityMeta}>Status: {cap.receivingStatus}</Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Clinical Services */}
          {services.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Clinical services</Text>
              <View style={styles.chipsWrap}>
                {services.map(s => (
                  <View key={s.id} style={styles.chip}>
                    <Text style={styles.chipText}>✓ {s.capabilityCode.replace('_', ' ')}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Medical Specialties */}
          {specialties.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Specialties available</Text>
              <View style={styles.chipsWrap}>
                {specialties.map(s => (
                  <View key={s.id} style={styles.chip}>
                    <Text style={styles.chipText}>✓ {s.capabilityCode}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Critical Resources & Diagnostics */}
          {(resources.length > 0 || diagnostics.length > 0) && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Resources & diagnostics</Text>
              <View style={styles.chipsWrap}>
                {resources.map(r => (
                  <View key={r.id} style={styles.chipHighlight}>
                    <Text style={styles.chipHighlightText}>✓ {r.capabilityCode.replace('_', ' ')}</Text>
                  </View>
                ))}
                {diagnostics.map(d => (
                  <View key={d.id} style={styles.chip}>
                    <Text style={styles.chipText}>✓ {d.capabilityCode.replace('_', ' ')}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* Provenance & Disclaimer */}
          <View style={styles.provenanceCard}>
            <Text style={styles.provenanceTitle}>Data source & verification</Text>
            <Text style={styles.provenanceText}>
              Source: {facility.sourceName || 'Maharashtra Public Health Department'}
            </Text>
            {facility.verifiedAt && (
              <Text style={styles.provenanceText}>Verified on: {facility.verifiedAt}</Text>
            )}
            <Text style={styles.disclaimerText}>{FRESHNESS_POLICY.DISCLAIMER}</Text>
          </View>

          {careNeedId && (
            <AppButton
              title="Select facility for referral"
              onPress={handleSelect}
              variant="primary"
              style={styles.selectButton}
            />
          )}
        </ScrollView>
      </ScreenContainer>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { flex: 1 },
  innerContent: { padding: spacing.md, paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing.sm },
  headerLeft: { flex: 1, paddingRight: spacing.sm },
  title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
  subtext: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  infoRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs },
  infoText: { fontSize: 13, color: colors.textPrimary, marginLeft: spacing.xs, flex: 1 },
  section: { marginBottom: spacing.md },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  capacityCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  capacityHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  capacityType: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  capacityFreshness: { fontSize: 11, color: colors.textSecondary },
  capacityMain: { fontSize: 15, fontWeight: '700', color: colors.primary, marginBottom: spacing.xs },
  capacityMetaRow: { flexDirection: 'row', justifyContent: 'space-between' },
  capacityMeta: { fontSize: 12, color: colors.textSecondary },
  emptyCapacity: { fontSize: 13, color: colors.textSecondary, fontStyle: 'italic' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    backgroundColor: '#E8F5E9',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
  },
  chipText: { fontSize: 12, color: '#2E7D32', fontWeight: '600' },
  chipHighlight: {
    backgroundColor: '#E3F2FD',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: borderRadius.sm,
  },
  chipHighlightText: { fontSize: 12, color: '#1565C0', fontWeight: '600' },
  provenanceCard: {
    backgroundColor: '#F9F9F9',
    padding: spacing.md,
    borderRadius: borderRadius.sm,
    marginVertical: spacing.md,
  },
  provenanceTitle: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 2 },
  provenanceText: { fontSize: 11, color: colors.textSecondary },
  disclaimerText: { fontSize: 11, color: colors.textSecondary, fontStyle: 'italic', marginTop: spacing.xs },
  selectButton: { marginTop: spacing.sm },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  loadingText: { marginTop: spacing.md, fontSize: 13, color: colors.textSecondary },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
});
