/**
 * Standard Phone Number Utilities & Normalization.
 * Enforces canonical E.164 (+91XXXXXXXXXX) format across all storage, query, and authentication layers.
 * Aligned with Architecture Specification and Patient Login Requirements.
 */

/**
 * Normalizes an Indian phone number string to canonical E.164 format (+91XXXXXXXXXX).
 * Handles inputs like:
 *   - "9876543210"        ➔ "+919876543210"
 *   - "+91 98765 43210"   ➔ "+919876543210"
 *   - "919876543210"      ➔ "+919876543210"
 *   - "09876543210"       ➔ "+919876543210"
 *   - "+91-98765-43210"   ➔ "+919876543210"
 */
export function normalizePhoneNumber(raw: string): string {
  if (!raw) return '';

  // Extract all numeric digits
  const digits = raw.replace(/\D/g, '');

  // 10 digits: standard Indian mobile (e.g. 9876543210)
  if (digits.length === 10) {
    return `+91${digits}`;
  }

  // 11 digits starting with 0 (e.g. 09876543210)
  if (digits.length === 11 && digits.startsWith('0')) {
    return `+91${digits.slice(1)}`;
  }

  // 12 digits starting with 91 (e.g. 919876543210)
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }

  // If already prefixed with plus and matches standard format
  if (raw.trim().startsWith('+') && digits.length >= 10) {
    return `+${digits}`;
  }

  return raw.trim();
}

/**
 * Validates whether the provided string is a valid 10-digit Indian mobile number.
 * Valid Indian mobile numbers begin with 6, 7, 8, or 9.
 */
export function isValidIndianMobile(raw: string): boolean {
  if (!raw) return false;
  const digits = raw.replace(/\D/g, '');

  if (digits.length === 10) {
    return /^[6-9]\d{9}$/.test(digits);
  }

  if (digits.length === 11 && digits.startsWith('0')) {
    return /^[6-9]\d{9}$/.test(digits.slice(1));
  }

  if (digits.length === 12 && digits.startsWith('91')) {
    return /^[6-9]\d{9}$/.test(digits.slice(2));
  }

  return false;
}

/**
 * Formats a normalized or raw phone number for display in the UI (+91 98765 43210).
 */
export function formatDisplayPhone(raw: string): string {
  const normalized = normalizePhoneNumber(raw);
  if (normalized.startsWith('+91') && normalized.length === 13) {
    const p1 = normalized.slice(3, 8);
    const p2 = normalized.slice(8, 13);
    return `+91 ${p1} ${p2}`;
  }
  return normalized || raw;
}
