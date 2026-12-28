import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { DecodedIdToken } from "firebase-admin/auth";
import type { Prisma } from "@prisma/client";
import { adminAuth } from "./admin";
import { db } from "./db";
import type { NexusUser } from "./types";
import { ensurePersonalWorkspace } from "@/lib/workspaces/workspace.service";
import { isDesktopApp, localSessionMs, renewServerSession, sessionEndedByAccount, signServerSession, verifyServerSession } from "./session-token.ts";
export { SESSION_MS, DESKTOP_SESSION_MS, SESSION_RENEW_AFTER_MS, SESSION_ABSOLUTE_MS, isDesktopApp, localSessionMs, signServerSession, verifyServerSession, renewServerSession, sessionEndedByAccount } from "./session-token.ts";
export const SESSION_COOKIE = "nexus_session";
export const sessionCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

/**
 * Desktop only: the one place a session is extended. Call it from a route handler (cookies cannot be
 * set while a page renders) AFTER the request has been accepted as signed in. When the NEXUS-signed
 * session is still valid and at least a day old, the person gets a fresh 30-day token and cookie.
 * Does nothing on the hosted site, for online (Firebase) sessions, or for an invalid session.
 */
export async function renewSessionIfDue(): Promise<boolean> {
  if (!isDesktopApp()) return false;
  const jar = await cookies();
  const current = jar.get(SESSION_COOKIE)?.value;
  const fresh = current ? renewServerSession(current) : null;
  if (!fresh) return false;
  jar.set(SESSION_COOKIE, fresh, { ...sessionCookieOptions, maxAge: localSessionMs() / 1000 });
  return true;
}

/**
 * Desktop only, called by Sign out before the cookie is emptied: every NEXUS-signed session of this
 * account issued up to now stops working, so a copy of the cookie is useless afterwards. Only a
 * request that is signed in right now can do this. The hosted site is left alone (signing out on one
 * device must not sign a person out on their others).
 */
export async function endSessionsOnSignOut(): Promise<void> {
  if (!isDesktopApp()) return;
  const user = await getCurrentUser();
  if (!user) return;
  await db.user.update({ where: { id: user.id }, data: { sessionsValidAfter: new Date() } });
}

/**
 * Desktop only, called right after a password change has ended the account's sessions: the browser
 * that just proved the current password gets a new session so that person stays signed in. Uses the
 * claims of the cookie this request arrived with, which the route has already accepted.
 */
export async function keepThisSessionAfterPasswordChange(): Promise<void> {
  if (!isDesktopApp()) return;
  const jar = await cookies();
  const current = jar.get(SESSION_COOKIE)?.value;
  const claims = current ? verifyServerSession(current) : null;
  if (!claims) return;
  jar.set(SESSION_COOKIE, signServerSession(claims), { ...sessionCookieOptions, maxAge: localSessionMs() / 1000 });
}

import { AuthFailure } from "./types.ts";
export { AuthFailure };
import { evaluateSubscription, isUserConfiguredAdmin } from "./subscription.ts";
import { RESERVED_EMAIL_MESSAGE, blocksProviderEmail } from "./reserved-identity.ts";

