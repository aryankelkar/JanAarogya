/**
 * Standardized 6-Digit PIN Input Component.
 * Supports numeric keypad, secure masking, show/hide eye toggle, clear focus styling, and inline validation errors.
 * Aligned with UI/UX Master Plan and Section #4 PIN Security Standards.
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

export interface PinInputProps extends Omit<TextInputProps, 'secureTextEntry' | 'keyboardType' | 'maxLength'> {
  label?: string;
  error?: string | null;
  helperText?: string;
  containerStyle?: StyleProp<ViewStyle>;
}

export const PinInput = React.forwardRef<TextInput, PinInputProps>(
  (
    {
      label = '6-Digit Security PIN',
      error,
      helperText,
      containerStyle,
      placeholder = '••••••',
      editable = true,
      value,
      onChangeText,
      ...props
    },
    ref
  ) => {
    const [isSecure, setIsSecure] = useState(true);
    const [isFocused, setIsFocused] = useState(false);

    const handleTextChange = (text: string) => {
      const numericOnly = text.replace(/\D/g, '').slice(0, 6);
      onChangeText?.(numericOnly);
    };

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
            style={[styles.textInput, isSecure && styles.textInputSecure]}
            secureTextEntry={isSecure}
            keyboardType="number-pad"
            maxLength={6}
            value={value}
            onChangeText={handleTextChange}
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
            accessibilityLabel={isSecure ? 'Show PIN' : 'Hide PIN'}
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
    fontSize: 18,
    fontWeight: '600',
    color: colors.textPrimary,
    paddingVertical: 12,
    letterSpacing: 4,
  },
  textInputSecure: {
    letterSpacing: 6,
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
