// Checks that the NEXUS Owner's username and email are reserved (Owner's decision, 2 Dec 2026, after
// Durga's review): desktop first-run setup, Google/Firebase sign-up, an email change at sign-in and the
// admin "import from Firebase" can never give them to someone else, matched without case, spaces,
// Gmail dots or "+anything". An install that already has them keeps working, and the Owner's existing
// account still opens Product Finder. Throwaway database. People here are SYNTHETIC.
// Run: npm run test:reserved-identity
import { TEST_DB_URL } from "./lib/test-db.mjs"; // throwaway database; must load first
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

delete process.env.NEXUS_DESKTOP;
delete process.env.NEXUS_OWNER_IDS;
delete process.env.AUTH_REQUIRE_VERIFIED_EMAIL;
const PROJECT = process.cwd();
const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite");
const desktopDb = require("../desktop/lib/db.js");
const desktopReserved = require("../desktop/lib/reserved-identity.js");

const { prisma } = await import("../lib/prisma.ts");
const reserved = await import("../lib/auth/reserved-identity.ts");
const { syncIdentity } = await import("../lib/auth/server.ts");
const rules = await import("../lib/nexus/product-finder/rules.ts");
const finder = await import("../lib/nexus/product-finder/service.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const rejects = async (p, status, why) => {
  let err;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  assert.ok(err, `${why}: must fail`);
  assert.equal(err.status ?? err.statusCode, status, `${why}: status ${status} (got ${err.message})`);
  return err;
};

const NAME_VARIANTS = ["KarthikNexusAIOS", "karthiknexusaios", "  KARTHIKNEXUSAIOS  ", "KarthikNexusAiOs"];
const EMAIL_VARIANTS = ["skaiorg24@gmail.com", " SKAIORG24@GMAIL.COM ", "sk.ai.org24@gmail.com", "skaiorg24+shop@gmail.com", "S.K.A.I.O.R.G.2.4+x@googlemail.com"];
const NOT_RESERVED_EMAILS = ["skaiorg24@yahoo.com", "skaiorg25@gmail.com", "xskaiorg24@gmail.com", "owner@shiok.sg"];

const raw = new DatabaseSync(TEST_DB_URL.replace(/^file:/, ""));
const password = "Demo-Test-Pass-2026!x";
const claims = (over) => ({ uid: `fb_${Math.random().toString(36).slice(2)}`, email: "someone@example.com", email_verified: false, firebase: { sign_in_provider: "password" }, ...over });

