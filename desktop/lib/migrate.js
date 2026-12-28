"use strict";

const path = require("node:path");
const { spawn } = require("node:child_process");
const { toPrismaFileUrl } = require("./paths");

/**
 * Runs desktop/lib/migrate-child.cjs in Node mode so the migration SQL executes through the
 * application's own Prisma engine (identical behaviour to `prisma migrate deploy`).
 * Resolves to { applied: string[], skipped: string[] }.
 */
async function runMigrations({ runtimeDir, dbPath, log }) {
  const { desktopServerEnv } = (await import("./hosted-cases.js")).default;
  const script = path.join(__dirname, "migrate-child.cjs");
  const migrationsDir = path.join(runtimeDir, "prisma", "migrations");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, runtimeDir, toPrismaFileUrl(dbPath), migrationsDir], {
      cwd: runtimeDir,
      env: { ...desktopServerEnv(process.env), ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    // "exit" can precede the final stdout chunk. Wait for both pipes to close.
    child.on("close", (code) => {
      const line = stdout.trim().split("\n").filter(Boolean).pop() || "";
      let result = null;
      try {
        result = JSON.parse(line);
      } catch {}
      if (code === 0 && result && result.ok) {
        for (const name of result.applied) log.info(`migrate: applied ${name}`);
        resolve({ applied: result.applied, skipped: result.skipped });
        return;
      }
      const message = (result && result.error) || stderr.trim().split("\n").pop() || `exit code ${code}`;
      reject(new Error(`Database migration failed: ${message}`));
    });
  });
}

module.exports = { runMigrations };
