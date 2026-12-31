import crypto from "node:crypto";
import type { DecodedIdToken } from "firebase-admin/auth";

/**
 * The NEXUS-signed session token ("nx_<claims>.<signature>") and how long it lasts.
 * Kept free of Next.js and database imports so it can be tested on its own (npm run test:security).
 *
 *  - Hosted site: 5 days from sign-in, never extended.
 *  - Desktop app: 30 days, and using NEXUS moves the 30 days forward (see renewServerSession).
 *    So a person stays signed in on their own computer unless they leave NEXUS unopened for 30 days
 *    or press Sign out.
 *  - Hard limit: no session lasts past 180 days from the day the person typed their password,
 *    however often it is used. After that they sign in again.
 *  - Changing the password or pressing Sign out ends the sessions issued before that moment
 *    (see sessionEndedByAccount).
 */
export const SESSION_MS = 5 * 24 * 60 * 60 * 1000;
export const DESKTOP_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
/** A desktop session is only re-issued once it is at least this old, so it happens about once a day. */
export const SESSION_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;
/** Counted from the original sign-in (auth_time). Re-issuing a session never moves this. */
export const SESSION_ABSOLUTE_MS = 180 * 24 * 60 * 60 * 1000;

/** True inside the NEXUS desktop app (desktop/lib/server.js sets NEXUS_DESKTOP=1). */
export function isDesktopApp(): boolean {
  return process.env.NEXUS_DESKTOP === "1";
}

/** How long a NEXUS-signed session (token and cookie) lasts where this server is running. */
export function localSessionMs(): number {
  return isDesktopApp() ? DESKTOP_SESSION_MS : SESSION_MS;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET is not configured. Set SESSION_SECRET in environment.");
  }
  return secret;
}

export function signServerSession(claims: DecodedIdToken, nowMs: number = Date.now()): string {
  return issueSession(claims, nowMs, nowMs);
}

function issueSession(claims: DecodedIdToken, nowMs: number, sessionStartedMs: number): string {
  const now = Math.floor(nowMs / 1000);
  const authTime = typeof claims.auth_time === "number" && claims.auth_time > 0 ? claims.auth_time : now;
  const payload = {
    uid: claims.uid,
    sub: claims.uid,
    email: claims.email,
    name: claims.name || null,
    email_verified: claims.email_verified === true,
    auth_time: authTime,
    // Never past the hard limit, counted from the original sign-in.
    exp: Math.min(now + Math.floor(localSessionMs() / 1000), authTime + Math.floor(SESSION_ABSOLUTE_MS / 1000)),
    iat: now,
    // Keep the initial credential check across automatic renewals, including
    // a renewal that races with Sign out or a password change.
    sessionStartedMs,
    firebase: claims.firebase || { sign_in_provider: "password" }
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", getSessionSecret()).update(body).digest("base64url");
  return `nx_${body}.${signature}`;
}

export function verifyServerSession(token: string, nowMs: number = Date.now()): DecodedIdToken | null {
  if (!token.startsWith("nx_")) return null;
  const raw = token.slice(3);
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  try {
    const expected = crypto.createHmac("sha256", getSessionSecret()).update(body).digest("base64url");
    if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
    // Every token NEXUS signs carries an expiry. One without it is refused, not treated as endless.
    if (!payload || typeof payload !== "object" || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    if (payload.exp <= Math.floor(nowMs / 1000)) return null;
    if (typeof payload.uid !== "string" || !payload.uid || !Number.isFinite(payload.iat)) return null;
    return payload as DecodedIdToken;
  } catch {
    return null;
  }
}

/**
 * Desktop only. Returns a fresh 30-day token for a session that is still valid and at least a day
 * old; otherwise null (nothing to do). An expired, tampered or foreign token is never renewed: it
 * must pass verifyServerSession first. The original sign-in time (auth_time) is kept, and nothing is
 * re-issued once 180 days have passed since then (the new token also never runs past that day).
 */
export function renewServerSession(token: string, nowMs: number = Date.now()): string | null {
  if (!isDesktopApp()) return null;
  const claims = verifyServerSession(token, nowMs);
  if (!claims) return null;
  if (typeof claims.iat !== "number" || typeof claims.exp !== "number") return null;
  if (typeof claims.auth_time !== "number" || claims.auth_time <= 0) return null;
  if (nowMs - claims.auth_time * 1000 >= SESSION_ABSOLUTE_MS) return null;
  if (nowMs - claims.iat * 1000 < SESSION_RENEW_AFTER_MS) return null;
  const started = typeof claims.sessionStartedMs === "number" ? claims.sessionStartedMs : claims.iat * 1000;
  return issueSession(claims, nowMs, started);
}

/**
 * True when the account ended its sessions (password changed, or Sign out pressed) after this token
 * was issued. `sessionsValidAfter` is the moment stored on the User row; empty means nothing was ever
 * ended, so sessions from before this check existed keep working until they expire.
 * Use whole-second issue time only for older tokens without a precise start time.
 */
export function sessionEndedByAccount(claims: { iat?: unknown; sessionStartedMs?: unknown }, sessionsValidAfter: Date | null | undefined): boolean {
  if (!sessionsValidAfter) return false;
  const cutoff = new Date(sessionsValidAfter).getTime();
  if (!Number.isFinite(cutoff)) return false;
  if (typeof claims.sessionStartedMs === "number") return claims.sessionStartedMs < cutoff;
  return typeof claims.iat !== "number" || claims.iat < Math.floor(cutoff / 1000);
}
