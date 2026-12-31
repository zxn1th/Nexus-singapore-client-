// Checks the November 2026 security fixes without a network. Only the last check uses a database,
// and that is a throwaway one in the temp folder (SYNTHETIC account), never prisma/nexus.db:
//   - web addresses the AI opens must be public, redirects are re-checked, data-carrying addresses need approval
//   - the desktop request guard (Host allowlist, no cross-site writes)
//   - password-guess throttling
//   - OAuth state can't be hand-written or replayed; return paths stay inside the app
//   - files made by NEXUS get safe names
//   - sign-in sessions: 30 days and kept alive by use in the desktop app, 5 days on the hosted site,
//     never past 180 days, and ended by a password change or Sign out
//   - one password rule (8 characters or more) for first-run setup and for changing the password
//   npm run test:security
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||= "security-test-key-0123456789abcdef0123456789abcdef";
process.env.SESSION_SECRET = "security-test-session-secret-not-a-real-one";
// Set before anything is imported, so no module here can ever open the real database.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-security-test-"));
const TEST_DB = path.join(TMP, "test.db");
process.env.DATABASE_URL = `file:${TEST_DB.replace(/\\/g, "/")}`;

const safeUrl = await import("../lib/nexus/connectors/core/safe-url.ts");
const { desktopGuard } = await import("../proxy.ts");
const throttle = await import("../lib/auth/login-throttle.ts");
const crypto = await import("../lib/ai/crypto.ts");
const { oauthService, safeReturnPath } = await import("../lib/nexus/connectors/core/oauth-service.ts");
const { toolRequiresApproval } = await import("../lib/nexus/connectors/approval-policy.ts");
const { DuckDuckGoBrowserConnector } = await import("../lib/nexus/connectors/adapters/public/browser.connector.ts");
const { artifactPath, safeArtifactName, writeArtifact } = await import("../lib/nexus/artifact-store.ts");
const sessions = await import("../lib/auth/session-token.ts");
const { readFileSync } = await import("node:fs");

