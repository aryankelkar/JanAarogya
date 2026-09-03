import { useCallback, useEffect, useState } from 'react';
import { useSessionStore } from '../../../core/sessionStore';
import { syncEngine } from '../syncEngine';
import { syncQueueRepository, CanonicalSyncState } from '../../../storage/repositories/syncQueueRepository';

export function useSync() {
  const isOnline = useSessionStore((state) => state.isOnline);
  const syncState = useSessionStore((state) => state.syncState);
  const permanentCount = useSessionStore((state) => state.permanentErrorCount);
  const lastSyncedAt = useSessionStore((state) => state.lastSyncedAt);
  const syncStatusMessage = useSessionStore((state) => state.syncStatusMessage);
  const lastSyncStats = useSessionStore((state) => state.lastSyncStats);
  const currentUserId = useSessionStore((state) => state.userId);
  const setPendingSyncCount = useSessionStore((state) => state.setPendingSyncCount);
  const setConflictCount = useSessionStore((state) => state.setConflictCount);
  const setPermanentErrorCount = useSessionStore((state) => state.setPermanentErrorCount);

  const [canonicalState, setCanonicalState] = useState<CanonicalSyncState>({
    pendingCount: 0,
    pendingUploadCount: 0,
    retryWaitingCount: 0,
    retryEligibleCount: 0,
    failedCount: 0,
    retryingCount: 0,
    conflictCount: 0,
    inFlightCount: 0,
    totalWaitingCount: 0,
    hasUnsyncedChanges: false,
    categories: {},
  });

  const isSyncing = syncState === 'syncing' || syncEngine.isSyncing();

  const refreshCanonical = useCallback(async () => {
    try {
      const canonical = await syncQueueRepository.getCanonicalSyncState(currentUserId ?? undefined);
      setCanonicalState(canonical);
      setPendingSyncCount(canonical.totalWaitingCount);
      setConflictCount(canonical.conflictCount);
      setPermanentErrorCount(canonical.failedCount);
    } catch {
      // Safe fallback
    }
  }, [currentUserId, setPendingSyncCount, setConflictCount, setPermanentErrorCount]);

  // Refresh counts from local SQLite on mount and subscribe to real-time mutations
  useEffect(() => {
    refreshCanonical();

    // Real-time subscription to any queue mutations
    const unsubscribe = syncQueueRepository.subscribe(() => {
      refreshCanonical();
    });

    return unsubscribe;
  }, [refreshCanonical]);

  const triggerSync = useCallback(
    async (forceManualReset = true) => {
      if (isSyncing) return;
      const res = await syncEngine.syncNow({ forceManualReset });
      await refreshCanonical();
      return res;
    },
    [isSyncing, refreshCanonical]
  );

  return {
    isOnline,
    syncState,
    pendingCount: canonicalState.totalWaitingCount,
    pendingUploadCount: canonicalState.pendingUploadCount,
    failedCount: canonicalState.failedCount,
    retryingCount: canonicalState.retryingCount,
    conflictCount: canonicalState.conflictCount,
    totalWaitingCount: canonicalState.totalWaitingCount,
    hasUnsyncedChanges: canonicalState.hasUnsyncedChanges,
    categories: canonicalState.categories,
    permanentCount,
    lastSyncedAt,
    syncStatusMessage,
    lastSyncStats,
    isSyncing,
    triggerSync,
    refreshSyncState: refreshCanonical,
  };
}

