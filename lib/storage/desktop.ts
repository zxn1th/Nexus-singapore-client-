import { lstat, readFile, readdir, rm, statfs } from "node:fs/promises";
import path from "node:path";

const logFiles = ["main.log", "server.log"];
const archivedLogs = logFiles.flatMap((name) => [`${name}.1`, `${name}.2`]);
const regenerableCaches = [".next/cache/images", ".next/cache/fetch-cache"];

export interface DesktopStorageUsage {
  workspaceBytes: number;
  cacheBytes: number;
  diagnosticsBytes: number;
  runtimeBytes: number | null;
  recoverableBytes: number;
  reclaimableBytes: number;
  freeBytes: number | null;
}

export function desktopProfileDir() {
  const dir = process.env.NEXUS_DESKTOP_PROFILE_DIR;
  return process.env.NEXUS_DESKTOP === "1" && dir && path.isAbsolute(dir) ? dir : null;
}

function inside(parent: string, child: string) {
  const relative = path.relative(parent, child);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function entryStat(file: string) {
  try {
    return await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function safeEntry(root: string, entry: string) {
  if (!inside(root, entry)) return null;
  let dir = path.dirname(entry);
  while (inside(root, dir)) {
    const info = await entryStat(dir);
    if (!info?.isDirectory()) return null;
    dir = path.dirname(dir);
  }
  if (!(await entryStat(root))?.isDirectory()) return null;
  return entryStat(entry);
}

async function fileTreeBytes(entry: string): Promise<number> {
  const info = await entryStat(entry);
  if (info?.isFile()) return info.size;
  if (!info?.isDirectory()) return 0;
  const names = await readdir(entry).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  let bytes = 0;
  for (const name of names) bytes += await fileTreeBytes(path.join(entry, name));
  return bytes;
}

function storageEntries(profile: string, runtime: string) {
  // Development can run directly from a checkout. Keep cache cleanup inside the managed profile.
  const runtimeRoot = path.join(profile, "runtime");
  const managedRuntime = inside(runtimeRoot, runtime);
  return {
    workspace: [
      ...["nexus.db", "nexus.db-wal", "nexus.db-shm", "nexus.db-journal", "case-files"].map((name) => path.join(profile, name)),
      ...(managedRuntime ? ["data", "public/artifacts", "prisma/nexus-ai-settings.json"].map((name) => path.join(runtime, name)) : []),
    ],
    recoverable: path.join(profile, "runtime-recovery"),
    cache: managedRuntime ? regenerableCaches.map((name) => path.join(runtime, name)) : [],
    activeLogs: logFiles.map((name) => path.join(profile, "logs", name)),
    oldLogs: archivedLogs.map((name) => path.join(profile, "logs", name)),
  };
}

export async function loadDesktopStorage(profile: string, runtime = process.cwd()): Promise<DesktopStorageUsage> {
  const entries = storageEntries(profile, runtime);
  const total = async (paths: string[]) => {
    let bytes = 0;
    for (const file of paths) {
      const info = await safeEntry(profile, file);
      if (info?.isDirectory()) bytes += await fileTreeBytes(file);
      else if (info?.isFile()) bytes += info.size;
    }
    return bytes;
  };
  const [workspaceBytes, cacheBytes, currentLogBytes, oldLogBytes, recoverableBytes, drive, buildInfo] = await Promise.all([
    total(entries.workspace),
    total(entries.cache),
    total(entries.activeLogs),
    total(entries.oldLogs),
    total([entries.recoverable]),
    statfs(profile).catch(() => null),
    readFile(path.join(runtime, "nexus-desktop-build.json"), "utf8").then((text) => {
      const info = JSON.parse(text) as { bundleBytes?: unknown };
      return typeof info.bundleBytes === "number" && Number.isSafeInteger(info.bundleBytes) && info.bundleBytes >= 0
        ? info.bundleBytes
        : null;
    }).catch(() => null),
  ]);
  return {
    workspaceBytes,
    cacheBytes,
    diagnosticsBytes: currentLogBytes + oldLogBytes,
    runtimeBytes: buildInfo,
    recoverableBytes,
    reclaimableBytes: cacheBytes + oldLogBytes,
    freeBytes: drive ? drive.bavail * drive.bsize : null,
  };
}

export async function clearDesktopStorage(profile: string, runtime = process.cwd()) {
  const entries = storageEntries(profile, runtime);
  let skipped = 0;
  for (const [paths, recursive] of [[entries.cache, true], [entries.oldLogs, false]] as const) {
    for (const entry of paths) {
      try {
        const info = await safeEntry(profile, entry);
        if (recursive ? info?.isDirectory() : info?.isFile()) {
          await rm(entry, { recursive, force: true });
        }
      } catch {
        skipped++;
      }
    }
  }
  return { skipped, usage: await loadDesktopStorage(profile, runtime) };
}