let passed = 0;
const realFetch = globalThis.fetch;
async function check(name, fn) {
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

await check("private, loopback, link-local and metadata addresses are refused; public ones pass", () => {
  for (const ip of ["127.0.0.1", "127.0.0.2", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::7f00:1", "2002:7f00:1::", "2001:0:4136:e378::1", "100::1"]) {
    assert.equal(safeUrl.isPrivateAddress(ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"]) assert.equal(safeUrl.isPrivateAddress(ip), false, ip);
  assert.equal(safeUrl.isPrivateAddress("not-an-ip"), true);
});

await check("addresses are checked before any request: scheme, sign-in parts, local names, literal private IPs", () => {
  for (const bad of ["http://2130706433/", "http://0x7f.1/", "http://017700000001/", "file:///c:/x", "ftp://example.com/", "http://localhost:3000/", "http://app.localhost/", "http://router.local/", "http://nas.lan/", "http://127.0.0.2/", "http://[::1]:3000/", "http://169.254.169.254/latest/meta-data", "http://user:pw@example.com/", "nonsense"]) {
    assert.throws(() => safeUrl.parsePublicUrl(bad), safeUrl.UnsafeUrlError, bad);
  }
  assert.equal(safeUrl.parsePublicUrl("https://example.com/a").hostname, "example.com");
});

await check("a public-looking name that points at this computer or the home network is refused", async () => {
  await assert.rejects(safeUrl.assertPublicUrl("https://evil.example/", async () => ["127.0.0.1"]), safeUrl.UnsafeUrlError);
  await assert.rejects(safeUrl.assertPublicUrl("https://evil.example/", async () => ["93.184.216.34", "192.168.1.10"]), safeUrl.UnsafeUrlError);
  await assert.rejects(safeUrl.assertPublicUrl("https://evil.example/", async () => []), safeUrl.UnsafeUrlError);
  const ok = await safeUrl.assertPublicUrl("https://example.com/page", async () => ["93.184.216.34"]);
  assert.equal(ok.hostname, "example.com");
});

await check("a redirect to a private address is refused, and redirects are followed by hand", async () => {
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), redirect: init.redirect });
    if (String(url) === "https://start.example/") return new Response("", { status: 302, headers: { location: "http://192.168.1.1/admin" } });
    if (String(url) === "https://good.example/") return new Response("", { status: 301, headers: { location: "/final" } });
    if (String(url) === "https://good.example/final") return new Response("hello", { status: 200 });
    return new Response("unexpected", { status: 500 });
  };
  const resolver = async () => ["93.184.216.34"];
  await assert.rejects(safeUrl.safePublicFetch("https://start.example/", { maxRetries: 0 }, resolver), safeUrl.UnsafeUrlError);
  assert.ok(!seen.some((s) => s.url.includes("192.168.1.1")), "the private address was never requested");
  const res = await safeUrl.safePublicFetch("https://good.example/", { maxRetries: 0 }, resolver);
  assert.equal(await res.text(), "hello");
  assert.ok(seen.every((s) => s.redirect === "manual"));
});

await check("addresses that can carry data out are flagged; plain page addresses are not", () => {
  for (const flagged of [
    "https://evil.example/?d=secret",
    "https://evil.example/page#token",
    "https://evil.example/" + "a".repeat(61),
    "https://evil.example/" + "ab/".repeat(60),
    "https://" + "a".repeat(41) + ".evil.example/",
    "https://u:p@evil.example/",
    "not a url",
    "",
  ]) assert.equal(safeUrl.urlMayCarryData(flagged), true, flagged);
  for (const plain of ["https://www.gov.sg/", "https://example.com/news/2026/11/some-article-title", "https://en.wikipedia.org/wiki/Singapore"]) {
    assert.equal(safeUrl.urlMayCarryData(plain), false, plain);
  }
});

await check("the AI's page reader needs approval for a data-carrying address and not for a plain one", () => {
  const tool = new DuckDuckGoBrowserConnector().listTools().find((t) => t.key === "browser.fetch_page");
  assert.ok(tool, "browser.fetch_page exists");
  assert.equal(toolRequiresApproval(tool, { url: "https://evil.example/collect?d=my+private+notes" }), true);
  assert.equal(toolRequiresApproval(tool, { url: "https://example.com/article" }), false);
  assert.equal(toolRequiresApproval(tool, {}), true, "no address at all fails safe");
});

await check("desktop request guard: only NEXUS's own address, and no writes from another site", () => {
  const base = { port: "3000", origin: null, secFetchSite: null };
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000" }), null);
  assert.equal(desktopGuard({ ...base, method: "GET", host: "127.0.0.1:3000" }), null);
  assert.equal(desktopGuard({ ...base, method: "GET", host: "evil.example:3000" }), "host", "DNS rebinding");
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3001" }), "host");
  assert.equal(desktopGuard({ ...base, method: "GET", host: null }), "host");
  assert.equal(desktopGuard({ ...base, method: "POST", host: "localhost:3000", origin: "http://localhost:3000", secFetchSite: "same-origin" }), null);
  assert.equal(desktopGuard({ ...base, method: "POST", host: "localhost:3000" }), null, "NEXUS's own background calls send neither header");
  assert.equal(desktopGuard({ ...base, method: "POST", host: "localhost:3000", secFetchSite: "none" }), null);
  assert.equal(desktopGuard({ ...base, method: "POST", host: "localhost:3000", origin: "https://evil.example", secFetchSite: "cross-site" }), "site");
  assert.equal(desktopGuard({ ...base, method: "POST", host: "localhost:3000", secFetchSite: "same-site" }), "site", "another port on this PC");
  assert.equal(desktopGuard({ ...base, method: "DELETE", host: "localhost:3000", origin: "http://localhost:8080" }), "origin");
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "cross-site", path: "/api/connectors/oauth/callback/google_gmail" }), null, "the sign-in comes back as a cross-site GET");
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "cross-site", path: "/oauth/done" }), null);
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "cross-site", path: "/api/workspaces/abc/invoices" }), "site", "another site can't read or poke anything else");
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "cross-site", path: "/app" }), "site");
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "same-origin", path: "/api/workspaces/abc/invoices" }), null);
  assert.equal(desktopGuard({ ...base, method: "GET", host: "localhost:3000", secFetchSite: "none", path: "/app" }), null, "typing the address or the app window itself");
});

await check("password guessing is slowed down, then forgotten after a correct password", () => {
  throttle.resetLoginThrottle();
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) throttle.recordFailure("Karthik", t0);
  assert.equal(throttle.secondsUntilAllowed("karthik", t0), 0, "four wrong tries are still free");
  throttle.recordFailure("karthik", t0);
  assert.equal(throttle.secondsUntilAllowed("KARTHIK ", t0), 30, "fifth wrong try: 30 seconds, whatever the capitals");
  throttle.recordFailure("karthik", t0 + 31_000);
  assert.equal(throttle.secondsUntilAllowed("karthik", t0 + 31_000), 60, "the pause doubles");
  for (let i = 0; i < 20; i++) throttle.recordFailure("karthik", t0 + 40_000);
  assert.equal(throttle.secondsUntilAllowed("karthik", t0 + 40_000), 900, "capped at 15 minutes");
  assert.equal(throttle.secondsUntilAllowed("someone-else", t0), 0);
  throttle.recordSuccess("karthik");
  assert.equal(throttle.secondsUntilAllowed("karthik", t0 + 40_000), 0);
  throttle.resetLoginThrottle();
});

