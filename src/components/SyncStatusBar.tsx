/**
 * Persistent, human-centered sync & connectivity status indicator.
 * Displays reassuring, non-technical offline & sync state for field workers using semantic vector icons.
 * Provides a tappable modal for inspecting network connectivity, pending queue, cycle results, and manual sync triggers.
 * Aligned with Design.md §5, UI/UX Master Plan, Section #16 Offline Layout, and Frontline ASHA principles.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSync } from '../features/sync';
import { syncQueueRepository, getCanonicalQueueCategory } from '../storage/repositories/syncQueueRepository';
import { useSessionStore } from '../core/sessionStore';
import { logger } from '../core/logger';
import { AppIcon, AppIconName } from './icons/AppIcon';
import { AppButton } from './AppButton';
import { colors, spacing, typography, layout } from '../core/theme';

export interface SyncStatusBadgeProps {
  style?: any;
  showText?: boolean;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({ style, showText = true }) => {
  const { t } = useTranslation();
  const {
    isOnline,
    conflictCount,
    isSyncing,
    totalWaitingCount,
  } = useSync();

  const [isModalVisible, setIsModalVisible] = useState(false);

  // Derive compact badge state strictly from canonical SQLite sync state
  const currentRole = useSessionStore((state) => state.currentRole);
  const isPatient = currentRole === 'patient';

  // If patient role is fully synced, do not display an intrusive sync pill
  if (isPatient && isOnline && !isSyncing && conflictCount === 0 && totalWaitingCount === 0) {
    return null;
  }

  let badgeLabel = isPatient ? '' : t('common.synced', { defaultValue: 'Synced' });
  let iconName: AppIconName = 'synced';
  let badgeBg = colors.successBg;
  let badgeBorder = colors.successBorder;
  let badgeColor = colors.successText;

  if (!isOnline) {
    badgeLabel = isPatient ? t('common.youAreOffline', { defaultValue: "You're offline" }) : t('common.offline', { defaultValue: 'Offline' });
    iconName = 'offline';
    badgeBg = colors.warningBg;
    badgeBorder = colors.warningBorder;
    badgeColor = colors.warningText;
  } else if (isSyncing) {
    badgeLabel = isPatient ? t('common.updating', { defaultValue: 'Updating...' }) : t('common.syncing', { defaultValue: 'Syncing...' });
    iconName = 'sync';
    badgeBg = colors.primarySubtle;
    badgeBorder = colors.primaryLight;
    badgeColor = colors.primaryDark;
  } else if (conflictCount > 0) {
    badgeLabel = isPatient
      ? t('common.updatingSoon', { defaultValue: 'Updating' })
      : `${conflictCount} ${t('common.conflict', { defaultValue: 'conflict' })}`;
    iconName = 'conflict';
    badgeBg = colors.dangerBg;
    badgeBorder = colors.dangerBorder;
    badgeColor = colors.dangerText;
  } else if (totalWaitingCount > 0) {
    badgeLabel = isPatient
      ? t('common.changesWillUpdate', { defaultValue: "Changes will update online" })
      : `${totalWaitingCount} ${totalWaitingCount === 1 ? 'change waiting to sync' : 'changes waiting to sync'}`;
    iconName = 'sync';
    badgeBg = colors.warningBg;
    badgeBorder = colors.warningBorder;
    badgeColor = colors.warningText;
  }

  if (!isOnline) {
    badgeLabel = t('common.offline', { defaultValue: 'Offline' });
    iconName = 'offline';
    badgeBg = colors.warningBg;
    badgeBorder = colors.warningBorder;
    badgeColor = colors.warningText;
  } else if (isSyncing) {
    badgeLabel = t('common.syncing', { defaultValue: 'Syncing...' });
    iconName = 'sync';
    badgeBg = colors.primarySubtle;
    badgeBorder = colors.primaryLight;
    badgeColor = colors.primaryDark;
  } else if (conflictCount > 0) {
    badgeLabel = `${conflictCount} ${t('common.conflict', { defaultValue: 'conflict' })}`;
    iconName = 'conflict';
    badgeBg = colors.dangerBg;
    badgeBorder = colors.dangerBorder;
    badgeColor = colors.dangerText;
  } else if (totalWaitingCount > 0) {
    badgeLabel = `${totalWaitingCount} ${totalWaitingCount === 1 ? 'change waiting to sync' : 'changes waiting to sync'}`;
    iconName = 'sync';
    badgeBg = colors.warningBg;
    badgeBorder = colors.warningBorder;
    badgeColor = colors.warningText;
  }

  return (
    <>
      <TouchableOpacity
        style={[
          styles.badgeContainer,
          { backgroundColor: badgeBg, borderColor: badgeBorder },
          style,
        ]}
        onPress={() => setIsModalVisible(true)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Sync Status: ${badgeLabel}. Tap for details.`}
      >
        {isSyncing ? (
          <ActivityIndicator size="small" color={badgeColor} style={{ width: 14, height: 14 }} />
        ) : (
          <AppIcon name={iconName} size="xs" color={badgeColor} />
        )}
        {showText && <Text style={[styles.badgeText, { color: badgeColor }]}>{badgeLabel}</Text>}
      </TouchableOpacity>

      <SyncStatusModal visible={isModalVisible} onClose={() => setIsModalVisible(false)} />
    </>
  );
};

export interface SyncStatusModalProps {
  visible: boolean;
  onClose: () => void;
}

function getEntityDisplayInfo(item: any): { title: string; subtitle: string; icon: AppIconName } {
  const p = item.payload || {};
  switch (item.entityType) {
    case 'patients': {
      const demo = (p.demographics as any) || p;
      const name = demo.firstName
        ? `${demo.firstName} ${demo.lastName || ''}`.trim()
        : p.first_name
        ? `${p.first_name} ${p.last_name || ''}`.trim()
        : 'Patient Record';
      const pid = p.patientIdentifier || p.patient_identifier || (item.entityId && item.entityId.length > 10 ? item.entityId.substring(0, 10) : item.entityId);
      const action = item.operation === 'insert' ? 'Patient registration' : 'Patient update';
      return { title: action, subtitle: `${name} (${pid})`, icon: 'user' };
    }
    case 'referrals': {
      const reason = (p.reason as string) || (p.to_facility as string) || 'Care escalation';
      const refId = item.entityId && item.entityId.length > 12 ? `${item.entityId.substring(0, 8)}...` : item.entityId;
      const action = item.operation === 'insert' ? 'Referral creation' : 'Referral update';
      return { title: action, subtitle: `Referral: ${refId} · ${reason}`, icon: 'referral' };
    }
    case 'vitals': {
      const values = p.values || p;
      const bp = values.systolicBp && values.diastolicBp
        ? `BP ${values.systolicBp}/${values.diastolicBp}`
        : p.systolic_bp
        ? `BP ${p.systolic_bp}/${p.diastolic_bp}`
        : null;
      const spo2 = values.spO2 || p.sp_o2 ? `SpO2 ${values.spO2 || p.sp_o2}%` : null;
      const summary = [bp, spo2].filter(Boolean).join(' · ') || 'Physiological vitals';
      return { title: 'Vitals screening', subtitle: summary, icon: 'heart' };
    }
    case 'symptoms': {
      const desc = (p.description as string) || 'Clinical indication';
      return { title: 'Symptoms log', subtitle: desc, icon: 'info' };
    }
    case 'risk_assessments': {
      const tier = (p.tier as string) || 'Triage';
      return { title: 'Clinical risk triage', subtitle: `Tier: ${String(tier).toUpperCase()}`, icon: 'warning' };
    }
    case 'encounters': {
      const type = (p.type as string) || 'Clinical encounter';
      return { title: 'Clinical encounter', subtitle: type, icon: 'hospital' };
    }
    case 'prescriptions': {
      const count = Array.isArray(p.items) ? `${p.items.length} medications` : 'Prescription order';
      return { title: 'Digital prescription', subtitle: count, icon: 'prescription' };
    }
    case 'followups': {
      const due = (p.due_date as string) || (p.dueDate as string) || 'Scheduled checkup';
      return { title: 'Follow-up obligation', subtitle: `Due: ${due}`, icon: 'calendar' };
    }
    case 'care_gaps': {
      const desc = (p.description as string) || 'Care gap event';
      return { title: 'Care gap update', subtitle: desc, icon: 'warning' };
    }
    case 'appointments': {
      const dept = (p.department as string) || 'Clinic appointment';
      const time = p.scheduled_at || p.scheduledAt ? new Date(p.scheduled_at || p.scheduledAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Scheduled';
      return { title: 'Clinic appointment', subtitle: `${dept} · ${time}`, icon: 'calendar' };
    }
    case 'clinical_documents': {
      const type = (p.document_type as string) || (p.documentType as string) || 'Prescription document';
      return { title: 'Clinical document', subtitle: `${type} · Secure attachment`, icon: 'document' };
    }
    case 'diagnostic_orders': {
      const test = (p.test_name as string) || (p.testName as string) || 'Lab investigation';
      return { title: 'Diagnostic order', subtitle: test, icon: 'medical' };
    }
    case 'consultation_messages': {
      return { title: 'Teleconsult message', subtitle: 'Encrypted clinical chat', icon: 'video' };
    }
    default:
      return { title: `${item.entityType ? item.entityType.replace(/_/g, ' ') : 'Record'} update`, subtitle: 'Pending cloud synchronization', icon: 'sync' };
  }
}

export const SyncStatusModal: React.FC<SyncStatusModalProps> = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const {
    isOnline,
    conflictCount,
    isSyncing,
    lastSyncedAt,
    totalWaitingCount,
    pendingUploadCount,
    failedCount,
    hasUnsyncedChanges,
    triggerSync,
    refreshSyncState,
  } = useSync();

  const currentUserId = useSessionStore((s) => s.userId);
  const currentRole = useSessionStore((s) => s.currentRole);
  const [queueItems, setQueueItems] = useState<any[]>([]);
  const [isLoadingQueue, setIsLoadingQueue] = useState(false);

  const loadQueueData = () => {
    setIsLoadingQueue(true);
    syncQueueRepository
      .getAllQueueItems(50, currentUserId ?? undefined)
      .then((items) => {
        setQueueItems(items || []);
      })
      .catch((err) => {
        logger.warn('SyncStatusBar', 'Could not load queue items', { error: String(err) });
      })
      .finally(() => {
        setIsLoadingQueue(false);
      });
  };

  useEffect(() => {
    if (visible) {
      loadQueueData();
      refreshSyncState();
    }
  }, [visible, isSyncing, currentUserId, refreshSyncState]);

  const isAllSynced = totalWaitingCount === 0 && conflictCount === 0;

  const formattedLastSync = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : hasUnsyncedChanges
    ? 'Waiting to sync'
    : t('common.syncedJustNow', { defaultValue: 'Just now' });

  const modalTitleText =
    currentRole === 'admin'
      ? t('sync.adminModalTitle', { defaultValue: 'System Sync Health' })
      : t('sync.userModalTitle', { defaultValue: 'My Sync Status' });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        {/* Semi-transparent clickable backdrop behind card to allow smooth child scroll */}
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close sync status modal"
        />

        <View style={styles.modalCard}>
          {/* Modal Header */}
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderLeft}>
              <View
                style={[
                  styles.modalHeaderIconBox,
                  {
                    backgroundColor: isAllSynced
                      ? colors.successBg
                      : !isOnline
                      ? colors.warningBg
                      : colors.primarySubtle,
                  },
                ]}
              >
                <AppIcon
                  name={isAllSynced ? 'synced' : !isOnline ? 'offline' : 'sync'}
                  size="sm"
                  color={
                    isAllSynced
                      ? colors.successText
                      : !isOnline
                      ? colors.warningText
                      : colors.primaryDark
                  }
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {modalTitleText}
                </Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {isOnline
                    ? t('sync.onlineConnected', { defaultValue: 'Connected to Jan-Aarogya cloud' })
                    : t('sync.offlineNotice', { defaultValue: 'Offline · Working from local device memory' })}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
              <AppIcon name="close" size="sm" color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Quick Stats Grid */}
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>Local Storage</Text>
              <Text style={styles.statValue}>✓ Encrypted</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>Waiting to sync</Text>
              <Text
                style={[
                  styles.statValue,
                  pendingUploadCount > 0
                    ? { color: colors.warningText }
                    : failedCount > 0
                    ? { color: colors.dangerText }
                    : { color: colors.successText },
                ]}
                numberOfLines={1}
              >
                {pendingUploadCount > 0
                  ? `${pendingUploadCount} ${pendingUploadCount === 1 ? 'change' : 'changes'}`
                  : failedCount > 0
                  ? `${failedCount} needs attention`
                  : '0 changes'}
              </Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>Last successful sync</Text>
              <Text style={styles.statValue} numberOfLines={1}>
                {formattedLastSync}
              </Text>
            </View>
          </View>

          {/* Itemized Sync Queue List (What exactly is waiting to sync) */}
          <View style={styles.queueSection}>
            <Text style={styles.queueSectionTitle}>
              {pendingUploadCount > 0 && failedCount > 0
                ? `WAITING TO SYNC (${pendingUploadCount}) · ACTION REQUIRED (${failedCount})`
                : pendingUploadCount > 0
                ? `WAITING TO SYNC (${pendingUploadCount})`
                : failedCount > 0
                ? `ACTION REQUIRED (${failedCount})`
                : totalWaitingCount > 0
                ? `WAITING TO SYNC (${totalWaitingCount})`
                : '✓ ALL CHANGES SYNCED'}
            </Text>

            {totalWaitingCount > 0 && queueItems.length > 0 ? (
              <ScrollView
                style={styles.queueScrollView}
                contentContainerStyle={styles.queueScrollContent}
                nestedScrollEnabled={true}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={true}
                bounces={true}
              >
                <View style={styles.queueListContainer}>
                  {queueItems.map((item) => {
                    const info = getEntityDisplayInfo(item);
                    const createdTime = item.createdAt
                      ? new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : '';

                    const canonicalCategory = getCanonicalQueueCategory(item.status);
                    let statusText = 'Waiting to upload';
                    let statusColor = colors.warningText;
                    let statusBg = colors.warningBg;

                    if (item.status === 'syncing') {
                      statusText = 'Uploading...';
                      statusColor = colors.primaryDark;
                      statusBg = colors.primarySubtle;
                    } else if (canonicalCategory === 'ACTION_REQUIRED') {
                      statusText = item.status === 'conflict' ? 'Needs Review' : 'Action Required';
                      statusColor = colors.dangerText;
                      statusBg = colors.dangerBg;
                    } else if (canonicalCategory === 'RETRYING') {
                      const isWaitingBackoff = item.nextRetryAt && new Date(item.nextRetryAt) > new Date();
                      statusText = isWaitingBackoff ? `Backoff Delay (${item.attempts})` : `Retrying (${item.attempts})`;
                      statusColor = colors.warningText;
                      statusBg = colors.warningBg;
                    } else if (canonicalCategory === 'SYNCED') {
                      statusText = 'Synced';
                      statusColor = colors.successText;
                      statusBg = colors.successBg;
                    } else {
                      statusText = 'Waiting to upload';
                      statusColor = colors.warningText;
                      statusBg = colors.warningBg;
                    }

                    return (
                      <View key={item.id} style={styles.queueItemRow}>
                        <View style={styles.queueItemIconBox}>
                          <AppIcon name={info.icon} size="xs" color={colors.primaryDark} />
                        </View>
                        <View style={{ flex: 1, marginRight: 6 }}>
                          <Text style={styles.queueItemTitle} numberOfLines={1}>{info.title}</Text>
                          <Text style={styles.queueItemSubtitle} numberOfLines={1}>
                            {info.subtitle} {createdTime ? `· ${createdTime}` : ''}
                          </Text>
                        </View>
                        <View style={[styles.queueItemBadge, { backgroundColor: statusBg }]}>
                          <Text style={[styles.queueItemBadgeText, { color: statusColor }]}>
                            {statusText}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            ) : isLoadingQueue ? (
              <View style={styles.queueLoadingBox}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.queueLoadingText}>
                  Checking cloud synchronization status...
                </Text>
              </View>
            ) : totalWaitingCount > 0 ? (
              <View style={styles.pendingSyncNoticeBox}>
                <AppIcon name="sync" size="xs" color={colors.warningText} />
                <Text style={styles.pendingSyncNoticeText}>
                  Saved securely on this device · Waiting to sync
                </Text>
              </View>
            ) : (
              <View style={styles.allSyncedBox}>
                <AppIcon name="check" size="xs" color={colors.success} />
                <Text style={styles.allSyncedText}>
                  Saved on this device and synced to Jan-Aarogya cloud.
                </Text>
              </View>
            )}
          </View>

          {/* Sync Trigger Action */}
          <View style={styles.modalActionRow}>
            <AppButton
              title={
                isSyncing
                  ? t('sync.syncingInProgress', { defaultValue: 'Synchronizing...' })
                  : t('sync.syncNow', { defaultValue: 'Synchronize Now' })
              }
              onPress={async () => {
                await triggerSync(true);
                loadQueueData();
              }}
              isLoading={isSyncing}
              disabled={!isOnline || isSyncing}
              size="md"
              style={{ width: '100%' }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

export const SyncStatusBar: React.FC = () => {
  return null;
};

const styles = StyleSheet.create({
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    gap: 6,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.lg,
    ...layout.cardShadow,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    marginRight: spacing.sm,
  },
  modalHeaderIconBox: {
    width: 36,
    height: 36,
    borderRadius: layout.borderRadiusSm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  modalSubtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
  },
  statLabel: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  statValue: {
    ...typography.captionBold,
    fontSize: 13,
    color: colors.textPrimary,
  },
  syncInfoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.primarySubtle,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    gap: spacing.xs,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  syncInfoText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.primaryText,
    flex: 1,
    lineHeight: 16,
  },
  modalActionRow: {
    marginTop: spacing.xs,
  },
  queueSection: {
    marginBottom: spacing.md,
  },
  queueSectionTitle: {
    ...typography.captionBold,
    fontSize: 11,
    color: colors.textSecondary,
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  queueListContainer: {
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  queueItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  queueItemIconBox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.xs,
  },
  queueItemTitle: {
    ...typography.captionBold,
    fontSize: 12,
    color: colors.textPrimary,
  },
  queueItemSubtitle: {
    ...typography.caption,
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  queueItemBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusPill,
  },
  queueItemBadgeText: {
    ...typography.captionBold,
    fontSize: 10,
  },
  allSyncedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.successBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.successBorder,
  },
  allSyncedText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.successText,
    flex: 1,
    lineHeight: 16,
  },
  pendingSyncNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.warningBg,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  pendingSyncNoticeText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.warningText,
    flex: 1,
    lineHeight: 16,
  },
  queueScrollView: {
    maxHeight: 260,
  },
  queueScrollContent: {
    flexGrow: 0,
    paddingBottom: 2,
  },
  queueLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.background,
    borderRadius: layout.borderRadiusSm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  queueLoadingText: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
  },
});
