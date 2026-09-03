/**
 * Centralized Multilingual Voice & TTS Service for Jan-Aarogya.
 * Integrates directly with the centralized localization architecture (en-IN, hi-IN, mr-IN),
 * provides overlapping speech prevention, availability detection, graceful degradation,
 * and clinical pronunciation formatting for low-literacy rural healthcare continuity.
 * Aligned with PRD.md §13, Design.md §4, and UI/UX Accessibility Standards.
 */

import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { SupportedLanguage } from '../localization/types';
import { languageService } from '../localization/languageService';
import { logger } from '../core/logger';

export interface SpeakOptions {
  language?: SupportedLanguage;
  pitch?: number;
  rate?: number;
  onDone?: () => void;
  onError?: (error: any) => void;
}

export interface VoiceAvailabilityStatus {
  isAvailable: boolean;
  supportedLocales: string[];
  hasHindiVoice: boolean;
  hasMarathiVoice: boolean;
  hasEnglishVoice: boolean;
}

const LOCALE_MAP: Record<SupportedLanguage, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

class VoiceService {
  private isVoiceEnabled: boolean = true;
  private currentUtteranceId: number = 0;

  constructor() {
    try {
      languageService.subscribe(() => {
        this.stop();
      });
    } catch {
      // Ignore during initial bootstrap
    }
  }

