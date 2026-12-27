import type { PrismaClient } from "@prisma/client";
import { readdir } from "node:fs/promises";
import path from "node:path";

/** Check the shipped migration set as well as the historical fields outside that set. */
export async function databaseReady(db: PrismaClient) {
  try {
    const directory = path.join(process.cwd(), "prisma", "migrations");
    const expected = (await readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && /^\d+_/.test(entry.name))
      .map(entry => entry.name);
    if (!expected.length) return false;
    const rows = await db.$queryRaw<Array<{ name: string; complete: bigint }>>`
      SELECT migration_name AS name, finished_at IS NOT NULL AS complete
      FROM "_prisma_migrations" WHERE rolled_back_at IS NULL
    `;
    const finished = new Set(rows.filter(row => Number(row.complete) === 1).map(row => row.name));
    if (rows.length !== finished.size || !expected.every(name => finished.has(name))) return false;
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
