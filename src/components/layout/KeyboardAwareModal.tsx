/**
 * Universal Keyboard-Aware Modal — JanAarogya Version 2.1.
 *
 * Implements a pure flexbox modal architecture:
 *   1. Backdrop Overlay (with tap-outside to dismiss)
 *   2. KeyboardAvoidingView Container
 *   3. Modal Header (Title, Subtitle, Close Button)
 *   4. Scrollable Modal Content (flex: 1, automaticallyAdjustKeyboardInsets)
 *   5. Action Footer (Flex Sibling docked above the keyboard)
 *
 * Guaranteed ZERO overlap: Modal actions and active inputs never get covered by the software keyboard.
 *
 * Aligned with Universal Keyboard / IME Architecture 2.1.
 */

import React from 'react';
import {
  Modal,
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { colors, spacing, typography, layout } from '../../core/theme';
import { useResponsive } from '../../core/responsive';
import { AppIcon, AppIconName } from '../icons/AppIcon';

export interface KeyboardAwareModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: AppIconName;
  children: React.ReactNode;
  actions?: React.ReactNode;
  maxWidth?: number;
  maxHeight?: number | `${number}%`;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  dismissOnBackdropPress?: boolean;
}

export const KeyboardAwareModal: React.FC<KeyboardAwareModalProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  icon,
  children,
  actions,
  maxWidth = 520,
  maxHeight = '90%',
  style,
  contentContainerStyle,
  dismissOnBackdropPress = true,
}) => {
  const { isSmallScreen } = useResponsive();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback
        onPress={() => {
          if (dismissOnBackdropPress) {
            Keyboard.dismiss();
            onClose();
          } else {
            Keyboard.dismiss();
          }
        }}
      >
        <View style={[styles.backdrop, isSmallScreen && styles.backdropMobile]}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              style={[
                styles.modalCard,
                { maxWidth, maxHeight },
                isSmallScreen && styles.modalCardMobile,
                style,
              ]}
            >
              {/* 1. Modal Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  {icon ? (
                    <AppIcon name={icon} size="sm" color={colors.primary} />
                  ) : null}
                  <View style={styles.titleContainer}>
                    <Text style={styles.title} numberOfLines={1}>{title}</Text>
                    {subtitle ? (
                      <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>
                    ) : null}
                  </View>
                </View>
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel="Close dialog"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <AppIcon name="close" size="sm" color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {/* 2. Scrollable Body */}
              <ScrollView
                style={styles.scrollArea}
                contentContainerStyle={[styles.scrollContent, contentContainerStyle]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                showsVerticalScrollIndicator={false}
                automaticallyAdjustKeyboardInsets={true}
              >
                {children}
              </ScrollView>

              {/* 3. Docked Action Footer (Flex Sibling) */}
              {actions ? (
                <View style={styles.footerContainer}>
                  {actions}
                </View>
              ) : null}
            </KeyboardAvoidingView>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  backdropMobile: {
    padding: spacing.sm,
  },
  modalCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusLg,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    ...layout.cardShadowHover,
  },
  modalCardMobile: {
    maxHeight: '94%',
    borderRadius: layout.borderRadiusMd,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    marginRight: spacing.sm,
  },
  titleContainer: {
    flex: 1,
  },
  title: {
    ...typography.cardHeading,
    fontSize: 16,
    color: colors.textPrimary,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeButton: {
    padding: spacing.xs,
    borderRadius: layout.borderRadiusSm,
    minHeight: layout.minTouchTarget,
    minWidth: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollArea: {
    flexGrow: 1,
    flexShrink: 1,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  footerContainer: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.surfaceSubtle,
  },
});
