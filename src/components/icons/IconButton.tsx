/**
 * Accessible Icon Button Component.
 * Ensures a minimum 48x48dp interactive bounding touch box for all icon buttons on mobile.
 * Aligned with Design.md §4, Accessibility Standards, and UI/UX Master Plan.
 */

import React from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  StyleProp,
  ViewStyle,
  GestureResponderEvent,
} from 'react-native';
import { AppIcon, AppIconName, AppIconSize } from './AppIcon';
import { colors, layout, spacing } from '../../core/theme';

interface IconButtonProps {
  name: AppIconName;
  onPress?: (event: GestureResponderEvent) => void;
  size?: AppIconSize;
  color?: string;
  backgroundColor?: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  variant?: 'ghost' | 'filled' | 'tinted' | 'outline';
}

export const IconButton: React.FC<IconButtonProps> = ({
  name,
  onPress,
  size = 'md',
  color = colors.textPrimary,
  backgroundColor,
  accessibilityLabel,
  accessibilityHint,
  disabled = false,
  style,
  variant = 'ghost',
}) => {
  const getVariantStyles = (): ViewStyle => {
    switch (variant) {
      case 'filled':
        return {
          backgroundColor: backgroundColor || colors.primary,
          borderRadius: layout.borderRadiusPill,
        };
      case 'tinted':
        return {
          backgroundColor: backgroundColor || colors.primaryLight,
          borderRadius: layout.borderRadiusPill,
        };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderWidth: 1,
          borderColor: colors.borderSubtle,
          borderRadius: layout.borderRadiusPill,
        };
      case 'ghost':
      default:
        return {
          backgroundColor: backgroundColor || 'transparent',
          borderRadius: layout.borderRadiusPill,
        };
    }
  };

  const effectiveColor =
    variant === 'filled' && !color ? colors.textOnPrimary : color;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      style={[
        styles.touchable,
        getVariantStyles(),
        disabled && styles.disabled,
        style,
      ]}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
    >
      <AppIcon
        name={name}
        size={size}
        color={disabled ? colors.textDisabled : effectiveColor}
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  touchable: {
    minWidth: layout.minTouchTarget, // 48dp
    minHeight: layout.minTouchTarget, // 48dp
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xs,
  },
  disabled: {
    opacity: 0.4,
  },
});
