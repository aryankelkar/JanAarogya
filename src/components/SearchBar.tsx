/**
 * Standardized Accessible Search Bar Component — Version 4.0.
 *
 * Implements:
 * - High-contrast outdoor legibility
 * - Clear button with instant dismissal
 * - Debounced input dispatch (optional or continuous)
 * - Keyboard-aware interactions with zero layout jumping
 *
 * Aligned with UI/UX Master Plan Section #13 Search Standardization.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  StyleProp,
  ViewStyle,
  TextInputProps,
} from 'react-native';
import { AppIcon } from './icons/AppIcon';
import { colors, spacing, layout } from '../core/theme';

export interface SearchBarProps extends Omit<TextInputProps, 'onChangeText'> {
  value: string;
  onChangeText: (text: string) => void;
  onClear?: () => void;
  placeholder?: string;
  debounceMs?: number;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChangeText,
  onClear,
  placeholder = 'Search...',
  debounceMs = 0,
  containerStyle,
  style,
  ...restProps
}) => {
  const [internalValue, setInternalValue] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setInternalValue(value);
  }, [value]);

  const handleChange = (text: string) => {
    setInternalValue(text);
    if (debounceMs > 0) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        onChangeText(text);
      }, debounceMs);
    } else {
      onChangeText(text);
    }
  };

  const handleClear = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setInternalValue('');
    onChangeText('');
    if (onClear) onClear();
  };

  return (
    <View style={[styles.container, containerStyle]}>
      <View
        style={[
          styles.inputWrapper,
          isFocused && styles.inputWrapperFocused,
          style,
        ]}
      >
        <AppIcon
          name="search"
          size="xs"
          color={isFocused ? colors.primary : colors.textSecondary}
          style={styles.searchIcon}
        />

        <TextInput
          value={internalValue}
          onChangeText={handleChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textDisabled}
          style={styles.input}
          returnKeyType="search"
          clearButtonMode="never"
          autoCorrect={false}
          autoCapitalize="none"
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          accessibilityRole="search"
          accessibilityLabel={placeholder}
          {...restProps}
        />

        {Boolean(internalValue) && (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={handleClear}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Clear search text"
          >
            <AppIcon name="close" size="xs" color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: spacing.sm,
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
    ...layout.cardShadow,
  },
  inputWrapperFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  searchIcon: {
    marginRight: spacing.xs,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontSize: 15,
    color: colors.textPrimary,
  },
  clearBtn: {
    padding: spacing.xs,
    marginLeft: spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
