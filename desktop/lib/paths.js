"use strict";

const path = require("node:path");
const { app } = require("electron");

/**
 * Where the read-only application bundle (Next.js standalone output) lives.
 * Packaged: <install>/resources/nexus-app (copied by scripts/after-pack.cjs). Development: ../.next/standalone.
 */
function resolveSourceAppDir() {
  if (app.isPackaged) return path.join(process.resourcesPath, "nexus-app");
  if (process.env.NEXUS_DESKTOP_APP_DIR) return path.resolve(process.env.NEXUS_DESKTOP_APP_DIR);
  return path.resolve(__dirname, "..", "..", ".next", "standalone");
}

/**
 * Prisma expects SQLite URLs as file:<path>. Forward slashes work on every platform.
 */
function toPrismaFileUrl(absolutePath) {
  return `file:${absolutePath.split(path.sep).join("/")}`;
}

function getPaths() {
  const userData = app.getPath("userData");
  return {
    userData,
    sourceAppDir: resolveSourceAppDir(),
    runtimeRoot: path.join(userData, "runtime"),
    dbPath: path.join(userData, "nexus.db"),
    secretsPath: path.join(userData, "secrets.enc"),
    connectorEnvPath: path.join(userData, "connectors.env"),
    configPath: path.join(userData, "config.json"),
    logsDir: path.join(userData, "logs"),
  };
}

module.exports = { getPaths, toPrismaFileUrl };
