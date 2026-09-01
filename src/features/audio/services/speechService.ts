/**
 * Audio Guidance / Speech Service Adapter.
 * Delegates to centralized voiceService for unified multilingual TTS.
 */

import { voiceService } from '../../../services/voiceService';
import { SupportedLanguage } from '../../../localization/types';

export const speechService = {
  /**
   * Speak text using active locale voice.
   */
  async speak(text: string, customLang?: string): Promise<void> {
    await voiceService.speak(text, { language: customLang as SupportedLanguage });
  },

  /**
   * Stop speech.
   */
  async stop(): Promise<void> {
    await voiceService.stop();
  },

  /**
   * Check if speaking.
   */
  async isSpeaking(): Promise<boolean> {
    return await voiceService.isSpeaking();
  },
};
