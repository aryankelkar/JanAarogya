/**
 * Reusable Accessible Healthcare Text Input Component — Version 2.1 Hardened.
 * Supports inline validation, focus highlight, multiline auto-flow, ref forwarding,
 * and suffix unit badges (e.g. mmHg, bpm).
 *
 * Aligned with Design.md §4, Rules.md §2, and Universal Keyboard Architecture 2.1.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TextInputProps,
  ViewStyle,
} from 'react-native';
import { colors, spacing, typography, layout } from '../core/theme';

import { AppIcon, AppIconName } from './icons/AppIcon';

export interface AppTextInputProps extends TextInputProps {
  label?: string;
  error?: string;
  unitSuffix?: string;
  hintText?: string;
  leftIcon?: AppIconName;
  containerStyle?: ViewStyle;
}

export const AppTextInput = React.forwardRef<TextInput, AppTextInputProps>(
  (
    {
      label,
      error,
      unitSuffix,
      hintText,
      leftIcon,
      containerStyle,
      style,
      multiline,
      ...props
    },
    ref
  ) => {
    const [isFocused, setIsFocused] = useState(false);
    const hasError = Boolean(error);

    return (
      <View style={[styles.container, containerStyle]}>
        {label ? <Text style={styles.label}>{label}</Text> : null}

        <View
          style={[
            styles.inputWrapper,
            multiline && styles.inputWrapperMultiline,
            isFocused && styles.inputWrapperFocused,
            hasError && styles.inputWrapperError,
          ]}
        >
          {leftIcon ? (
            <AppIcon
              name={leftIcon}
              size="xs"
              color={isFocused ? colors.primary : colors.textMuted}
              style={[styles.leftIcon, multiline && styles.leftIconMultiline]}
            />
          ) : null}

          <TextInput
            ref={ref}
            multiline={multiline}
            textAlignVertical={multiline ? 'top' : 'center'}
            style={[
              styles.input,
              multiline && styles.inputMultiline,
              style,
            ]}
            placeholderTextColor={colors.textDisabled}
            accessibilityLabel={label || props.placeholder}
            onFocus={(e) => {
              setIsFocused(true);
              props.onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              props.onBlur?.(e);
            }}
            {...props}
          />

          {unitSuffix ? (
            <View style={styles.suffixBadge}>
              <Text style={styles.suffixText}>{unitSuffix}</Text>
            </View>
          ) : null}
        </View>

        {hasError ? (
          <Text style={styles.errorText}>{error}</Text>
        ) : hintText ? (
          <Text style={styles.hintText}>{hintText}</Text>
        ) : null}
      </View>
    );
  }
);

AppTextInput.displayName = 'AppTextInput';

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.sm + 2,
  },
  label: {
    ...typography.captionBold,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  inputWrapper: {
    minHeight: 52,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: layout.borderRadiusMd,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  inputWrapperMultiline: {
    minHeight: 88,
    alignItems: 'flex-start',
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  inputWrapperFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  inputWrapperError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  leftIcon: {
    marginRight: spacing.xs,
  },
  leftIconMultiline: {
    marginTop: spacing.sm,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontSize: 16,
    color: colors.textPrimary,
  },
  inputMultiline: {
    paddingVertical: spacing.xs + 2,
    minHeight: 76,
  },
  suffixBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: layout.borderRadiusSm,
    marginLeft: spacing.xs,
  },
  suffixText: {
    ...typography.captionBold,
    color: colors.textSecondary,
    fontSize: 11,
  },
  errorText: {
    ...typography.captionBold,
    color: colors.danger,
    marginTop: spacing.xs,
    fontSize: 12,
  },
  hintText: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.xs,
    fontSize: 12,
  },
});
