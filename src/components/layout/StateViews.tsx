/**
 * Standardized State Views (Empty, Loading, Error, and LoadingSkeleton).
 * Replaces ad-hoc loading spinners and empty lists across screens.
 * Aligned with Design.md §4, UI/UX Master Plan, and Section #14 / #15 / #16 State Specifications.
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Animated,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { AppIcon, AppIconName } from '../icons/AppIcon';
import { AppButton } from '../AppButton';
import { colors, spacing, typography, layout } from '../../core/theme';

export interface EmptyStateProps {
  icon?: AppIconName;
  title: string;
  description?: string;
  actionTitle?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon = 'info',
  title,
  description,
  actionTitle,
  onAction,
  style,
}) => {
  return (
    <View style={[styles.centeredContainer, style]}>
      <View style={styles.iconCircle}>
        <AppIcon name={icon} size="xl" color={colors.primary} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
      {actionTitle && onAction ? (
        <AppButton
          title={actionTitle}
          onPress={onAction}
          size="md"
          style={styles.actionButton}
        />
      ) : null}
    </View>
  );
};

export interface LoadingStateProps {
  message?: string;
  style?: StyleProp<ViewStyle>;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  message = 'Loading data...',
  style,
}) => {
  return (
    <View style={[styles.centeredContainer, style]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.loadingMessage}>{message}</Text>
    </View>
  );
};

export interface LoadingSkeletonProps {
  count?: number;
  type?: 'card' | 'list' | 'metric';
  style?: StyleProp<ViewStyle>;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  count = 3,
  type = 'card',
  style,
}) => {
  const pulseAnim = useRef(new Animated.Value(0.3)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.8,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0.3,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [pulseAnim]);

  return (
    <View style={[styles.skeletonContainer, style]}>
      {Array.from({ length: count }).map((_, index) => (
        <Animated.View
          key={index}
          style={[
            styles.skeletonCard,
            type === 'metric' && styles.skeletonMetric,
            { opacity: pulseAnim },
          ]}
        >
          <View style={styles.skeletonHeaderRow}>
            <View style={styles.skeletonAvatar} />
            <View style={styles.skeletonTitleGroup}>
              <View style={styles.skeletonLineShort} />
              <View style={styles.skeletonLineTiny} />
            </View>
          </View>
          <View style={styles.skeletonLineLong} />
          <View style={styles.skeletonButtonLine} />
        </Animated.View>
      ))}
    </View>
  );
};

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryTitle?: string;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Something went wrong',
  message,
  retryTitle = 'Try Again',
  onRetry,
  style,
}) => {
  return (
    <View style={[styles.centeredContainer, style]}>
      <View style={[styles.iconCircle, styles.errorIconCircle]}>
        <AppIcon name="danger" size="xl" color={colors.danger} />
      </View>
      <Text style={styles.errorTitle}>{title}</Text>
      <Text style={styles.description}>{message}</Text>
      {onRetry ? (
        <AppButton
          title={retryTitle}
          onPress={onRetry}
          variant="outline"
          size="md"
          style={styles.actionButton}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  centeredContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  errorIconCircle: {
    backgroundColor: colors.dangerBg,
    borderColor: colors.dangerBorder,
  },
  title: {
    ...typography.sectionTitle,
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  errorTitle: {
    ...typography.sectionTitle,
    fontSize: 17,
    fontWeight: '700',
    color: colors.dangerText,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 320,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  loadingMessage: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  actionButton: {
    minWidth: 160,
    marginTop: spacing.xs,
  },
  skeletonContainer: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.md,
    width: '100%',
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  skeletonMetric: {
    minHeight: 80,
  },
  skeletonHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  skeletonAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceSubtle,
  },
  skeletonTitleGroup: {
    flex: 1,
    gap: 6,
  },
  skeletonLineShort: {
    width: '50%',
    height: 14,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
  },
  skeletonLineTiny: {
    width: '30%',
    height: 10,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
  },
  skeletonLineLong: {
    width: '90%',
    height: 12,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
  },
  skeletonButtonLine: {
    width: '100%',
    height: 38,
    borderRadius: layout.borderRadiusSm,
    backgroundColor: colors.surfaceSubtle,
    marginTop: spacing.xs,
  },
});
