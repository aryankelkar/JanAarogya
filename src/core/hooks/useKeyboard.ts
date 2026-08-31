/**
 * Universal Keyboard Awareness & Inset System — JanAarogya Version 2.1.
 *
 * Provides reactive metrics for keyboard visibility, exact IME insets,
 * viewport boundaries, safe area geometry, and programmatic dismissal across iOS, Android, and Web platforms.
 *
 * Aligned with Universal Keyboard / IME Architecture 2.1.
 */

import { useState, useEffect, useCallback } from 'react';
import { Keyboard, KeyboardEvent, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets, EdgeInsets } from 'react-native-safe-area-context';

export interface KeyboardState {
  isKeyboardVisible: boolean;
  keyboardHeight: number;
  imeBottomInset: number;
  imeTop: number;
  usableViewportHeight: number;
  safeAreaBottom: number;
  insets: EdgeInsets;
  keyboardCoordinates: {
    screenY: number;
    height: number;
  };
  dismissKeyboard: () => void;
}

export function useKeyboard(): KeyboardState {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [isKeyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const dismissKeyboard = useCallback(() => {
    Keyboard.dismiss();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onKeyboardShow = (event: KeyboardEvent) => {
      const height = event.endCoordinates ? event.endCoordinates.height : 0;
      setKeyboardHeight(height);
      setKeyboardVisible(true);
    };

    const onKeyboardHide = () => {
      setKeyboardHeight(0);
      setKeyboardVisible(false);
    };

    const showSubscription = Keyboard.addListener(showEvent, onKeyboardShow);
    const hideSubscription = Keyboard.addListener(hideEvent, onKeyboardHide);

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const imeBottomInset = isKeyboardVisible ? keyboardHeight : insets.bottom;
  const imeTop = windowHeight - imeBottomInset;
  const usableViewportHeight = isKeyboardVisible ? windowHeight - keyboardHeight : windowHeight;

  return {
    isKeyboardVisible,
    keyboardHeight,
    imeBottomInset,
    imeTop,
    usableViewportHeight,
    safeAreaBottom: insets.bottom,
    insets,
    keyboardCoordinates: {
      screenY: imeTop,
      height: keyboardHeight,
    },
    dismissKeyboard,
  };
}

export function useKeyboardInsets(): KeyboardState {
  return useKeyboard();
}