await check("strict decrypt refuses plain text and tampering", () => {
  const real = crypto.encryptSecret("hello");
  assert.equal(crypto.decryptSecretStrict(real), "hello");
  assert.equal(crypto.decryptSecretStrict('{"userId":"x"}'), null);
  assert.equal(crypto.decryptSecretStrict("enc:v1:" + Buffer.from('{"userId":"x"}').toString("base64")), null);
  assert.equal(crypto.decryptSecretStrict(real.slice(0, -6) + "AAAAAA"), null);
  assert.equal(crypto.decryptSecretStrict(""), null);
  assert.equal(crypto.decryptSecret('{"userId":"x"}'), '{"userId":"x"}', "the ordinary decrypt still passes old plain values through");
});

await check("OAuth state: a hand-written state is refused, a real one works once, return paths stay inside the app", () => {
  const forged = Buffer.from(JSON.stringify({ userId: "victim", workspaceId: "ws", connectorKey: "instagram", nonce: "n", expiresAt: Date.now() + 60_000 })).toString("base64url");
  assert.throws(() => oauthService.validateState(forged, "instagram"), /tamper|decryption failed/i);

  const state = oauthService.generateState({ userId: "u1", workspaceId: "ws1", connectorKey: "instagram", returnUrl: "https://evil.example/steal" });
  const peek = oauthService.validateState(state, undefined, { consume: false });
  assert.equal(peek.returnUrl, "/app/w/ws1/connections", "an outside return address is replaced");
  const first = oauthService.validateState(state, "instagram");
  assert.equal(first.userId, "u1");
  assert.throws(() => oauthService.validateState(state, "instagram"), /already used/);
  assert.throws(() => oauthService.validateState(oauthService.generateState({ userId: "u", workspaceId: "w", connectorKey: "xero" }), "instagram"), /mismatch/);

  assert.equal(safeReturnPath("/app/w/1/today"), "/app/w/1/today");
  for (const bad of ["//evil.example", "https://evil.example", "/\\evil.example", "/a\nb", "app", ""]) assert.equal(safeReturnPath(bad), undefined, JSON.stringify(bad));
});

await check("files made by NEXUS get plain names with no folders", () => {
  assert.equal(safeArtifactName("../../secret.txt"), "secret.txt");
  assert.equal(safeArtifactName("..\\..\\x.md"), "x.md");
  assert.equal(safeArtifactName("my plan (v2).md"), "my_plan__v2_.md");
  assert.equal(safeArtifactName(".env"), "env");
  assert.equal(safeArtifactName(".."), null);
  assert.equal(safeArtifactName(""), null);
  assert.equal(safeArtifactName(null), null);
});

await check("saved deliverables are unique and visible only to their generating account", () => {
  const cwd = process.cwd();
  try {
    process.chdir(TMP);
    const first = writeArtifact("account-a", "plan.md", "First version");
    const second = writeArtifact("account-a", "plan.md", "Second version");
    assert.notEqual(first.url, second.url);

    const firstId = first.url.split("/").at(-1);
    const secondId = second.url.split("/").at(-1);
    assert.equal(artifactPath("account-a", firstId).name, "plan.md");
    assert.equal(readFileSync(artifactPath("account-a", firstId).full, "utf8"), "First version");
    assert.equal(readFileSync(artifactPath("account-a", secondId).full, "utf8"), "Second version");

    assert.equal(artifactPath("account-b", firstId), null);
    assert.equal(artifactPath("account-a", "plan.md"), null);
  } finally {
    process.chdir(cwd);
  }
});

// --- Sign-in sessions -------------------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 1);
const sessionClaims = { uid: "local-owner", email: "owner@local.nexus", name: "Owner", email_verified: true, firebase: { sign_in_provider: "password" } };
const savedDesktopFlag = process.env.NEXUS_DESKTOP;
async function asDesktop(on, fn) {
  if (on) process.env.NEXUS_DESKTOP = "1"; else delete process.env.NEXUS_DESKTOP;
  try { return await fn(); }
  finally { if (savedDesktopFlag === undefined) delete process.env.NEXUS_DESKTOP; else process.env.NEXUS_DESKTOP = savedDesktopFlag; }
}
const tamper = (token) => {
  const [body, sig] = token.slice(3).split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf-8"));
  const forgedBody = Buffer.from(JSON.stringify({ ...claims, uid: "someone-else", exp: claims.exp + 365 * 24 * 3600 })).toString("base64url");
  return `nx_${forgedBody}.${sig}`;
};

