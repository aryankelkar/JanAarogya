/**
 * Jan-Aarogya Main App Shell.
 * Aligned with Architecture.md §2 and Rules.md §2.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity, Platform, LogBox } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import './src/core/i18n'; // Initialize i18n
import { RootNavigator } from './src/core/navigation/RootNavigator';
import { runMigrations } from './src/storage';
import { ensureFacilityCatalogueInitialized } from './src/features/facilities/services/facilityInitializationService';
import { networkService } from './src/services/networkService';
import { syncSchedulerService } from './src/features/sync/services/syncSchedulerService';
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

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.title = 'Jan-Aarogya';
    }
  }, []);

  const initServices = useCallback(async () => {
    setInitError(null);
    setIsDbReady(false);
    logger.info('App', 'Jan-Aarogya app mounted. Initializing storage and network services...');

    try {
      await runMigrations();
      networkService.init();
      syncSchedulerService.start();
      setIsDbReady(true);
      logger.info('App', 'Local database migrations, network monitoring, and 5s auto-sync ready');
      ensureFacilityCatalogueInitialized('AppStartup').catch((catErr) => {
        logger.warn('App', 'Background facility catalogue warm-up error', { error: String(catErr) });
      });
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

