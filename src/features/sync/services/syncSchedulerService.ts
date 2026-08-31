/**
 * Jan-Aarogya 5-Second Automatic Synchronization Scheduler Service
 *
 * Provides a centralized background sync scheduler running every 5 seconds while the app is active.
 * - Single-instance guard prevents duplicate overlapping intervals
 * - AppState awareness (pauses in background, restarts immediately on foreground)
 * - Network awareness (backs off when offline, triggers immediate sync on reconnection)
 * - Concurrency lock prevents parallel sync cycles with manual or network triggers
 */

import { AppState, AppStateStatus } from 'react-native';
import { syncEngine } from '../syncEngine';
import { useSessionStore } from '../../../core/sessionStore';
import { logger } from '../../../core/logger';

const SYNC_INTERVAL_MS = 5000; // 5 seconds

class SyncSchedulerService {
  private timerId: NodeJS.Timeout | null = null;
  private isRunning = false;
  private appStateSubscription: { remove: () => void } | null = null;
  private lastSyncStartTime = 0;

  /**
   * Start the 5-second automatic sync scheduler.
   */
  start(): void {
    if (this.isRunning) {
      logger.debug('SyncScheduler', 'Scheduler is already running');
      return;
    }

    this.isRunning = true;
    logger.info('SyncScheduler', 'started');

    // 1. Trigger initial sync immediately on start
    this.executeScheduledSync();

    // 2. Schedule recurring 5-second tick
    this.scheduleNextTick();

    // 3. Register AppState listener
    try {
      this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange);
    } catch (err) {
      logger.warn('SyncScheduler', 'Could not register AppState listener', { error: String(err) });
    }
  }

  /**
   * Stop and clean up the scheduler.
   */
  stop(): void {
    this.isRunning = false;
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.appStateSubscription) {
      this.appStateSubscription.remove();
      this.appStateSubscription = null;
    }
    logger.info('SyncScheduler', 'stopped');
  }

  /**
   * AppState listener: handles foreground/background transitions.
   */
  private handleAppStateChange = (nextAppState: AppStateStatus): void => {
    if (nextAppState === 'active') {
      logger.info('SyncScheduler', 'App transitioned to active, resuming 5-second sync');
      this.executeScheduledSync();
      this.scheduleNextTick();
    } else if (nextAppState === 'background' || nextAppState === 'inactive') {
      logger.info('SyncScheduler', 'App backgrounded, pausing automatic sync interval');
      if (this.timerId) {
        clearTimeout(this.timerId);
        this.timerId = null;
      }
    }
  };

  /**
   * Schedule next tick with fixed delay.
   */
  private scheduleNextTick(): void {
    if (!this.isRunning) return;

    if (this.timerId) {
      clearTimeout(this.timerId);
    }

    this.timerId = setTimeout(async () => {
      if (this.isRunning) {
        logger.debug('SyncScheduler', 'tick');
        await this.executeScheduledSync();
        this.scheduleNextTick();
      }
    }, SYNC_INTERVAL_MS);
  }

  /**
   * Execute scheduled sync cycle with guards against network outage and overlapping syncs.
   */
  async executeScheduledSync(): Promise<void> {
    const isOnline = useSessionStore.getState().isOnline;
    if (!isOnline) {
      logger.debug('SyncScheduler', 'Sync skipped: device is offline');
      return;
    }

    if (syncEngine.isSyncing()) {
      logger.debug('SyncScheduler', 'sync skipped: already in progress');
      return;
    }

    // Cooldown check (minimum 2 seconds between automatic ticks)
    const now = Date.now();
    if (now - this.lastSyncStartTime < 2000) {
      return;
    }

    try {
      this.lastSyncStartTime = now;
      logger.debug('SyncScheduler', 'sync started');
      const result = await syncEngine.syncNow();
      logger.debug('SyncScheduler', 'sync completed', {
        pushed: result.pushed,
        pulled: result.pulled,
        failed: result.failed,
        remaining: result.remainingPending,
      });
    } catch (err) {
      logger.warn('SyncScheduler', 'Automatic sync error', { error: String(err) });
    }
  }

  /**
   * Trigger an immediate sync when network reconnects.
   */
  handleNetworkReconnected(): void {
    logger.info('SyncScheduler', 'Network connectivity restored, triggering immediate sync');
    this.executeScheduledSync();
  }

  /**
   * Check if scheduler is actively running.
   */
  isActive(): boolean {
    return this.isRunning;
  }
}

export const syncSchedulerService = new SyncSchedulerService();
