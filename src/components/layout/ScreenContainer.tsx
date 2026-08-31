/**
 * Responsive Screen Container Component — JanAarogya.
 * Enforces standardized horizontal margins, smart keyboard avoidance, background touch dismissal, and pull-to-refresh.
 * Aligned with Design.md §4, UI/UX Master Plan, and Layout Specs.
 */

import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAwareContainer, KeyboardAwareContainerProps } from './KeyboardAwareContainer';
import { MAX_CONTENT_WIDTH } from '../../core/responsive';

export interface ScreenContainerProps extends KeyboardAwareContainerProps {
  children: React.ReactNode;
  scrollable?: boolean;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  refreshing?: boolean;
  onRefresh?: () => void;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  hasStickyBottom?: boolean;
  maxWidth?: number;
}

export const ScreenContainer: React.FC<ScreenContainerProps> = ({
  children,
  scrollable = true,
  style,
  contentContainerStyle,
  refreshing,
  onRefresh,
  keyboardShouldPersistTaps = 'handled',
  hasStickyBottom = false,
  maxWidth = MAX_CONTENT_WIDTH,
  ...props
}) => {
  return (
    <KeyboardAwareContainer
      scrollable={scrollable}
      style={style}
      contentContainerStyle={contentContainerStyle}
      refreshing={refreshing}
      onRefresh={onRefresh}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      hasStickyBottom={hasStickyBottom}
      maxWidth={maxWidth}
      {...props}
    >
      {children}
    </KeyboardAwareContainer>
  );
};
