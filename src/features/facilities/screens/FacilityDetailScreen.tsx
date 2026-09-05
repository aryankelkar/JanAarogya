/**
 * Dedicated Full-Screen Healthcare Facility Details Screen.
 *
 * Implements National-Quality Patient Care Decision Hierarchy:
 *   1. Facility Identity & Care Match Pill ("Recommended for your care need")
 *   2. Authoritative Bed Availability & Recency (Single cautionary warning, no "SUITABLE" badge)
 *   3. Why This Facility (Plain-language care match checkmarks)
 *   4. Official Facility Information (Authority, District/Taluka, Sanctioned Capacity baseline)
 *   5. Location & Lightweight In-App Map Preview (Verified coordinate provenance, zero raw lat/lon)
 *   6. Compact Contact Row (Zero oversized disabled cards)
 *   7. Sticky Bottom Action Bar ([Directions], [Call Hospital], or [Route Referral Here])
 *
 * Scrolling Architecture: Exactly ONE vertical ScrollView with dedicated bottom padding.
 * Zero competing bottom navigation (Tab bar is hidden when this route is focused).
 * Aligned with Architectural Refinements and Final Acceptance Criteria.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { facilityRepository } from '../../../storage/repositories/facilityRepository';
import { facilityCapabilityRepository } from '../../../storage/repositories/facilityCapabilityRepository';
import { facilityCapacityRepository } from '../../../storage/repositories/facilityCapacityRepository';
import { careNeedRepository } from '../../../storage/repositories/careNeedRepository';
import { locationService } from '../../../services/locationService';
import { facilityActionService, formatCapabilityName } from '../services/facilityActionService';
import { formatRecencyLabel } from '../services/capacityFreshness';
import { useSessionStore } from '../../../core/sessionStore';
import {
  Facility,
  FacilityCapability,
  FacilityCapacity,
  FacilityMatchCandidate,
  CareNeed,
} from '../../../types/domain';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export interface FacilityDetailScreenParams {
  facilityId: string;
  careNeedId?: string;
  patientId?: string;
  patientName?: string;
  originLatitude?: number;
  originLongitude?: number;
  candidate?: FacilityMatchCandidate;
  onSelectFacility?: (facilityId: string, facilityName: string) => void;
}

function getFriendlyService(service?: string, specialty?: string): string {
  if (specialty === 'GENERAL_MEDICINE' || service === 'MEDICINE') return 'General Medicine';
  if (specialty === 'OBSTETRICS_GYNECOLOGY' || service === 'OBSTETRICS_GYNECOLOGY') return 'Maternity & Delivery';
  if (specialty === 'PEDIATRICS' || service === 'PEDIATRICS') return 'Child Health';
  if (specialty === 'SURGERY' || service === 'SURGERY') return 'General Surgery';
  if (specialty === 'EMERGENCY' || service === 'EMERGENCY') return 'Emergency Care';
  return (specialty || service || 'General Medicine').replace(/_/g, ' ');
}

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
      return bedType ? bedType.replace(/_/g, ' ') : 'General Ward Bed';
  }
}

export const FacilityDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<{ params: FacilityDetailScreenParams }, 'params'>>();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  const currentRole = useSessionStore((state) => state.currentRole) || 'patient';

  const {
    facilityId,
    careNeedId,
    candidate: initialCandidate,
    originLatitude,
    originLongitude,
    onSelectFacility,
  } = route.params || {};

  const [loading, setLoading] = useState(true);
  const [facility, setFacility] = useState<Facility | null>(initialCandidate?.facility || null);
  const candidate = initialCandidate || null;
  const [capabilities, setCapabilities] = useState<FacilityCapability[]>([]);
  const [capacities, setCapacities] = useState<FacilityCapacity[]>([]);
  const [careNeed, setCareNeed] = useState<CareNeed | null>(null);

  const loadData = useCallback(async () => {
    if (!facilityId) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [fac, caps, capsList, cn] = await Promise.all([
        facilityRepository.getById(facilityId),
        facilityCapabilityRepository.getFacilityCapabilities(facilityId),
        facilityCapacityRepository.getFacilityCapacity(facilityId),
        careNeedId ? careNeedRepository.getCareNeedById(careNeedId) : null,
      ]);

      setFacility(fac);
      setCapabilities(caps);
      setCapacities(capsList);
      if (cn) setCareNeed(cn);
    } catch (err) {
      logger.error('FacilityDetailScreen', 'Error loading facility detail', { error: String(err) });
    } finally {
      setLoading(false);
    }
  }, [facilityId, careNeedId]);

  const scrollRef = useRef<ScrollView>(null);
  const prevFacilityIdRef = useRef<string | null>(null);

  // Imperatively ensure scroll starts at top (y: 0) ONLY when opening a NEW facilityId
  useEffect(() => {
    if (facilityId && facilityId !== prevFacilityIdRef.current) {
      prevFacilityIdRef.current = facilityId;
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [facilityId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading && !facility) {
    return (
      <AppShell statusBarStyle="dark" style={styles.container}>
        <AppHeader
          title={t('facilities.facilityDetails', { defaultValue: 'Facility Details' })}
          onBack={() => navigation.goBack()}
        />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </AppShell>
    );
  }

  if (!facility) {
    return (
      <AppShell statusBarStyle="dark" style={styles.container}>
        <AppHeader
          title={t('facilities.facilityDetails', { defaultValue: 'Facility Details' })}
          onBack={() => navigation.goBack()}
        />
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Facility not found</Text>
        </View>
      </AppShell>
    );
  }

  // Authoritative data resolution
  const fac = facility;
  const isRecommended = candidate?.recommended ?? true;
  const isStale = candidate?.freshness === 'STALE';
  const hasReportedCapacity =
    candidate?.reportedAvailable !== undefined && candidate?.reportedAvailable !== null;

  const relevantCapacity = capacities.length > 0 ? capacities[0] : null;
  const reportedAvailable = candidate?.reportedAvailable ?? relevantCapacity?.reportedAvailable ?? null;
  const reportedAt = candidate ? relevantCapacity?.reportedAt : null;
  const recencyText = formatRecencyLabel(reportedAt);

  const hasVerifiedPhone = Boolean(fac.phone && fac.phone.trim().length > 5);
  const hasVerifiedCoords =
    locationService.isValidCoordinate(fac.latitude, fac.longitude) &&
    fac.coordinateConfidence !== 'UNKNOWN' &&
    fac.coordinateConfidence !== 'LOW';

  // Distance calculation (Zero fake 0 km away)
  const distanceKm = candidate?.distanceKm ?? (
    originLatitude && originLongitude && fac.latitude && fac.longitude
      ? locationService.calculateDistance(
          { latitude: originLatitude, longitude: originLongitude },
          { latitude: fac.latitude, longitude: fac.longitude }
        )
      : null
  );
  const formattedDistance = locationService.formatDistance(
    distanceKm,
    candidate?.distanceConfidence || 'MEDIUM'
  );

  const handleCall = () => {
    facilityActionService.handleCallFacility(fac);
  };

  const handleDirections = () => {
    facilityActionService.handleOpenDirections(fac);
  };

  const handleRouteReferral = () => {
    facilityActionService.dispatchAction({
      role: currentRole,
      action: 'ROUTE_REFERRAL',
      navigation,
      facility: fac,
      candidate: candidate,
      careNeedId,
      onSelectFacility,
    });
  };

  // Only healthcare providers (ASHA or Doctor) can route referrals
  const canRouteReferral = (currentRole === 'asha' || currentRole === 'doctor');

  return (
    <AppShell statusBarStyle="dark" style={styles.container}>
      <AppHeader
        title={t('facilities.facilityDetails', { defaultValue: 'Facility Details' })}
        subtitle={`${fac.type ? fac.type.replace(/_/g, ' ') : 'Healthcare Facility'} · ${fac.district}`}
        onBack={() => navigation.goBack()}
      />

      <View style={styles.contentWrapper}>
        {/* EXACTLY ONE VERTICAL SCROLLING PARENT */}
        <ScrollView
          ref={scrollRef}
          key={facilityId}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* ============================================================ */}
          {/* 1. FACILITY IDENTITY & RECOMMENDATION PILL                   */}
          {/* ============================================================ */}
          <View style={styles.identityCard}>
            <View style={styles.typeBadgeRow}>
              <Text style={styles.typeTag}>
                {fac.type ? fac.type.replace(/_/g, ' ').toUpperCase() : 'HEALTHCARE FACILITY'}
              </Text>
            </View>

            <Text style={styles.facilityTitle}>{fac.name}</Text>
            <Text style={styles.facilityLocality}>
              {fac.taluka ? `${fac.taluka}, ` : ''}{fac.district}
              {formattedDistance !== 'Distance unavailable' ? ` · ${formattedDistance}` : ''}
            </Text>

            {/* Recommendation Pill */}
            {isRecommended ? (
              <View style={styles.recommendedPill}>
                <AppIcon name="check" size="xs" color={colors.surface} />
                <Text style={styles.recommendedPillText}>
                  {t('facilities.recommendedForYou', { defaultValue: 'Recommended for your care need' })}
                </Text>
              </View>
            ) : (
              <View style={styles.notRecommendedPill}>
                <AppIcon name="warning" size="xs" color={colors.warningText} />
                <Text style={styles.notRecommendedPillText}>
                  {t('facilities.notRecommended', { defaultValue: 'Not recommended for this care need' })}
                </Text>
              </View>
            )}
          </View>

          {/* ============================================================ */}
          {/* 2. AVAILABILITY (Authoritative & Separated from Match)       */}
          {/* ============================================================ */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>
                {t('facilities.availability', { defaultValue: 'AVAILABILITY' })}
              </Text>
              <Text style={styles.sectionBadge}>
                {t('facilities.facilityReported', { defaultValue: 'Facility-Reported' })}
              </Text>
            </View>

            {hasReportedCapacity && reportedAvailable !== null ? (
              <View style={[styles.availabilityBox, isStale && styles.availabilityBoxStale]}>
                <Text style={styles.availabilityNumber}>
                  {t('facilities.generalWardBedsReported', { count: reportedAvailable, defaultValue: `${reportedAvailable} general-ward beds reported available` })}
                </Text>
                <Text style={[styles.recencyLabel, isStale && styles.recencyLabelStale]}>
                  {isStale
                    ? `⚠ ${t('facilities.lastReported', { time: recencyText, defaultValue: `Last reported ${recencyText}` })}`
                    : `${t('facilities.lastReported', { time: recencyText, defaultValue: `Reported ${recencyText}` })}`}
                </Text>
              </View>
            ) : (
              <View style={styles.unknownAvailabilityBox}>
                <Text style={styles.unknownAvailabilityTitle}>
                  {t('facilities.noCapacityReport', { defaultValue: 'No recent capacity report.' })}
                </Text>
                <Text style={styles.unknownAvailabilitySub}>
                  {t('facilities.confirmBeforeTravel', { defaultValue: 'Please confirm before travelling.' })}
                </Text>
              </View>
            )}

            {/* SINGLE cautionary warning notice (Zero duplicate warnings) */}
            <View style={styles.warningNoteRow}>
              <AppIcon name="info" size="xs" color={colors.textMuted} />
              <Text style={styles.warningNoteText}>
                {t('facilities.availabilityMayChange', {
                  defaultValue: 'Availability may have changed. Please confirm before travelling.',
                })}
              </Text>
            </View>
          </View>

          {/* ============================================================ */}
          {/* 3. WHY THIS FACILITY (Care Match)                            */}
          {/* ============================================================ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>
              {t('facilities.whyThisFacility', { defaultValue: 'WHY THIS FACILITY' })}
            </Text>
            <View style={styles.matchList}>
              <View style={styles.matchItemRow}>
                <Text style={styles.matchCheck}>✓</Text>
                <Text style={styles.matchText}>
                  {getFriendlyService(careNeed?.requiredService, careNeed?.requiredSpecialty)}
                </Text>
              </View>
              <View style={styles.matchItemRow}>
                <Text style={styles.matchCheck}>✓</Text>
                <Text style={styles.matchText}>
                  {getFriendlyBedType(careNeed?.requiredBedType)}
                </Text>
              </View>
              {formattedDistance !== 'Distance unavailable' && (
                <View style={styles.matchItemRow}>
                  <Text style={styles.matchCheck}>✓</Text>
                  <Text style={styles.matchText}>{formattedDistance}</Text>
                </View>
              )}
              {!isRecommended && (
                <View style={styles.mismatchItemRow}>
                  <Text style={styles.mismatchCross}>✕</Text>
                  <Text style={styles.mismatchText}>
                    {candidate?.warnings && candidate.warnings.length > 0
                      ? (candidate.warnings.find((w) => w.includes('not available') || w.includes('not registered')) || candidate.warnings[0])
                      : t('facilities.mismatchReason', {
                          defaultValue: 'General ward bed care is not available at this facility.',
                        })}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* ============================================================ */}
          {/* 4. FACILITY INFORMATION (Administrative Baseline)            */}
          {/* ============================================================ */}
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>
                {t('facilities.facilityInfo', { defaultValue: 'FACILITY INFORMATION' })}
              </Text>
              <Text style={styles.sectionBadge}>
                {t('facilities.officialRecord', { defaultValue: 'Official Government Record' })}
              </Text>
            </View>

            <View style={styles.infoTable}>
              <View style={styles.infoRow}>
                <Text style={styles.infoKey}>{t('facilities.authority', { defaultValue: 'Authority' })}</Text>
                <Text style={styles.infoVal}>
                  {fac.departmentAuthority || fac.sourceAuthority || 'Public Health Department, GoM'}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoKey}>{t('facilities.districtTaluka', { defaultValue: 'District / Taluka' })}</Text>
                <Text style={styles.infoVal}>
                  {fac.district} {fac.taluka ? `(${fac.taluka})` : ''}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <View>
                  <Text style={styles.infoKey}>{t('facilities.sanctionedCapacity', { defaultValue: 'Sanctioned' })}</Text>
                  <Text style={styles.infoKeySub}>{t('facilities.administrativeBaseline', { defaultValue: 'Administrative baseline' })}</Text>
                </View>
                <Text style={styles.infoVal}>
                  {fac.bedCapacity && fac.bedCapacity > 0
                    ? t('facilities.totalSanctionedBeds', {
                        count: fac.bedCapacity,
                        defaultValue: `${fac.bedCapacity} total sanctioned beds`,
                      })
                    : t('facilities.subCentreBaseline', { defaultValue: 'Primary / Sub-Centre baseline' })}
                </Text>
              </View>
            </View>

            {capabilities.length > 0 && (
              <View style={styles.capabilitiesContainer}>
                <Text style={styles.capabilitiesHeader}>
                  {t('facilities.clinicalCapabilities', { defaultValue: 'Key Clinical Capabilities' })}
                </Text>
                <View style={styles.capabilitiesPillWrap}>
                  {capabilities.slice(0, 8).map((c) => (
                    <View key={c.id || c.capabilityCode} style={styles.capabilityPill}>
                      <Text style={styles.capabilityPillText}>
                        {formatCapabilityName(c.capabilityCode)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>

          {/* ============================================================ */}
          {/* 5. LOCATION & LIGHTWEIGHT MAP PREVIEW                        */}
          {/* ============================================================ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>
              {t('facilities.location', { defaultValue: 'LOCATION' })}
            </Text>
            <Text style={styles.addressText}>
              {fac.address || `${fac.taluka ? `${fac.taluka}, ` : ''}${fac.district}`}
            </Text>

            {/* Lightweight in-app map preview card (Zero heavy map libraries) */}
            <View style={styles.mapPreviewCard}>
              <View style={styles.mapCanvas}>
                <View style={styles.mapGridLineH1} />
                <View style={styles.mapGridLineH2} />
                <View style={styles.mapGridLineV1} />
                <View style={styles.mapGridLineV2} />
                <View style={styles.mapPinPulse} />
                <View style={styles.mapPinIconBox}>
                  <AppIcon name="hospital" size="sm" color={colors.surface} />
                </View>
              </View>
              <View style={styles.mapPreviewFooter}>
                <View style={styles.mapFooterLeft}>
                  <AppIcon
                    name="check"
                    size="xs"
                    color={hasVerifiedCoords ? colors.success : colors.warningText}
                  />
                  <Text style={styles.mapProvenanceText}>
                    {hasVerifiedCoords && fac.coordinateConfidence === 'HIGH'
                      ? t('facilities.locationVerified', { defaultValue: 'Location verified from official facility record' })
                      : t('facilities.addressOfficialRecord', { defaultValue: 'Address from official facility record' })}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* ============================================================ */}
          {/* 6. CONTACT (Compact Row — Zero Oversized Cards)             */}
          {/* ============================================================ */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>
              {t('facilities.contact', { defaultValue: 'CONTACT' })}
            </Text>
            {hasVerifiedPhone ? (
              <View style={styles.phoneRow}>
                <View style={styles.phoneIconBox}>
                  <AppIcon name="phone" size="xs" color={colors.primaryDark} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.phoneNumberText}>{fac.phone}</Text>
                  <Text style={styles.phoneSubText}>Official Facility Contact</Text>
                </View>
                <TouchableOpacity
                  style={styles.callSmallBtn}
                  onPress={handleCall}
                  accessibilityRole="button"
                  accessibilityLabel="Call hospital"
                >
                  <AppIcon name="phone" size="xs" color={colors.surface} />
                  <Text style={styles.callSmallBtnText}>{t('facilities.call', { defaultValue: 'Call' })}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.phoneUnavailableText}>
                {t('facilities.phoneUnavailable', { defaultValue: 'Phone number unavailable' })}
              </Text>
            )}
          </View>

          {/* Emergency Ambulance Support Reminder */}
          <View style={styles.emergencyReminderBox}>
            <AppIcon name="info" size="xs" color={colors.textMuted} />
            <Text style={styles.emergencyReminderText}>
              {t('facilities.emergencyDisclaimer', {
                defaultValue: 'For acute medical emergencies, please dial 108 for immediate Government Ambulance dispatch.',
              })}
            </Text>
          </View>
        </ScrollView>

        {/* ============================================================ */}
        {/* STICKY BOTTOM ACTION BAR                                     */}
        {/* ============================================================ */}
        <View style={[styles.stickyBottomBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          {canRouteReferral ? (
            <View style={styles.actionBtnRow}>
              <AppButton
                title={t('facilities.directions', { defaultValue: 'Directions' })}
                variant="outline"
                size="md"
                onPress={handleDirections}
                style={styles.btnHalf}
              />
              <AppButton
                title={t('facilities.routeReferralHere', { defaultValue: 'Route Referral Here' })}
                variant="primary"
                size="md"
                onPress={handleRouteReferral}
                style={styles.btnHalfPrimary}
              />
            </View>
          ) : (
            <View style={styles.actionBtnRow}>
              {hasVerifiedPhone && (
                <AppButton
                  title={t('facilities.callHospital', { defaultValue: 'Call Hospital' })}
                  variant="outline"
                  size="md"
                  onPress={handleCall}
                  style={styles.btnHalf}
                />
              )}
              <AppButton
                title={t('facilities.directions', { defaultValue: 'Directions' })}
                variant="primary"
                size="md"
                onPress={handleDirections}
                style={hasVerifiedPhone ? styles.btnHalfPrimary : styles.btnFull}
              />
            </View>
          )}
        </View>
      </View>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  contentWrapper: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 110,
    gap: spacing.sm + 4,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  emptyTitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  // 1. Identity
  identityCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs,
  },
  typeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  typeTag: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    letterSpacing: 0.5,
  },
  facilityTitle: {
    ...typography.h3,
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    lineHeight: 26,
  },
  facilityLocality: {
    ...typography.bodySecondary,
    fontSize: 13,
    color: colors.textSecondary,
  },
  recommendedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.success,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: layout.borderRadiusSm,
    gap: 6,
    marginTop: spacing.xs,
  },
  recommendedPillText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.surface,
  },
  notRecommendedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.warningBg,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: layout.borderRadiusSm,
    gap: 6,
    marginTop: spacing.xs,
  },
  notRecommendedPillText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.warningText,
  },

  // Section Cards
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
    gap: spacing.xs + 2,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  sectionTitle: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.6,
  },
  sectionBadge: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
  },

  // 2. Availability
  availabilityBox: {
    backgroundColor: colors.surfaceHighlight || '#F0FDF4',
    padding: spacing.md,
    borderRadius: layout.borderRadiusSm,
    borderLeftWidth: 4,
    borderLeftColor: colors.success,
    gap: 4,
  },
  availabilityBoxStale: {
    backgroundColor: colors.warningBg,
    borderLeftColor: colors.warning,
  },
  availabilityNumber: {
    ...typography.body,
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  recencyLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  recencyLabelStale: {
    color: colors.warningText,
    fontWeight: '600',
  },
  unknownAvailabilityBox: {
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusSm,
    borderLeftWidth: 4,
    borderLeftColor: colors.borderSubtle,
    gap: 2,
  },
  unknownAvailabilityTitle: {
    ...typography.body,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  unknownAvailabilitySub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  warningNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  warningNoteText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },

  // 3. Why This Facility
  matchList: {
    gap: 6,
    marginTop: 4,
  },
  matchItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  matchCheck: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.success,
    width: 18,
  },
  matchText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
  },
  mismatchItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  mismatchCross: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.warningText,
    width: 18,
  },
  mismatchText: {
    ...typography.bodySecondary,
    fontSize: 13,
    color: colors.warningText,
    flex: 1,
  },

  // 4. Facility Information
  infoTable: {
    gap: 8,
    marginTop: 4,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  infoKey: {
    ...typography.bodySecondary,
    fontSize: 13,
    color: colors.textSecondary,
  },
  infoKeySub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  infoVal: {
    ...typography.body,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'right',
    maxWidth: '60%',
  },

  // 5. Location
  addressText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  mapPreviewCard: {
    marginTop: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  mapCanvas: {
    height: 90,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  mapGridLineH1: {
    position: 'absolute',
    top: 30,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  mapGridLineH2: {
    position: 'absolute',
    top: 60,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  mapGridLineV1: {
    position: 'absolute',
    left: '33%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  mapGridLineV2: {
    position: 'absolute',
    left: '66%',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  mapPinPulse: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(15, 118, 110, 0.18)',
  },
  mapPinIconBox: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primaryDark,
    justifyContent: 'center',
    alignItems: 'center',
    ...layout.cardShadow,
  },
  mapPreviewFooter: {
    backgroundColor: colors.surfaceSubtle,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
  },
  mapFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mapProvenanceText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '500',
    flex: 1,
  },

  // Capabilities Pills
  capabilitiesContainer: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  capabilitiesHeader: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  capabilitiesPillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  capabilityPill: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  capabilityPillText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textPrimary,
    fontWeight: '500',
  },

  // 6. Contact
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  phoneIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  phoneNumberText: {
    ...typography.body,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  phoneSubText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  callSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: layout.borderRadiusSm,
  },
  callSmallBtnText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: colors.surface,
  },
  phoneUnavailableText: {
    ...typography.bodySecondary,
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginTop: 2,
  },

  // Emergency Box
  emergencyReminderBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  emergencyReminderText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    flex: 1,
    lineHeight: 16,
  },

  // Sticky Bottom Bar
  stickyBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 10,
    paddingHorizontal: spacing.md,
    ...layout.cardShadow,
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
  },
  btnHalf: {
    flex: 1,
  },
  btnHalfPrimary: {
    flex: 1.2,
  },
  btnFull: {
    flex: 1,
  },
});
