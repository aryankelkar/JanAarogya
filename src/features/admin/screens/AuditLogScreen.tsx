/**
 * Append-Only Security & Administrative Audit Log Screen.
 * Provides verifiable traceability for all administrative actions, staff provisioning, and status modifications.
 * Displays human-readable event descriptions with expandable technical payloads.
 * Aligned with UI/UX Master Plan and Section #18 Audit Screen Standards.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  TextInput,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppShell } from '../../../components/layout/AppShell';
import { AppHeader } from '../../../components/layout/AppHeader';
import { ScreenContainer } from '../../../components/layout/ScreenContainer';
import { AppIcon } from '../../../components/icons/AppIcon';
import { StatusBadge } from '../../../components/StatusBadge';
import { auditEventRepository } from '../../../storage/repositories/auditEventRepository';
import { AuditEvent } from '../../../types/domain';
import { AdminStackParamList } from '../../../types/navigation';
import { colors, spacing, typography, layout } from '../../../core/theme';
import { logger } from '../../../core/logger';

type AdminNavProp = NativeStackNavigationProp<AdminStackParamList, 'AuditLog'>;

const COMMON_EVENT_FILTERS = [
  'ALL',
  'ADMIN_CREATED_DOCTOR',
  'ADMIN_CREATED_ASHA',
  'ADMIN_CREATED_FACILITY',
  'ADMIN_ASSIGNED_FACILITY',
  'ADMIN_ASSIGNED_CATCHMENT',
  'ADMIN_DEACTIVATED_ACCOUNT',
];

const EVENT_LABEL_MAP: Record<string, string> = {
  ADMIN_CREATED_DOCTOR: 'Doctor Account Provisioned',
  ADMIN_CREATED_ASHA: 'ASHA Worker Provisioned',
  ADMIN_CREATED_FACILITY: 'Healthcare Facility Registered',
  ADMIN_ASSIGNED_FACILITY: 'Facility Allocation Updated',
  ADMIN_ASSIGNED_CATCHMENT: 'Catchment Jurisdiction Assigned',
  ADMIN_DEACTIVATED_ACCOUNT: 'Staff Account Deactivated',
  ADMIN_REACTIVATED_ACCOUNT: 'Staff Account Reactivated',
  USER_LOGGED_IN: 'User Authentication Session',
};

export const AuditLogScreen: React.FC = () => {
  const navigation = useNavigation<AdminNavProp>();

  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [selectedFilter, setSelectedFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const logs = await auditEventRepository.getAllEvents(200);
      setEvents(logs);
    } catch (err) {
      logger.error('AuditLogScreen', 'Failed to load audit logs', { error: String(err) });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  const filteredEvents = events.filter((evt) => {
    if (selectedFilter !== 'ALL' && evt.eventType !== selectedFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const matchType = evt.eventType.toLowerCase().includes(q);
      const matchActor = evt.actorId.toLowerCase().includes(q);
      const matchEntity = evt.entityId.toLowerCase().includes(q);
      return matchType || matchActor || matchEntity;
    }
    return true;
  });

  const getEventBadgeVariant = (eventType: string): 'neutral' | 'success' | 'warning' | 'error' | 'info' => {
    if (eventType.includes('DEACTIVATED') || eventType.includes('DELETE')) return 'error';
    if (eventType.includes('DOCTOR')) return 'info';
    if (eventType.includes('ASHA')) return 'success';
    if (eventType.includes('FACILITY') || eventType.includes('CATCHMENT')) return 'warning';
    return 'neutral';
  };

  return (
    <AppShell>
      <AppHeader
        title="Security & System Audit Log"
        subtitle={`${filteredEvents.length} verifiable audit entries`}
        onBack={() => navigation.goBack()}
      />

      <ScreenContainer refreshing={isLoading} onRefresh={loadAuditLogs}>
        {/* Search Bar */}
        <View style={styles.searchBarContainer}>
          <AppIcon name="search" size="xs" color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by event, staff ID, or entity..."
            placeholderTextColor={colors.textMuted}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <AppIcon name="close" size="xs" color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Filter Carousel */}
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={COMMON_EVENT_FILTERS}
          keyExtractor={(item) => item}
          style={{ marginBottom: spacing.md }}
          renderItem={({ item }) => {
            const isSelected = selectedFilter === item;
            const label = item === 'ALL' ? 'All Events' : EVENT_LABEL_MAP[item] || item.replace(/ADMIN_/g, '');
            return (
              <TouchableOpacity
                style={[styles.filterChip, isSelected && styles.filterChipActive]}
                onPress={() => setSelectedFilter(item)}
              >
                <Text style={[styles.filterChipText, isSelected && styles.filterChipTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />

        {/* Audit Events List */}
        <FlatList
          data={filteredEvents}
          keyExtractor={(item) => item.id}
          scrollEnabled={false}
          renderItem={({ item }) => {
            const isExpanded = expandedEventId === item.id;
            const friendlyTitle = EVENT_LABEL_MAP[item.eventType] || item.eventType;

            return (
              <View style={styles.auditCard}>
                <View style={styles.auditCardHeader}>
                  <View style={styles.headerLeft}>
                    <Text style={styles.eventTitleText}>{friendlyTitle}</Text>
                    <StatusBadge
                      label={item.eventType.replace(/ADMIN_/g, '')}
                      variant={getEventBadgeVariant(item.eventType)}
                      size="sm"
                    />
                  </View>
                  <Text style={styles.auditTimestamp}>
                    {new Date(item.createdAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>

                <View style={styles.auditMetaGrid}>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Actor:</Text>
                    <Text style={styles.metaValue}>
                      {item.actorRole.toUpperCase()} ({item.actorId.slice(0, 12)})
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLabel}>Target:</Text>
                    <Text style={styles.metaValue}>
                      {item.entityType} · {item.entityId}
                    </Text>
                  </View>
                  {item.facilityId ? (
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Facility:</Text>
                      <Text style={styles.metaValue}>{item.facilityId}</Text>
                    </View>
                  ) : null}
                </View>

                {/* Expandable Technical Payload */}
                <TouchableOpacity
                  style={styles.expandRow}
                  onPress={() => setExpandedEventId(isExpanded ? null : item.id)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.expandText}>
                    {isExpanded ? 'Hide technical payload ▴' : 'View technical payload ▾'}
                  </Text>
                </TouchableOpacity>

                {isExpanded && item.metadata && Object.keys(item.metadata).length > 0 && (
                  <View style={styles.metadataContainer}>
                    <Text style={styles.metadataText}>
                      {JSON.stringify(item.metadata, null, 2)}
                    </Text>
                  </View>
                )}
              </View>
            );
          }}
        />
      </ScreenContainer>
    </AppShell>
  );
};

const styles = StyleSheet.create({
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    minHeight: layout.inputHeight,
    gap: spacing.xs,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textPrimary,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: layout.borderRadiusPill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.xs,
  },
  filterChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  auditCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  auditCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  eventTitleText: {
    ...typography.cardHeading,
    fontSize: 14,
    color: colors.textPrimary,
  },
  auditTimestamp: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
  },
  auditMetaGrid: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: 4,
    marginBottom: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaLabel: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
  metaValue: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  expandRow: {
    paddingVertical: 4,
    alignItems: 'center',
  },
  expandText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
  },
  metadataContainer: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  metadataText: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 16,
  },
});