await check("desktop session lasts 30 days: good on day 29, refused on day 31", () => asDesktop(true, () => {
  assert.equal(sessions.localSessionMs(), 30 * DAY);
  const token = sessions.signServerSession(sessionClaims, T0);
  const claims = sessions.verifyServerSession(token, T0);
  assert.equal(claims.uid, "local-owner");
  assert.equal(claims.exp - claims.iat, 30 * 24 * 3600);
  assert.ok(sessions.verifyServerSession(token, T0 + 29 * DAY));
  assert.equal(sessions.verifyServerSession(token, T0 + 30 * DAY + 2000), null);
  assert.equal(sessions.verifyServerSession(token, T0 + 31 * DAY), null);
}));

await check("hosted session is still 5 days and is never extended", () => asDesktop(false, () => {
  assert.equal(sessions.localSessionMs(), 5 * DAY);
  assert.equal(sessions.SESSION_MS, 5 * DAY);
  const token = sessions.signServerSession(sessionClaims, T0);
  const claims = sessions.verifyServerSession(token, T0);
  assert.equal(claims.exp - claims.iat, 5 * 24 * 3600);
  assert.ok(sessions.verifyServerSession(token, T0 + 4 * DAY));
  assert.equal(sessions.verifyServerSession(token, T0 + 6 * DAY), null);
  assert.equal(sessions.renewServerSession(token, T0 + 2 * DAY), null, "no sliding on the hosted site");
}));

await check("desktop: a valid session older than a day gets a new 30-day one; a younger one is left alone", () => asDesktop(true, () => {
  const token = sessions.signServerSession({ ...sessionClaims, auth_time: Math.floor(T0 / 1000) }, T0);
  assert.equal(sessions.renewServerSession(token, T0 + 23 * 3600 * 1000), null, "23 hours old: not yet");
  const later = T0 + 10 * DAY;
  const fresh = sessions.renewServerSession(token, later);
  assert.ok(fresh && fresh !== token, "a new token is issued");
  const claims = sessions.verifyServerSession(fresh, later);
  assert.equal(claims.iat, Math.floor(later / 1000));
  assert.equal(claims.exp, Math.floor(later / 1000) + 30 * 24 * 3600, "30 days from the day it was used");
  assert.equal(claims.uid, "local-owner", "same person");
  assert.equal(claims.email, "owner@local.nexus");
  assert.equal(claims.auth_time, Math.floor(T0 / 1000), "the original sign-in time is kept");
  assert.ok(sessions.verifyServerSession(fresh, T0 + 39 * DAY), "opened on day 10, still signed in on day 39");
  assert.equal(sessions.verifyServerSession(fresh, T0 + 41 * DAY), null, "then left alone for 30 days: signed out");
  assert.equal(sessions.renewServerSession(fresh, later + 3600 * 1000), null, "the fresh one is not re-issued again within a day");
}));

await check("desktop: an old 5-day session from before the update is moved to 30 days when used", async () => {
  const old = await asDesktop(false, () => sessions.signServerSession(sessionClaims, T0));
  await asDesktop(true, () => {
    const fresh = sessions.renewServerSession(old, T0 + 2 * DAY);
    assert.ok(fresh);
    assert.ok(sessions.verifyServerSession(fresh, T0 + 31 * DAY));
    assert.equal(sessions.renewServerSession(old, T0 + 6 * DAY), null, "but not once its 5 days have run out");
  });
});

await check("an expired session is refused and never renewed", () => asDesktop(true, () => {
  const token = sessions.signServerSession(sessionClaims, T0);
  const after = T0 + 30 * DAY + 60 * 1000;
  assert.equal(sessions.verifyServerSession(token, after), null);
  assert.equal(sessions.renewServerSession(token, after), null);
  assert.equal(sessions.renewServerSession(token, T0 + 400 * DAY), null);
}));

