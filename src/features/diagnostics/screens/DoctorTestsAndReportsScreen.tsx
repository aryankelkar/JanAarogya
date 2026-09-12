/**
 * Doctor Tests & Reports Facility Workspace Screen — Version 6.0.
 *
 * Provides a dedicated operational workspace for managing facility-wide diagnostic orders:
 * - NEEDS ACTION (Results available, reports awaiting review, tests needing action)
 * - PENDING (Awaiting collection, processing, scheduled)
 * - COMPLETED (Reviewed, actioned)
 * - Search by patient name, test name, date, status
 *
 * Aligned with Architecture.md §7, PRD.md §14, and Master Remediation Specification §13–§15.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
} from 'react-native';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { SearchBar } from '../../../components/SearchBar';
import { StatusBadge } from '../../../components/StatusBadge';
import { AppIcon } from '../../../components/icons/AppIcon';
import { LoadingSkeleton } from '../../../components/layout/StateViews';
import { diagnosticRepository } from '../../../storage/repositories/diagnosticRepository';
import { patientRepository } from '../../../storage/repositories/patientRepository';
import { DiagnosticOrder, Patient } from '../../../types/domain';
import { useSessionStore } from '../../../core/sessionStore';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

interface DoctorTestsAndReportsScreenProps {
  onSelectOrder: (order: DiagnosticOrder, patient?: Patient) => void;
  onBack?: () => void;
}

export const DoctorTestsAndReportsScreen: React.FC<DoctorTestsAndReportsScreenProps> = ({
  onSelectOrder,
  onBack,
}) => {
  const doctorFacilityId = useSessionStore((state) => state.facilityId) || 'fac_hospital_queue';
  const [orders, setOrders] = useState<DiagnosticOrder[]>([]);
  const [patientsMap, setPatientsMap] = useState<Map<string, Patient>>(new Map());
  const [activeTab, setActiveTab] = useState<'NEEDS_ACTION' | 'PENDING' | 'COMPLETED'>('NEEDS_ACTION');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const allOrders = await diagnosticRepository.getOrdersByFacility(doctorFacilityId);
      setOrders(allOrders);

      // Load patient demographics
      const pMap = new Map<string, Patient>();
      for (const ord of allOrders) {
        if (!pMap.has(ord.patientId)) {
          const p = await patientRepository.getById(ord.patientId);
          if (p) pMap.set(ord.patientId, p);
        }
      }
      setPatientsMap(pMap);
    } catch (err) {
      logger.error('DoctorTestsAndReportsScreen', 'Failed to load facility diagnostic orders', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, [doctorFacilityId]);

  useEffect(() => {
    loadData();
    const unsub = diagnosticRepository.subscribe(() => {
      loadData();
    });
    return unsub;
  }, [loadData]);

  const filteredOrders = orders.filter((ord) => {
    // Canonical Queue Semantics (Architecture §7, Master Prompt §33-§36)
    if (activeTab === 'NEEDS_ACTION') {
      const hasUnverifiedDocs = ord.attachments?.some((d) => d.verificationStatus !== 'VERIFIED');
      const needsAction = ord.status === 'RESULT_AVAILABLE' || (ord.status === 'VERIFIED' && !ord.reviewedBy) || Boolean(hasUnverifiedDocs);
      if (!needsAction) return false;
    } else if (activeTab === 'PENDING') {
      const isProgressing =
        ord.status === 'ORDERED' ||
        ord.status === 'SCHEDULED' ||
        ord.status === 'SAMPLE_PENDING' ||
        ord.status === 'SAMPLE_COLLECTED' ||
        ord.status === 'PROCESSING';
      const hasUnverifiedDocs = ord.attachments?.some((d) => d.verificationStatus !== 'VERIFIED');
      const isPending = isProgressing && !hasUnverifiedDocs && ord.status !== 'RESULT_AVAILABLE';
      if (!isPending) return false;
    } else if (activeTab === 'COMPLETED') {
      const isCompleted =
        ord.status === 'REVIEWED' ||
        ord.status === 'ACTIONED' ||
        ord.status === 'CANCELLED' ||
        ord.status === 'UNABLE_TO_COMPLETE';
      if (!isCompleted) return false;
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const pat = patientsMap.get(ord.patientId);
      const patName = pat ? `${pat.demographics.firstName} ${pat.demographics.lastName}`.toLowerCase() : '';
      const testName = (ord.testName || '').toLowerCase();
      const status = (ord.status || '').toLowerCase();
      const indication = (ord.clinicalIndication || '').toLowerCase();

      return patName.includes(q) || testName.includes(q) || status.includes(q) || indication.includes(q);
    }

    return true;
  });

  const getStatusBadgeVariant = (status: string): 'neutral' | 'info' | 'warning' | 'success' | 'error' => {
    switch (status) {
      case 'VERIFIED':
      case 'REVIEWED':
      case 'ACTIONED':
        return 'success';
      case 'RESULT_AVAILABLE':
        return 'info';
      case 'SAMPLE_COLLECTED':
      case 'PROCESSING':
      case 'SCHEDULED':
        return 'warning';
      case 'CANCELLED':
      case 'DECLINED':
      case 'UNABLE_TO_COMPLETE':
        return 'error';
      default:
        return 'neutral';
    }
  };

  return (
    <AppShell>
      <AppHeader
        title="Tests & Reports"
        subtitle="Facility Diagnostic Queue"
        onBack={onBack}
        variant={onBack ? 'page' : 'app'}
      />

      <ScreenContainer scrollable={false} style={{ flex: 1 }}>
        <View style={styles.container}>
          {/* Top Operational Tabs */}
          <View style={styles.tabsRow}>
            {(['NEEDS_ACTION', 'PENDING', 'COMPLETED'] as const).map((tabKey) => {
              const isActive = activeTab === tabKey;
              const label =
                tabKey === 'NEEDS_ACTION'
                  ? 'Needs Action'
                  : tabKey === 'PENDING'
                  ? 'Pending'
                  : 'Completed';
              return (
                <TouchableOpacity
                  key={tabKey}
                  style={[styles.tabBtn, isActive && styles.tabBtnActive]}
                  onPress={() => setActiveTab(tabKey)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.tabBtnText, isActive && styles.tabBtnTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Search Bar */}
          <SearchBar
            placeholder="Search by patient, test name, date, or status..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />

          {/* Orders List */}
          {isLoading ? (
            <LoadingSkeleton count={4} type="card" />
          ) : filteredOrders.length > 0 ? (
            <FlatList
              data={filteredOrders}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContent}
              renderItem={({ item: ord }) => {
                const pat = patientsMap.get(ord.patientId);
                const patName = pat ? `${pat.demographics.firstName} ${pat.demographics.lastName}` : 'Patient';
                const patSubtitle = pat
                  ? `${pat.demographics.age} yrs · ${pat.demographics.gender === 'male' ? 'Male' : 'Female'} · ${pat.demographics.village}`
                  : '';
                const attachments = ord.attachments || [];

                return (
                  <TouchableOpacity
                    style={styles.orderCard}
                    onPress={() => onSelectOrder(ord, pat)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.orderCardTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.patientName}>{patName}</Text>
                        <Text style={styles.patientMeta}>{patSubtitle}</Text>
                      </View>
                      <StatusBadge
                        label={ord.status.replace(/_/g, ' ')}
                        variant={getStatusBadgeVariant(ord.status)}
                        size="sm"
                      />
                    </View>

                    <View style={styles.testInfoRow}>
                      <AppIcon name="medical" size="xs" color={colors.primaryDark} />
                      <Text style={styles.testName}>{ord.testName}</Text>
                    </View>

                    <Text style={styles.indicationText}>
                      Indication: {ord.clinicalIndication || 'Clinical investigation'}
                    </Text>

                    <View style={styles.cardFooterRow}>
                      <Text style={styles.dateText}>
                        Ordered: {new Date(ord.createdAt).toLocaleDateString()}
                      </Text>
                      {attachments.length > 0 && (
                        <View style={styles.reportBadge}>
                          <AppIcon name="prescription" size="xs" color={colors.primaryDark} />
                          <Text style={styles.reportBadgeText}>
                            {attachments.length} {attachments.length === 1 ? 'Report' : 'Reports'}
                          </Text>
                        </View>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              }}
            />
          ) : (
            <View style={styles.emptyView}>
              <AppIcon name="medical" size="lg" color={colors.textMuted} />
              <Text style={styles.emptyTitle}>
                {activeTab === 'NEEDS_ACTION'
                  ? 'No tests currently need action.'
                  : activeTab === 'PENDING'
                  ? 'No pending diagnostic orders.'
                  : 'No completed diagnostic investigations.'}
              </Text>
              <Text style={styles.emptySub}>
                Orders will appear here as tests are formulated and processed in the facility lab queue.
              </Text>
            </View>
          )}
        </View>
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: spacing.sm,
    paddingBottom: spacing.xl,
  },
  tabsRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusPill,
    padding: 3,
    gap: 3,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
  },
  tabBtnActive: {
    backgroundColor: colors.primaryDark,
  },
  tabBtnText: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textSecondary,
  },
  tabBtnTextActive: {
    color: colors.textOnPrimary,
  },
  listContent: {
    gap: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  orderCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.xs,
    ...layout.cardShadow,
  },
  orderCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  patientName: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textPrimary,
    fontWeight: '700',
  },
  patientMeta: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  testInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 2,
  },
  testName: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.primaryDark,
  },
  indicationText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    marginTop: 2,
  },
  dateText: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  reportBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  reportBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: colors.primaryDark,
  },
  emptyView: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    gap: spacing.xs,
  },
  emptyTitle: {
    ...typography.cardHeading,
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  emptySub: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 300,
  },
});
