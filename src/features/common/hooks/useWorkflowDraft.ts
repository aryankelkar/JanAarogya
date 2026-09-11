/**
 * Durable Workflow Draft Management Hook.
 *
 * Provides resilient, debounced local persistence for multi-step clinical workflows:
 * - Debounced SQLite autosave (~750ms)
 * - Immediate synchronous checkpoint flush on step transition
 * - Immediate flush on AppState active -> background
 * - Two-phase submission safety (DRAFT -> SUBMITTING -> SUBMITTED -> CLEANUP)
 * - Strict account and role scoping
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useSessionStore } from '../../../core/sessionStore';
import {
  workflowDraftRepository,
  WorkflowType,
  WorkflowDraft,
  DraftStatus,
} from '../../../storage/repositories/workflowDraftRepository';
import { logger } from '../../../core/logger';

const AUTOSAVE_DEBOUNCE_MS = 750;

export interface UseWorkflowDraftOptions<T> {
  workflowType: WorkflowType;
  initialData: T;
  draftId?: string;
  onDraftLoaded?: (draft: WorkflowDraft<T>) => void;
}

export function useWorkflowDraft<T extends Record<string, any>>(options: UseWorkflowDraftOptions<T>) {
  const userId = useSessionStore((state) => state.userId);
  const currentRole = useSessionStore((state) => state.currentRole);
  const facilityId = useSessionStore((state) => state.facilityId);

  const [draftId, setDraftId] = useState<string>(
    options.draftId || `draft_${options.workflowType.toLowerCase()}_${Date.now()}`
  );
  const [data, setData] = useState<T>(options.initialData);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const dataRef = useRef<T>(options.initialData);
  const stepRef = useRef<number>(1);
  const draftIdRef = useRef<string>(draftId);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isDirtyRef = useRef<boolean>(false);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    stepRef.current = currentStep;
  }, [currentStep]);

  useEffect(() => {
    draftIdRef.current = draftId;
  }, [draftId]);

  /**
   * Save draft directly to SQLite without waiting for debounce.
   */
  const flushImmediately = useCallback(async (overrides?: {
    step?: number;
    stepName?: string;
    entityId?: string;
    status?: DraftStatus;
    data?: T;
  }) => {
    if (!userId) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const payload = overrides?.data || dataRef.current;
    const step = overrides?.step ?? stepRef.current;
    const status = overrides?.status ?? (isSubmitting ? 'SUBMITTING' : 'DRAFT');

    try {
      await workflowDraftRepository.saveDraft({
        id: draftIdRef.current,
        workflowType: options.workflowType,
        userId,
        role: currentRole,
        facilityId: facilityId || null,
        draftData: payload,
        checkpointStep: step,
        stepName: overrides?.stepName,
        entityId: overrides?.entityId,
        status,
      });
      isDirtyRef.current = false;
      setHasSavedDraft(true);
      logger.info('useWorkflowDraft', `Draft flushed: ${options.workflowType} (Step ${step})`);
    } catch (err) {
      logger.warn('useWorkflowDraft', 'Failed to save workflow draft', { error: String(err) });
    }
  }, [userId, currentRole, facilityId, options.workflowType, isSubmitting]);

  /**
   * Update draft data with debounced auto-save.
   */
  const updateDraftData = useCallback((updates: Partial<T> | ((prev: T) => T)) => {
    setData((prev) => {
      const next = typeof updates === 'function' ? updates(prev) : { ...prev, ...updates };
      dataRef.current = next;
      isDirtyRef.current = true;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }

      debounceTimerRef.current = setTimeout(() => {
        flushImmediately();
      }, AUTOSAVE_DEBOUNCE_MS);

      return next;
    });
  }, [flushImmediately]);

  /**
   * Checkpoint save when moving across steps.
   */
  const saveStepCheckpoint = useCallback(async (step: number, stepName?: string) => {
    setCurrentStep(step);
    stepRef.current = step;
    await flushImmediately({ step, stepName });
  }, [flushImmediately]);

  /**
   * Two-phase submission: Phase 1 (Mark SUBMITTING before canonical transaction).
   */
  const markSubmitting = useCallback(async (entityId?: string) => {
    setIsSubmitting(true);
    await flushImmediately({ status: 'SUBMITTING', entityId });
  }, [flushImmediately]);

  /**
   * Two-phase submission: Phase 2 (Clean up draft after canonical transaction commits).
   */
  const markSubmitted = useCallback(async () => {
    try {
      await workflowDraftRepository.updateStatus(draftIdRef.current, 'SUBMITTED');
      await workflowDraftRepository.deleteDraft(draftIdRef.current);
      setHasSavedDraft(false);
      setIsSubmitting(false);
      logger.info('useWorkflowDraft', `Draft submitted and cleaned: ${draftIdRef.current}`);
    } catch (err) {
      logger.warn('useWorkflowDraft', 'Notice cleaning submitted draft', { error: String(err) });
    }
  }, []);

  /**
   * Discard and purge draft explicitly.
   */
  const discardDraft = useCallback(async () => {
    try {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      await workflowDraftRepository.deleteDraft(draftIdRef.current);
      setHasSavedDraft(false);
      isDirtyRef.current = false;
      setData(options.initialData);
      dataRef.current = options.initialData;
      logger.info('useWorkflowDraft', `Draft discarded: ${draftIdRef.current}`);
    } catch (err) {
      logger.warn('useWorkflowDraft', 'Failed to discard draft', { error: String(err) });
    }
  }, [options.initialData]);

  // AppState awareness: flush draft on background transition
  useEffect(() => {
    const handleAppStateChange = (nextStatus: AppStateStatus) => {
      if (nextStatus === 'background' || nextStatus === 'inactive') {
        if (isDirtyRef.current) {
          logger.info('useWorkflowDraft', 'App backgrounded: Flushing active draft immediately');
          flushImmediately();
        }
      }
    };

    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      sub.remove();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [flushImmediately]);

  // Load existing active draft on initial mount if available
  useEffect(() => {
    let isMounted = true;

    async function loadExistingDraft() {
      if (!userId) return;
      try {
        const existing = await workflowDraftRepository.getActiveDraft<T>(
          userId,
          currentRole,
          options.workflowType
        );

        if (existing && isMounted) {
          setDraftId(existing.id);
          draftIdRef.current = existing.id;
          setData(existing.draftData);
          dataRef.current = existing.draftData;
          setCurrentStep(existing.checkpointStep);
          stepRef.current = existing.checkpointStep;
          setHasSavedDraft(true);
          if (options.onDraftLoaded) {
            options.onDraftLoaded(existing);
          }
        }
      } catch (err) {
        logger.warn('useWorkflowDraft', 'Could not load existing draft', { error: String(err) });
      }
    }

    loadExistingDraft();

    return () => {
      isMounted = false;
    };
  }, [userId, currentRole, options.workflowType]);

  return {
    draftId,
    draftData: data,
    currentStep,
    hasSavedDraft,
    isSubmitting,
    updateDraftData,
    saveStepCheckpoint,
    flushImmediately,
    markSubmitting,
    markSubmitted,
    discardDraft,
  };
}