  /**
   * Speak localized text using the appropriate regional voice (en-IN, hi-IN, mr-IN).
   */
  async speak(text: string, options?: SpeakOptions): Promise<void> {
    if (!this.isVoiceEnabled || !text || !text.trim()) {
      return;
    }

    const targetLang: SupportedLanguage = options?.language || languageService.getLanguage() || 'en';
    const speechLocale = LOCALE_MAP[targetLang] || 'en-IN';
    const cleanText = this.prepareClinicalSpeechText(text, targetLang);

    this.currentUtteranceId++;
    const thisId = this.currentUtteranceId;

    logger.info('VoiceService', `Synthesizing speech in [${speechLocale}]`, {
      targetLang,
      speechLocale,
      textLength: cleanText.length,
    });

    try {
      // 1. Web SpeechSynthesis Fallback
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.lang = speechLocale;
        utterance.rate = options?.rate ?? 0.9;
        utterance.pitch = options?.pitch ?? 1.0;
        utterance.onend = () => {
          if (this.currentUtteranceId === thisId) {
            options?.onDone?.();
          }
        };
        utterance.onerror = (err) => {
          logger.warn('VoiceService', 'Web Speech error', { error: String(err) });
          options?.onError?.(err);
        };
        window.speechSynthesis.speak(utterance);
        return;
      }

      // 2. Native On-Device Expo Speech (iOS / Android)
      await Speech.stop();

      Speech.speak(cleanText, {
        language: speechLocale,
        pitch: options?.pitch ?? 1.0,
        rate: options?.rate ?? 0.88, // Moderated pace for rural low-literacy clarity
        onDone: () => {
          if (this.currentUtteranceId === thisId) {
            options?.onDone?.();
          }
        },
        onError: (err) => {
          logger.warn('VoiceService', 'Native TTS synthesis error', { error: String(err) });
          options?.onError?.(err);
        },
      });
    } catch (err) {
      logger.error('VoiceService', 'Failed to speak prompt', { error: String(err) });
      options?.onError?.(err);
    }
  }

  /**
   * Immediately cancel any active speech playback.
   */
  async stop(): Promise<void> {
    try {
      this.currentUtteranceId++;
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      await Speech.stop();
    } catch (err) {
      logger.warn('VoiceService', 'Notice stopping speech', { error: String(err) });
    }
  }

  /**
   * Check whether speech is currently in progress.
   */
  async isSpeaking(): Promise<boolean> {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        return window.speechSynthesis.speaking;
      }
      return await Speech.isSpeakingAsync();
    } catch {
      return false;
    }
  }

  /**
   * Query device capabilities to inspect installed voice packs.
   */
  async checkVoiceAvailability(): Promise<VoiceAvailabilityStatus> {
    try {
      if (Platform.OS === 'web') {
        return {
          isAvailable: typeof window !== 'undefined' && 'speechSynthesis' in window,
          supportedLocales: ['en-IN', 'hi-IN', 'mr-IN'],
          hasHindiVoice: true,
          hasMarathiVoice: true,
          hasEnglishVoice: true,
        };
      }

      const voices = await Speech.getAvailableVoicesAsync();
      const availableLanguages = voices.map((v) => v.language.toLowerCase());

      const hasHindiVoice = availableLanguages.some((l) => l.startsWith('hi'));
      const hasMarathiVoice = availableLanguages.some((l) => l.startsWith('mr'));
      const hasEnglishVoice = availableLanguages.some((l) => l.startsWith('en'));

      return {
        isAvailable: voices.length > 0,
        supportedLocales: availableLanguages,
        hasHindiVoice,
        hasMarathiVoice,
        hasEnglishVoice,
      };
    } catch (err) {
      logger.warn('VoiceService', 'Could not query available voices', { error: String(err) });
      return {
        isAvailable: true, // Default to true so speech attempt can proceed gracefully
        supportedLocales: ['en-IN'],
        hasHindiVoice: false,
        hasMarathiVoice: false,
        hasEnglishVoice: true,
      };
    }
  }

  /**
   * Set user preference for voice enabled / disabled.
   */
  setVoiceEnabled(enabled: boolean): void {
    this.isVoiceEnabled = enabled;
    if (!enabled) {
      this.stop();
    }
  }

  /**
   * Format clinical abbreviations and numbers for natural, intelligible acoustic playback.
   */
  prepareClinicalSpeechText(rawText: string, lang: SupportedLanguage): string {
    if (!rawText) return '';

    let text = rawText;

    // 1. Remove raw UUIDs and avoid spelling out long alphanumeric IDs
    text = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '');

    // 2. Expand Blood Pressure readings
    if (lang === 'en') {
      text = text.replace(/BP:\s*(\d{2,3})\/(\d{2,3})\s*(mmHg)?/gi, 'Blood pressure is $1 over $2 millimeters of mercury');
      text = text.replace(/SpO2:\s*(\d{2,3})%/gi, 'Oxygen level is $1 percent');
      text = text.replace(/Rx:/gi, 'Prescription:');
    } else if (lang === 'hi') {
      text = text.replace(/BP:\s*(\d{2,3})\/(\d{2,3})\s*(mmHg)?/gi, 'रक्तचाप $1 बटा $2 है');
      text = text.replace(/SpO2:\s*(\d{2,3})%/gi, 'ऑक्सीजन स्तर $1 प्रतिशत है');
      text = text.replace(/Rx:/gi, 'डॉक्टर का पर्चा:');
    } else if (lang === 'mr') {
      text = text.replace(/BP:\s*(\d{2,3})\/(\d{2,3})\s*(mmHg)?/gi, 'रक्तदाब $1 छेद $2 आहे');
      text = text.replace(/SpO2:\s*(\d{2,3})%/gi, 'ऑक्सिजन पातळी $1 टक्के आहे');
      text = text.replace(/Rx:/gi, 'डॉक्टरांचे प्रिस्क्रिप्शन:');
    }

    return text.trim();
  }

  /**
   * Format pharmacy dispensing event for crystal-clear auditory guidance in rural dialects.
   */
  formatDispensingSpeech(
    params: {
      medicineName: string;
      dosage: string;
      quantityDispensed: number;
      quantityRemaining: number;
      instructions?: string;
    },
    lang: SupportedLanguage = 'en'
  ): string {
    const { medicineName, dosage, quantityDispensed, quantityRemaining, instructions } = params;

    if (lang === 'mr') {
      let speech = `औषध वितरण: ${medicineName}, डोस ${dosage}. ${quantityDispensed} गोळ्या दिल्या आहेत.`;
      if (quantityRemaining > 0) {
        speech += ` अजून ${quantityRemaining} गोळ्या मिळणे बाकी आहे.`;
      }
      if (instructions) {
        speech += ` सूचना: ${instructions}.`;
      }
      return speech;
    }

    if (lang === 'hi') {
      let speech = `दवा वितरण: ${medicineName}, खुराक ${dosage}. ${quantityDispensed} गोलियां दी गई हैं।`;
      if (quantityRemaining > 0) {
        speech += ` अभी ${quantityRemaining} गोलियां मिलना बाकी है।`;
      }
      if (instructions) {
        speech += ` निर्देश: ${instructions}।`;
      }
      return speech;
    }

    let speech = `Medicine dispensed: ${medicineName}, dosage ${dosage}. ${quantityDispensed} units provided.`;
    if (quantityRemaining > 0) {
      speech += ` ${quantityRemaining} units remaining.`;
    }
    if (instructions) {
      speech += ` Instructions: ${instructions}.`;
    }
    return speech;
  }
}

export const voiceService = new VoiceService();
