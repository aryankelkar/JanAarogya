/**
 * Reusable Accessible Audio Guidance Button (TTS Playback).
 * Provides clear one-tap audio narration for low-literacy patients and field workers.
 * Uses semantic speaker vector icons with active playing animations.
 * Aligned with Design.md §4, PRD.md §13, and UI/UX Master Plan.
 */

import React, { useState, useEffect } from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppIcon } from './icons/AppIcon';
import { speechService } from '../features/audio/services/speechService';
import { colors, spacing, typography, layout } from '../core/theme';

interface AudioGuidanceButtonProps {
  textToSpeak: string;
  label?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const AudioGuidanceButton: React.FC<AudioGuidanceButtonProps> = ({
  textToSpeak,
  label,
  compact = false,
  style,
}) => {
  const { t } = useTranslation();
  const [isPlaying, setIsPlaying] = useState(false);

  const defaultLabel = t('accessibility.listen', { defaultValue: 'Listen (Audio)' });
  const activeLabel = label || defaultLabel;

  useEffect(() => {
    return () => {
      speechService.stop();
    };
  }, []);

  const handleToggle = async () => {
    if (isPlaying) {
      await speechService.stop();
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      await speechService.speak(textToSpeak);
      setTimeout(() => {
        setIsPlaying(false);
      }, Math.max(4000, textToSpeak.length * 70));
    }
  };

  return (
    <TouchableOpacity
      style={[
        styles.button,
        isPlaying ? styles.buttonPlaying : styles.buttonIdle,
        compact ? styles.buttonCompact : null,
        style,
      ]}
      onPress={handleToggle}
      activeOpacity={0.7}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityLabel={
        isPlaying ? 'Stop audio explanation' : 'Listen to audio explanation'
      }
      accessibilityRole="button"
    >
      <AppIcon
        name={isPlaying ? 'voice-playing' : 'voice'}
        size="xs"
        color={isPlaying ? colors.primaryDark : colors.textPrimary}
        style={styles.icon}
      />
      <Text
        style={[
          styles.text,
          isPlaying ? styles.textPlaying : styles.textIdle,
          compact ? styles.textCompact : null,
        ]}
        numberOfLines={1}
      >
        {isPlaying
          ? t('accessibility.stopAudio', { defaultValue: 'Stop' })
          : activeLabel}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: layout.minTouchTarget, // 48dp touch target
    borderRadius: layout.borderRadiusPill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  buttonCompact: {
    minHeight: 36,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xxs,
  },
  buttonIdle: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.borderSubtle,
  },
  buttonPlaying: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  icon: {
    marginRight: spacing.xs,
  },
  text: {
    ...typography.captionBold,
    fontSize: 12,
  },
  textIdle: {
    color: colors.textPrimary,
  },
  textPlaying: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  textCompact: {
    fontSize: 11,
  },
});