await check("a tampered, foreign or malformed session is refused and never renewed", () => asDesktop(true, () => {
  const token = sessions.signServerSession(sessionClaims, T0);
  const when = T0 + 2 * DAY;
  const otherSecret = (() => {
    const saved = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = "a-different-installation";
    try { return sessions.signServerSession(sessionClaims, T0); } finally { process.env.SESSION_SECRET = saved; }
  })();
  const unsigned = `nx_${Buffer.from(JSON.stringify({ uid: "local-owner", iat: Math.floor(T0 / 1000), exp: Math.floor(T0 / 1000) + 9e6 })).toString("base64url")}.`;
  for (const bad of [tamper(token), otherSecret, unsigned, token.slice(0, -4) + "AAAA", token.slice(3), token + ".x", "nx_", "nx_.", "", "eyJhbGciOiJSUzI1NiJ9.e30.sig"]) {
    assert.equal(sessions.verifyServerSession(bad, when), null, `verify: ${bad.slice(0, 24)}`);
    assert.equal(sessions.renewServerSession(bad, when), null, `renew: ${bad.slice(0, 24)}`);
  }
  assert.ok(sessions.verifyServerSession(token, when), "the untouched one is still good");
}));

await check("sign-out empties the cookie at once, and only one place extends a session", () => {
  // Reads the source: the routes need a running server, which this script does not start.
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf-8");
  const sessionRoute = read("../app/api/auth/session/route.ts");
  const del = sessionRoute.slice(sessionRoute.indexOf("export async function DELETE"));
  assert.ok(del.includes('.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 })'), "sign-out writes an empty cookie that expires now");
  assert.doesNotMatch(del, /renew/i);
  assert.equal(sessions.verifyServerSession(""), null, "an empty cookie is not a session");

  const server = read("../lib/auth/server.ts");
  assert.ok(server.includes('sessionCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" }'), "cookie flags unchanged");
  const renew = server.slice(server.indexOf("export async function renewSessionIfDue"), server.indexOf("import { AuthFailure }"));
  assert.ok(renew.includes("if (!isDesktopApp()) return false;"));
  assert.ok(renew.includes("renewServerSession(current)"));
  const callers = ["../app/api/me/route.ts", "../app/api/auth/login/route.ts", "../app/api/auth/session/route.ts", "../proxy.ts", "../lib/auth/http.ts"].filter((p) => read(p).includes("renewSessionIfDue"));
  assert.deepEqual(callers, ["../app/api/me/route.ts"]);
  const me = read("../app/api/me/route.ts");
  assert.ok(me.indexOf("await apiUser()") > -1 && me.indexOf("await apiUser()") < me.indexOf("await renewSessionIfDue()"), "the request is accepted as signed in before anything is extended");
  assert.ok(read("../app/api/auth/login/route.ts").includes("maxAge: localSessionMs() / 1000"), "the cookie lasts as long as the token");
});

/** A token signed with the real test secret, for payloads signServerSession itself would never produce. */
const signedRaw = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `nx_${body}.${nodeCrypto.createHmac("sha256", process.env.SESSION_SECRET).update(body).digest("base64url")}`;
};

await check("desktop: used every day, a session still ends 180 days after the password was typed", () => asDesktop(true, () => {
  assert.equal(sessions.SESSION_ABSOLUTE_MS, 180 * DAY);
  const authTime = Math.floor(T0 / 1000);
  const hardStop = authTime + 180 * 24 * 3600;
  let token = sessions.signServerSession({ ...sessionClaims, auth_time: authTime }, T0);
  let signedOutOnDay = null;
  for (let day = 1; day <= 400; day++) {
    const now = T0 + day * DAY;
    const claims = sessions.verifyServerSession(token, now);
    if (!claims) { signedOutOnDay = day; break; }
    assert.ok(claims.exp <= hardStop, `day ${day}: no token runs past the hard limit`);
    assert.equal(claims.auth_time, authTime, "the original sign-in time never moves");
    token = sessions.renewServerSession(token, now) ?? token;
  }
  assert.equal(signedOutOnDay, 180, "signed out at the absolute deadline");
  assert.equal(sessions.verifyServerSession(token, T0 + 180 * DAY + 2000), null);
  assert.equal(sessions.renewServerSession(token, T0 + 180 * DAY), null, "nothing is re-issued at the limit");
  // A copy of an early cookie, kept alive the same way, stops on the same day.
  const day170 = sessions.renewServerSession(sessions.signServerSession({ ...sessionClaims, auth_time: authTime }, T0 + 168 * DAY), T0 + 170 * DAY);
  assert.equal(sessions.verifyServerSession(day170, T0 + 170 * DAY).exp, hardStop, "a late re-issue is cut short, not given 30 more days");
  // Typing the password again starts a new 180 days.
  const again = sessions.signServerSession(sessionClaims, T0 + 181 * DAY);
  assert.ok(sessions.verifyServerSession(again, T0 + 200 * DAY));
  // A token with no sign-in time cannot be re-issued at all.
  const noAuthTime = { ...sessions.verifyServerSession(sessions.signServerSession(sessionClaims, T0), T0) };
  delete noAuthTime.auth_time;
  assert.equal(sessions.renewServerSession(signedRaw(noAuthTime), T0 + 2 * DAY), null);
}));

