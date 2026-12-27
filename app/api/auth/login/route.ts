import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/auth/db";
import { assertOrigin, failure, readJson } from "@/lib/auth/http";
import { verifyPassword } from "@/lib/auth/password";
import {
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

    if (!identifier || !password) {
      return NextResponse.json(
        { error: "Username or email and password are required." },
        { status: 400 }
      );
    }

    // Desktop only: on the hosted site a name-based pause would let a stranger lock someone out.
    const throttled = process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1";
    const waitSeconds = throttled ? secondsUntilAllowed(identifier) : 0;
    if (waitSeconds > 0) {
      return NextResponse.json(
        { error: `Too many wrong passwords. Try again in ${waitSeconds < 60 ? `${waitSeconds} seconds` : `${Math.ceil(waitSeconds / 60)} minutes`}.` },
        { status: 429, headers: { "Retry-After": String(waitSeconds) } }
      );
    }

    // Load the full subscription and trial state before serializing a session.
    const user = await db.user.findFirst({
      where: { OR: [{ username: identifier }, { email: identifier }, { firebaseUid: identifier }] },
      include: { settings: true },
    });

    if (!user || !user.passwordHash) {
      // In the desktop app every account lives on this computer, so an unknown name is simply wrong
      // (and gets the same answer as a wrong password, so names can't be discovered by guessing).
      if (throttled) {
        recordFailure(identifier);
        return NextResponse.json({ error: "Incorrect username or password." }, { status: 401 });
      }
      // Not a local password user — signal client to attempt Firebase Auth if it's an email
      return NextResponse.json({ useFirebase: true }, { status: 404 });
    }

    // Verify password against stored hash
    const isValid = verifyPassword(password, user.passwordHash);
    if (!isValid) {
      if (throttled) recordFailure(identifier);
      return NextResponse.json(
        { error: "Incorrect username or password." },
        { status: 401 }
      );
    }

    recordSuccess(identifier);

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

    // Check account status
    if (user.accountStatus !== "ACTIVE") {
      return NextResponse.json(
        { error: "This account has been deactivated." },
        { status: 403 }
      );
    }

    // Update lastLoginAt
    await db.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    // If this computer's clock was moved back after a password change or Sign out, the stored
    // "sessions valid after" moment is in the future and would refuse the session made below.
    // The password has just been checked, so bring that moment back to now.
    const signedInAt = new Date();
    await db.user.updateMany({
      where: { id: user.id, sessionsValidAfter: { gt: signedInAt } },
      data: { sessionsValidAfter: signedInAt },
    });

    // Ensure workspace
    try {
      await ensurePersonalWorkspace(user.id);
    } catch (e) {
      console.warn("[WORKSPACE] Workspace initialization warning:", e);
    }

    const isAdmin = user.isAdmin === true || isUserConfiguredAdmin(user);

    // Create session claims
    const claims: DecodedIdToken = {
      aud: "nexus-auth",
      auth_time: Math.floor(Date.now() / 1000),
      email: user.email,
      email_verified: true,
      exp: Math.floor(Date.now() / 1000) + Math.floor(localSessionMs() / 1000),
      firebase: {
        identities: {},
        sign_in_provider: "password",
      },
      iat: Math.floor(Date.now() / 1000),
      iss: "https://securetoken.google.com/nexus-auth",
      sub: user.firebaseUid || user.id,
      uid: user.firebaseUid || user.id,
      name: user.displayName || user.username || "User",
    };

    const cookie = signServerSession(claims);
    (await cookies()).set(SESSION_COOKIE, cookie, {
      ...sessionCookieOptions,
      maxAge: localSessionMs() / 1000,
    });

    const serialized = serializeUser(user, claims);

    // In the desktop app every owner is an admin, and a new person should land on their home screen,
    // not the admin panel (still reachable from the menu). The hosted site keeps sending admins there.
    const redirectUrl = throttled ? "/app" : isAdmin ? "/karthik-nexusai" : "/app";

    return NextResponse.json({
      success: true,
      user: serialized,
      redirect: redirectUrl,
    });
  } catch (error) {
    return failure(error);
  }
}
