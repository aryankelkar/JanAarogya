/**
 * Facility Detail Modal Component (Level 3 Detail Sheet).
 *
 * Provides comprehensive, capacity-aware clinical information about a healthcare facility:
 *   - Clear separation: FACILITY MASTER / LOCATION vs. OPERATIONAL AVAILABILITY
 *   - Truthful distance formatting via locationService (NEVER "0 km away")
 *   - Transparent reported bed availability and freshness indicator
 *   - Explicit handling of STALE capacity (reduced confidence, warning) and UNKNOWN capacity (no false "0 beds")
 *   - Explainable clinical suitability checkmarks ("WHY THIS FACILITY")
 *   - Verified contact numbers and coordinate-based directions
 *   - Role-aware referral actions: Patients/chemists see "Close" only; ASHAs/Doctors see "Route referral here"
 *
 * Aligned with Architectural Refinements #1, #6, #7, #8, #9, #10, #13, #14, #15, #16, #23, #24.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { FacilityMatchCandidate, Facility, UserRole } from '../types/domain';
import { StatusBadge } from './StatusBadge';
import { AppIcon } from './icons/AppIcon';
import { AppButton } from './AppButton';
import { locationService } from '../services/locationService';
import { facilityActionService } from '../features/facilities/services/facilityActionService';
import { colors, spacing, typography, layout } from '../core/theme';

export interface FacilityDetailModalProps {
  visible: boolean;
  candidate: FacilityMatchCandidate | null;
  facility?: Facility | null;
  userRole?: UserRole;
  onClose: () => void;
  onRouteReferral?: (facility: Facility) => void;
  onSelectFacility?: (facilityId: string) => void;
}

export const FacilityDetailModal: React.FC<FacilityDetailModalProps> = ({
  visible,
  candidate,
  facility: directFacility,
  userRole = 'patient',
  onClose,
  onRouteReferral,
  onSelectFacility,
}) => {
  const { t } = useTranslation();

  const fac = candidate?.facility || directFacility;
  if (!fac) return null;

  const isRecommended = candidate?.recommended;
  const isStale = candidate?.freshness === 'STALE';
  const hasReportedCapacity =
    candidate?.reportedAvailable !== undefined && candidate?.reportedAvailable !== null;

  const hasVerifiedPhone = Boolean(fac.phone && fac.phone.trim().length > 5);
  const hasVerifiedCoords = locationService.isValidCoordinate(fac.latitude, fac.longitude);

  const formattedDistance = locationService.formatDistance(
    candidate?.distanceKm,
    candidate?.distanceConfidence
  );

  const handleCall = () => {
    facilityActionService.handleCallFacility(fac);
  };

  const handleDirections = () => {
    facilityActionService.handleOpenDirections(fac);
  };

  const handleReferralAction = () => {
    if (onRouteReferral) {
      onRouteReferral(fac);
    } else if (onSelectFacility) {
      onSelectFacility(fac.id);
    }
  };

  // Only healthcare providers (ASHA or Doctor) can route referrals
  const canRouteReferral =
    (userRole === 'asha' || userRole === 'doctor') &&
    (isRecommended || Boolean(onSelectFacility) || Boolean(onRouteReferral));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdropTouch}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel="Dismiss facility details"
        />

        <View style={styles.sheetContainer}>
          {/* Top handle bar */}
          <View style={styles.handleBar} />

          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.headerInfo}>
              <View style={styles.typeBadgeRow}>
                <Text style={styles.typeBadgeText}>
                  {fac.type ? fac.type.replace(/_/g, ' ') : 'Healthcare Facility'}
                </Text>
                {isRecommended && (
                  <View style={styles.recommendedPill}>
                    <Text style={styles.recommendedPillText}>Recommended</Text>
                  </View>
                )}
              </View>
              <Text style={styles.facilityName} numberOfLines={2}>
                {fac.name}
              </Text>
              <Text style={styles.locationSub}>
                {fac.taluka ? `${fac.taluka}, ` : ''}{fac.district}
                {formattedDistance !== 'Distance unavailable' ? ` • ${formattedDistance}` : ''}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <AppIcon name="close" size="xs" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* 1. SEPARATED CONCERN: Operational Bed Availability */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionCategoryTitle}>AVAILABILITY</Text>
                <Text style={styles.sectionCategorySub}>Facility-Reported</Text>
              </View>

              {hasReportedCapacity ? (
                <View style={[styles.capacityBanner, isStale && styles.capacityBannerStale]}>
                  <View style={styles.capacityLeft}>
                    <View style={[styles.bedIconBox, isStale && styles.bedIconBoxStale]}>
                      <AppIcon
                        name="medical"
                        size="xs"
                        color={isStale ? colors.warningText : colors.primaryDark}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.capacityTitle}>
                        {candidate!.reportedAvailable} beds reported available
                      </Text>
                      <Text style={[styles.freshnessText, isStale && styles.freshnessTextStale]}>
                        {isStale
                          ? `⚠ Updated ${candidate?.freshnessLabel || 'some hours ago'}`
                          : `Updated ${candidate?.freshnessLabel || 'recently'}`}
                      </Text>
                    </View>
                  </View>

                  {candidate?.suitability && (
                    <StatusBadge
                      label={candidate.suitability === 'EXACT_MATCH' ? 'TOP MATCH' : 'SUITABLE'}
                      variant={candidate.suitability === 'EXACT_MATCH' ? 'success' : 'info'}
                      size="sm"
                    />
                  )}
                </View>
              ) : (
                <View style={styles.unknownCapacityBanner}>
                  <View style={styles.warningRow}>
                    <AppIcon name="info" size="xs" color={colors.textSecondary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.unknownCapacityTitle}>
                        No recent capacity report.
                      </Text>
                      <Text style={styles.unknownCapacitySub}>
                        Please confirm bed availability before travel.
                      </Text>
                    </View>
                  </View>
                </View>
              )}

              {isStale && hasReportedCapacity && (
                <View style={styles.staleNoticeBox}>
                  <AppIcon name="warning" size="xs" color={colors.warningText} />
                  <Text style={styles.staleNoticeText}>
                    Availability may have changed. Please confirm before travel.
                  </Text>
                </View>
              )}
            </View>

            {/* 2. SEPARATED CONCERN: Official Facility Record & Capabilities */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionCategoryTitle}>FACILITY INFORMATION</Text>
                <Text style={styles.sectionCategorySub}>Official Government Record</Text>
              </View>

              <View style={styles.facilityRecordGrid}>
                <View style={styles.recordItem}>
                  <Text style={styles.recordLabel}>Authority</Text>
                  <Text style={styles.recordValue}>
                    {fac.coordinateSource || 'Public Health Department, GoM'}
                  </Text>
                </View>
                <View style={styles.recordItem}>
                  <Text style={styles.recordLabel}>District / Taluka</Text>
                  <Text style={styles.recordValue}>
                    {fac.district} {fac.taluka ? `(${fac.taluka})` : ''}
                  </Text>
                </View>
                {fac.bedCapacity ? (
                  <View style={styles.recordItem}>
                    <Text style={styles.recordLabel}>Sanctioned Capacity</Text>
                    <Text style={styles.recordValue}>{fac.bedCapacity} total sanctioned beds</Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* 3. EXPLAINABILITY: Why this facility? */}
            {candidate?.positiveReasons && candidate.positiveReasons.length > 0 ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionCategoryTitle}>WHY THIS FACILITY</Text>
                <View style={styles.reasonsList}>
                  {candidate.positiveReasons.map((reason, idx) => (
                    <View key={idx} style={styles.reasonRow}>
                      <Text style={styles.checkIcon}>✓</Text>
                      <Text style={styles.reasonText}>{reason}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Warnings if any */}
            {candidate?.warnings && candidate.warnings.length > 0 ? (
              <View style={styles.warningCard}>
                <View style={styles.warningHeaderRow}>
                  <AppIcon name="warning" size="xs" color={colors.warningText} />
                  <Text style={styles.warningHeaderTitle}>Facility Notices</Text>
                </View>
                {candidate.warnings.map((warn, idx) => (
                  <View key={idx} style={styles.warningItemRow}>
                    <Text style={styles.warningBullet}>•</Text>
                    <Text style={styles.warningText}>{warn}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Quick Contact & Action Buttons */}
            <View style={styles.actionGrid}>
              <TouchableOpacity
                style={[styles.actionTile, !hasVerifiedPhone && styles.actionTileDisabled]}
                onPress={handleCall}
                activeOpacity={0.7}
                accessibilityRole="button"
                disabled={!hasVerifiedPhone}
              >
                <View style={[styles.actionIconBox, !hasVerifiedPhone && styles.actionIconBoxDisabled]}>
                  <AppIcon
                    name="phone"
                    size="sm"
                    color={hasVerifiedPhone ? colors.primaryDark : colors.textMuted}
                  />
                </View>
                <Text style={styles.actionTileTitle}>
                  {hasVerifiedPhone ? 'Call Hospital' : 'Call Unavailable'}
                </Text>
                <Text style={styles.actionTileSub} numberOfLines={1}>
                  {hasVerifiedPhone ? fac.phone : 'Number not registered'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionTile, !hasVerifiedCoords && styles.actionTileDisabled]}
                onPress={handleDirections}
                activeOpacity={0.7}
                accessibilityRole="button"
                disabled={!hasVerifiedCoords}
              >
                <View style={[styles.actionIconBox, !hasVerifiedCoords && styles.actionIconBoxDisabled]}>
                  <AppIcon
                    name="location"
                    size="sm"
                    color={hasVerifiedCoords ? colors.primaryDark : colors.textMuted}
                  />
                </View>
                <Text style={styles.actionTileTitle}>
                  {hasVerifiedCoords ? 'Directions' : 'Directions Unavailable'}
                </Text>
                <Text style={styles.actionTileSub}>
                  {hasVerifiedCoords ? 'Open in Maps' : 'Coordinates not verified'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Transparent Data Integrity Disclaimer */}
            <View style={styles.disclaimerBox}>
              <AppIcon name="info" size="xs" color={colors.textMuted} />
              <Text style={styles.disclaimerText}>
                Bed availability is reported directly by facility personnel. For acute emergencies, please dial 108 for Government Ambulance dispatch.
              </Text>
            </View>
          </ScrollView>

          {/* Role-Aware Footer Actions */}
          <View style={styles.footerRow}>
            {canRouteReferral ? (
              <View style={styles.buttonRow}>
                <AppButton
                  title="Close"
                  variant="outline"
                  size="md"
                  onPress={onClose}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title="Route referral here"
                  variant="primary"
                  size="md"
                  onPress={() => {
                    onClose();
                    handleReferralAction();
                  }}
                  style={{ flex: 1.6 }}
                />
              </View>
            ) : (
              <AppButton
                title={t('common.close', { defaultValue: 'Close' })}
                variant="primary"
                size="lg"
                onPress={onClose}
                style={{ width: '100%' }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  backdropTouch: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: layout.borderRadiusLg,
    borderTopRightRadius: layout.borderRadiusLg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.md,
    maxHeight: '88%',
    ...layout.cardShadow,
  },
  handleBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderSubtle,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  headerInfo: {
    flex: 1,
    gap: 2,
  },
  typeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  typeBadgeText: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  recommendedPill: {
    backgroundColor: colors.primary,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: layout.borderRadiusPill,
  },
  recommendedPillText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.surface,
  },
  facilityName: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  locationSub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: {
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sectionCategoryTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  sectionCategorySub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  capacityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  capacityBannerStale: {
    borderColor: colors.warningBorder,
    backgroundColor: colors.warningBg,
  },
  capacityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  bedIconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bedIconBoxStale: {
    backgroundColor: '#FEF3C7',
  },
  capacityTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  freshnessText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  freshnessTextStale: {
    color: colors.warningText,
    fontWeight: '600',
  },
  unknownCapacityBanner: {
    backgroundColor: '#FFFFFF',
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  unknownCapacityTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  unknownCapacitySub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  staleNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.xs,
    marginTop: 4,
  },
  staleNoticeText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.warningText,
    flex: 1,
  },
  facilityRecordGrid: {
    gap: 6,
    marginTop: 2,
  },
  recordItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  recordLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  recordValue: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  reasonsList: {
    gap: 4,
    marginTop: 4,
  },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  checkIcon: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.successText,
    marginTop: 1,
  },
  reasonText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    flex: 1,
    lineHeight: 18,
  },
  warningCard: {
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    gap: 4,
  },
  warningHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  warningHeaderTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.warningText,
  },
  warningItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  warningBullet: {
    color: colors.warningText,
    fontSize: 12,
  },
  warningText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textPrimary,
    lineHeight: 16,
    flex: 1,
  },
  actionGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionTile: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    minHeight: 80,
    justifyContent: 'center',
  },
  actionTileDisabled: {
    opacity: 0.6,
  },
  actionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  actionIconBoxDisabled: {
    backgroundColor: colors.surfaceSubtle,
  },
  actionTileTitle: {
    ...typography.bodyBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  actionTileSub: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
  },
  disclaimerText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    lineHeight: 15,
    flex: 1,
  },
  footerRow: {
    paddingTop: spacing.xs,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
