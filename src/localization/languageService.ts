/**
 * Language Management & Runtime Switching Service for Jan-Aarogya.
 * Supports English, Hindi, and Marathi with instant runtime reactivity,
 * offline persistent storage via Expo SecureStore and Zustand sessionStore,
 * and presentation-layer date/time formatting utilities.
 */

import * as SecureStore from 'expo-secure-store';
import * as Localization from 'expo-localization';
import i18n from '../core/i18n';
import { SupportedLanguage } from './types';
import { useSessionStore } from '../core/sessionStore';
import { logger } from '../core/logger';

const LANGUAGE_STORAGE_KEY = 'jan_aarogya_user_language';

type LanguageChangeListener = (lang: SupportedLanguage) => void;
const listeners: Set<LanguageChangeListener> = new Set();

let currentLanguage: SupportedLanguage = 'en';

export const languageService = {
  /**
   * Initialize language from storage, session store, or device locale.
   */
  async init(): Promise<SupportedLanguage> {
    try {
      let savedLang: string | null = null;
      try {
        savedLang = await SecureStore.getItemAsync(LANGUAGE_STORAGE_KEY);
      } catch (storeErr) {
        logger.warn('LanguageService', 'Notice reading SecureStore language key', { error: String(storeErr) });
      }

      if (savedLang && (savedLang === 'en' || savedLang === 'hi' || savedLang === 'mr')) {
        currentLanguage = savedLang as SupportedLanguage;
      } else {
        const deviceLocales = Localization.getLocales();
        const detected = deviceLocales?.[0]?.languageCode;
        if (detected === 'hi' || detected === 'mr') {
          currentLanguage = detected;
        } else {
          currentLanguage = 'en';
        }
      }

      await i18n.changeLanguage(currentLanguage);
      useSessionStore.getState().setLanguage(currentLanguage);
      logger.info('LanguageService', `Initialized active language: ${currentLanguage}`);
      return currentLanguage;
    } catch (err) {
      logger.warn('LanguageService', 'Failed to read persisted language, defaulting to en', { error: String(err) });
      currentLanguage = 'en';
      return 'en';
    }
  },

  /**
   * Get currently active language.
   */
  getLanguage(): SupportedLanguage {
    return currentLanguage;
  },

  /**
   * Set and persist active language across application at runtime.
   */
  async setLanguage(lang: SupportedLanguage): Promise<void> {
    if (lang === currentLanguage) return;

    try {
      currentLanguage = lang;
      try {
        await SecureStore.setItemAsync(LANGUAGE_STORAGE_KEY, lang);
      } catch (storeErr) {
        logger.warn('LanguageService', 'Notice persisting language to SecureStore', { error: String(storeErr) });
      }

      await i18n.changeLanguage(lang);
      useSessionStore.getState().setLanguage(lang);

      logger.info('LanguageService', `Language switched to: ${lang}`);

      // Notify all active listeners
      listeners.forEach((listener) => {
        try {
          listener(lang);
        } catch (err) {
          logger.error('LanguageService', 'Error in language listener', { error: String(err) });
        }
      });
    } catch (err) {
      logger.error('LanguageService', 'Failed to persist language change', { error: String(err) });
    }
  },

  /**
   * Subscribe to runtime language changes.
   */
  subscribe(listener: LanguageChangeListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /**
   * Format display date according to active locale (Presentation Layer only).
   */
  formatDate(dateInput: string | Date, language: SupportedLanguage = currentLanguage): string {
    try {
      const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
      if (isNaN(date.getTime())) return String(dateInput);

      const localeMap: Record<SupportedLanguage, string> = {
        en: 'en-IN',
        hi: 'hi-IN',
        mr: 'mr-IN',
      };

      return date.toLocaleDateString(localeMap[language] || 'en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return String(dateInput);
    }
  },

  /**
   * Format display time according to active locale.
   */
  formatTime(dateInput: string | Date, language: SupportedLanguage = currentLanguage): string {
    try {
      const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
      if (isNaN(date.getTime())) return String(dateInput);

      const localeMap: Record<SupportedLanguage, string> = {
        en: 'en-IN',
        hi: 'hi-IN',
        mr: 'mr-IN',
      };

      return date.toLocaleTimeString(localeMap[language] || 'en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return String(dateInput);
    }
  },
};
