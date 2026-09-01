/**
 * Interactive Language Switcher Component (English, Hindi, Marathi) — Version 3.1.
 * Segmented pill control supporting instant dynamic locale switching with guaranteed text fit.
 * Aligned with PRD.md §13, Design.md §4, and UI/UX Master Plan.
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalization } from '../localization';
import { SupportedLanguage } from '../localization/types';
import { colors, spacing, typography, layout } from '../core/theme';
import { logger } from '../core/logger';

const LANGUAGES: { code: SupportedLanguage; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिंदी' },
  { code: 'mr', label: 'Marathi', native: 'मराठी' },
];

interface LanguageSwitcherProps {
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ compact = false }) => {
  const { currentLanguage, setLanguage } = useLocalization();

  const handleLanguageChange = (langCode: SupportedLanguage) => {
    logger.info('LanguageSwitcher', `Changing language to: ${langCode}`);
    setLanguage(langCode);
  };

  return (
    <View style={styles.container}>
      {!compact && <Text style={styles.label}>Language / भाषा / भाषा निवडा</Text>}
      <View style={styles.buttonRow}>
        {LANGUAGES.map((lang) => {
          const isActive = currentLanguage.startsWith(lang.code);
          return (
            <TouchableOpacity
              key={lang.code}
              style={[styles.langChip, isActive && styles.langChipActive]}
              onPress={() => handleLanguageChange(lang.code)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Switch language to ${lang.label}`}
              accessibilityState={{ selected: isActive }}
            >
              <Text
                style={[styles.langText, isActive && styles.langTextActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {lang.native}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 2,
  },
  label: {
    ...typography.captionBold,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  langChip: {
    flex: 1,
    minHeight: 44,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: layout.borderRadiusSm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  langChipActive: {
    backgroundColor: colors.primaryDark,
    borderColor: colors.primaryDark,
  },
  langText: {
    ...typography.caption,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  langTextActive: {
    color: colors.surface,
    fontWeight: '700',
  },
});
