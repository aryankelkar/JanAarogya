/**
 * Universal Keyboard-Aware Form Screen — JanAarogya Version 2.1 Hardened.
 *
 * Implements a pure flexbox layout hierarchy:
 *   1. Screen Header (Fixed top)
 *   2. Scrollable Form Content (Flex: 1, automatically adjusts insets & persists taps)
 *   3. Action Footer (Flex sibling docked above keyboard / safe area)
 *
 * Guaranteed ZERO overlap: The ScrollView and Action Footer occupy separate vertical regions.
 *
 * Aligned with Universal Keyboard / IME Architecture 2.1.
 */

import React, { useRef, useImperativeHandle, forwardRef } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../../core/theme';
import { useResponsive, MAX_CONTENT_WIDTH } from '../../core/responsive';

export interface KeyboardAwareFormScreenRef {
  scrollTo: (options: { y: number; animated?: boolean }) => void;
  scrollToEnd: (options?: { animated?: boolean }) => void;
  getScrollView: () => ScrollView | null;
}

export interface KeyboardAwareFormScreenProps {
  children: React.ReactNode;
  header?: React.ReactNode;
  actionFooter?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  refreshing?: boolean;
  onRefresh?: () => void;
  keyboardVerticalOffset?: number;
  dismissOnTouchOutside?: boolean;
  maxWidth?: number;
  disableTopInset?: boolean;
}

export const KeyboardAwareFormScreen = forwardRef<
  KeyboardAwareFormScreenRef,
  KeyboardAwareFormScreenProps
>(
  (
    {
      children,
      header,
      actionFooter,
      style,
      contentContainerStyle,
      refreshing,
      onRefresh,
      keyboardVerticalOffset,
      dismissOnTouchOutside: _dismissOnTouchOutside = true,
      maxWidth = MAX_CONTENT_WIDTH,
      disableTopInset = false,
    },
    ref
  ) => {
    const scrollViewRef = useRef<ScrollView>(null);
    const insets = useSafeAreaInsets();
    const { contentPadding, isSmallScreen } = useResponsive();

    useImperativeHandle(ref, () => ({
      scrollTo: (options) => {
        scrollViewRef.current?.scrollTo(options);
      },
      scrollToEnd: (options) => {
        scrollViewRef.current?.scrollToEnd(options);
      },
      getScrollView: () => scrollViewRef.current,
    }));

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

    const scrollContent = (
      <ScrollView
        ref={scrollViewRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          responsivePadding,
          responsiveMaxWidthStyle,
          contentContainerStyle,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        refreshControl={refreshControl}
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets={true}
        bounces={true}
      >
        {children}
      </ScrollView>
    );

    const topInset = disableTopInset ? 0 : insets.top;

    return (
      <View style={[styles.rootContainer, style]}>
        {/* 1. Header Area with Safe Area Top Inset */}
        {header ? (
          <View style={{ paddingTop: topInset, backgroundColor: colors.surface }}>
            {header}
          </View>
        ) : topInset > 0 ? (
          <View style={{ height: topInset, backgroundColor: colors.background }} />
        ) : null}

        {/* 2. Keyboard-Aware Flex Container */}
        <KeyboardAvoidingView
          style={styles.keyboardAvoidingContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={verticalOffset}
        >
          {scrollContent}

          {/* 3. Docked Action Footer (Flex Sibling) */}
          {actionFooter ? (
            <View style={responsiveMaxWidthStyle}>
              {actionFooter}
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </View>
    );
  }
);

KeyboardAwareFormScreen.displayName = 'KeyboardAwareFormScreen';

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: colors.background,
    width: '100%',
  },
  keyboardAvoidingContainer: {
    flex: 1,
    width: '100%',
  },
  touchableWrapper: {
    flex: 1,
    width: '100%',
  },
  scrollView: {
    flex: 1,
    width: '100%',
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: spacing.lg,
  },
});
