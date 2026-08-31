/**
 * Contextual Sticky Bottom Action Bar Component — Version 2.1 Hardened.
 *
 * Implements a pure flexbox layout child rather than an absolute overlay.
 * Automatically adapts bottom padding based on safe area insets and software keyboard state.
 *
 * Aligned with Universal Keyboard / IME Architecture 2.1.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing, layout } from '../../core/theme';
import { useKeyboard } from '../../core/hooks/useKeyboard';

export interface StickyActionBarProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  includeBottomInset?: boolean;
}

export const StickyActionBar: React.FC<StickyActionBarProps> = ({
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
    <View
      style={[
        styles.container,
        { paddingBottom: bottomPadding },
        style,
      ]}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    ...layout.cardShadowHover,
  },
});
