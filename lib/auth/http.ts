import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthFailure, getCurrentUser } from "./server";
import { WorkspaceAccessError } from "@/lib/workspaces/authorization";
import { PRODUCTION_ORIGIN, getServerOrigin } from "@/lib/config/site";

export function assertOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  // A local application has one known origin. Do not use the public site's
  // canonical origin validator to authorize a loopback-only request.
  if (process.env.NEXUS_CASE_DEMO === "1" || process.env.NEXUS_DESKTOP === "1") {
    const trusted = process.env.NEXUS_CASE_DEMO === "1"
      ? process.env.NEXUS_CASE_ORIGIN : process.env.APP_ORIGIN;
    if (!trusted || !/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(trusted) ||
        origin !== trusted || request.headers.get("sec-fetch-site") === "cross-site") {
      throw new AuthFailure(403, "Request could not be verified. Refresh and try again.");
    }
    return;
  }
  const reqOrigin = new URL(request.url).origin;
  const allowed = new Set<string>([reqOrigin, PRODUCTION_ORIGIN]);
  try {
    allowed.add(getServerOrigin());
  } catch {}
  if (process.env.APP_ORIGIN) {
    try { allowed.add(new URL(process.env.APP_ORIGIN).origin); } catch {}
  }
  if (process.env.APP_URL) {
    try { allowed.add(new URL(process.env.APP_URL).origin); } catch {}
  }
  if (process.env.NODE_ENV !== "production") {
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
    allowed.add("http://127.0.0.1:5174");
  }
  if (!allowed.has(origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AuthFailure(403, "Request could not be verified. Refresh and try again.");
  }
}
export async function readJson<T = unknown>(request: Request): Promise<T> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new AuthFailure(415, "Send a JSON request.");
  const raw = await request.text();
  if (raw.length > 20000) throw new AuthFailure(413, "Request is too large.");
  try { return JSON.parse(raw) as T; } catch { throw new AuthFailure(400, "Invalid request."); }
}
export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

import { SubscriptionAccessError, requireActiveSubscription } from "./subscription";

export function failure(error: unknown) {
  if (process.env.NODE_ENV !== "production") {
    console.error("[NEXUS API ERROR]", error);
  }
  if (error instanceof ZodError) {
    const firstMsg = error.errors[0]?.message;
    return json({ error: firstMsg || "Check the fields and try again." }, 400);
  }
  if (error instanceof SubscriptionAccessError) {
    return json({
      error: error.message,
      code: error.code,
      reason: error.reason,
      subscriptionStatus: error.subscriptionStatus,
      accessStatus: error.accessStatus,
    }, error.status);
  }
  if (error instanceof WorkspaceAccessError) return json({ error: error.message, code: error.code }, error.status);
  if (error instanceof AuthFailure) return json({ error: error.message }, error.status);
  if (error && typeof error === "object" && "statusCode" in error && typeof (error as { statusCode: unknown }).statusCode === "number") {
    const msg = "message" in error && typeof (error as { message: unknown }).message === "string" ? (error as { message: string }).message : "Request failed";
    return json({ error: msg }, (error as { statusCode: number }).statusCode);
  }
  return json({ error: "NEXUS could not complete your request. Please try again." }, 503);
}

export async function apiUser() {
  const user = await getCurrentUser();
  if (!user) throw new AuthFailure(401, "Your session has expired. Sign in again.");
  return user;
}

export async function apiUserWithSubscription() {
  const user = await apiUser();
  await requireActiveSubscription(user.id);
  return user;
}

export const requireApiUserWithSubscription = apiUserWithSubscription;
