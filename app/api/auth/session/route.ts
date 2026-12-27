import { cookies } from "next/headers";
import { adminAuth } from "@/lib/auth/admin";
import { AuthFailure, SESSION_COOKIE, SESSION_MS, endSessionsOnSignOut, localSessionMs, sessionCookieOptions, syncIdentity, signServerSession } from "@/lib/auth/server";
import { assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { sessionSchema } from "@/lib/auth/validation";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertOrigin(request);
    if (process.env.NEXUS_CASE_DEMO === "1") throw new AuthFailure(403, "Online sign-in is disabled in demo mode.");
    const { idToken } = sessionSchema.parse(await readJson(request));
    let claims;
    try {
      claims = await adminAuth().verifyIdToken(idToken, true);
    } catch (error) {
      const code = (error as { code?: string }).code;
      throw new AuthFailure(
        code?.startsWith("auth/") && !["auth/internal-error", "auth/invalid-credential"].includes(code) ? 401 : 503,
        code?.startsWith("auth/") ? "Sign in again to establish a secure session." : "Authentication service is temporarily unavailable."
      );
    }
    if (Math.abs(Date.now() / 1000 - claims.auth_time) > 300) throw new AuthFailure(401, "Sign in again to establish a secure session.");
    const user = await syncIdentity(claims);
    let cookie: string;
    try {
      cookie = await adminAuth().createSessionCookie(idToken, { expiresIn: SESSION_MS });
    } catch {
      cookie = signServerSession(claims);
    }
    // An online (Firebase) session keeps its 5 days; a NEXUS-signed one lasts as long as its token.
    const maxAgeMs = cookie.startsWith("nx_") ? localSessionMs() : SESSION_MS;
    (await cookies()).set(SESSION_COOKIE, cookie, { ...sessionCookieOptions, maxAge: maxAgeMs / 1000 });
    return json({ user });
  } catch (error) { return failure(error); }
}
export async function DELETE(request: Request) {
  try {
    assertOrigin(request);
    // Desktop: also end the session itself, so a copy of the cookie stops working. If that cannot be
    // saved, the person is still signed out here: the cookie is always emptied.
    try { await endSessionsOnSignOut(); } catch (error) { console.error("[AUTH] Sign-out could not end the stored session:", error instanceof Error ? error.message : "unknown error"); }
    (await cookies()).set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
    return json({ ok: true, localOnly: process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1" });
  }
  catch (error) { return failure(error); }
}
