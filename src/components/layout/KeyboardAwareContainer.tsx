/**
 * Versatile Keyboard-Aware Layout Container — JanAarogya Version 3.3.
 *
 * Provides premier keyboard avoidance, smooth scrolling, background tap dismissal,
 * and reliable bottom CTA positioning without jumping or covering active inputs.
 *
 * Aligned with Design.md §4, PRD.md §13, and Frontline Clinical Standards.
 */

import React from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  TouchableWithoutFeedback,
  Keyboard,
} from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { colors, spacing, layout } from '../../core/theme';
import { useResponsive, MAX_CONTENT_WIDTH } from '../../core/responsive';

export interface KeyboardAwareContainerProps {
  children: React.ReactNode;
  scrollable?: boolean;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  refreshing?: boolean;
  onRefresh?: () => void;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  keyboardVerticalOffset?: number;
  dismissOnTouchOutside?: boolean;
  stickyBottomContent?: React.ReactNode;
  hasStickyBottom?: boolean;
  maxWidth?: number;
  extraBottomSpace?: number;
}

export const KeyboardAwareContainer: React.FC<KeyboardAwareContainerProps> = ({
  children,
  scrollable = true,
  style,
  contentContainerStyle,
  refreshing,
  onRefresh,
  keyboardShouldPersistTaps = 'handled',
  keyboardVerticalOffset,
  dismissOnTouchOutside = true,
  stickyBottomContent,
  hasStickyBottom = false,
  maxWidth = MAX_CONTENT_WIDTH,
  extraBottomSpace = spacing.lg,
}) => {
  const { contentPadding, isSmallScreen } = useResponsive();

  // Try to safely get navigation header height if within React Navigation stack
  let headerHeight = 0;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    headerHeight = useHeaderHeight() || 0;
  } catch {
    headerHeight = 0;
  }

  const verticalOffset =
    keyboardVerticalOffset !== undefined
      ? keyboardVerticalOffset
      : Platform.OS === 'ios'
      ? headerHeight || 64
      : 0;

  // On iOS use padding; on Android standard window soft input
  const keyboardBehavior = Platform.OS === 'ios' ? 'padding' : undefined;

  const refreshControl =
    onRefresh !== undefined ? (
      <RefreshControl
        refreshing={Boolean(refreshing)}
        onRefresh={onRefresh}
        colors={[colors.primaryDark]}
        tintColor={colors.primaryDark}
      />
    ) : undefined;

  const responsivePadding: ViewStyle = {
    paddingHorizontal: contentPadding,
    paddingVertical: isSmallScreen ? spacing.sm : spacing.md,
  };

  const responsiveMaxWidthStyle: ViewStyle = {
    maxWidth,
    width: '100%',
    alignSelf: 'center',
  };

  const bottomPadding =
    hasStickyBottom || Boolean(stickyBottomContent)
      ? spacing.lg
      : extraBottomSpace;

  const innerContent = scrollable ? (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        responsivePadding,
        responsiveMaxWidthStyle,
        { paddingBottom: bottomPadding },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
      bounces={true}
      automaticallyAdjustKeyboardInsets={true}
    >
      {children}
    </ScrollView>
  ) : (
    <View
      style={[
        styles.fixedContent,
        responsivePadding,
        responsiveMaxWidthStyle,
        { paddingBottom: bottomPadding },
        contentContainerStyle,
      ]}
    >
      {children}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.container, style]}
      behavior={keyboardBehavior}
      keyboardVerticalOffset={verticalOffset}
    >
      {dismissOnTouchOutside && !scrollable && Platform.OS !== 'web' ? (
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={styles.touchableWrapper}>{innerContent}</View>
        </TouchableWithoutFeedback>
      ) : (
        innerContent
      )}

      {stickyBottomContent ? (
        <View style={[styles.stickyBottomContainer, responsiveMaxWidthStyle]}>
          {stickyBottomContent}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    width: '100%',
  },
  touchableWrapper: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    width: '100%',
  },
  scrollContent: {
    flexGrow: 1,
  },
  fixedContent: {
    flex: 1,
    width: '100%',
  },
  stickyBottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    padding: spacing.md,
    ...layout.cardShadow,
  },
});
