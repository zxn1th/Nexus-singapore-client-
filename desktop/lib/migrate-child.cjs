"use strict";

/**
 * Applies prisma/migrations/<name>/migration.sql files through the application's own Prisma
 * client, so the SQL runs on the same SQLite engine `prisma migrate deploy` uses (same quoting
 * rules, same behaviour). Executed as a child process in Node mode:
 *
 *   ELECTRON_RUN_AS_NODE=1 <electron> migrate-child.cjs <runtimeDir> <databaseUrl> <migrationsDir>
 *
 * Writes one JSON line to stdout: { ok, applied: [...], skipped: [...], error? }.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MIGRATIONS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

/**
 * Splits a SQL script into statements: honours line comments, block comments, single- and
 * double-quoted text, and CREATE TRIGGER ... BEGIN ... END bodies.
 */
function splitSql(script) {
  const statements = [];
  let current = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTrigger = false;
  while (i < script.length) {
    const ch = script[i];
    const next = script[i + 1];
    if (!inSingle && !inDouble && ch === "-" && next === "-") {
      const end = script.indexOf("\n", i);
      i = end === -1 ? script.length : end;
      continue;
    }
    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      const end = script.indexOf("*/", i + 2);
      i = end === -1 ? script.length : end + 2;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    current += ch;
    if (!inSingle && !inDouble) {
      if (!inTrigger && /create\s+(temp\s+|temporary\s+)?trigger\s*$/i.test(current)) inTrigger = true;
      if (ch === ";") {
        if (inTrigger && !/\bend\s*;$/i.test(current)) {
          i += 1;
          continue;
        }
        const statement = current.slice(0, -1).trim();
        if (statement) statements.push(statement);
        current = "";
        inTrigger = false;
      }
    }
    i += 1;
  }
  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function listMigrations(migrationsDir) {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(migrationsDir, entry.name, "migration.sql")))
    .map((entry) => entry.name)
    .sort();
}

async function main() {
  const [runtimeDir, databaseUrl, migrationsDir] = process.argv.slice(2);
  if (!runtimeDir || !databaseUrl || !migrationsDir) throw new Error("usage: migrate-child <runtimeDir> <databaseUrl> <migrationsDir>");
  const { PrismaClient } = require(path.join(runtimeDir, "node_modules", "@prisma", "client"));
  const prisma = new PrismaClient({ datasources: { db: { url: `${databaseUrl}?connection_limit=1` } } });
  const result = { ok: true, applied: [], skipped: [] };
  try {
    await prisma.$executeRawUnsafe(MIGRATIONS_TABLE_SQL);
    const rows = await prisma.$queryRawUnsafe(
      'SELECT migration_name, checksum, finished_at IS NOT NULL AS done FROM "_prisma_migrations" WHERE rolled_back_at IS NULL'
    );
    if (rows.some((row) => !Number(row.done))) {
      throw new Error("An earlier migration is incomplete. Restore the last consistent backup before upgrading.");
    }
    const finished = new Map(rows.map((row) => [row.migration_name, row.checksum]));
    for (const name of listMigrations(migrationsDir)) {
      const bytes = fs.readFileSync(path.join(migrationsDir, name, "migration.sql"));
      const digest = (data) => crypto.createHash("sha256").update(data).digest("hex");
      const checksum = digest(bytes);
      if (finished.has(name)) {
        // Source archives can legitimately change line endings between Windows and macOS.
        const lf = bytes.toString("utf8").replace(/\r\n/g, "\n");
        if (![checksum, digest(lf), digest(lf.replace(/\n/g, "\r\n"))].includes(finished.get(name))) {
          throw new Error("Applied migration differs from the installed history: " + name);
        }
        result.skipped.push(name);
        continue;
      }
      const startedAt = new Date().toISOString();
      const statements = splitSql(bytes.toString("utf8"));
      const rebuild = statements.some((sql) => /^PRAGMA\s+foreign_keys\s*=\s*OFF/i.test(sql));
      // SQLite ignores changes to foreign_keys inside a transaction. Use the single
      // connection outside it for table rebuilds, then check integrity before commit.
      if (rebuild) await prisma.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
      try {
        await prisma.$transaction(async (tx) => {
          for (const statement of statements) await tx.$executeRawUnsafe(statement);
          if (rebuild && (await tx.$queryRawUnsafe("PRAGMA foreign_key_check")).length) {
            throw new Error("Foreign-key check failed");
          }
          await tx.$executeRawUnsafe(
            'INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)',
            crypto.randomUUID(), checksum, new Date().toISOString(), name, startedAt, statements.length
          );
        }, { timeout: 60000 });
      } catch (cause) {
        throw new Error("Migration " + name + " failed and rolled back. Verify the backup and database before retrying.", { cause });
      } finally {
        if (rebuild) await prisma.$executeRawUnsafe("PRAGMA foreign_keys=ON");
      }
      result.applied.push(name);
    }
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
  return result;
}

main()
  .then((result) => {
    process.stdout.write(JSON.stringify(result) + "\n");
    process.exitCode = 0;
  })
  .catch((error) => {
    process.stdout.write(JSON.stringify({ ok: false, error: error.message }) + "\n");
    process.exitCode = 1;
  });