type LocalUser = Prisma.UserGetPayload<{ include: { settings: true } }>;
export function serializeUser(user: LocalUser, claims: DecodedIdToken): NexusUser {
  if (!user.settings) throw new AuthFailure(503, "NEXUS could not load your profile.");
  const { locale, region, timezone, currency, timeFormat, dateFormat, reduceMotion, neuralAnimationLevel, soundEnabled, emailNotifications, approvalNotifications, taskNotifications } = user.settings;
  const evaluation = evaluateSubscription(user);
  const isAdmin = user.isAdmin === true || isUserConfiguredAdmin(user);

  return {
    id: user.id,
    firebaseUid: user.firebaseUid,
    email: user.email,
    displayName: user.displayName,
    firstName: user.firstName,
    lastName: user.lastName,
    emailVerified: claims.email_verified === true,
    settings: { locale, region, timezone, currency, timeFormat, dateFormat, reduceMotion, neuralAnimationLevel, soundEnabled, emailNotifications, approvalNotifications, taskNotifications },
    accessStatus: evaluation.accessStatus,
    subscriptionStatus: evaluation.subscriptionStatus,
    subscriptionStartedAt: evaluation.subscriptionStartedAt ? evaluation.subscriptionStartedAt.toISOString() : null,
    subscriptionExpiresAt: evaluation.subscriptionExpiresAt ? evaluation.subscriptionExpiresAt.toISOString() : null,
    subscriptionPlan: evaluation.subscriptionPlan,
    daysRemaining: evaluation.daysRemaining,
    isSubscriptionValid: evaluation.isAllowed,
    hasActiveSubscription: evaluation.isAllowed,
    effectiveStatus: evaluation.effectiveStatus,
    trialStatus: evaluation.trialStatus,
    trialStartedAt: evaluation.trialStartedAt ? evaluation.trialStartedAt.toISOString() : null,
    trialEndsAt: evaluation.trialEndsAt ? evaluation.trialEndsAt.toISOString() : null,
    trialSecondsRemaining: evaluation.trialSecondsRemaining,
    lockReason: evaluation.lockReason,
    isAdmin,
    username: ((user as Record<string, unknown>).username as string | null) || null,
    stripeCustomerId: user.stripeCustomerId ?? null,
    stripeSubscriptionId: user.stripeSubscriptionId ?? null,
    stripeCancelAtPeriodEnd: Boolean(user.stripeCancelAtPeriodEnd),
  };
}
export async function syncIdentity(claims: DecodedIdToken) {
  const allowedProviders = ["password", "google.com"];
  if (!claims.email || !allowedProviders.includes(claims.firebase.sign_in_provider)) throw new AuthFailure(403, "Sign in with your email, password, or Google.");
  if ((process.env.NODE_ENV === "production" || process.env.AUTH_REQUIRE_VERIFIED_EMAIL === "true") && !claims.email_verified) throw new AuthFailure(403, "Verify your email before signing in.");
  
  const isCandidateAdmin =
    claims.admin === true ||
    claims.role === "admin" ||
    claims.isAdmin === true ||
    isUserConfiguredAdmin({
      email: claims.email,
      firebaseUid: claims.uid,
      claims: claims as unknown as Record<string, unknown>,
    });

  const now = new Date();
  const trialDurationMs = 72 * 60 * 60 * 1000; // Exactly 72 hours
  const trialEndsAt = new Date(now.getTime() + trialDurationMs);
  const adminExpiry = new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000);

  // A verified provider UID is the only linking key. An email collision must
  // be reconciled explicitly by an operator, even for a verified mailbox.
  const existing = await db.user.findUnique({
    where: { firebaseUid: claims.uid },
    include: { settings: true },
  });
  if (existing?.accountStatus && existing.accountStatus !== "ACTIVE") {
    throw new AuthFailure(403, "This account is unavailable.");
  }
  if (existing?.email !== claims.email) {
    const collision = await db.user.findUnique({ where: { email: claims.email }, select: { id: true } });
    if (collision) throw new AuthFailure(409, "This sign-in cannot be linked automatically. Contact your administrator.");
  }
  if (!existing && isDesktopApp()) {
    throw new AuthFailure(403, "This NEXUS belongs to its owner on this computer. Sign in with your NEXUS username and password.");
  }
  // The Owner's email is reserved: a new account, or an email change, may only take it when the
  // sign-in provider has verified the inbox. An account that already has it is not affected.
  if (blocksProviderEmail({ newEmail: claims.email, currentEmail: existing?.email ?? null, verified: claims.email_verified === true })) {
    throw new AuthFailure(403, RESERVED_EMAIL_MESSAGE);
  }

  if (existing && existing.email !== claims.email && !claims.email_verified) {
    throw new AuthFailure(403, "Verify your changed address before signing in.");
  }
  let user: LocalUser;
  if (existing) {
    user = await db.user.update({
      where: { id: existing.id },
      data: {
        email: claims.email,
        displayName: existing.displayName || (typeof claims.name === "string" ? claims.name.slice(0, 80) : null),
        lastLoginAt: now,
        ...(isCandidateAdmin
          ? {
              isAdmin: true,
              accessStatus: existing.accessStatus === "BANNED" || existing.accessStatus === "SUSPENDED" ? existing.accessStatus : "ACTIVE",
              subscriptionStatus: existing.subscriptionStatus === "REVOKED" ? existing.subscriptionStatus : "ACTIVE",
              subscriptionExpiresAt: existing.subscriptionExpiresAt && existing.subscriptionExpiresAt > now ? existing.subscriptionExpiresAt : adminExpiry,
            }
          : {}),
        settings: { upsert: { create: {}, update: {} } },
      },
      include: { settings: true },
    });
  } else {
    user = await db.user.create({
      data: {
        firebaseUid: claims.uid,
        email: claims.email,
        displayName: typeof claims.name === "string" ? claims.name.slice(0, 80) : null,
        lastLoginAt: now,
        accessStatus: isCandidateAdmin ? "ACTIVE" : "PENDING_APPROVAL",
        subscriptionStatus: isCandidateAdmin ? "ACTIVE" : "INACTIVE",
        subscriptionStartedAt: isCandidateAdmin ? now : null,
        subscriptionExpiresAt: isCandidateAdmin ? adminExpiry : null,
        subscriptionPlan: isCandidateAdmin ? "ENTERPRISE_ADMIN" : null,
        trialStartedAt: isCandidateAdmin ? null : now,
        trialEndsAt: isCandidateAdmin ? null : trialEndsAt,
        isAdmin: isCandidateAdmin,
        settings: { create: {} },
      },
      include: { settings: true },
    });
  }

  if (user.accountStatus !== "ACTIVE") throw new AuthFailure(403, "This account is unavailable.");
  try { await ensurePersonalWorkspace(user.id); } catch (e) { console.error("[WORKSPACE] Initialization warning:", e); }
  return serializeUser(user, claims);
}
export async function getCurrentUser(checkRevoked = true): Promise<NexusUser | null> {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  let claims: DecodedIdToken | null = null;
  // A session signed with this installation's own secret is trusted; an online (Firebase) session is
  // only trusted for the exact account it belongs to when running as the desktop app.
  let localSession = false;
  if (cookie.startsWith("nx_")) {
    claims = verifyServerSession(cookie);
    if (!claims) return null;
    localSession = true;
  } else {
    if (process.env.NEXUS_CASE_DEMO === "1") return null;
    try { claims = await adminAuth().verifySessionCookie(cookie, checkRevoked); }
    catch (error) {
      const code = (error as { code?: string }).code;
      if (code && ["auth/session-cookie-expired", "auth/session-cookie-revoked", "auth/argument-error", "auth/invalid-session-cookie", "auth/user-disabled", "auth/user-not-found"].includes(code)) return null;
      claims = verifyServerSession(cookie);
      if (!claims) return null;
      localSession = true;
    }
  }
  if (!claims) return null;
  if ((process.env.NODE_ENV === "production" || process.env.AUTH_REQUIRE_VERIFIED_EMAIL === "true") && !claims.email_verified) return null;
  let user: LocalUser | null;
  try {
    user = await db.user.findUnique({
      where: { firebaseUid: claims.uid },
      include: { settings: true },
    });
  } catch {
    throw new AuthFailure(503, "NEXUS could not load your profile.");
  }
  if (!user || user.accountStatus !== "ACTIVE") return null;
  // The password was changed, or Sign out was pressed, after this session was issued.
  if (localSession && sessionEndedByAccount(claims, user.sessionsValidAfter)) return null;
  return serializeUser(user, claims);
}
export const requireUser = cache(async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect(`/login${(await cookies()).has(SESSION_COOKIE) ? "?expired=1" : ""}`);
  try { await ensurePersonalWorkspace(user.id); } catch (e) { console.error("[WORKSPACE] Initialization warning:", e); }
  return user;
});
