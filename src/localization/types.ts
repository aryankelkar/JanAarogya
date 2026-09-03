/**
 * Core type definitions for Jan-Aarogya Centralized Localization Architecture.
 * Supports typed English, Hindi, and Marathi dictionaries, role-sensitive rendering,
 * clinical safety terminology, and presentation-layer error mapping.
 */

export type SupportedLanguage = 'en' | 'hi' | 'mr';

export interface LanguageOption {
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  flagEmoji: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English', flagEmoji: '🇬🇧' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिंदी', flagEmoji: '🇮🇳' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', flagEmoji: '🇮🇳' },
];

export interface ClinicalTermDefinition {
  canonical: string;
  en: string;
  hi_patient: string;
  hi_doctor: string;
  mr_patient: string;
  mr_doctor: string;
  category: 'role' | 'urgency' | 'referral_state' | 'clinical_record' | 'triage_tier' | 'sync_state' | 'facility' | 'dispensing' | 'stock';
}

export type PresentationErrorCategory =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_NETWORK_ERROR'
  | 'AUTH_ACCOUNT_SUSPENDED'
  | 'AUTH_PATIENT_NOT_FOUND'
  | 'AUTH_INVALID_PIN'
  | 'SYNC_OFFLINE'
  | 'SYNC_TIMEOUT'
  | 'SYNC_CONFLICT_RESOLVED'
  | 'SYNC_SERVER_ERROR'
  | 'DB_FOREIGN_KEY_PROTECTED'
  | 'DB_VALIDATION_ERROR'
  | 'DISPENSE_INSUFFICIENT_STOCK'
  | 'DISPENSE_ALREADY_FULFILLED'
  | 'DISPENSE_WRONG_PATIENT'
  | 'DISPENSE_FACILITY_MISMATCH'
  | 'NETWORK_UNAVAILABLE'
  | 'GENERIC_ERROR';
