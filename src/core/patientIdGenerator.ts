/**
 * Patient Identifier Generator & Validator.
 * Generates human-readable, globally unique, persistent IDs for Jan-Aarogya patients.
 * Format: JA-{REGION}-{6DIGITS} (e.g. JA-RG-482917).
 * Decoupled from phone numbers; independent of mobile contact changes.
 */

export const PATIENT_ID_PREFIX = 'JA';
export const DEFAULT_REGION_CODE = 'PAT'; // Standard Patient prefix: JA-PAT-XXXXXX

/**
 * Generate a new random human-readable Patient ID.
 * Example: JA-PAT-482917, JA-PUN-482917, JA-RGD-482917
 */
export function generatePatientIdentifier(regionCode: string = DEFAULT_REGION_CODE): string {
  const cleanRegion = (regionCode || DEFAULT_REGION_CODE).trim().toUpperCase().slice(0, 4);
  // Generate a random 6-digit number between 100000 and 999999
  const randomSixDigits = Math.floor(100000 + Math.random() * 900000).toString();
  return `${PATIENT_ID_PREFIX}-${cleanRegion}-${randomSixDigits}`;
}

/**
 * Validates whether a given string is a valid Jan-Aarogya Patient ID format.
 * Accepts formats: JA-RG-123456, JA-MH-123456
 */
export function isValidPatientIdentifier(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim().toUpperCase();
  const pattern = /^JA-[A-Z]{2,4}-\d{6}$/;
  return pattern.test(trimmed);
}

/**
 * Normalizes user input into standard JA-RG-XXXXXX format.
 * Handles inputs like 'ja-rg-482917', 'JA RG 482917', 'JARG482917', or '482917'.
 */
export function normalizePatientIdentifier(input: string, defaultRegion: string = DEFAULT_REGION_CODE): string {
  if (!input) return '';
  let clean = input.trim().toUpperCase().replace(/[\s_]+/g, '-');

  // If user entered just 6 digits (e.g. '482917')
  if (/^\d{6}$/.test(clean)) {
    return `${PATIENT_ID_PREFIX}-${defaultRegion}-${clean}`;
  }

  // If user entered without dashes (e.g. 'JARG482917')
  const matchNoDash = clean.match(/^JA([A-Z]{2,4})(\d{6})$/);
  if (matchNoDash) {
    return `${PATIENT_ID_PREFIX}-${matchNoDash[1]}-${matchNoDash[2]}`;
  }

  // Ensure leading prefix
  if (!clean.startsWith('JA-')) {
    if (clean.startsWith('JA')) {
      clean = clean.replace(/^JA/, 'JA-');
    }
  }

  return clean;
}
