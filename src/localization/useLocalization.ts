/**
 * Unified React hook for Jan-Aarogya Localization.
 * Exposes translation function, active language state, language switching,
 * date/time formatting, controlled clinical terminology lookup, and safe error presentation.
 */

import { useState, useEffect, useCallback } from 'react';
import { useTranslation as useI18nTranslation } from 'react-i18next';
import { SupportedLanguage } from './types';
import { languageService } from './languageService';
import { getClinicalTerm } from './clinicalTerminology';
import { mapToPresentationError, LocalizedUserError } from './errorMapper';
import { UserRole } from '../types/domain';

export function useLocalization() {
  const { t: rawT, i18n } = useI18nTranslation();
  const [currentLanguage, setCurrentLanguage] = useState<SupportedLanguage>(
    (i18n.language as SupportedLanguage) || languageService.getLanguage() || 'en'
  );

  useEffect(() => {
    const unsub = languageService.subscribe((newLang) => {
      setCurrentLanguage(newLang);
    });
    return unsub;
  }, []);

  const setLanguage = useCallback(async (lang: SupportedLanguage) => {
    await languageService.setLanguage(lang);
    setCurrentLanguage(lang);
  }, []);

  const formatDate = useCallback(
    (dateInput: string | Date) => languageService.formatDate(dateInput, currentLanguage),
    [currentLanguage]
  );

  const formatTime = useCallback(
    (dateInput: string | Date) => languageService.formatTime(dateInput, currentLanguage),
    [currentLanguage]
  );

  const clinicalTerm = useCallback(
    (termKey: string, role: UserRole = 'patient') => getClinicalTerm(termKey, currentLanguage, role),
    [currentLanguage]
  );

  const mapError = useCallback(
    (error: any): LocalizedUserError => mapToPresentationError(error, currentLanguage),
    [currentLanguage]
  );

  return {
    t: rawT,
    currentLanguage,
    setLanguage,
    formatDate,
    formatTime,
    clinicalTerm,
    mapError,
    i18n,
  };
}