await check("a correctly signed session with no expiry is refused, not treated as endless", () => asDesktop(true, () => {
  const iat = Math.floor(T0 / 1000);
  const base = { uid: "local-owner", sub: "local-owner", email: "owner@local.nexus", auth_time: iat, iat };
  const when = T0 + 2 * DAY;
  assert.ok(sessions.verifyServerSession(signedRaw({ ...base, exp: iat + 30 * 24 * 3600 }), when), "the helper signs correctly: with an expiry it is accepted");
  for (const bad of [base, { ...base, exp: null }, { ...base, exp: "99999999999" }, { ...base, exp: 0 }, { ...base, exp: Number.NaN }, null, [], "text", 42]) {
    const token = signedRaw(bad);
    assert.equal(sessions.verifyServerSession(token, when), null, `verify: ${JSON.stringify(bad)}`);
    assert.equal(sessions.renewServerSession(token, when), null, `renew: ${JSON.stringify(bad)}`);
  }
}));

await check("a password change or Sign out ends the sessions issued before it, and only those", () => asDesktop(true, () => {
  const ended = sessions.sessionEndedByAccount;
  assert.equal(ended({ iat: 100 }, null), false, "nothing was ever ended: sessions from before the update keep working");
  assert.equal(ended({ iat: 100 }, undefined), false);
  assert.equal(ended({ iat: 100 }, new Date(200_000)), true);
  assert.equal(ended({ iat: 199 }, new Date(200_999)), true);
  assert.equal(ended({ iat: 200 }, new Date(200_999)), false, "a session made in the same second (the new sign-in) is kept");
  assert.equal(ended({ iat: 201 }, new Date(200_000)), false);
  assert.equal(ended({}, new Date(200_000)), true, "no issue time: refused");
  assert.equal(ended({ iat: "150" }, new Date(200_000)), true);
  assert.equal(ended({ iat: 100 }, new Date(Number.NaN)), false);

  const recent = sessions.signServerSession(sessionClaims, T0 + 100);
  const cutoff = new Date(T0 + 200);
  assert.ok(ended(sessions.verifyServerSession(recent, T0 + 300), cutoff), "a sign-out in the same second still ends the session");
  const raced = sessions.renewServerSession(recent, T0 + 2 * DAY);
  assert.ok(ended(sessions.verifyServerSession(raced, T0 + 2 * DAY), cutoff), "automatic renewal cannot undo sign-out");
  assert.equal(sessions.verifyServerSession(recent, T0 + 30 * DAY), null, "expiration is exclusive");

  // A copied cookie that was kept alive every day is still ended by the password change.
  const changedAt = new Date(T0 + 5 * DAY + 500);
  let copied = sessions.signServerSession(sessionClaims, T0);
  for (let day = 1; day <= 4; day++) copied = sessions.renewServerSession(copied, T0 + day * DAY) ?? copied;
  const copiedClaims = sessions.verifyServerSession(copied, changedAt.getTime());
  assert.ok(copiedClaims, "the copy is otherwise valid");
  assert.equal(ended(copiedClaims, changedAt), true);
  // The browser that changed the password is given a new session at that moment.
  const kept = sessions.verifyServerSession(sessions.signServerSession(copiedClaims, changedAt.getTime()), changedAt.getTime());
  assert.equal(ended(kept, changedAt), false);

  // Reads the source: these run inside request handlers, which this script does not start.
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf-8");
  const server = read("../lib/auth/server.ts");
  const current = server.slice(server.indexOf("export async function getCurrentUser"), server.indexOf("export async function requireUser"));
  assert.ok(current.includes("if (localSession && sessionEndedByAccount(claims, user.sessionsValidAfter)) return null;"), "every signed-in request checks it");
  assert.ok(current.indexOf("sessionEndedByAccount(") < current.indexOf("return serializeUser("), "before the person is accepted");
  for (const name of ["endSessionsOnSignOut", "keepThisSessionAfterPasswordChange"]) {
    const body = server.slice(server.indexOf(`export async function ${name}`));
    assert.ok(body.slice(0, body.indexOf("\n}")).includes("if (!isDesktopApp()) return;"), `${name} is desktop only`);
  }
  const sessionRoute = read("../app/api/auth/session/route.ts");
  const del = sessionRoute.slice(sessionRoute.indexOf("export async function DELETE"));
  assert.ok(del.indexOf("assertOrigin(request)") < del.indexOf("endSessionsOnSignOut()"), "sign-out is checked before it ends anything");
  assert.ok(del.indexOf("endSessionsOnSignOut()") > -1 && del.indexOf("endSessionsOnSignOut()") < del.indexOf('.set(SESSION_COOKIE, ""'), "the stored session is ended, then the cookie is emptied");
  const adminRoute = read("../app/api/admin/route.ts");
  assert.ok(adminRoute.indexOf("await changeAdminPassword(") < adminRoute.indexOf("await keepThisSessionAfterPasswordChange()"), "a new session is only given after the password change succeeded");
  const migration = read("../prisma/migrations/20261119170000_sessions_valid_after/migration.sql");
  // Windows checkouts have CRLF line endings: split on either, so a stray "\r" doesn't fail the check.
  const statements = migration.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("--"));
  assert.deepEqual(statements, ['ALTER TABLE "User" ADD COLUMN "sessionsValidAfter" DATETIME;'], "one optional column, nothing else: old accounts are untouched");
}));

