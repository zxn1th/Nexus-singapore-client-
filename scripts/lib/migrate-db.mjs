import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import desktopDb from "../../desktop/lib/db.js";

export const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const schemaDir = path.join(projectRoot, "prisma");

/** Prisma resolves relative SQLite URLs from schema.prisma, not the invoking shell. */
export function sqlitePath(url) {
  if (!url?.startsWith("file:")) throw new Error("Set DATABASE_URL to a file: SQLite URL.");
  const file = url.slice(5).split("?")[0];
  if (!file || file === ":memory:" || file.startsWith("//") || file.includes("#")) {
    throw new Error("Use file:/absolute/path.db or file:./relative.db with a persistent database.");
  }
  return path.resolve(schemaDir, file);
}

export function prismaCli(args, databaseUrl, stdio = "pipe") {
  execFileSync(process.execPath, [path.join(projectRoot, "node_modules/prisma/build/index.js"), ...args], {
    cwd: projectRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    stdio,
  });
}

export function migrateDatabase(url, { verbose = false } = {}) {
  const file = sqlitePath(url);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Some Prisma engines require the SQLite file to exist before migrate deploy.
  fs.closeSync(fs.openSync(file, "a", 0o600));
  prismaCli(["migrate", "deploy"], url, verbose ? "inherit" : "pipe");
  const db = desktopDb.openDb(file);
  try {
    return desktopDb.ensureLocalAuthSchema(db, verbose ? console : undefined);
  } finally {
    db.close();
  }
}