try {
  await check("matching: any case, spaces, Gmail dots and +anything count as the Owner's name or email; other emails do not", () => {
    for (const n of NAME_VARIANTS) assert.equal(reserved.isReservedUsername(n), true, n);
    assert.equal(reserved.isReservedUsername("karthik"), false);
    for (const e of EMAIL_VARIANTS) assert.equal(reserved.isReservedEmail(e), true, e);
    for (const e of NOT_RESERVED_EMAILS) assert.equal(reserved.isReservedEmail(e), false, e);
    assert.equal(reserved.RESERVED_NAME_MESSAGE, "This name is reserved. Please choose another.");
  });

  await check("the desktop copy (plain JavaScript) has the same lists and gives the same answers", () => {
    assert.deepEqual(desktopReserved.RESERVED_USERNAMES, reserved.RESERVED_USERNAMES);
    assert.deepEqual(desktopReserved.RESERVED_EMAILS, reserved.RESERVED_EMAILS);
    assert.equal(desktopReserved.RESERVED_NAME_MESSAGE, reserved.RESERVED_NAME_MESSAGE);
    for (const x of [...NAME_VARIANTS, "karthik", "a.b+c@gmail.com", ""]) assert.equal(desktopReserved.isReservedUsername(x), reserved.isReservedUsername(x), x);
    for (const x of [...EMAIL_VARIANTS, ...NOT_RESERVED_EMAILS, "", "no-at-sign"]) {
      assert.equal(desktopReserved.isReservedEmail(x), reserved.isReservedEmail(x), x);
      assert.equal(desktopReserved.normaliseEmail(x), reserved.normaliseEmail(x), x);
    }
    assert.equal(rules.isNexusOwner({ isAdmin: true, username: NAME_VARIANTS[0] }), false, "reservation is separate from access");
  });

  await check("desktop first-run setup refuses the Owner's username in any form, with the plain message", () => {
    for (const username of NAME_VARIANTS) {
      assert.throws(() => desktopDb.createLocalAdmin(raw, { username, email: "", password }), /This name is reserved\. Please choose another\./, username);
    }
  });

  await check("desktop first-run setup refuses the Owner's email in any form (dots, +, case, spaces)", () => {
    for (const email of EMAIL_VARIANTS) {
      assert.throws(() => desktopDb.createLocalAdmin(raw, { username: "new_person", email, password }), /This email is reserved\. Please use another\./, email);
    }
    assert.equal(Number(raw.prepare('SELECT COUNT(*) AS c FROM "User"').get().c), 0, "nothing was created");
  });

  await check("desktop first-run setup still works for everyone else", () => {
    const u = desktopDb.createLocalAdmin(raw, { username: "shop_owner_demo", email: "skaiorg24@yahoo.com", password });
    assert.equal(u.username, "shop_owner_demo");
  });

  await check("sign-up with the Owner's email is refused unless Google or Firebase verified the inbox", async () => {
    for (const email of EMAIL_VARIANTS.map((e) => e.trim())) {
      const err = await rejects(syncIdentity(claims({ email, email_verified: false })), 403, email);
      assert.equal(err.message, "This email is reserved. Please use another.");
    }
    const all = await prisma.user.findMany({ select: { email: true } });
    assert.equal(all.filter((u) => reserved.isReservedEmail(u.email)).length, 0, "no account with the Owner's email was made");
    const ok = await syncIdentity(claims({ email: "ok.person@example.com" }));
    assert.equal(ok.email, "ok.person@example.com", "normal sign-up still works");
  });

  await check("changing an existing account's email to the Owner's at sign-in is refused (unverified)", async () => {
    const uid = "fb_changer";
    await syncIdentity(claims({ uid, email: "changer@example.com" }));
    await rejects(syncIdentity(claims({ uid, email: "Sk.ai.org24+me@gmail.com" })), 403, "email change");
    assert.equal((await prisma.user.findUnique({ where: { firebaseUid: uid } })).email, "changer@example.com", "email unchanged");
  });

  await check("the Owner's EXISTING account keeps working: it signs in and still opens Product Finder", async () => {
    // His install already has these values (made before this rule); they are not touched.
    const owner = await prisma.user.create({
      data: { firebaseUid: "fb_owner_existing", email: "skaiorg24@gmail.com", isAdmin: true, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 864e5), settings: { create: {} } },
    });
    await prisma.$executeRawUnsafe(`UPDATE "User" SET username = 'KarthikNexusAIOS' WHERE id = ?`, owner.id);
    const signedIn = await syncIdentity(claims({ uid: "fb_owner_existing", email: "skaiorg24@gmail.com", email_verified: false }));
    assert.equal(signedIn.id, owner.id, "same email on his own row is not a change");
    const user = { id: owner.id, isAdmin: true, username: "KarthikNexusAIOS", email: "skaiorg24@gmail.com" };
    assert.equal(rules.isNexusOwner(user), false);
    process.env.NEXUS_OWNER_IDS = owner.id;
    assert.equal(rules.isNexusOwner(user, [owner.id]), true);
    assert.deepEqual(await finder.finderAccess(user), { allowed: true, mode: "OWNER", canSwitch: true });
    // An existing desktop install row with his username is also untouched by setup checks.
    const rows = Number(raw.prepare(`SELECT COUNT(*) AS c FROM "User" WHERE username = 'KarthikNexusAIOS'`).get().c);
    assert.equal(rows, 1);
  });

  await check("Google sign-up with the Owner's VERIFIED email is allowed (only the real inbox owner can do that)", async () => {
    await prisma.user.deleteMany({ where: { email: "skaiorg24@gmail.com" } });
    const u = await syncIdentity(claims({ email: "skaiorg24@gmail.com", email_verified: true, firebase: { sign_in_provider: "google.com" } }));
    assert.equal(u.email, "skaiorg24@gmail.com");
    assert.equal(u.isAdmin, false, "email does not confer administrator privileges");
  });

  await check("admin 'import from Firebase' skips an unverified Owner email; the decision rule covers creates and changes", () => {
    const src = fs.readFileSync(path.join(PROJECT, "lib/auth/admin-service.ts"), "utf8");
    assert.match(src, /if \(blocksProviderEmail\(\{ newEmail: fbUser\.email, verified: fbUser\.emailVerified === true \}\)\) continue;/);
    assert.equal(reserved.blocksProviderEmail({ newEmail: "sk.aiorg24@gmail.com", verified: false }), true);
    assert.equal(reserved.blocksProviderEmail({ newEmail: "skaiorg24@gmail.com", verified: true }), false);
    assert.equal(reserved.blocksProviderEmail({ newEmail: "skaiorg24@gmail.com", currentEmail: "SKAIORG24@gmail.com", verified: false }), false, "his own row");
    assert.equal(reserved.blocksProviderEmail({ newEmail: "other@example.com", verified: false }), false);
  });

  await check("no other code path can set a username or email (profile edit changes names only)", () => {
    const profile = fs.readFileSync(path.join(PROJECT, "lib/auth/validation.ts"), "utf8").match(/export const profileSchema = [^\n]+/)[0];
    assert.ok(!/username|email/.test(profile), "profile edit cannot change username or email");
  });

  console.log(`\n${passed} checks passed.`);
} finally {
  raw.close();
  await prisma.$disconnect();
}
