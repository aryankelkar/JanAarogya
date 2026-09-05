/**
 * Healthcare Operations Console — Admin Dashboard.
 * Displays authoritative system aggregates, staff provisioning, and facility operations.
 * Aligned with UI/UX Master Plan, Section #9 Admin Operations Console, and Sentence-Case Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { adminService, SystemOverviewMetrics, PublicHealthQualityMetrics } from '../../../services/adminService';
import { useSessionStore } from '../../../core/sessionStore';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, roleColors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'AdminOverview'>;

export const AdminDashboardScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();
  const adminName = useSessionStore((state) => state.userName) || 'Healthcare Administrator';
  const isOnline = useSessionStore((state) => state.isOnline);

  const [metrics, setMetrics] = useState<SystemOverviewMetrics>({
    patientCount: 0,
    doctorCount: 0,
    ashaCount: 0,
    facilityCount: 0,
    activeReferralCount: 0,
    pendingSyncCount: 0,
    conflictCount: 0,
  });
  const [qualityMetrics, setQualityMetrics] = useState<PublicHealthQualityMetrics | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [data, qData] = await Promise.all([
        adminService.getSystemMetrics(),
        adminService.getPublicHealthQualityMetrics(),
      ]);
      setMetrics(data);
      setQualityMetrics(qData);
    } catch (err) {
      logger.error('AdminDashboard', 'Failed to load system metrics', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const unsubscribe = navigation.addListener('focus', () => {
      loadData();
    });
    return unsubscribe;
  }, [loadData, navigation]);

  return (
    <AppShell>
      <AppHeader
        variant="app"
        title="Admin Operations Console"
        subtitle={adminName}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadData}>
        {/* Offline Warning if network is unavailable */}
        {!isOnline && (
          <View style={styles.offlineNotice}>
            <AppIcon name="offline" size="xs" color={colors.warningText} />
            <Text style={styles.offlineNoticeText}>
              Offline mode · New account provisioning requires active network connection
            </Text>
          </View>
        )}

        <View style={styles.consoleLayout}>
          {/* SECTION 1: System Overview Metrics */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitleText}>System overview</Text>
                <Text style={styles.sectionSubtitleText}>
                  Authoritative healthcare counts across Maharashtra network
                </Text>
              </View>
              <StatusBadge
                label={isOnline ? 'Online' : 'Offline'}
                variant={isOnline ? 'success' : 'warning'}
                size="sm"
              />
            </View>

            <View style={styles.metricsGrid}>
              <View style={styles.metricTile}>
                <View style={[styles.metricIconBox, { backgroundColor: roleColors.patient.subtle }]}>
                  <AppIcon name="user" size="sm" color={roleColors.patient.primary} />
                </View>
                <Text style={styles.metricValueText}>{metrics.patientCount}</Text>
                <Text style={styles.metricLabelText}>Registered patients</Text>
              </View>

              <View style={styles.metricTile}>
                <View style={[styles.metricIconBox, { backgroundColor: roleColors.doctor.subtle }]}>
                  <AppIcon name="medical" size="sm" color={roleColors.doctor.primary} />
                </View>
                <Text style={styles.metricValueText}>{metrics.doctorCount}</Text>
                <Text style={styles.metricLabelText}>Active doctors</Text>
              </View>

              <View style={styles.metricTile}>
                <View style={[styles.metricIconBox, { backgroundColor: roleColors.asha.subtle }]}>
                  <AppIcon name="users" size="sm" color={roleColors.asha.primary} />
                </View>
                <Text style={styles.metricValueText}>{metrics.ashaCount}</Text>
                <Text style={styles.metricLabelText}>ASHA workers</Text>
              </View>

              <View style={styles.metricTile}>
                <View style={[styles.metricIconBox, { backgroundColor: colors.infoBg }]}>
                  <AppIcon name="hospital" size="sm" color={colors.info} />
                </View>
                <Text style={styles.metricValueText}>{metrics.facilityCount}</Text>
                <Text style={styles.metricLabelText}>Network facilities</Text>
              </View>
            </View>
          </View>

          {/* Public Health Quality Governance KPIs (SIH 26133) */}
          {qualityMetrics && (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeaderRow}>
                <View>
                  <Text style={styles.sectionTitleText}>Public health quality indicators</Text>
                  <Text style={styles.sectionSubtitleText}>
                    Non-identifiable Maharashtra clinical outcome & access governance (SIH 26133)
                  </Text>
                </View>
                <StatusBadge
                  label="Quality Verified"
                  variant="success"
                  size="sm"
                />
              </View>

              <View style={styles.metricsGrid}>
                {/* 1. Referral Completion */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: colors.successBg }]}>
                      <AppIcon name="check" size="sm" color={colors.success} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.referralCompletion.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: colors.success }]}>
                    {qualityMetrics.referralCompletion.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>Referral completion</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.referralCompletion.numerator} / {qualityMetrics.referralCompletion.denominator} {qualityMetrics.referralCompletion.numeratorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.referralCompletion.freshness}</Text>
                </View>

                {/* 2. Referral Drop-off */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: (qualityMetrics.referralDropoff.percentage || 0) > 20 ? colors.dangerBg : colors.infoBg }]}>
                      <AppIcon name="warning" size="sm" color={(qualityMetrics.referralDropoff.percentage || 0) > 20 ? colors.danger : colors.info} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.referralDropoff.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: (qualityMetrics.referralDropoff.percentage || 0) > 20 ? colors.danger : colors.textPrimary }]}>
                    {qualityMetrics.referralDropoff.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>Referral drop-off</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.referralDropoff.numerator} / {qualityMetrics.referralDropoff.denominator} {qualityMetrics.referralDropoff.numeratorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.referralDropoff.freshness}</Text>
                </View>

                {/* 3. High-Risk Follow-up */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: roleColors.patient.subtle }]}>
                      <AppIcon name="pulse" size="sm" color={roleColors.patient.primary} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.highRiskFollowup.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: roleColors.patient.primary }]}>
                    {qualityMetrics.highRiskFollowup.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>High-risk follow-up</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.highRiskFollowup.numerator} / {qualityMetrics.highRiskFollowup.denominator} {qualityMetrics.highRiskFollowup.numeratorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.highRiskFollowup.freshness}</Text>
                </View>

                {/* 4. Overdue Follow-ups */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: qualityMetrics.overdueFollowups.numerator > 0 ? colors.warningBg : colors.successBg }]}>
                      <AppIcon name="time" size="sm" color={qualityMetrics.overdueFollowups.numerator > 0 ? colors.warning : colors.success} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.overdueFollowups.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: qualityMetrics.overdueFollowups.numerator > 0 ? colors.warning : colors.success }]}>
                    {qualityMetrics.overdueFollowups.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>Overdue follow-ups</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.overdueFollowups.numerator} / {qualityMetrics.overdueFollowups.denominator} {qualityMetrics.overdueFollowups.numeratorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.overdueFollowups.freshness}</Text>
                </View>

                {/* 5. Diagnostic TAT */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: colors.infoBg }]}>
                      <AppIcon name="pulse" size="sm" color={colors.info} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.diagnosticTat.timePeriod}</Text>
                  </View>
                  <Text style={styles.metricValueText}>{qualityMetrics.diagnosticTat.displayValue}</Text>
                  <Text style={styles.metricLabelText}>Diagnostic TAT</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.diagnosticTat.numerator}h across {qualityMetrics.diagnosticTat.denominator} {qualityMetrics.diagnosticTat.denominatorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.diagnosticTat.freshness}</Text>
                </View>

                {/* 6. Medicine Fulfillment */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: colors.successBg }]}>
                      <AppIcon name="medical" size="sm" color={colors.success} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.medicineFulfillment.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: colors.success }]}>
                    {qualityMetrics.medicineFulfillment.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>Medicine fulfillment</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.medicineFulfillment.numerator} / {qualityMetrics.medicineFulfillment.denominator} {qualityMetrics.medicineFulfillment.numeratorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.medicineFulfillment.freshness}</Text>
                </View>

                {/* 7. Medicine Stockouts */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: (qualityMetrics.medicineStockouts.percentage || 0) > 15 ? colors.dangerBg : colors.primaryLight }]}>
                      <AppIcon name="medical" size="sm" color={(qualityMetrics.medicineStockouts.percentage || 0) > 15 ? colors.danger : colors.primary} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.medicineStockouts.timePeriod}</Text>
                  </View>
                  <Text style={[styles.metricValueText, { color: (qualityMetrics.medicineStockouts.percentage || 0) > 15 ? colors.danger : colors.textPrimary }]}>
                    {qualityMetrics.medicineStockouts.displayValue}
                  </Text>
                  <Text style={styles.metricLabelText}>Medicine stockouts</Text>
                  <Text style={styles.qualityTileSub}>
                    {qualityMetrics.medicineStockouts.numerator} / {qualityMetrics.medicineStockouts.denominator} {qualityMetrics.medicineStockouts.denominatorLabel}
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.medicineStockouts.freshness}</Text>
                </View>

                {/* 8. Consultation Waiting Time */}
                <View style={styles.qualityCard}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: colors.infoBg }]}>
                      <AppIcon name="time" size="sm" color={colors.info} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.consultationWaitTime.timePeriod}</Text>
                  </View>
                  <Text style={styles.metricValueText}>{qualityMetrics.consultationWaitTime.displayValue}</Text>
                  <Text style={styles.metricLabelText}>Consultation wait time</Text>
                  <Text style={styles.qualityTileSub}>
                    Avg arrival to MO consult start
                  </Text>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.consultationWaitTime.freshness}</Text>
                </View>

                {/* 9. Active Care Blockers */}
                <View style={[styles.qualityCard, styles.qualityCardFullWidth]}>
                  <View style={styles.qualityCardTop}>
                    <View style={[styles.metricIconBox, { backgroundColor: qualityMetrics.activeCareBlockers.numerator > 0 ? colors.warningBg : colors.successBg }]}>
                      <AppIcon name="hospital" size="sm" color={qualityMetrics.activeCareBlockers.numerator > 0 ? colors.warning : colors.success} />
                    </View>
                    <Text style={styles.qualityTimeTag}>{qualityMetrics.activeCareBlockers.timePeriod}</Text>
                  </View>
                  <View style={styles.blockerSummaryRow}>
                    <View>
                      <Text style={[styles.metricValueText, { color: qualityMetrics.activeCareBlockers.numerator > 0 ? colors.warning : colors.success }]}>
                        {qualityMetrics.activeCareBlockers.displayValue}
                      </Text>
                      <Text style={styles.metricLabelText}>Active care blockers</Text>
                      <Text style={styles.qualityTileSub}>
                        {qualityMetrics.activeCareBlockers.numerator} / {qualityMetrics.activeCareBlockers.denominator} {qualityMetrics.activeCareBlockers.numeratorLabel}
                      </Text>
                    </View>
                    {/* Blocker Breakdown Pills */}
                    <View style={styles.blockerPillsContainer}>
                      {Object.entries(qualityMetrics.activeCareBlockers.breakdown || {}).map(([blockerKey, count]) => (
                        <View key={blockerKey} style={styles.blockerPill}>
                          <Text style={styles.blockerPillName}>{blockerKey.replace('WAITING_FOR_', '').replace('_', ' ')}</Text>
                          <Text style={styles.blockerPillCount}>{count}</Text>
                        </View>
                      ))}
                      {Object.keys(qualityMetrics.activeCareBlockers.breakdown || {}).length === 0 && (
                        <Text style={styles.noBlockersText}>No care delays detected across active cohort</Text>
                      )}
                    </View>
                  </View>
                  <Text style={styles.qualityFreshnessTag}>⚡ {qualityMetrics.activeCareBlockers.freshness}</Text>
                </View>
              </View>
            </View>
          )}

          {/* SECTION 2: User Provisioning & Directory */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitleText}>User management</Text>
                <Text style={styles.sectionSubtitleText}>
                  Onboard clinicians, assign field catchments, and view directory
                </Text>
              </View>
            </View>

            <View style={styles.actionGrid}>
              {/* Add Doctor */}
              <TouchableOpacity
                style={[styles.actionCard, !isOnline && styles.actionCardDisabled]}
                onPress={() => navigation.navigate('CreateDoctor')}
                disabled={!isOnline}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: roleColors.doctor.subtle }]}>
                  <AppIcon name="add" size="sm" color={roleColors.doctor.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Provision Doctor</Text>
                  <Text style={styles.actionDesc}>Assign hospital facility & specialization</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* Add ASHA */}
              <TouchableOpacity
                style={[styles.actionCard, !isOnline && styles.actionCardDisabled]}
                onPress={() => navigation.navigate('CreateASHAWorker')}
                disabled={!isOnline}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: roleColors.asha.subtle }]}>
                  <AppIcon name="add" size="sm" color={roleColors.asha.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Provision ASHA Worker</Text>
                  <Text style={styles.actionDesc}>Assign village catchment & supervising PHC</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* Add Chemist */}
              <TouchableOpacity
                style={[styles.actionCard, !isOnline && styles.actionCardDisabled]}
                onPress={() => navigation.navigate('CreateChemist')}
                disabled={!isOnline}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: roleColors.chemist.subtle }]}>
                  <AppIcon name="add" size="sm" color={roleColors.chemist.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Provision Pharmacist</Text>
                  <Text style={styles.actionDesc}>Assign hospital pharmacy & dispensing credentials</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* Facility Inventory */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('AdminInventory')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: roleColors.chemist.subtle }]}>
                  <AppIcon name="medical" size="sm" color={roleColors.chemist.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Facility Pharmacy Inventory</Text>
                  <Text style={styles.actionDesc}>Audit & replenish medicine catalog stocks</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* User Directory */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('AdminUsers')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: colors.surfaceSubtle }]}>
                  <AppIcon name="users" size="sm" color={colors.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>User Directory</Text>
                  <Text style={styles.actionDesc}>Search, inspect & manage staff identities</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* Add Patient */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('CreatePatient')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: roleColors.patient.subtle }]}>
                  <AppIcon name="add" size="sm" color={roleColors.patient.primary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Enroll Patient</Text>
                  <Text style={styles.actionDesc}>Assisted patient registration & PIN setup</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          </View>

          {/* SECTION 3: Operations & System Health */}
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitleText}>Operations & system health</Text>
                <Text style={styles.sectionSubtitleText}>
                  Facility hierarchy, catchment allocations, and immutable audit logs
                </Text>
              </View>
            </View>

            <View style={styles.actionGrid}>
              {/* Healthcare Facilities */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('FacilityManagement')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: colors.infoBg }]}>
                  <AppIcon name="hospital" size="sm" color={colors.info} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Healthcare Facilities</Text>
                  <Text style={styles.actionDesc}>
                    {metrics.facilityCount} hospitals, CHCs, and PHCs across 36 districts
                  </Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* ASHA Catchments */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('CatchmentManagement')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: colors.successBg }]}>
                  <AppIcon name="location" size="sm" color={colors.success} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>ASHA Catchments</Text>
                  <Text style={styles.actionDesc}>Village jurisdictions & population coverage</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* System Diagnostics */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('SystemHealth')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: colors.surfaceSubtle }]}>
                  <AppIcon name="pulse" size="sm" color={colors.textSecondary} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>System Diagnostics</Text>
                  <Text style={styles.actionDesc}>Sync queue latency, local storage & RLS audit</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>

              {/* Audit Logs */}
              <TouchableOpacity
                style={styles.actionCard}
                onPress={() => navigation.navigate('AuditLog')}
                activeOpacity={0.7}
              >
                <View style={[styles.actionIconBox, { backgroundColor: colors.warningBg }]}>
                  <AppIcon name="shield" size="sm" color={colors.warning} />
                </View>
                <View style={styles.actionTextContent}>
                  <Text style={styles.actionTitle}>Audit Logs</Text>
                  <Text style={styles.actionDesc}>Immutable log of account & clinical transactions</Text>
                </View>
                <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  consoleLayout: {
    gap: spacing.lg,
    paddingVertical: spacing.xs,
  },
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.warningBg,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    marginBottom: spacing.sm,
  },
  offlineNoticeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.warningText,
    flex: 1,
  },
  sectionBlock: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sectionTitleText: {
    ...typography.sectionTitle,
    fontSize: 18,
    color: colors.textPrimary,
  },
  sectionSubtitleText: {
    ...typography.body,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricTile: {
    flex: 1,
    minWidth: 140,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  metricIconBox: {
    width: 32,
    height: 32,
    borderRadius: layout.borderRadiusSm,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  metricValueText: {
    ...typography.pageTitle,
    fontSize: 24,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  metricLabelText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  actionGrid: {
    gap: spacing.xs,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.md,
  },
  actionCardDisabled: {
    opacity: 0.5,
  },
  actionIconBox: {
    width: 40,
    height: 40,
    borderRadius: layout.borderRadiusSm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionTextContent: {
    flex: 1,
  },
  actionTitle: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
  },
  actionDesc: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  qualityTileSub: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  qualityCard: {
    flex: 1,
    minWidth: 140,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  qualityCardFullWidth: {
    minWidth: '100%',
    flexBasis: '100%',
  },
  qualityCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  qualityTimeTag: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textMuted,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  qualityFreshnessTag: {
    ...typography.caption,
    fontSize: 9,
    color: colors.textMuted,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  blockerSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  blockerPillsContainer: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  blockerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  blockerPillName: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  blockerPillCount: {
    ...typography.caption,
    fontSize: 10,
    color: colors.warning,
    fontWeight: '700',
  },
  noBlockersText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.success,
    fontStyle: 'italic',
  },
});
