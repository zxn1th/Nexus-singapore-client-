"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const { MIN_PASSWORD_LENGTH, passwordProblem } = require("./password-policy");
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Electron main process (CommonJS), like the lines above
const { RESERVED_EMAIL_MESSAGE, RESERVED_NAME_MESSAGE, isReservedEmail, isReservedUsername } = require("./reserved-identity");

function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

function userColumns(db) {
  return new Set(db.prepare("PRAGMA table_info('User')").all().map((column) => column.name));
}

/**
 * Shared by the CLI, desktop startup and development tests. The auth foundation
 * predates the baseline's CREATE TABLE IF NOT EXISTS, leaving two fields absent.
 * Some SQLite versions also accepted the missing column as a string expression.
 * Never merge or discard users to make a unique constraint pass.
 */
function ensureLocalAuthSchema(db, log) {
  const result = { addedColumns: [], rebuiltIndex: false };
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = userColumns(db);
    if (!columns.has("id")) throw new Error("User table missing. Apply the migration history first.");
    for (const column of ["username", "passwordHash"]) {
      if (!columns.has(column)) {
        db.exec('ALTER TABLE "User" ADD COLUMN "' + column + '" TEXT');
        result.addedColumns.push(column);
      }
    }
    const index = db.prepare("PRAGMA index_list('User')").all().find((row) => row.name === "User_username_key");
    const fields = db.prepare("PRAGMA index_info('User_username_key')").all();
    if (!index?.unique || index.partial || fields.length !== 1 || fields[0].name !== "username") {
      if (db.prepare('SELECT 1 FROM "User" WHERE username IS NOT NULL GROUP BY username HAVING COUNT(*) > 1 LIMIT 1').get()) {
        throw new Error("Conflicting usernames. Restore a backup or reconcile the affected accounts before upgrading.");
      }
      if (index) db.exec('DROP INDEX "User_username_key"');
      db.exec('CREATE UNIQUE INDEX "User_username_key" ON "User"("username")');
      result.rebuiltIndex = true;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  for (const column of result.addedColumns) log?.info("schema: added User." + column);
  if (result.rebuiltIndex) log?.info("schema: repaired unique username index");
  return result;
}

function countUsers(db) {
  return Number(db.prepare('SELECT COUNT(*) AS c FROM "User"').get().c);
}

/** Same format as lib/auth/password.ts in the application: "salt:scrypt(64 bytes)". */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function asTrimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function validateAccountInput(input) {
  const username = asTrimmedString(input && input.username);
  const displayName = asTrimmedString(input && input.displayName) || username;
  const emailRaw = asTrimmedString(input && input.email).toLowerCase();
  const password = typeof (input && input.password) === "string" ? input.password : "";

  if (!USERNAME_RE.test(username)) {
    throw new Error("Username must be 3 to 32 characters: letters, numbers, dot, dash or underscore.");
  }
  // The NEXUS Owner's own username and email are reserved (only for new accounts; see reserved-identity.js).
  if (isReservedUsername(username)) throw new Error(RESERVED_NAME_MESSAGE);
  if (displayName.length > 80) throw new Error("Display name is too long (80 characters max).");
  const email = emailRaw || `${username.toLowerCase()}@local.nexus`;
  if (!EMAIL_RE.test(email) || email.length > 254) throw new Error("Email address is not valid.");
  if (isReservedEmail(email)) throw new Error(RESERVED_EMAIL_MESSAGE);
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  return { username, displayName, email, password };
}

/**
 * Creates the local owner account during desktop first run after the license check.
 * The automated smoke runner exercises the same path with disposable data.
 */
function createLocalAdmin(db, input) {
  const account = validateAccountInput(input);
  const clash = db
    .prepare('SELECT id FROM "User" WHERE username = ? OR email = ? OR firebaseUid = ?')
    .get(account.username, account.email, account.username);
  if (clash) throw new Error("That username or email is already taken.");

  const id = `local_${crypto.randomBytes(12).toString("hex")}`;
  const now = new Date().toISOString();
  const perpetual = "2099-12-31T23:59:59.000Z";
  const passwordHash = hashPassword(account.password);

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO "User" (
        id, firebaseUid, username, email, displayName, isAdmin,
        accessStatus, subscriptionStatus, subscriptionStartedAt, subscriptionExpiresAt, subscriptionPlan,
        approvedAt, approvedBy, accessReason, passwordHash, accountStatus, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, 1, 'ACTIVE', 'ACTIVE', ?, ?, 'ENTERPRISE', ?, 'desktop-first-run', 'Local desktop owner account', ?, 'ACTIVE', ?, ?)`
    ).run(id, account.username, account.username, account.email, account.displayName, now, perpetual, now, passwordHash, now, now);
    db.prepare(
      `INSERT INTO "UserSettings" (
        id, userId, locale, region, timezone, currency, timeFormat, dateFormat,
        reduceMotion, neuralAnimationLevel, soundEnabled, emailNotifications,
        approvalNotifications, taskNotifications, createdAt, updatedAt
      ) VALUES (?, ?, 'en-SG', 'SG', 'Asia/Singapore', 'SGD', '24h', 'DD MMM YYYY', 0, 'FULL', 0, 1, 1, 1, ?, ?)`
    ).run(`settings_${id}`, id, now, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { id, username: account.username, email: account.email };
}

/**
 * Stores the first-run answer to "send anonymous usage steps" in the app's UsageTelemetry row
 * (migration 20261105090000_usage_consent). The app reads it and sends nothing unless it is 1.
 * A "yes" also gets a fresh random telemetry id (32 bytes, hex): that id, never the device id,
 * is what the app sends. Throws when the row cannot be written, so the caller can tell the user.
 */
function saveUsageConsent(db, consent) {
  const now = new Date().toISOString();
  const telemetryId = consent ? crypto.randomBytes(32).toString("hex") : null;
  db.prepare(
    `INSERT INTO "UsageTelemetry" (id, consent, consentAt, telemetryId, firstStartAt, sentEvents, updatedAt)
     VALUES ('device', ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET consent = excluded.consent, consentAt = excluded.consentAt,
       telemetryId = excluded.telemetryId, sentEvents = '', updatedAt = excluded.updatedAt`
  ).run(consent ? 1 : 0, now, telemetryId, now, now);
}

module.exports = { openDb, ensureLocalAuthSchema, countUsers, createLocalAdmin, validateAccountInput, saveUsageConsent, MIN_PASSWORD_LENGTH };
