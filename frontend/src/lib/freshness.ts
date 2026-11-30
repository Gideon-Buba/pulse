/**
 * How fresh an update is. TWG updates are due fortnightly, so anything older
 * than STALE_AFTER_DAYS is overdue. Shared so the Workstreams and Initiatives
 * pages flag exactly the same things.
 */
export const STALE_AFTER_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from a YYYY-MM-DD date to now (local time). Negative if the date is ahead. */
export function daysSince(isoDate: string, now: number = Date.now()): number {
  return Math.floor((now - new Date(`${isoDate}T00:00:00`).getTime()) / DAY_MS);
}

export function isOverdue(days: number | null): boolean {
  return days === null || days > STALE_AFTER_DAYS;
}

export function agoLabel(days: number): string {
  // A date ahead of today is possible: updates filed before migration 008
  // carried a hand-picked meeting date, which could be in the future.
  if (days < 0) return `dated ${-days} day${days === -1 ? '' : 's'} ahead`;
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}