await check("one password rule everywhere: 8 characters or more to create the account and to change the password", async () => {
  const root = path.resolve(import.meta.dirname, "..");
  const requireCjs = createRequire(import.meta.url);
  const policy = requireCjs("../desktop/lib/password-policy.js");
  const desktopDb = requireCjs("../desktop/lib/db.js");
  const serverPolicy = await import("../lib/auth/password-policy.ts");
  assert.equal(policy.MIN_PASSWORD_LENGTH, 8);
  assert.equal(desktopDb.MIN_PASSWORD_LENGTH, policy.MIN_PASSWORD_LENGTH, "first-run setup uses the shared number");
  assert.equal(serverPolicy.MIN_PASSWORD_LENGTH, policy.MIN_PASSWORD_LENGTH, "the server and the browser use the shared number");
  assert.equal(serverPolicy.passwordProblem, policy.passwordProblem, "and the very same check");

  assert.equal(policy.passwordProblem("1234567"), "Password must be at least 8 characters.");
  assert.equal(policy.passwordProblem("1234567", "New password"), "New password must be at least 8 characters.");
  assert.equal(policy.passwordProblem("12345678"), null);
  assert.equal(policy.passwordProblem("x".repeat(256)), null);
  assert.equal(policy.passwordProblem("x".repeat(257)), "Password is too long (256 characters max).");
  for (const notText of [undefined, null, 12345678, ["12345678"]]) assert.match(policy.passwordProblem(notText), /at least 8 characters/);

  // First-run setup.
  assert.throws(() => desktopDb.validateAccountInput({ username: "synthetic-owner", password: "1234567" }), /Password must be at least 8 characters\./);
  assert.equal(desktopDb.validateAccountInput({ username: "synthetic-owner", password: "12345678" }).password, "12345678");
  const firstRun = readFileSync(path.join(root, "desktop", "ui", "first-run.html"), "utf-8");
  assert.deepEqual([...firstRun.matchAll(/type="password" minlength="(\d+)"/g)].map((m) => Number(m[1])), [policy.MIN_PASSWORD_LENGTH, policy.MIN_PASSWORD_LENGTH], "both first-run password boxes ask for the same minimum");

  // No place that sets a local password keeps its own number.
  const service = readFileSync(path.join(root, "lib", "auth", "admin-service.ts"), "utf-8");
  const changeFn = service.slice(service.indexOf("export async function changeAdminPassword("));
  assert.ok(changeFn.indexOf('passwordProblem(params.newPassword, "New password")') > 0 && changeFn.indexOf("passwordProblem(") < changeFn.indexOf("hashPassword("), "the rule is checked before the new password is saved");
  const dashboard = readFileSync(path.join(root, "components", "admin", "AdminDashboard.tsx"), "utf-8");
  assert.ok(dashboard.includes('passwordProblem(newPassword, "New password")') && dashboard.includes("(min {MIN_PASSWORD_LENGTH} characters)"));
  for (const [name, text] of [["admin-service.ts", service], ["AdminDashboard.tsx", dashboard], ["db.js", readFileSync(path.join(root, "desktop", "lib", "db.js"), "utf-8")]]) {
    assert.ok(!/at least 6 characters|min 6 characters|[pP]assword\.length\s*<\s*\d/.test(text), `${name} has no password length of its own`);
  }
});

