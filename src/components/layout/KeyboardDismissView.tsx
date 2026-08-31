/**
 * Keyboard Dismiss View Container — JanAarogya.
 *
 * Automatically dismisses the software keyboard when the user taps on any non-interactive surface,
 * preventing keyboard lock-up and improving field clinician usability.
 *
 * Aligned with Design.md §4, UI/UX Master Plan, and Accessibility Standards.
 */

import React from 'react';
import {
  TouchableWithoutFeedback,
  Keyboard,
  View,
  StyleProp,
  ViewStyle,
  Platform,
} from 'react-native';

interface KeyboardDismissViewProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

export const KeyboardDismissView: React.FC<KeyboardDismissViewProps> = ({
  children,
  style,
  disabled = false,
}) => {
  if (Platform.OS === 'web' || disabled) {
    return <View style={style}>{children}</View>;
  }

  return (
    <TouchableWithoutFeedback
      onPress={Keyboard.dismiss}
      accessible={false}
      style={{ flex: 1 }}
    >
      <View style={[{ flex: 1 }, style]}>{children}</View>
    </TouchableWithoutFeedback>
  );
};
