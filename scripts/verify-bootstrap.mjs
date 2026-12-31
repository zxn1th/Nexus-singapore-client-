import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { PrismaClient } from "@prisma/client";
import { hashPassword, verifyPassword } from "../lib/auth/password.ts";
import { databaseReady } from "../lib/auth/readiness.ts";
import { evaluateSubscription } from "../lib/auth/subscription.ts";
import desktop from "../desktop/lib/db.js";
import { migrateDatabase, prismaCli, projectRoot, sqlitePath } from "./lib/migrate-db.mjs";
import { initializeEnvironment } from "./lib/setup-environment.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-bootstrap-"));
const urlFor = file => "file:" + path.join(dir, file).replaceAll("\\", "/");
const sql = (url, fn) => {
  const raw = desktop.openDb(sqlitePath(url));
  try { return fn(raw); } finally { raw.close(); }
};
async function ready(url) {
  const client = new PrismaClient({ datasourceUrl: url });
  try { return await databaseReady(client); } finally { await client.$disconnect(); }
}
const credentials = randomBytes(24).toString("base64url");
const history = path.join(projectRoot, "prisma", "migrations");
const runDesktop = (url, source = history) => {
  const run = spawnSync(process.execPath, [
    path.join(projectRoot, "desktop/lib/migrate-child.cjs"), projectRoot, url, source,
  ], { encoding: "utf8" });
  const result = JSON.parse(run.stdout.trim().split("\n").pop());
  if (!result.ok) throw new Error(result.error);
  sql(url, db => desktop.ensureLocalAuthSchema(db));
  return result;
};
try {
  const config = path.join(dir, ".env");
  fs.writeFileSync(path.join(dir, ".env.example"), 'SESSION_SECRET=""\r\nGOOGLE_CLIENT_SECRET="synthetic-sentinel"\r\n');
  initializeEnvironment(dir, {});
  const once = fs.readFileSync(config, "utf8");
  const values = parseEnv(once);
  assert.equal(values.GOOGLE_CLIENT_SECRET, "synthetic-sentinel");
  assert.ok(values.SESSION_SECRET?.length >= 32 && values.NEXUS_CREDENTIAL_ENCRYPTION_KEY?.length >= 32);
  initializeEnvironment(dir, {});
  assert.ok(once === fs.readFileSync(config, "utf8"), "setup preserves existing configuration");
  fs.writeFileSync(config, 'SESSION_SECRET="fixture-existing-key"');
  initializeEnvironment(dir, {});
  const legacyConfig = parseEnv(fs.readFileSync(config, "utf8"));
  assert.ok(!legacyConfig.NEXUS_CREDENTIAL_ENCRYPTION_KEY, "preserves the existing encryption fallback");
  assert.equal(sqlitePath("file:./nexus.db"), path.join(projectRoot, "prisma/nexus.db"));
  assert.throws(() => sqlitePath("https://invalid.test"));
  const fresh = urlFor("nested/new.db");
  migrateDatabase(fresh);
  assert.equal(await ready(fresh), true);
  const empty = urlFor("empty.db");
  fs.writeFileSync(sqlitePath(empty), "");
  migrateDatabase(empty);
  assert.equal(await ready(empty), true);
  sql(empty, db => db.exec(`INSERT INTO "_prisma_migrations" (id, checksum, migration_name, finished_at)
    VALUES ('future', 'future-checksum', '99999999999999_future', CURRENT_TIMESTAMP)`));
  assert.equal(await ready(empty), false, "a newer database blocks an older server");
  sql(empty, db => db.exec(`UPDATE "_prisma_migrations" SET rolled_back_at=CURRENT_TIMESTAMP WHERE id='future'`));
  assert.equal(await ready(empty), true, "rolled back migrations are excluded");
  sql(empty, db => db.exec(`UPDATE "_prisma_migrations" SET checksum='changed' WHERE rolled_back_at IS NULL`));
  assert.equal(await ready(empty), false, "a changed migration blocks readiness");
  assert.deepEqual(migrateDatabase(fresh), { addedColumns: [], rebuiltIndex: false });
  prismaCli(["migrate", "diff", "--from-url", fresh, "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code"], fresh);
  console.log("PASS · missing parent, empty file, repeat, environment preservation and zero schema drift");

  const old = urlFor("legacy.db");
  fs.writeFileSync(sqlitePath(old), "");
  prismaCli(["migrate", "deploy"], old);
  const missing = sql(old, db => db.prepare("PRAGMA table_info('User')").all().every(col => col.name !== "passwordHash"));
  if (missing) assert.equal(await ready(old), false, "legacy login schema must fail readiness");
  migrateDatabase(old);
  const owner = sql(old, db => desktop.createLocalAdmin(db, { username: "test_owner", password: credentials }));
  const client = new PrismaClient({ datasourceUrl: old });
  try {
    const user = await client.user.findUniqueOrThrow({ where: { id: owner.id } });
    assert.ok(verifyPassword(credentials, user.passwordHash));
    assert.ok(evaluateSubscription(user).isAllowed);
    assert.ok(!verifyPassword(credentials, "scrypt:invalid:legacy"));
    assert.ok(!evaluateSubscription({ accessStatus: "APPROVED", subscriptionStatus: "ACTIVE" }).isAllowed);
    const account = { username: "test_reviewer", email: "reviewer@example.invalid", firebaseUid: "reviewer", passwordHash: hashPassword(credentials) };
    await client.user.create({ data: account });
    await assert.rejects(client.user.create({ data: { ...account, email: "duplicate@example.invalid", firebaseUid: "other" } }), e => e.code === "P2002");
    await client.workspace.create({ data: { ownerId: owner.id, name: "Test", slug: "test", type: "BUSINESS",
      members: { create: { userId: owner.id, role: "OWNER" } } } });
  } finally { await client.$disconnect(); }
  const backup = urlFor("backup.db");
  fs.copyFileSync(sqlitePath(old), sqlitePath(backup));
  migrateDatabase(old);
  assert.deepEqual(runDesktop(old).applied, []);
  assert.equal(await ready(old), true);
  sql(old, db => {
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM WorkspaceMember").get().n, 1);
    assert.ok(verifyPassword(credentials, db.prepare("SELECT passwordHash FROM User WHERE id=?").get(owner.id).passwordHash));
    db.exec('DROP INDEX "User_username_key"; UPDATE "User" SET username = \'conflict\';');
    assert.throws(() => desktop.ensureLocalAuthSchema(db), /Conflicting usernames/);
    assert.equal(db.prepare("SELECT count(*) AS n FROM User").get().n, 2);
  });
  assert.equal(await ready(old), false);
  fs.copyFileSync(sqlitePath(backup), sqlitePath(old));
  assert.equal(await ready(old), true);
  console.log("PASS · legacy, preserved credentials, entitlement, two accounts, unique index, relationships and restore");

  const billingUrl = urlFor("pre-billing.db");
  const prior = path.join(dir, "pre-billing");
  const billing = "20261229090000_billing_integrity";
  for (const name of fs.readdirSync(history)) {
    if (name < billing && /^\d/.test(name)) fs.cpSync(path.join(history, name), path.join(prior, name), { recursive: true });
  }
  runDesktop(billingUrl, prior);
  sql(billingUrl, db => {
    const add = db.prepare("INSERT INTO Invoice (id,workspaceId,number,customerName,itemsJson,total,issuedOn,dueOn,updatedAt) VALUES (?,?,'INV-001','Synthetic','[]',42.50,'2026-10-13','2026-10-30',CURRENT_TIMESTAMP)");
    for (const id of ["a", "b", "c"]) add.run(id, id);
    db.exec("INSERT INTO InvoiceSettings (workspaceId,businessName,proxyType,proxyValue,updatedAt) VALUES ('a','Demo A','MOBILE','+6591111111',CURRENT_TIMESTAMP), ('b','Demo B','UEN','201234567A',CURRENT_TIMESTAMP)");
  });
  assert.ok(runDesktop(billingUrl).applied.includes(billing));
  sql(billingUrl, db => db.exec("UPDATE InvoiceSettings SET proxyValue='changed'"));
  assert.deepEqual(runDesktop(billingUrl).applied, []);
  sql(billingUrl, db => {
    const rows = db.prepare("SELECT total,payeeJson FROM Invoice ORDER BY id").all();
    assert.deepEqual(rows.map(row => row.total), [42.5, 42.5, 42.5]);
    assert.deepEqual(rows.map(row => row.payeeJson && JSON.parse(row.payeeJson).proxyValue), ["+6591111111", "201234567A", null]);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  });
  console.log("PASS · existing invoices keep amounts and workspace payees through upgrade and restart, missing payee remains unset");

  const desktopUrl = urlFor("desktop.db");
  assert.ok(runDesktop(desktopUrl).applied.length > 0);
  assert.deepEqual(runDesktop(desktopUrl).applied, []);
  migrateDatabase(desktopUrl);
  assert.equal(await ready(desktopUrl), true);
  const broken = path.join(dir, "migrations", "99999999999999_interrupt");
  fs.mkdirSync(broken, { recursive: true });
  fs.writeFileSync(path.join(broken, "migration.sql"), "CREATE TABLE interrupted (id TEXT); INVALID SQL;");
  assert.throws(() => runDesktop(desktopUrl, path.dirname(broken)), /rolled back/);
  sql(desktopUrl, db => {
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='interrupted'").get(), undefined);
    db.exec('DELETE FROM "_prisma_migrations" WHERE migration_name=(SELECT max(migration_name) FROM "_prisma_migrations")');
  });
  assert.equal(await ready(desktopUrl), false, "pending migration blocks readiness");
  console.log("PASS · desktop launch, CLI interoperability, atomic interruption and pending migration detection");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
