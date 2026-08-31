/**
 * Global App Shell Layout Primitive.
 * Manages Safe Area Insets, status bar styling, and integrated offline/sync indicators.
 * Aligned with Design.md §2, §5, PRD.md §13, and UI/UX Master Plan.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { SyncStatusBar } from '../SyncStatusBar';
import { colors } from '../../core/theme';

interface AppShellProps {
  children: React.ReactNode;
  showSyncStatus?: boolean;
  style?: StyleProp<ViewStyle>;
  statusBarStyle?: 'auto' | 'inverted' | 'light' | 'dark';
  disableTopInset?: boolean;
  disableBottomInset?: boolean;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  showSyncStatus = true,
  style,
  statusBarStyle = 'dark',
  disableTopInset = false,
  disableBottomInset = false,
}) => {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: disableTopInset ? 0 : insets.top,
          paddingBottom: disableBottomInset ? 0 : insets.bottom,
        },
        style,
      ]}
    >
      <StatusBar style={statusBarStyle} />
      {showSyncStatus && <SyncStatusBar />}
      <View style={styles.content}>{children}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
});
