/**
 * Initial Cloud Hydration & New Device Bootstrap Service for Jan-Aarogya.
 * Authoritatively coordinates seamless data rehydration when logging in on a new physical device.
 * Aligned with Architecture.md §1, §8, PRD.md §12, and Phase 28 Multi-Device Specifications.
 */

import { syncEngine } from '../syncEngine';
import { referralRepository } from '../../../storage/repositories/referralRepository';
import { encounterRepository } from '../../../storage/repositories/encounterRepository';
import { prescriptionRepository } from '../../../storage/repositories/prescriptionRepository';
import { supabase } from '../../../services/supabaseClient';
import { logger } from '../../../core/logger';
import { UserRole } from '../../../types/domain';

export interface BootstrapProgress {
  stage: 'idle' | 'verifying' | 'preparing' | 'syncing' | 'ready' | 'error';
  message: string;
  progressPercent: number;
}

export type BootstrapListener = (progress: BootstrapProgress) => void;
const listeners = new Set<BootstrapListener>();

function notifyProgress(progress: BootstrapProgress) {
  listeners.forEach((fn) => {
    try { fn(progress); } catch (err) { logger.error('CloudHydration', 'Listener error', { error: String(err) }); }
  });
}

export const initialCloudHydrationService = {
  subscribe(listener: BootstrapListener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /**
   * Execute full cloud bootstrap for a newly authenticated session on Device B.
   */
  async bootstrapNewDevice(params: {
    userId: string;
    role: UserRole;
    facilityId?: string;
    patientId?: string;
  }): Promise<{ success: boolean; recordsPulled: number; error?: string }> {
    logger.info('CloudHydration', 'Starting new device cloud bootstrap...', params);

    notifyProgress({
      stage: 'verifying',
      message: 'Verifying account and authorization scope...',
      progressPercent: 15,
    });

    if (!process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL.includes('placeholder')) {
      logger.info('CloudHydration', 'Running in local/offline mode. Skipping remote download.');
      notifyProgress({ stage: 'ready', message: 'Ready.', progressPercent: 100 });
      return { success: true, recordsPulled: 0 };
    }

    try {
      notifyProgress({
        stage: 'preparing',
        message: 'Preparing your healthcare records...',
        progressPercent: 40,
      });

      notifyProgress({
        stage: 'syncing',
        message: 'Syncing healthcare records from Jan-Aarogya cloud...',
        progressPercent: 65,
      });

      // 1. Reset watermark cursor and pull inbound changes across all clinical entities
      syncEngine.resetWatermarkCursor();
      const pullResult = await syncEngine.pullInboundChanges();

      // 2. Role-specific hydration
      let targetedCount = 0;
      if (params.role === 'patient' && params.patientId) {
        // Hydrate all patient encounters, vitals, prescriptions, referrals directly
        try {
          const { data: encRows } = await supabase.from('encounters').select('*').eq('patient_id', params.patientId);
          if (encRows) {
            for (const r of encRows) {
              await encounterRepository.applyRemoteUpdate(r);
              targetedCount++;
            }
          }

          const { data: vitRows } = await supabase.from('vitals').select('*').eq('patient_id', params.patientId);
          if (vitRows) {
            for (const r of vitRows) {
              await encounterRepository.applyRemoteVitals(r);
              targetedCount++;
            }
          }

          const { data: symRows } = await supabase.from('symptoms').select('*').eq('patient_id', params.patientId);
          if (symRows) {
            for (const r of symRows) {
              await encounterRepository.applyRemoteSymptoms(r);
              targetedCount++;
            }
          }

          const { data: rxRows } = await supabase.from('prescriptions').select('*').eq('patient_id', params.patientId);
          if (rxRows) {
            for (const r of rxRows) {
              await prescriptionRepository.applyRemoteUpdate(r);
              targetedCount++;
            }
          }

          const { data: refRows } = await supabase.from('referrals').select('*').eq('patient_id', params.patientId);
          if (refRows) {
            for (const r of refRows) {
              await referralRepository.applyRemoteUpdate(r);
              targetedCount++;
            }
          }
        } catch (patErr) {
          logger.warn('CloudHydration', 'Targeted patient hydration notice', { error: String(patErr) });
        }
      }

      const totalPulled = (pullResult.pulled || 0) + targetedCount;
      logger.info('CloudHydration', `New device bootstrap completed successfully: ${totalPulled} records hydrated.`);

      notifyProgress({
        stage: 'ready',
        message: 'Ready.',
        progressPercent: 100,
      });

      return { success: true, recordsPulled: totalPulled };
    } catch (err) {
      logger.error('CloudHydration', 'Exception during new device cloud bootstrap', { error: String(err) });
      notifyProgress({
        stage: 'error',
        message: 'Your account is signed in, but some cloud records could not be downloaded.',
        progressPercent: 100,
      });
      return { success: false, recordsPulled: 0, error: String(err) };
    }
  },
};
