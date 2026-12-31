import { cookies } from "next/headers";
import { db } from "@/lib/auth/db";
import { assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { verifyLoginPassword } from "@/lib/auth/password";
import {
  AuthFailure,
  SESSION_COOKIE,
  localSessionMs,
  sessionCookieOptions,
  signServerSession,
  serializeUser,
} from "@/lib/auth/server";
import { isUserConfiguredAdmin } from "@/lib/auth/subscription";
import { ensurePersonalWorkspace } from "@/lib/workspaces/workspace.service";
import type { DecodedIdToken } from "firebase-admin/auth";
import { recordFailure, recordSuccess, secondsUntilAllowed } from "@/lib/auth/login-throttle";

export const runtime = "nodejs";

// Bound both simultaneous scrypt work and repeated attempts across username,
// email and UID aliases. No password or user-supplied identifier is retained here.
const verifying = new Set<string>();
const MAX_CONCURRENT_CHECKS = 4;

function retryLogin(seconds: number) {
  const response = json({ error: `Please wait ${seconds} ${seconds === 1 ? "second" : "seconds"} before signing in again.` }, 429);
  response.headers.set("Retry-After", String(seconds));
  return response;
}

export async function POST(req: Request) {
  try {
    assertOrigin(req);
    const body = await readJson<{
      identifier?: string;
      email?: string;
      password?: string;
    }>(req);

    const name = body?.identifier || body?.email;
    const identifier = typeof name === "string" ? name.trim() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (!identifier || !password) return json({ error: "Username or email and password are required." }, 400);
    if (identifier.length > 254 || password.length > 4096) return json({ error: "Check your login details." }, 400);

    const localOnly = process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1";
    // Load the full subscription and trial state before serializing a session.
    const user = await db.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }, { firebaseUid: identifier }] },
      include: { settings: true },
    });

    if (!user?.passwordHash && !localOnly && identifier.includes("@")) {
      // Online identities are authenticated and rate-limited by Firebase.
      return json({ useFirebase: true }, 404);
    }

    const key = user?.passwordHash ? `user:${user.id}` : `unknown:${identifier}`;
    const waitSeconds = secondsUntilAllowed(key);
    if (waitSeconds > 0) return retryLogin(waitSeconds);
    if (!user?.passwordHash) {
      recordFailure(key);
      return json({ error: "Incorrect username or password." }, 401);
    }
    if (verifying.has(key) || verifying.size >= MAX_CONCURRENT_CHECKS) return retryLogin(1);
    verifying.add(key);
    try {
      if (!await verifyLoginPassword(password, user.passwordHash)) {
        recordFailure(key);
        return json({ error: "Incorrect username or password." }, 401);
      }
    } finally {
      verifying.delete(key);
    }
    recordSuccess(key);
    if (user.accountStatus !== "ACTIVE") return json({ error: "This account has been deactivated." }, 403);

    // A password change, deactivation or sign-out during verification wins.
    const signedInAt = new Date();
    const accepted = await db.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash, accountStatus: "ACTIVE", sessionsValidAfter: user.sessionsValidAfter },
      data: {
        lastLoginAt: signedInAt,
        // A local clock can move backwards between two sign-ins.
        ...(user.sessionsValidAfter && user.sessionsValidAfter > signedInAt ? { sessionsValidAfter: signedInAt } : {}),
      },
    });
    if (accepted.count !== 1) throw new AuthFailure(401, "Your account changed. Please sign in again.");

    // Ensure settings are loaded or created for this user
    let settings = user.settings;
    if (!settings) {
      settings = await db.userSettings.upsert({
        where: { userId: user.id },
        update: {},
        create: {
          userId: user.id,
          locale: "en",
          region: "GLOBAL",
          timezone: "UTC",
          currency: "USD",
          timeFormat: "24h",
          dateFormat: "YYYY-MM-DD",
        },
      });
    }
    user.settings = settings;

    // Ensure workspace
    try {
      await ensurePersonalWorkspace(user.id);
    } catch {
      throw new AuthFailure(503, "Your workspace could not be prepared. Please sign in again.");
    }

    const isAdmin = user.isAdmin === true || isUserConfiguredAdmin(user);

    // Create session claims
    const issued = Math.floor(signedInAt.getTime() / 1000);
    const claims: DecodedIdToken = {
      aud: "nexus-auth",
      auth_time: issued,
      email: user.email,
      email_verified: true,
      exp: issued + Math.floor(localSessionMs() / 1000),
      firebase: {
        identities: {},
        sign_in_provider: "password",
      },
      iat: issued,
      iss: "https://securetoken.google.com/nexus-auth",
      sub: user.firebaseUid || user.id,
      uid: user.firebaseUid || user.id,
      name: user.displayName || user.username || "User",
    };

    const cookie = signServerSession(claims, signedInAt.getTime());
    (await cookies()).set(SESSION_COOKIE, cookie, {
      ...sessionCookieOptions,
      maxAge: localSessionMs() / 1000,
    });

    const serialized = serializeUser(user, claims);

    // In the desktop app every owner is an admin, and a new person should land on their home screen,
    // not the admin panel (still reachable from the menu). The hosted site keeps sending admins there.
    const redirectUrl = localOnly ? "/app" : isAdmin ? "/karthik-nexusai" : "/app";

    return json({
      success: true,
      user: serialized,
      redirect: redirectUrl,
    });
  } catch (error) {
    return failure(error);
  }
}
