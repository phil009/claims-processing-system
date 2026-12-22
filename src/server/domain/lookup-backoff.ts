const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 6 * 60 * 60_000;

/**
 * When to try a failed name lookup again: a minute after the first failure, doubling each time, and
 * never more than six hours apart. Staff can still ask for one at any time.
 */
export function nextLookupAt(failedAttempts: number, now: Date): Date {
  const doublings = Math.max(0, Math.min(failedAttempts - 1, 30));
  const wait = Math.min(FIRST_WAIT_MS * 2 ** doublings, LONGEST_WAIT_MS);
  return new Date(now.getTime() + wait);
}
