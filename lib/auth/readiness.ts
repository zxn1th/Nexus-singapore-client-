import type { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// The desktop migrator accepts SQL checked out with either Windows or Unix line endings.
function matchesMigration(sql: string, expected: string) {
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  if (digest(sql) === expected) return true;
  const lf = sql.replace(/\r\n/g, "\n");
  return digest(lf) === expected || digest(lf.replace(/\n/g, "\r\n")) === expected;
}

/** Check the shipped migration set as well as the historical fields outside that set. */
export async function databaseReady(db: PrismaClient) {
  try {
    const directory = path.join(process.cwd(), "prisma", "migrations");
    const expected = (await readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && /^\d+_/.test(entry.name))
      .map(entry => entry.name);
    if (!expected.length) return false;
    const rows = await db.$queryRaw<Array<{ name: string; checksum: string; complete: bigint }>>`
      SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS complete
      FROM "_prisma_migrations" WHERE rolled_back_at IS NULL
    `;
    // Reject newer databases as well as partial upgrades. An older server may
    // otherwise start writing to tables whose meaning has changed.
    const finished = new Map(rows.filter(row => Number(row.complete) === 1).map(row => [row.name, row.checksum]));
    if (rows.length !== expected.length || finished.size !== expected.length) return false;
    const matches = await Promise.all(expected.map(async name => {
      const checksum = finished.get(name);
      return !!checksum && matchesMigration(await readFile(path.join(directory, name, "migration.sql"), "utf8"), checksum);
    }));
    if (!matches.every(Boolean)) return false;
    const columns = await db.$queryRaw<Array<{ name: string }>>`PRAGMA table_info('User')`;
    if (!["username", "passwordHash", "sessionsValidAfter"].every(key => columns.some(col => col.name === key))) return false;
    const indexes = await db.$queryRaw<Array<{ name: string; unique: bigint; partial: bigint }>>`PRAGMA index_list('User')`;
    const fields = await db.$queryRaw<Array<{ name: string | null }>>`PRAGMA index_info('User_username_key')`;
    return indexes.some(idx => idx.name === "User_username_key" && Number(idx.unique) === 1 && !Number(idx.partial))
      && fields.length === 1 && fields[0].name === "username";
  } catch {
    return false;
  }
}
