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
import { useLocalization } from '../localization';
import { AppIcon } from './icons/AppIcon';
import { voiceService } from '../services/voiceService';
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
  const { t, currentLanguage } = useLocalization();
  const [isPlaying, setIsPlaying] = useState(false);

  const defaultLabel = t('accessibility.listen', { defaultValue: 'Listen' });
  const activeLabel = label || defaultLabel;

  useEffect(() => {
    return () => {
      voiceService.stop();
    };
  }, []);

  const handleToggle = async () => {
    if (isPlaying) {
      await voiceService.stop();
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      await voiceService.speak(textToSpeak, {
        language: currentLanguage,
        onDone: () => setIsPlaying(false),
        onError: () => setIsPlaying(false),
      });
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
        isPlaying
          ? t('accessibility.stopAudio', { defaultValue: 'Stop audio explanation' })
          : t('accessibility.listenAudio', { defaultValue: 'Listen to audio explanation' })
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1.5,
    gap: spacing.xs,
  },
  buttonIdle: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
  },
  buttonPlaying: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryDark,
  },
  buttonCompact: {
    minHeight: 36,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  icon: {
    marginRight: 2,
  },
  text: {
    ...typography.captionBold,
    fontSize: 13,
  },
  textIdle: {
    color: colors.textPrimary,
  },
  textPlaying: {
    color: colors.primaryDark,
  },
  textCompact: {
    fontSize: 11,
  },
});
