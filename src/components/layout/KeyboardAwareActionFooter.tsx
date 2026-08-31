/**
 * Universal Keyboard-Aware Action Footer — JanAarogya Version 2.0.
 *
 * Sits in the flexbox hierarchy directly below the scrollable content.
 * Automatically docks right above the software keyboard / IME without overlapping form inputs
 * or requiring manual translateY / absolute bottom hacks.
 *
 * Aligned with Universal Keyboard / IME Architecture 2.0.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, layout } from '../../core/theme';
import { useKeyboard } from '../../core/hooks/useKeyboard';

export interface KeyboardAwareActionFooterProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  includeBottomInset?: boolean;
}

export const KeyboardAwareActionFooter: React.FC<KeyboardAwareActionFooterProps> = ({
  children,
  style,
  includeBottomInset = true,
}) => {
  const insets = useSafeAreaInsets();
  const { isKeyboardVisible } = useKeyboard();

  const bottomPadding =
    includeBottomInset && !isKeyboardVisible
      ? Math.max(spacing.md, insets.bottom)
      : spacing.md;

  return (
    <View style={[styles.footerContainer, { paddingBottom: bottomPadding }, style]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  footerContainer: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    ...layout.cardShadowHover,
  },
});
