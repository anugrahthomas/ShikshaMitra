/**
 * Tiny in-memory attempt limiter: at most `limit` attempts per `windowMs`
 * for one key (e.g. one IP + one meeting code). Pure, no I/O, so it is
 * unit-testable without a server. Stale entries are dropped lazily when
 * their window has passed; the map only ever holds keys seen inside the
 * current window.
 *
 * This protects routes the gateway rate limiter never sees — direct
 * access to this service's port — such as POST /:code/verify-password,
 * where unlimited guesses would brute-force the meeting password.
 */
export interface AttemptLimiter {
  /** Record an attempt for `key`; false when the limit is already hit. */
  allow(key: string, now?: number): boolean;
}

export function createAttemptLimiter(limit: number, windowMs: number): AttemptLimiter {
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return {
    allow(key: string, now: number = Date.now()): boolean {
      const entry = attempts.get(key);
      if (!entry || now >= entry.resetAt) {
        attempts.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      if (entry.count >= limit) return false;
      entry.count += 1;
      return true;
    },
  };
}
