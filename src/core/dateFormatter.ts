/**
 * Standardized Human-Centered Date & Time Formatter for Jan-Aarogya.
 *
 * Enforces unified clinical and patient-facing date representations:
 * - "Today", "Yesterday", "Tomorrow" for contextual dates
 * - "3 Sep 2026", "9 Sep 2026" for general dates
 * - Prevents mixed ISO dates (2026-09-09) and numerical slashes (3/9/2026) in patient UI.
 *
 * Aligned with UI/UX Master Plan, Accessibility, and Clinical Communication Standards.
 */

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface FormatDateOptions {
  contextual?: boolean;
  includeYear?: boolean;
  includeTime?: boolean;
}

/**
 * Format time in 12-hour format with AM/PM (e.g. "10:30 AM")
 */
export function formatPatientTime(dateInput: string | Date | number | null | undefined): string {
  if (!dateInput) return '';
  const d = typeof dateInput === 'string' || typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '';

  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minutesStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${hours}:${minutesStr} ${ampm}`;
}

/**
 * Format patient-facing date cleanly and consistently.
 */
export function formatPatientDate(
  dateInput: string | Date | number | null | undefined,
  options: FormatDateOptions = {}
): string {
  if (!dateInput) return '—';

  // Handle YYYY-MM-DD date-only strings safely without timezone shifts
  let d: Date;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [year, month, day] = dateInput.trim().split('-').map(Number);
    d = new Date(year, month - 1, day);
  } else {
    d = typeof dateInput === 'string' || typeof dateInput === 'number' ? new Date(dateInput) : dateInput;
  }

  if (isNaN(d.getTime())) return '—';

  const now = new Date();
  const todayDateStr = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const targetDateStr = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  if (options.contextual) {
    if (todayDateStr === targetDateStr) {
      return options.includeTime ? `Today at ${formatPatientTime(d)}` : 'Today';
    }

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayDateStr = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
    if (yesterdayDateStr === targetDateStr) {
      return options.includeTime ? `Yesterday at ${formatPatientTime(d)}` : 'Yesterday';
    }

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowDateStr = `${tomorrow.getFullYear()}-${tomorrow.getMonth()}-${tomorrow.getDate()}`;
    if (tomorrowDateStr === targetDateStr) {
      return options.includeTime ? `Tomorrow at ${formatPatientTime(d)}` : 'Tomorrow';
    }
  }

  const day = d.getDate();
  const month = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();

  let formatted = options.includeYear !== false
    ? `${day} ${month} ${year}`
    : `${day} ${month}`;

  if (options.includeTime) {
    formatted += ` at ${formatPatientTime(d)}`;
  }

  return formatted;
}
