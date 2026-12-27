/**
 * Basic in-memory rate protection for NEXUS commands (Section 66 & 67)
 * Prevents accidental double submissions and rapid command spamming.
 */

const userLastCommandMap = new Map<string, number>();

export function checkCommandRateLimit(userId: string): { allowed: boolean; retryAfterMs?: number } {
  const now = Date.now();
  const lastTime = userLastCommandMap.get(userId);

  if (lastTime && now - lastTime < 600) {
    // 600ms cooldown to block accidental double clicks
    return { allowed: false, retryAfterMs: 600 - (now - lastTime) };
  }

  userLastCommandMap.set(userId, now);

  // Clean old entries periodically
  if (userLastCommandMap.size > 1000) {
    for (const [uid, timestamp] of userLastCommandMap.entries()) {
      if (now - timestamp > 60000) {
        userLastCommandMap.delete(uid);
      }
    }
  }

  return { allowed: true };
}

const windowHits = new Map<string, number[]>();

/**
 * At most `max` calls per `windowMs` for one key (e.g. "setup-ask:<userId>"), in memory.
 * Used for calls that spend the user's AI or connector quota.
 */
export function checkWindowRateLimit(key: string, max: number, windowMs: number): { allowed: boolean; retryAfterMs?: number } {
  const now = Date.now();
  const recent = (windowHits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    windowHits.set(key, recent);
    return { allowed: false, retryAfterMs: windowMs - (now - recent[0]) };
  }
  windowHits.set(key, [...recent, now]);
  if (windowHits.size > 5000) {
    for (const [k, hits] of windowHits.entries()) if (hits.every((t) => now - t >= windowMs)) windowHits.delete(k);
  }
  return { allowed: true };
}

/** A plain "slow down" message for a refused call. */
export function rateLimitMessage(retryAfterMs = 60000): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60000));
  return `That's a lot of requests in a short time. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
