/**
 * Reusable semantic status badge component.
 * Dual-encodes status via color, status dot indicator, and high-contrast text.
 * Aligned with Design.md §2, §3, and UI/UX Master Plan.
 */

import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { colors, spacing, typography, layout } from '../core/theme';

export type StatusVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral';

interface StatusBadgeProps {
  label: string;
  variant?: StatusVariant;
  size?: 'sm' | 'md';
  style?: ViewStyle;
}

export const StatusBadge = ({
  label,
  variant = 'neutral',
  size = 'md',
  style,
}: StatusBadgeProps) => {
  const getBadgeStyles = () => {
    switch (variant) {
      case 'success':
        return {
          bg: colors.successBg,
          border: colors.successBorder,
          text: colors.successText,
          dot: colors.success,
        };
      case 'warning':
        return {
          bg: colors.warningBg,
          border: colors.warningBorder,
          text: colors.warningText,
          dot: colors.warning,
        };
      case 'error':
        return {
          bg: colors.dangerBg,
          border: colors.dangerBorder,
          text: colors.dangerText,
          dot: colors.danger,
        };
      case 'info':
        return {
          bg: colors.infoBg,
          border: colors.infoBorder,
          text: colors.infoText,
          dot: colors.info,
        };
      default:
        return {
          bg: colors.surfaceSubtle,
          border: colors.borderSubtle,
          text: colors.textSecondary,
          dot: colors.textMuted,
        };
    }
  };

  const theme = getBadgeStyles();
  const isSmall = size === 'sm';

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: theme.bg,
          borderColor: theme.border,
          paddingHorizontal: isSmall ? spacing.xs + 2 : spacing.sm,
          paddingVertical: isSmall ? 2 : spacing.xs,
        },
        style,
      ]}
      accessibilityRole="text"
      accessibilityLabel={`Status: ${label}`}
    >
      <View
        style={[
          styles.dot,
          {
            backgroundColor: theme.dot,
            width: isSmall ? 5 : 6,
            height: isSmall ? 5 : 6,
          },
        ]}
      />
      <Text
        style={[
          styles.text,
          {
            color: theme.text,
            fontSize: isSmall ? 11 : 12,
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: layout.borderRadiusPill,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  dot: {
    borderRadius: layout.borderRadiusPill,
    marginRight: spacing.xs,
  },
  text: {
    ...typography.captionBold,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
});