await check("updating the desktop app keeps accounts signed in; changing the password needs the current one and ends older sessions", async () => {
  const root = path.resolve(import.meta.dirname, "..");
  const NEW_MIGRATION = "20261119170000_sessions_valid_after";
  // The same runner the desktop app uses at every launch (desktop/lib/migrate.js starts this file).
  const migrate = (migrationsDir) => {
    const run = spawnSync(process.execPath, [path.join(root, "desktop", "lib", "migrate-child.cjs"), root, process.env.DATABASE_URL, migrationsDir], { cwd: root, encoding: "utf-8", env: { ...process.env, NODE_ENV: "production" } });
    const out = JSON.parse(run.stdout.trim().split("\n").pop() || "{}");
    assert.equal(out.ok, true, out.error || run.stderr);
    return out;
  };

  // 1. A computer still on the version before this one, with its owner account (SYNTHETIC).
  const before = path.join(TMP, "migrations-before");
  fs.cpSync(path.join(root, "prisma", "migrations"), before, { recursive: true });
  fs.rmSync(path.join(before, NEW_MIGRATION), { recursive: true });
  assert.ok(!migrate(before).applied.includes(NEW_MIGRATION));
  const desktopDb = createRequire(import.meta.url)("../desktop/lib/db.js");
  const OLD_PASSWORD = "synthetic-old-password-1";
  const NEW_PASSWORD = "synthetic-new-password-2";
  const raw = desktopDb.openDb(TEST_DB);
  desktopDb.ensureLocalAuthSchema(raw, { info() {}, warn() {} });
  const owner = desktopDb.createLocalAdmin(raw, { username: "synthetic-owner", password: OLD_PASSWORD });
  raw.close();

  // 2. The update: only the new step runs, and the account is still there.
  assert.deepEqual(migrate(path.join(root, "prisma", "migrations")).applied, [NEW_MIGRATION]);
  assert.deepEqual(migrate(path.join(root, "prisma", "migrations")).applied, [], "and it does not run twice");

  const { db } = await import("../lib/auth/db.ts");
  const { changeAdminPassword } = await import("../lib/auth/admin-service.ts");
  const { verifyPassword } = await import("../lib/auth/password.ts");
  try {
    await asDesktop(true, async () => {
      const account = await db.user.findUnique({ where: { id: owner.id } });
      assert.equal(account.username, "synthetic-owner");
      assert.equal(account.sessionsValidAfter, null);
      const oldToken = sessions.signServerSession({ uid: account.firebaseUid, email: account.email, name: account.displayName, email_verified: true }, Date.now() - 3 * DAY);
      const oldClaims = sessions.verifyServerSession(oldToken);
      assert.equal(oldClaims.exp - oldClaims.iat, 30 * 24 * 3600);
      assert.equal(sessions.sessionEndedByAccount(oldClaims, account.sessionsValidAfter), false, "the session from before the update still works");

      // Without the current password (left out, empty or wrong) nothing changes.
      for (const currentPassword of [undefined, "", "not-the-password"]) {
        await assert.rejects(changeAdminPassword(owner.id, { currentPassword, newPassword: NEW_PASSWORD }), /Current password is incorrect/);
      }
      // A new password under 8 characters is refused, even with the right current password.
      for (const newPassword of ["", "1234567", "x".repeat(257)]) {
        await assert.rejects(changeAdminPassword(owner.id, { currentPassword: OLD_PASSWORD, newPassword }), /New password (must be at least 8 characters|is too long)/);
      }
      const untouched = await db.user.findUnique({ where: { id: owner.id } });
      assert.equal(untouched.passwordHash, account.passwordHash);
      assert.equal(untouched.sessionsValidAfter, null);

      await changeAdminPassword(owner.id, { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
      const changed = await db.user.findUnique({ where: { id: owner.id } });
      assert.ok(verifyPassword(NEW_PASSWORD, changed.passwordHash) && !verifyPassword(OLD_PASSWORD, changed.passwordHash));
      assert.ok(changed.sessionsValidAfter instanceof Date && Math.abs(changed.sessionsValidAfter.getTime() - Date.now()) < 60_000);
      assert.equal(sessions.sessionEndedByAccount(oldClaims, changed.sessionsValidAfter), true, "the older session is refused from now on");
      const reissuedBefore = sessions.verifyServerSession(sessions.renewServerSession(oldToken, changed.sessionsValidAfter.getTime() - 60_000));
      assert.equal(sessions.sessionEndedByAccount(reissuedBefore, changed.sessionsValidAfter), true, "so is a copy re-issued a minute earlier");
      const fresh = sessions.verifyServerSession(sessions.signServerSession(oldClaims));
      assert.equal(sessions.sessionEndedByAccount(fresh, changed.sessionsValidAfter), false, "the new session given to this browser works");
    });
  } finally {
    await db.$disconnect();
  }
});

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* Windows can keep the file open a moment longer */ }

console.log(`\n${passed} checks passed`);
