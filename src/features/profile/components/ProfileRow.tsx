/**
 * Accessible, Collision-Free Profile Row Component — Version 3.1.
 *
 * Guaranteed zero text overlap between label and value across all mobile viewports.
 * 44-48px touch target guidelines, clean icon hierarchy, and crisp typography.
 *
 * Aligned with Design.md §4, PRD.md §13, and UI/UX Master Plan.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { AppIcon, AppIconName } from '../../../components/icons/AppIcon';
import { colors, spacing, typography } from '../../../core/theme';

interface ProfileRowProps {
  label: string;
  value?: string;
  icon?: AppIconName;
  iconColor?: string;
  onPress?: () => void;
  showChevron?: boolean;
  isDestructive?: boolean;
  accessibilityLabel?: string;
}

export const ProfileRow: React.FC<ProfileRowProps> = ({
  label,
  value,
  icon,
  iconColor = colors.textSecondary,
  onPress,
  showChevron = false,
  isDestructive = false,
  accessibilityLabel,
}) => {
  const hasRightContent = Boolean(value || showChevron);

  const content = (
    <View style={styles.row}>
      {/* Left side: Icon + Label */}
      <View style={styles.leftCol}>
        {icon ? (
          <View style={styles.iconBox}>
            <AppIcon name={icon} size="xs" color={isDestructive ? colors.danger : iconColor} />
          </View>
        ) : null}
        <Text
          style={[styles.labelText, isDestructive && styles.destructiveLabel]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {label}
        </Text>
      </View>

      {/* Right side: Value + Chevron (only if present) */}
      {hasRightContent ? (
        <View style={styles.rightCol}>
          {value ? (
            <Text style={styles.valueText} numberOfLines={1} ellipsizeMode="tail">
              {value}
            </Text>
          ) : null}
          {showChevron ? (
            <AppIcon name="chevron-forward" size="xs" color={colors.textMuted} />
          ) : null}
        </View>
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        style={styles.touchable}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || `${label} ${value || ''}`}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return <View style={styles.touchable}>{content}</View>;
};

const styles = StyleSheet.create({
  touchable: {
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    gap: spacing.sm,
  },
  leftCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  iconBox: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelText: {
    ...typography.body,
    fontSize: 14,
    color: colors.textPrimary,
    flex: 1,
  },
  destructiveLabel: {
    color: colors.danger,
    fontWeight: '600',
  },
  rightCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    maxWidth: '50%',
    justifyContent: 'flex-end',
  },
  valueText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'right',
  },
});
