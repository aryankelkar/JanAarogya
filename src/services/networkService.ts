/**
 * Network connectivity monitoring service.
 * Aligned with Architecture.md §2 and Rules.md §3.
 */

import NetInfo, { NetInfoState, NetInfoSubscription } from '@react-native-community/netinfo';
import { useSessionStore } from '../core/sessionStore';
import { syncSchedulerService } from '../features/sync/services/syncSchedulerService';
import { logger } from '../core/logger';

let unsubscribeNetInfo: NetInfoSubscription | null = null;
let previousOnlineStatus: boolean | null = null;

export const networkService = {
  /**
   * Start listening for network connectivity changes.
   */
  init(): void {
    if (unsubscribeNetInfo) {
      return; // Already initialized
    }

    logger.info('NetworkService', 'Initializing network connectivity listener');

    unsubscribeNetInfo = NetInfo.addEventListener((state: NetInfoState) => {
      const isOnline = Boolean(state.isConnected && state.isInternetReachable !== false);

      logger.info('NetworkService', `Network state changed: isOnline=${isOnline}`, {
        type: state.type,
        isConnected: state.isConnected,
        isInternetReachable: state.isInternetReachable,
      });

      useSessionStore.getState().setOnlineStatus(isOnline);

      // If we just regained connectivity, trigger background sync via scheduler
      if (previousOnlineStatus === false && isOnline === true) {
        logger.info('NetworkService', 'Regained network connection. Triggering sync cycle...');
        syncSchedulerService.handleNetworkReconnected();
      }

      previousOnlineStatus = isOnline;
    });

    // Check initial state
    NetInfo.fetch().then((state) => {
      const isOnline = Boolean(state.isConnected && state.isInternetReachable !== false);
      useSessionStore.getState().setOnlineStatus(isOnline);
      previousOnlineStatus = isOnline;
    });
  },

  /**
   * Stop network listener.
   */
  cleanup(): void {
    if (unsubscribeNetInfo) {
      unsubscribeNetInfo();
      unsubscribeNetInfo = null;
      logger.info('NetworkService', 'Network connectivity listener stopped');
    }
  },
};
