import { NextResponse, type NextRequest } from "next/server";
import { blockedProductRoute } from "./lib/nexus/product-profile";

/**
 * Desktop-only request guard. The NEXUS server on a person's computer must only answer its own
 * window. This stops two things a web page in their browser could try:
 *  - DNS rebinding (a site that makes its own name point at this computer): the Host must be
 *    localhost or 127.0.0.1 on NEXUS's own port, nothing else;
 *  - cross-site writes: anything that changes data must come from NEXUS itself, not another site.
 * The hosted website is not affected (NEXUS_DESKTOP is only set by the desktop app).
 */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Pages a sign-in provider (Google, Microsoft, Instagram...) sends the browser back to. */
const CROSS_SITE_PATHS = ["/api/connectors/oauth/callback", "/api/nexus/connectors/oauth/callback", "/oauth/done"];

function refuse(reason: string) {
  return new NextResponse(JSON.stringify({ error: "Request could not be verified.", reason }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function allowedHosts(port: string): Set<string> {
  return new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
}

/** Pure check, exported for tests. Returns a reason when the request must be refused. */
export function desktopGuard(input: { method: string; host: string | null; origin: string | null; secFetchSite: string | null; port: string; path?: string }): string | null {
  const hosts = allowedHosts(input.port);
  if (!input.host || !hosts.has(input.host.toLowerCase())) return "host";
  if (SAFE_METHODS.has(input.method.toUpperCase())) {
    // Another website may only bring the person back to the sign-in return pages. This stops a web
    // page from quietly calling any other NEXUS address in the person's browser.
    if (input.secFetchSite === "cross-site" && !CROSS_SITE_PATHS.some((p) => (input.path || "").startsWith(p))) return "site";
    return null;
  }
  if (input.secFetchSite && input.secFetchSite !== "same-origin" && input.secFetchSite !== "none") return "site";
  if (input.origin) {
    const ok = [...hosts].some((h) => input.origin === `http://${h}`);
    if (!ok) return "origin";
  }
  return null;
}

export function proxy(request: NextRequest) {
  const port = process.env.PORT || "";
  const local = process.env.NEXUS_DESKTOP === "1" || process.env.NEXUS_CASE_DEMO === "1";
  if (local && !port) return refuse("port");
  if (process.env.NEXUS_HOSTED === "1" && !SAFE_METHODS.has(request.method)) {
    // Browsers supply Origin for writes. Signed server-to-server callbacks
    // are verified by their handlers and do not carry browser headers.
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if ((origin && origin !== process.env.APP_ORIGIN) || (site && site !== "same-origin" && site !== "none")) {
      return refuse("origin");
    }
  }
  const reason = local ? desktopGuard({
    method: request.method,
    host: request.headers.get("host"),
    origin: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    port,
    path: request.nextUrl.pathname,
  }) : null;
  if (reason) return refuse(reason);
  if (blockedProductRoute(request.nextUrl.pathname)) {
    return new NextResponse("This feature is not available in this product profile.", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
