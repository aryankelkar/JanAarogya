/**
 * RLS-Protected Supabase Realtime Synchronization Service.
 * Subscribes to authorized PostgreSQL changes on clinical entities (patients, referrals, encounters)
 * and seamlessly merges inbound updates into SQLite, triggering reactive UI updates across devices.
 * Aligned with Architecture.md §1, §8, Rules.md §3, and Real-Time Consistency Invariants.
 */

import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../services/supabaseClient';
import { patientRepository } from '../../storage/repositories/patientRepository';
import { referralRepository } from '../../storage/repositories/referralRepository';
import { useSessionStore } from '../../core/sessionStore';
import { logger } from '../../core/logger';

let activeChannel: RealtimeChannel | null = null;
let isSubscribed = false;

export const realtimeService = {
  /**
   * Start listening to Supabase Realtime changes for authorized clinical data.
   * Subscription is strictly scoped to the active session under Row-Level Security.
   */
  start(): void {
    if (isSubscribed || activeChannel) {
      return;
    }

    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      logger.debug('RealtimeService', 'Supabase URL placeholder detected; realtime listener idle');
      return;
    }

    const { isAuthenticated, userId } = useSessionStore.getState();
    if (!isAuthenticated || !userId) {
      logger.debug('RealtimeService', 'User not authenticated; skipping realtime subscription');
      return;
    }

    try {
      logger.info('RealtimeService', `Initializing RLS-scoped realtime channel for user ${userId}`);

      activeChannel = supabase
        .channel(`jan_aarogya_realtime_${userId}`)
        // 1. Patient updates
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'patients' },
          async (payload) => {
            logger.debug('RealtimeService', `Received patient realtime event (${payload.eventType})`, {
              id: (payload.new as any)?.id || (payload.old as any)?.id,
            });
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              await patientRepository.applyRemoteUpdate(payload.new);
            }
          }
        )
        // 2. Referral updates
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'referrals' },
          async (payload) => {
            logger.debug('RealtimeService', `Received referral realtime event (${payload.eventType})`, {
              id: (payload.new as any)?.id || (payload.old as any)?.id,
            });
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              await referralRepository.applyRemoteUpdate(payload.new);
            }
          }
        )
        .subscribe((status, err) => {
          if (status === 'SUBSCRIBED') {
            isSubscribed = true;
            logger.info('RealtimeService', 'Realtime channel successfully connected & subscribed');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            logger.warn('RealtimeService', `Realtime subscription state: ${status}`, { error: String(err) });
            isSubscribed = false;
          }
        });
    } catch (err) {
      logger.error('RealtimeService', 'Failed to initialize realtime channel', { error: String(err) });
    }
  },

  /**
   * Stop and unsubscribe from Supabase Realtime channel (e.g. on logout).
   */
  stop(): void {
    if (activeChannel) {
      try {
        supabase.removeChannel(activeChannel);
        logger.info('RealtimeService', 'Realtime channel disconnected & cleaned up');
      } catch (err) {
        logger.error('RealtimeService', 'Error removing realtime channel', { error: String(err) });
      } finally {
        activeChannel = null;
        isSubscribed = false;
      }
    }
  },

  /**
   * Check if realtime subscription is active.
   */
  isConnected(): boolean {
    return isSubscribed;
  },
};
