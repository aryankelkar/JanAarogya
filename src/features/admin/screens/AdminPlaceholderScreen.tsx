/**
 * System Administration & Facility Overview Dashboard.
 * Displays high-level aggregate facility metrics and operational status without clinical patient access.
 * Aligned with Architecture.md §3, §7, and Admin Security Invariants.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { Section, SectionHeader } from '../../../components/layout/Section';
import { AppButton } from '../../../components/AppButton';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { facilityRepository, syncQueueRepository } from '../../../storage';
import { useAuth } from '../../auth/hooks/useAuth';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

export const AdminPlaceholderScreen: React.FC = () => {
  const { t } = useTranslation();
  const { logout } = useAuth();

  const [facilityCount, setFacilityCount] = useState<number>(0);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const loadMetrics = async () => {
    setIsLoading(true);
    try {
      const [facilities, pending] = await Promise.all([
        facilityRepository.getAll(),
        syncQueueRepository.getPendingItems(),
      ]);
      setFacilityCount(facilities.length);
      setPendingSyncCount(pending.length);
    } catch (err) {
      logger.error('AdminOverview', 'Failed to load aggregate metrics', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  const handleLogout = async () => {
    Alert.alert(
      t('auth.logoutConfirmTitle', { defaultValue: 'Sign Out' }),
      t('auth.logoutConfirmMsg', { defaultValue: 'Are you sure you want to sign out?' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('auth.logout', { defaultValue: 'Sign Out' }),
          style: 'destructive',
          onPress: async () => {
            await logout();
          },
        },
      ]
    );
  };

  return (
    <AppShell>
      <AppHeader
        title={t('navigation.adminOverview', { defaultValue: 'System Administration' })}
        subtitle={t('roles.admin', { defaultValue: 'Administrator' })}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadMetrics}>
        {/* System Health Card */}
        <Section>
          <SectionHeader
            title="System Operational Status"
            rightElement={
              <StatusBadge
                label="OPERATIONAL"
                variant="success"
                size="sm"
              />
            }
          />
          <View style={styles.metricsGrid}>
            <View style={styles.metricCard}>
              <AppIcon name="hospital" size="md" color={colors.primary} />
              <Text style={styles.metricValue}>{facilityCount}</Text>
              <Text style={styles.metricLabel}>Registered Facilities</Text>
            </View>
            <View style={styles.metricCard}>
              <AppIcon name="sync" size="md" color={pendingSyncCount > 0 ? colors.warning : colors.success} />
              <Text style={styles.metricValue}>{pendingSyncCount}</Text>
              <Text style={styles.metricLabel}>Pending Sync Queue</Text>
            </View>
          </View>
        </Section>

        {/* Security & Access Boundary Notice */}
        <Section>
          <SectionHeader title="Security & Privacy Policy" />
          <View style={styles.noticeCard}>
            <View style={styles.noticeHeader}>
              <AppIcon name="shield" size="xs" color={colors.primary} />
              <Text style={styles.noticeTitle}>Zero Clinical Access Principle</Text>
            </View>
            <Text style={styles.noticeBody}>
              Administrative accounts have system-level operational oversight but are strictly restricted from accessing individual patient medical records or clinical data.
            </Text>
          </View>
        </Section>

        {/* Facility Network Directory */}
        <Section>
          <SectionHeader
            title="Master Facility Network"
            subtitle="Tiered public health referral network"
          />
          <View style={styles.facilityRow}>
            <Text style={styles.facilityCode}>fac_karjat_sdh</Text>
            <Text style={styles.facilityName}>Karjat Sub-District Hospital (SDH)</Text>
          </View>
          <View style={styles.facilityRow}>
            <Text style={styles.facilityCode}>fac_kashele_phc</Text>
            <Text style={styles.facilityName}>Kashele Primary Health Centre (PHC)</Text>
          </View>
          <View style={styles.facilityRow}>
            <Text style={styles.facilityCode}>fac_shivajinagar_sc</Text>
            <Text style={styles.facilityName}>Shivajinagar Health Sub-Centre (SC)</Text>
          </View>
        </Section>

        {/* Sign Out Action */}
        <AppButton
          title={t('auth.logout', { defaultValue: 'Sign Out' })}
          variant="outline"
          size="lg"
          onPress={handleLogout}
          style={styles.logoutBtn}
        />
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  metricsGrid: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surfaceSubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
  },
  metricValue: {
    ...typography.displayHeader,
    fontSize: 24,
    color: colors.textPrimary,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  metricLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
  noticeCard: {
    backgroundColor: colors.primarySubtle,
    padding: spacing.md,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  noticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  noticeTitle: {
    ...typography.captionBold,
    color: colors.primaryDark,
    fontSize: 13,
  },
  noticeBody: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  facilityRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceSubtle,
  },
  facilityCode: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.primary,
  },
  facilityName: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 1,
  },
  logoutBtn: {
    marginTop: spacing.md,
    marginBottom: spacing.xxl,
    borderColor: colors.dangerBorder,
  },
});
