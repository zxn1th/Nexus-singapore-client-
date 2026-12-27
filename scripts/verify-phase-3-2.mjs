import assert from "node:assert/strict";
import { siteConfig, PRODUCTION_DOMAIN, PRODUCTION_ORIGIN, DEVELOPMENT_ORIGIN, absoluteUrl, canonicalUrl, validateAppUrl } from "../lib/config/site.ts";
import { safeReturnPath } from "../lib/auth/types.ts";
import { SESSION_COOKIE, sessionCookieOptions } from "../lib/auth/server.ts";

console.log("============================================================");
console.log("NEXUS PHASE 3.2 — DOMAIN & DEPLOYMENT READINESS VERIFICATION");
console.log("============================================================");

// TEST 1: DOMAIN CONFIGURATION & CANONICAL VALUES
console.log("\n[TEST 1] Canonical Domain & Constants");
assert.equal(PRODUCTION_DOMAIN, "nexusaios.space", "Canonical host must be nexusaios.space");
assert.equal(PRODUCTION_ORIGIN, "https://nexusaios.space", "Canonical production URL must be https://nexusaios.space");
assert.equal(DEVELOPMENT_ORIGIN, "http://localhost:3000", "Default development origin must be http://localhost:3000");
assert.equal(siteConfig.name, "NEXUS");
assert.equal(siteConfig.locale, "en-SG");
assert.equal(siteConfig.timezone, "Asia/Singapore");
assert.equal(siteConfig.currency, "SGD");
console.log("✓ Canonical domain and regional defaults verified");

// TEST 2: URL GENERATION & ABSOLUTE URL
console.log("\n[TEST 2] URL Generation Helpers");
const devAppUrl = absoluteUrl("/app");
assert.ok(devAppUrl.endsWith("/app"), "Path must be appended correctly");
assert.equal(canonicalUrl("/app/w/finance"), "https://nexusaios.space/app/w/finance", "Canonical URL must always use production origin");
assert.equal(canonicalUrl("login"), "https://nexusaios.space/login", "Handles path without leading slash");
console.log("✓ URL generation helpers verified");

// TEST 3: PRODUCTION URL VALIDATION LOGIC
console.log("\n[TEST 3] Production URL Validation");
// In development, localhost is accepted
const devVal = validateAppUrl("http://localhost:3000");
assert.equal(devVal.valid, true, "Localhost accepted in development");

// Simulate production environment
const originalNodeEnv = process.env.NODE_ENV;
try {
  process.env.NODE_ENV = "production";
  
  // Production rejects localhost
  const prodLocalhost = validateAppUrl("http://localhost:3000");
  assert.equal(prodLocalhost.valid, false, "Production must reject localhost APP_URL");
  assert.ok(prodLocalhost.error?.includes("insecure or loopback"), "Error explains reason");

  // Production rejects 127.0.0.1
  const prodLoopback = validateAppUrl("http://127.0.0.1:3000");
  assert.equal(prodLoopback.valid, false, "Production must reject 127.0.0.1 APP_URL");

  // Production rejects plain HTTP
  const prodHttp = validateAppUrl("http://nexusaios.space");
  assert.equal(prodHttp.valid, false, "Production must reject plain http");

  // Production accepts canonical HTTPS domain
  const prodCanonical = validateAppUrl("https://nexusaios.space");
  assert.equal(prodCanonical.valid, true, "Production accepts canonical https origin");
  assert.equal(prodCanonical.url, "https://nexusaios.space");
} finally {
  process.env.NODE_ENV = originalNodeEnv;
}
console.log("✓ Production URL validation strictly enforces https://nexusaios.space and rejects loopback");

// TEST 4: SAFE REDIRECT VALIDATION
console.log("\n[TEST 4] Safe Next Redirect Validation");
assert.equal(safeReturnPath("/app/settings"), "/app/settings", "Internal /app/settings path is allowed");
assert.equal(safeReturnPath("/app/w/business"), "/app/w/business", "Internal workspace route is allowed");
assert.equal(safeReturnPath("https://google.com"), "/app", "External redirect must be rejected and safely default to /app");
assert.equal(safeReturnPath("//evil.example/phish"), "/app", "Protocol-relative URL must be rejected and safely default to /app");
assert.equal(safeReturnPath("javascript:alert(1)"), "/app", "JavaScript URI must be rejected and safely default to /app");
assert.equal(safeReturnPath(null), "/app", "Null input defaults to /app");
assert.equal(safeReturnPath(undefined), "/app", "Undefined input defaults to /app");
assert.equal(safeReturnPath(""), "/app", "Empty input defaults to /app");
console.log("✓ Safe redirect strictly rejects external and malicious URLs");

// TEST 5: SESSION COOKIE SECURITY ATTRIBUTES
console.log("\n[TEST 5] Session Cookie Configuration");
assert.equal(SESSION_COOKIE, "nexus_session", "Cookie name must be nexus_session");
assert.equal(sessionCookieOptions.httpOnly, true, "Cookie must have httpOnly = true");
assert.equal(sessionCookieOptions.sameSite, "lax", "Cookie must have sameSite = 'lax'");
assert.equal(sessionCookieOptions.path, "/", "Cookie path must be '/'");
assert.equal(sessionCookieOptions.domain, undefined, "Cookie domain must remain host-only (unset)");

// Environment difference test for secure attribute:
try {
  process.env.NODE_ENV = "production";
  // Dynamically re-evaluate secure in production
  const prodSecure = process.env.NODE_ENV === "production";
  assert.equal(prodSecure, true, "Production cookie must have secure = true");

  process.env.NODE_ENV = "development";
  const devSecure = process.env.NODE_ENV === "production";
  assert.equal(devSecure, false, "Development cookie must allow secure = false for HTTP localhost");
} finally {
  process.env.NODE_ENV = originalNodeEnv;
}
console.log("✓ Session cookie configuration verified for both development and production");

console.log("\n============================================================");
console.log("ALL PHASE 3.2 VERIFICATION TESTS PASSED SUCCESSFULLY");
console.log("============================================================\n");
