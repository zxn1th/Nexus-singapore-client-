/**
 * Slows down password guessing. After a few wrong passwords for the same name, sign-in for that name
 * is paused, and the pause doubles each time it is hit again (up to 15 minutes). Kept in memory:
 * restarting NEXUS clears it, which is fine for a single-computer app.
 */

const FREE_ATTEMPTS = 5;
const FIRST_PAUSE_MS = 30_000;
const MAX_PAUSE_MS = 15 * 60_000;
const FORGET_AFTER_MS = 60 * 60_000;
const MAX_TRACKED = 2_000;

interface Entry {
  failures: number;
  pausedUntil: number;
  lastFailureAt: number;
}

const entries = new Map<string, Entry>();

function keyFor(identifier: string): string {
  return identifier.trim().toLowerCase().slice(0, 200);
}

/** Seconds the caller must wait before trying this name again; 0 when sign-in may go ahead. */
export function secondsUntilAllowed(identifier: string, now = Date.now()): number {
  const entry = entries.get(keyFor(identifier));
  if (!entry) return 0;
  if (now - entry.lastFailureAt > FORGET_AFTER_MS) {
    entries.delete(keyFor(identifier));
    return 0;
  }
  return entry.pausedUntil > now ? Math.ceil((entry.pausedUntil - now) / 1000) : 0;
}

export function recordFailure(identifier: string, now = Date.now()): void {
  const key = keyFor(identifier);
  if (!entries.has(key) && entries.size >= MAX_TRACKED) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  const previous = entries.get(key);
  const failures = (previous && now - previous.lastFailureAt <= FORGET_AFTER_MS ? previous.failures : 0) + 1;
  const over = failures - FREE_ATTEMPTS;
  const pause = over >= 0 ? Math.min(FIRST_PAUSE_MS * 2 ** over, MAX_PAUSE_MS) : 0;
  entries.set(key, { failures, pausedUntil: pause ? now + pause : 0, lastFailureAt: now });
}

export function recordSuccess(identifier: string): void {
  entries.delete(keyFor(identifier));
}

/** For tests. */
export function resetLoginThrottle(): void {
  entries.clear();
}
