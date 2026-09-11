/**
 * Jan-Aarogya Main App Shell.
 * Aligned with Architecture.md §2 and Rules.md §2.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity, Platform, LogBox, AppState, AppStateStatus } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import './src/core/i18n'; // Initialize i18n
import { RootNavigator } from './src/core/navigation/RootNavigator';
import { runMigrations, initializeReferenceData } from './src/storage';
import { networkService } from './src/services/networkService';
import { syncSchedulerService } from './src/features/sync/services/syncSchedulerService';
import { authService } from './src/services/authService';
import { useSessionStore } from './src/core/sessionStore';
import { sessionStateRepository } from './src/storage/repositories/sessionStateRepository';
import { workflowDraftRepository, WorkflowDraft } from './src/storage/repositories/workflowDraftRepository';
import { DraftRecoveryModal } from './src/components/DraftRecoveryModal';
import { logger } from './src/core/logger';
import { colors, spacing, typography, layout } from './src/core/theme';
import { AppIcon } from './src/components/icons/AppIcon';

import { ErrorBoundary } from './src/components/ErrorBoundary';

LogBox.ignoreLogs([
  'props.pointerEvents is deprecated. Use style.pointerEvents',
  '"shadow*" style props are deprecated. Use "boxShadow"',
  'ProgressBarAndroid has been extracted from react-native core',
  'SafeAreaView has been deprecated and will be removed',
  'Clipboard has been extracted from react-native core',
  'PushNotificationIOS has been extracted from react-native core',
]);

export default function App() {
  const [isDbReady, setIsDbReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [interruptedDraft, setInterruptedDraft] = useState<WorkflowDraft | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.title = 'Jan-Aarogya';
    }
  }, []);

  // Track app background/active transitions for session heartbeat and clean shutdown
  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        sessionStateRepository.recordHeartbeat().catch(() => {});
      } else if (nextState === 'background') {
        sessionStateRepository.setCleanShutdown().catch(() => {});
      }
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, []);

  const initServices = useCallback(async () => {
    setInitError(null);
    setIsDbReady(false);
    logger.info('App', 'Jan-Aarogya app mounted. Initializing storage and network services...');

    try {
      // 1. Schema DDL Migrations (Pure DDL)
      await runMigrations();

      // 2. Deterministic Local Reference Data Initialization (Post-DDL)
      // Canonical facilities, statewide 229 facilities, 1476 capabilities, capacity baselines, essential medicines
      await initializeReferenceData('AppStartup');

      // 3. Authoritative Single Auth Session Restoration
      try {
        const authResp = await authService.restoreSession();
        if (authResp.user && authResp.token) {
          useSessionStore.getState().setUserProfile({
            id: authResp.user.id,
            role: authResp.user.role,
            name: authResp.user.name,
            facilityId: authResp.user.facilityId,
            assignedCatchment: authResp.user.assignedCatchment,
            assignedBlock: authResp.user.assignedBlock,
            administrativeScope: authResp.user.administrativeScope,
            staffIdentifier: authResp.user.staffIdentifier,
          });
          useSessionStore.getState().setLanguage(authResp.user.language);
          if (authResp.user.role === 'patient') {
            useSessionStore.getState().setActivePatientId(authResp.user.id);
          }
        } else {
          useSessionStore.getState().setAuthenticated(false, null);
          useSessionStore.getState().setActivePatientId(null);
        }
      } catch (authErr) {
        logger.warn('App', 'Notice restoring auth session on startup', { error: String(authErr) });
        if (!useSessionStore.getState().isAuthenticated) {
          useSessionStore.getState().setAuthStatus('AUTH_ERROR');
        }
      }

      // 4. Network and Sync Scheduler
      networkService.init();
      syncSchedulerService.start();

      // 5. Check for interrupted drafts across unexpected crash / power loss
      try {
        const lastSession = await sessionStateRepository.getLastSessionState();
        if (lastSession && !lastSession.cleanShutdown && lastSession.userId) {
          const draft = await workflowDraftRepository.getAnyActiveDraft(lastSession.userId);
          if (draft) {
            logger.info('App', 'Detected uncommitted draft from interrupted session', { draftId: draft.id });
            setInterruptedDraft(draft);
          }
        }
      } catch (draftCheckErr) {
        logger.warn('App', 'Notice checking for interrupted drafts', { error: String(draftCheckErr) });
      }

      setIsDbReady(true);
      logger.info('App', 'Local database migrations, reference data, authoritative auth, and 5s auto-sync ready');
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error('App', 'Failed to initialize app services', { error: errMsg });
      setInitError(errMsg);
    }
  }, []);

  useEffect(() => {
    initServices();

    return () => {
      syncSchedulerService.stop();
      networkService.cleanup();
    };
  }, [initServices]);

  if (initError) {
    return (
      <SafeAreaProvider style={styles.root}>
        <View style={styles.errorContainer}>
          <View style={styles.errorCard}>
            <View style={styles.iconCircle}>
              <AppIcon name="shield" size="lg" color={colors.danger} />
            </View>
            <Text style={styles.errorTitle}>Local Storage Initialization Issue</Text>
            <Text style={styles.errorSubtitle}>
              Jan-Aarogya could not initialize local storage. Your saved health data and offline records have not been deleted.
            </Text>

            {__DEV__ && (
              <View style={styles.devErrorBox}>
                <Text style={styles.devErrorLabel}>TECHNICAL DIAGNOSTICS:</Text>
                <Text style={styles.devErrorText}>{initError}</Text>
              </View>
            )}

            <TouchableOpacity style={styles.retryBtn} onPress={initServices} activeOpacity={0.8}>
              <Text style={styles.retryBtnText}>Retry Database Initialization</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaProvider>
    );
  }

  if (!isDbReady) {
    return (
      <SafeAreaProvider style={styles.root}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider style={styles.root}>
        <StatusBar style="dark" />
        <RootNavigator />
        {interruptedDraft && (
          <DraftRecoveryModal
            visible={Boolean(interruptedDraft)}
            draft={interruptedDraft}
            onRestore={() => {
              setInterruptedDraft(null);
            }}
            onDiscard={async () => {
              if (interruptedDraft) {
                await workflowDraftRepository.deleteDraft(interruptedDraft.id);
              }
              setInterruptedDraft(null);
            }}
          />
        )}
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    backgroundColor: colors.background,
  },
  errorCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    ...layout.cardShadow,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.dangerBg,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  errorTitle: {
    ...typography.sectionTitle,
    fontSize: 20,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  errorSubtitle: {
    ...typography.bodySecondary,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.md,
    lineHeight: 20,
  },
  devErrorBox: {
    width: '100%',
    backgroundColor: colors.dangerBg,
    padding: spacing.sm,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginBottom: spacing.md,
  },
  devErrorLabel: {
    ...typography.captionBold,
    color: colors.danger,
    fontSize: 10,
    marginBottom: 2,
  },
  devErrorText: {
    ...typography.caption,
    color: colors.dangerText,
    fontFamily: 'monospace',
    fontSize: 11,
  },
  retryBtn: {
    width: '100%',
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    borderRadius: layout.borderRadiusMd,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    ...typography.label,
    color: colors.surface,
  },
});

