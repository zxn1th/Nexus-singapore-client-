// Shared setup for verify scripts that need a database. Import it FIRST, before anything that
// loads Prisma:   import "./lib/test-db.mjs";
//
// The normal CLI bootstrap runs on a new temporary database. This must remain synchronous
// so Prisma cannot initialize before DATABASE_URL is set.
import { migrateDatabase } from "./migrate-db.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-verify-"));
const FILE = path.join(TMP, "test.db");
const DB_URL = `file:${FILE.replace(/\\/g, "/")}`;

migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";
process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY = `test-only-${crypto.randomBytes(24).toString("hex")}`;
process.env.SESSION_SECRET = `test-only-${crypto.randomBytes(24).toString("hex")}`;

export const TEST_DB_URL = DB_URL;

process.on("exit", () => {
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // The database file can still be open on Windows; the temp folder is cleaned by the OS later.
  }
});
