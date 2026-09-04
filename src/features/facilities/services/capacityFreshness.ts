/**
 * Centralized Capacity Freshness & Confidence Service.
 *
 * Implements strict rules:
 * - FRESH: < 30 minutes
 * - AGING: 30 - 120 minutes
 * - STALE: > 120 minutes
 * - UNKNOWN: No valid report or null timestamp
 *
 * Enforces "Unknown != Available", decoupled source freshness,
 * and mandatory clinical availability disclaimer.
 * Aligned with PRD.md §10, Architecture.md §15, and Sentence-Case Standards.
 */

import { FreshnessCategory, CapacityStatus } from '../../../types/domain';

export const FRESHNESS_POLICY = {
  FRESH_MINUTES: 30,
  AGING_MINUTES: 120,
  FRESH_MS: 30 * 60 * 1000,
  AGING_MS: 120 * 60 * 1000,
  DISCLAIMER: 'Availability is reported by the facility and may change. Please confirm before travel.',
};

/**
 * Classify reported capacity timestamp into canonical freshness tier.
 */
export function classifyFreshness(reportedAt?: string | null): FreshnessCategory {
  if (!reportedAt) return 'UNKNOWN';
  const reportTime = new Date(reportedAt).getTime();
  if (isNaN(reportTime)) return 'UNKNOWN';

  const elapsedMs = Date.now() - reportTime;
  if (elapsedMs < 0) return 'FRESH'; // Future-clock tolerance
  if (elapsedMs <= FRESHNESS_POLICY.FRESH_MS) return 'FRESH';
  if (elapsedMs <= FRESHNESS_POLICY.AGING_MS) return 'AGING';
  return 'STALE';
}

/**
 * Produce human-readable freshness label.
 * NEVER displays "Live" unless genuinely verified telemetry.
 */
export function formatFreshnessLabel(reportedAt?: string | null): string {
  if (!reportedAt) return 'Availability unavailable';
  const reportTime = new Date(reportedAt).getTime();
  if (isNaN(reportTime)) return 'Availability unavailable';

  const elapsedMinutes = Math.floor((Date.now() - reportTime) / (60 * 1000));
  if (elapsedMinutes < 1) return 'Updated just now';
  if (elapsedMinutes < 60) return `Updated ${elapsedMinutes} min ago`;

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    const remMins = elapsedMinutes % 60;
    return remMins > 0
      ? `Updated ${elapsedHours} hr ${remMins} min ago`
      : `Updated ${elapsedHours} hr ago`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);
  return elapsedDays === 1 ? 'Updated yesterday' : `Updated ${elapsedDays} days ago`;
}

/**
 * Format concise recency string without "Updated" prefix (e.g. "just now", "22h ago").
 * Eliminates "Updated Updated" concatenation bugs in consumer UI cards.
 */
export function formatRecencyLabel(reportedAt?: string | null): string {
  if (!reportedAt) return 'unavailable';
  const reportTime = new Date(reportedAt).getTime();
  if (isNaN(reportTime)) return 'unavailable';

  const elapsedMinutes = Math.floor((Date.now() - reportTime) / (60 * 1000));
  if (elapsedMinutes < 1) return 'just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    return `${elapsedHours}h ago`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);
  return elapsedDays === 1 ? 'yesterday' : `${elapsedDays} days ago`;
}

/**
 * Format reported bed availability truthfully.
 * Unknown is NEVER zero; unknown is NEVER available.
 */
export function formatReportedAvailability(
  reportedAvailable?: number | null,
  status?: CapacityStatus | null
): string {
  if (status === 'UNKNOWN' || reportedAvailable === null || reportedAvailable === undefined) {
    return 'Availability unknown';
  }
  if (reportedAvailable === 0 || status === 'FULL') {
    return 'No beds currently reported available';
  }
  if (reportedAvailable === 1) {
    return '1 bed reported available';
  }
  return `${reportedAvailable} beds reported available`;
}

/**
 * Get warning explanation if capacity data is not fresh or unknown.
 */
export function getFreshnessWarning(freshness: FreshnessCategory): string | null {
  switch (freshness) {
    case 'UNKNOWN':
      return 'Current bed availability is unknown. Please confirm before travel.';
    case 'STALE':
      return 'Reported bed capacity is older than 2 hours and may have changed.';
    case 'AGING':
      return 'Reported bed capacity is over 30 minutes old.';
    case 'FRESH':
    default:
      return null;
  }
}
