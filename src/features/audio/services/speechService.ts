/**
 * Offline Text-to-Speech (TTS) Audio Guidance Service.
 * Uses on-device expo-speech for low-literacy patient accessibility.
 * Aligned with PRD.md §13 and Design.md §4.
 */

import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import i18n from '../../../core/i18n';
import { logger } from '../../../core/logger';

const LANGUAGE_MAP: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

export const speechService = {
  /**
   * Speak a given text using the appropriate locale voice.
   */
  async speak(text: string, customLang?: string): Promise<void> {
    try {
      const activeLang = customLang || i18n.language || 'en';
      const speechLocale = LANGUAGE_MAP[activeLang] || 'en-IN';

      logger.info('SpeechService', 'Speaking audio prompt', {
        activeLang,
        speechLocale,
        length: text.length,
      });

      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = speechLocale;
        utterance.rate = 0.9;
        window.speechSynthesis.speak(utterance);
        return;
      }

      // Stop any active speech before starting new one
      await Speech.stop();

      Speech.speak(text, {
        language: speechLocale,
        pitch: 1.0,
        rate: 0.9, // Slightly slower for clear rural audio comprehension
        onError: (err) => {
          logger.error('SpeechService', 'Speech error', { error: String(err) });
        },
      });
    } catch (err) {
      logger.error('SpeechService', 'Failed to execute TTS', { error: String(err) });
    }
  },

  /**
   * Stop currently playing speech.
   */
  async stop(): Promise<void> {
    try {
      await Speech.stop();
    } catch (err) {
      logger.error('SpeechService', 'Failed to stop speech', { error: String(err) });
    }
  },

  /**
   * Check if speech is currently active.
   */
  async isSpeaking(): Promise<boolean> {
    try {
      return await Speech.isSpeakingAsync();
    } catch {
      return false;
    }
  },
};
