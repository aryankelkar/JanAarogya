/**
 * Standardized Password Input Component.
 * Supports secure masking, show/hide eye toggle, clear focus styling, and inline validation errors.
 * Aligned with UI/UX Master Plan and Password UX Standards.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  StyleProp,
  ViewStyle,
  TextInputProps,
} from 'react-native';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, typography, layout } from '../core/theme';

export interface PasswordInputProps extends Omit<TextInputProps, 'secureTextEntry'> {
  label?: string;
  error?: string | null;
  helperText?: string;
  containerStyle?: StyleProp<ViewStyle>;
}

export const PasswordInput = React.forwardRef<TextInput, PasswordInputProps>(
  (
    {
      label,
      error,
      helperText,
      containerStyle,
      placeholder = '••••••••',
      editable = true,
      ...props
    },
    ref
  ) => {
    const [isSecure, setIsSecure] = useState(true);
    const [isFocused, setIsFocused] = useState(false);

    return (
      <View style={[styles.container, containerStyle]}>
        {label && <Text style={styles.label}>{label}</Text>}

        <View
          style={[
            styles.inputWrapper,
            isFocused && styles.inputWrapperFocused,
            Boolean(error) && styles.inputWrapperError,
            !editable && styles.inputWrapperDisabled,
          ]}
        >
          <TextInput
            ref={ref}
            style={styles.textInput}
            secureTextEntry={isSecure}
            placeholder={placeholder}
            placeholderTextColor={colors.textDisabled}
            editable={editable}
            onFocus={(e) => {
              setIsFocused(true);
              props.onFocus?.(e);
            }}
            onBlur={(e) => {
              setIsFocused(false);
              props.onBlur?.(e);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            {...props}
          />

          <TouchableOpacity
            style={styles.toggleButton}
            onPress={() => setIsSecure(!isSecure)}
            disabled={!editable}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={isSecure ? 'Show password' : 'Hide password'}
          >
            <AppIcon
              name={isSecure ? 'eye' : 'eye-off'}
              size="sm"
              color={colors.textSecondary}
            />
          </TouchableOpacity>
        </View>

        {error ? (
          <View style={styles.errorRow}>
            <AppIcon name="warning" size="xs" color={colors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : helperText ? (
          <Text style={styles.helperText}>{helperText}</Text>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  label: {
    ...typography.label,
    fontSize: 14,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  inputWrapper: {
    minHeight: layout.inputHeight,
    backgroundColor: colors.surface,
    borderRadius: layout.borderRadiusMd,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  inputWrapperFocused: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  inputWrapperError: {
    borderColor: colors.danger,
  },
  inputWrapperDisabled: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: colors.textPrimary,
    paddingVertical: 12,
  },
  toggleButton: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  errorText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.danger,
  },
  helperText: {
    ...typography.caption,
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
  },
});
