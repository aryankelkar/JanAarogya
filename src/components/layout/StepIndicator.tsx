/**
 * Compact Progressive Form Step Indicator.
 * Sleek, low-height (< 36px) progress bar and step counter.
 * Displays "Step X of Y · Step Name" with a multi-segment progress track.
 * Aligned with UI/UX 5.0 Mobile-First standards and Multilingual Wrapping.
 */

import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { colors, spacing, typography } from '../../core/theme';

export interface StepItem {
  key: string;
  label: string;
}

export interface StepIndicatorProps {
  steps: StepItem[];
  currentStepIndex: number;
  style?: StyleProp<ViewStyle>;
}

export const StepIndicator: React.FC<StepIndicatorProps> = ({
  steps,
  currentStepIndex,
  style,
}) => {
  const currentStep = steps[currentStepIndex] || steps[0];

  return (
    <View style={[styles.container, style]}>
      {/* Step Title & Counter */}
      <View style={styles.headerRow}>
        <Text style={styles.stepInfoText} numberOfLines={2}>
          <Text style={styles.stepCountText}>
            Step {currentStepIndex + 1} of {steps.length}
          </Text>
          <Text style={styles.separatorText}> · </Text>
          <Text style={styles.stepTitleText}>{currentStep.label}</Text>
        </Text>
      </View>

      {/* Sleek Segmented Progress Bar */}
      <View style={styles.progressBarRow}>
        {steps.map((step, idx) => {
          const isCompleted = idx < currentStepIndex;
          const isActive = idx === currentStepIndex;

          return (
            <View
              key={step.key}
              style={[
                styles.progressSegment,
                isCompleted && styles.segmentCompleted,
                isActive && styles.segmentActive,
              ]}
            />
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: spacing.xs,
    marginBottom: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.xxs + 2,
  },
  stepInfoText: {
    ...typography.bodyMedium,
    fontSize: 13,
    color: colors.textSecondary,
    flexWrap: 'wrap',
  },
  stepCountText: {
    fontWeight: '700',
    color: colors.primaryDark,
  },
  separatorText: {
    color: colors.textMuted,
  },
  stepTitleText: {
    fontWeight: '600',
    color: colors.textPrimary,
  },
  progressBarRow: {
    flexDirection: 'row',
    gap: 4,
    width: '100%',
    height: 4,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceMuted,
  },
  segmentCompleted: {
    backgroundColor: colors.primary,
  },
  segmentActive: {
    backgroundColor: colors.primary,
  },
});
