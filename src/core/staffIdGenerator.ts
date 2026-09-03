/**
 * Staff Identifier Generator & Validator for Jan-Aarogya.
 * Generates human-readable, unique, persistent IDs for Doctors, ASHA Workers, and Administrators.
 * Formats:
 *   - Doctor:        JA-DOC-XXXXXX  (e.g. JA-DOC-482917)
 *   - ASHA Worker:   JA-ASHA-XXXXXX (e.g. JA-ASHA-482917)
 *   - Administrator: JA-ADM-XXXXXX  (e.g. JA-ADM-482917)
 * Aligned with Admin Security Invariants and PRD.md §8.
 */

export const STAFF_ID_PREFIX = 'JA';

export type StaffRole = 'doctor' | 'asha' | 'admin' | 'chemist';

const ROLE_PREFIX_MAP: Record<StaffRole, string> = {
  doctor: 'DOC',
  asha: 'ASHA',
  admin: 'ADM',
  chemist: 'CHM',
};

/**
 * Generate a new random human-readable Staff ID based on role.
 * Example: JA-DOC-482917, JA-ASHA-482917, JA-ADM-482917, JA-CHM-482917
 */
export function generateStaffIdentifier(role: StaffRole): string {
  const prefix = ROLE_PREFIX_MAP[role] || 'STAFF';
  const randomSixDigits = Math.floor(100000 + Math.random() * 900000).toString();
  return `${STAFF_ID_PREFIX}-${prefix}-${randomSixDigits}`;
}

/**
 * Validates whether a given string is a valid Jan-Aarogya Staff ID format.
 */
export function isValidStaffIdentifier(input: string, expectedRole?: StaffRole): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim().toUpperCase();

  if (expectedRole) {
    const prefix = ROLE_PREFIX_MAP[expectedRole];
    const pattern = new RegExp(`^JA-${prefix}-\\d{6}$`);
    return pattern.test(trimmed);
  }

  const generalPattern = /^JA-(DOC|ASHA|ADM|CHM|STAFF)-\d{6}$/;
  return generalPattern.test(trimmed);
}

/**
 * Normalizes user input into standard JA-ROLE-XXXXXX format.
 */
export function normalizeStaffIdentifier(input: string, role?: StaffRole): string {
  if (!input) return '';
  let clean = input.trim().toUpperCase().replace(/[\s_]+/g, '-');

  // If user entered only 6 digits and role is known
  if (/^\d{6}$/.test(clean) && role) {
    const prefix = ROLE_PREFIX_MAP[role] || 'STAFF';
    return `${STAFF_ID_PREFIX}-${prefix}-${clean}`;
  }

  // Ensure leading prefix
  if (!clean.startsWith('JA-')) {
    if (clean.startsWith('JA')) {
      clean = clean.replace(/^JA/, 'JA-');
    }
  }

  return clean;
}
