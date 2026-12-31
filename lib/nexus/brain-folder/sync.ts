import { dataRoot } from "@/lib/storage/data-root";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { prisma } from "../../prisma";
import { secondBrainStore } from "../second-brain/store";
import { computeContentHash } from "../second-brain/parsers";
import {
  BRAIN_COLLECTION,
  BRAIN_MAX_BYTES,
  README_NAME,
  README_TEXT,
  checkFolderPath,
  defaultBrainFolder,
  formatFor,
  skipReason,
} from "./rules";

/**
 * Keeps the watched "NEXUS Brain" folder in sync with a workspace's Second Brain.
 * New and changed files are added through secondBrainStore.ingestDocument (the same path
 * as an upload); deleted files are removed; a rename is a remove and an add. Every file
 * is tracked by path, size and modified time (then its content hash) in BrainFolderFile,
 * so a restart never adds a file again. NEXUS only reads the folder: it never changes,
 * moves or deletes the user's files.
 */

const MAX_DEPTH = 10;
const MAX_FILES = 5000;
const MAX_DIRS = 2000;
const RETRY_FAILED_MS = 24 * 3600 * 1000; // a file that failed is tried again when it changes, or after a day
const RETRY_LOCKED_MS = 15 * 60 * 1000; // a file that couldn't be opened (still copying) is tried again sooner
const LOCKED_MESSAGE = "Couldn't open the file (it may still be copying). NEXUS will try again.";
const DATA_DIR = dataRoot();

export interface SyncResult {
  added: number;
  updated: number;
  removed: number;
  failed: number;
  skipped: number;
}

export interface BrainFolderFileView {
  relPath: string;
  status: string;
  errorMessage: string | null;
  sizeBytes: number;
  syncedAt: string;
}

export interface BrainFolderStatus {
  enabled: boolean;
  folderPath: string;
  isDefault: boolean;
  exists: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  synced: number;
  failed: number;
  skipped: number;
  /** Files that need attention first, then the most recently synced. */
  files: BrainFolderFileView[];
}

export class BrainFolderError extends Error {
  statusCode = 400;
}

function pathOptions() {
  return { dataDir: DATA_DIR };
}

export function folderFor(settings: { folderPath: string | null } | null): string {
  return settings?.folderPath || defaultBrainFolder();
}

/** Creates the folder and its README the first time (an existing README is never touched). */
export function ensureFolder(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  const readme = path.join(dir, README_NAME);
  try {
    fs.writeFileSync(readme, README_TEXT, { encoding: "utf8", flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "EEXIST") throw err;
  }
}

interface FoundFile {
  relPath: string;
  absPath: string;
  sizeBytes: number;
  mtimeMs: number;
}

async function walk(root: string): Promise<{ files: FoundFile[]; warning: string | null }> {
  const files: FoundFile[] = [];
  let truncated = false;
  let unreadable = false;
  let dirs = 0;
  async function visit(dir: string, depth: number) {
    if (truncated) return;
    if (depth > MAX_DEPTH) {
      unreadable = true;
      return;
    }
    dirs += 1;
    if (dirs > MAX_DIRS) {
      truncated = true;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      unreadable = true;
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (entry.isSymbolicLink() || skipReason(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(abs, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (files.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      let stat: fs.Stats;
      try {
        stat = await fsp.stat(abs);
      } catch {
        unreadable = true;
        continue;
      }
      const relPath = path.relative(root, abs).split(path.sep).join("/");
      if (relPath === README_NAME && stat.size === Buffer.byteLength(README_TEXT)) {
        const text = await fsp.readFile(abs, "utf8").catch(() => "");
        if (text === README_TEXT) continue; // NEXUS's own README stays out of the Second Brain
      }
      // Whole milliseconds: the database keeps them exactly, so an unchanged file always compares equal.
      files.push({ relPath, absPath: abs, sizeBytes: stat.size, mtimeMs: Math.floor(stat.mtimeMs) });
    }
  }
  await visit(root, 0);
  const warning = truncated
    ? `Only part of the folder was scanned (up to ${MAX_FILES} files in ${MAX_DIRS} folders). Previously indexed files were kept.`
    : unreadable
      ? `Some paths could not be scanned. Check folder permissions and nesting (up to ${MAX_DEPTH} levels). Previously indexed files were kept.`
      : null;
  return { files, warning };
}

type FileRow = Awaited<ReturnType<typeof prisma.brainFolderFile.findMany>>[number];

/** An unchanged file that failed is read again only after a while, never on every tick. */
export function retryDue(row: { status: string; errorMessage: string | null; syncedAt: Date }, now: Date): boolean {
  if (row.status !== "FAILED") return false;
  const wait = row.errorMessage === LOCKED_MESSAGE ? RETRY_LOCKED_MS : RETRY_FAILED_MS;
  return now.getTime() - row.syncedAt.getTime() >= wait;
}

/**
 * Drops a file's Second Brain document if NEXUS made it and no other tracked file shares it
 * (a sharer takes it over instead). Returns true when the document was deleted.
 */
async function releaseDocument(workspaceId: string, row: FileRow): Promise<boolean> {
  if (!row.documentId || !row.ownsDocument) return false;
  const sharer = await prisma.brainFolderFile.findFirst({ where: { workspaceId, documentId: row.documentId, id: { not: row.id } } });
  if (sharer) {
    await prisma.brainFolderFile.update({ where: { id: sharer.id }, data: { ownsDocument: true } });
    return false;
  }
  return secondBrainStore.deleteDocument(workspaceId, row.documentId);
}

interface FileOutcome {
  status: "SYNCED" | "FAILED" | "SKIPPED";
  errorMessage: string | null;
  contentHash: string | null;
  documentId: string | null;
  ownsDocument: boolean;
}

async function ingestFile(workspaceId: string, userId: string, file: FoundFile, knownHashes: Map<string, string>): Promise<FileOutcome> {
  const none = { contentHash: null, documentId: null, ownsDocument: false };
  const format = formatFor(file.relPath);
  if (!format) return { status: "SKIPPED", errorMessage: "NEXUS can't read this type of file.", ...none };
  if (file.sizeBytes === 0) return { status: "SKIPPED", errorMessage: "The file is empty.", ...none };
  if (file.sizeBytes > BRAIN_MAX_BYTES) return { status: "FAILED", errorMessage: "Bigger than 25 MB, so it wasn't added.", ...none };
  let buffer: Buffer;
  try {
    buffer = await fsp.readFile(file.absPath);
  } catch {
    return { status: "FAILED", errorMessage: LOCKED_MESSAGE, ...none };
  }
  const contentHash = computeContentHash(buffer);
  const existing = knownHashes.get(contentHash);
  if (existing) {
    // The same content is already in the Second Brain (uploaded, or another copy in the folder).
    return { status: "SYNCED", errorMessage: null, contentHash, documentId: existing, ownsDocument: false };
  }
  const name = path.posix.basename(file.relPath);
  const doc = await secondBrainStore.ingestDocument({
    workspaceId,
    userId,
    title: name.replace(/\.[^/.]+$/, ""),
    sourceType: "FILE_UPLOAD",
    fileFormat: format,
    originalFileName: name,
    buffer,
    collection: BRAIN_COLLECTION,
    tags: ["nexus-brain-folder"],
  });
  knownHashes.set(contentHash, doc.id);
  if (doc.status === "FAILED") {
    return { status: "FAILED", errorMessage: doc.errorMessage || "NEXUS couldn't read this file.", contentHash, documentId: doc.id, ownsDocument: true };
  }
  return { status: "SYNCED", errorMessage: null, contentHash, documentId: doc.id, ownsDocument: true };
}

const syncLocks = new Map<string, Promise<unknown>>();

/** One folder job at a time per workspace (the minute tick, the folder watcher and the page all ask). */
function withLock<T>(workspaceId: string, job: () => Promise<T>): Promise<T> {
  const previous = syncLocks.get(workspaceId) || Promise.resolve();
  const run = previous.catch(() => undefined).then(job);
  syncLocks.set(workspaceId, run);
  void run
    .finally(() => {
      if (syncLocks.get(workspaceId) === run) syncLocks.delete(workspaceId);
    })
    .catch(() => undefined);
  return run;
}

export function syncFolder(workspaceId: string): Promise<SyncResult | null> {
  return withLock(workspaceId, () => syncFolderNow(workspaceId));
}

async function syncFolderNow(workspaceId: string): Promise<SyncResult | null> {
  const settings = await prisma.brainFolderSettings.findUnique({ where: { workspaceId } });
  if (!settings?.enabled) return null;
  const dir = folderFor(settings);
  const check = checkFolderPath(dir, pathOptions());
  const fail = async (lastError: string) => {
    await prisma.brainFolderSettings.update({ where: { workspaceId }, data: { lastError, lastSyncAt: new Date() } });
    return null;
  };
  if (!check.ok) return fail(check.reason);
  // A folder that disappeared (an unplugged drive, say) is not "every file was deleted".
  if (!fs.existsSync(dir)) return fail("The folder can't be found. Put it back, or choose another folder.");

  const userId = settings.enabledBy || (await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { ownerId: true } }))?.ownerId;
  if (!userId) return null;
  const { files, warning } = await walk(dir);
  const rows = await prisma.brainFolderFile.findMany({ where: { workspaceId } });
  const seen = new Set(files.map((f) => f.relPath));
  const result: SyncResult = { added: 0, updated: 0, removed: 0, failed: 0, skipped: 0 };
  const now = new Date();

  // An incomplete scan cannot establish deletion. Defer removals until a
  // complete scan, then process them first so renames are added under the new name.
  if (!warning) {
    for (const row of rows) {
      if (seen.has(row.relPath)) continue;
      await releaseDocument(workspaceId, row);
      await prisma.brainFolderFile.delete({ where: { id: row.id } });
      result.removed += 1;
    }
  }

  const known = new Map<string, string>();
  for (const doc of secondBrainStore.listDocuments(workspaceId)) if (doc.contentHash) known.set(doc.contentHash, doc.id);
  const byPath = new Map(rows.filter((r) => seen.has(r.relPath)).map((r) => [r.relPath, r]));

  for (const file of files) {
    const row = byPath.get(file.relPath);
    if (row && row.sizeBytes === file.sizeBytes && row.mtimeMs === file.mtimeMs && !retryDue(row, now)) continue; // unchanged
    if (row?.contentHash && row.sizeBytes === file.sizeBytes) {
      const same = await fsp
        .readFile(file.absPath)
        .then((b) => computeContentHash(b) === row.contentHash)
        .catch(() => false);
      if (same) {
        await prisma.brainFolderFile.update({ where: { id: row.id }, data: { mtimeMs: file.mtimeMs } });
        continue; // touched, not changed
      }
    }
    if (row && (await releaseDocument(workspaceId, row)) && row.contentHash) known.delete(row.contentHash);
    const outcome = await ingestFile(workspaceId, userId, file, known);
    const data = {
      sizeBytes: file.sizeBytes,
      mtimeMs: file.mtimeMs,
      contentHash: outcome.contentHash,
      documentId: outcome.documentId,
      ownsDocument: outcome.ownsDocument,
      status: outcome.status,
      errorMessage: outcome.errorMessage,
      syncedAt: now,
    };
    if (row) await prisma.brainFolderFile.update({ where: { id: row.id }, data });
    else await prisma.brainFolderFile.create({ data: { workspaceId, relPath: file.relPath, ...data } });
    if (outcome.status === "FAILED") result.failed += 1;
    else if (outcome.status === "SKIPPED") result.skipped += 1;
    else if (row) result.updated += 1;
    else result.added += 1;
  }

  await prisma.brainFolderSettings.update({
    where: { workspaceId },
    data: { lastSyncAt: now, lastError: warning },
  });
  return result;
}

/** Forgets every tracked file and removes the documents NEXUS made from them (used when the folder changes). */
async function forgetFolder(workspaceId: string): Promise<void> {
  const rows = await prisma.brainFolderFile.findMany({ where: { workspaceId } });
  const made = new Set(rows.filter((r) => r.ownsDocument && r.documentId).map((r) => r.documentId as string));
  for (const id of made) secondBrainStore.deleteDocument(workspaceId, id);
  await prisma.brainFolderFile.deleteMany({ where: { workspaceId } });
}

export interface FolderChange {
  enabled?: boolean;
  folderPath?: string | null;
}

/** Switches watching on or off, or moves it to another folder. A refused path throws BrainFolderError with the reason. */
export async function updateFolderSettings(workspaceId: string, userId: string, change: FolderChange): Promise<BrainFolderStatus> {
  const current = await prisma.brainFolderSettings.findUnique({ where: { workspaceId } });
  let folderPath = current?.folderPath ?? null;
  if (change.folderPath !== undefined) {
    const wanted = change.folderPath?.trim() ? change.folderPath : defaultBrainFolder();
    const check = checkFolderPath(wanted, pathOptions());
    if (!check.ok) throw new BrainFolderError(check.reason);
    const isDefault = check.path.toLowerCase() === defaultBrainFolder().toLowerCase();
    const next = isDefault ? null : check.path;
    if (folderFor({ folderPath: next }).toLowerCase() !== folderFor(current).toLowerCase()) await withLock(workspaceId, () => forgetFolder(workspaceId));
    folderPath = next;
  }
  const enabled = change.enabled ?? current?.enabled ?? false;
  if (enabled) {
    const dir = folderFor({ folderPath });
    const check = checkFolderPath(dir, pathOptions());
    if (!check.ok) throw new BrainFolderError(check.reason);
    try {
      ensureFolder(dir);
    } catch {
      throw new BrainFolderError("NEXUS couldn't create that folder. Check the path, or pick another folder.");
    }
  }
  const data = { enabled, folderPath, lastError: null, ...(change.enabled ? { enabledBy: userId } : {}) };
  await prisma.brainFolderSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, enabledBy: userId, ...data },
    update: data,
  });
  if (enabled) await syncFolder(workspaceId);
  return getFolderStatus(workspaceId);
}

export async function getFolderStatus(workspaceId: string): Promise<BrainFolderStatus> {
  const settings = await prisma.brainFolderSettings.findUnique({ where: { workspaceId } });
  const dir = folderFor(settings);
  const [synced, failed, skipped, attention, recent] = await Promise.all([
    prisma.brainFolderFile.count({ where: { workspaceId, status: "SYNCED" } }),
    prisma.brainFolderFile.count({ where: { workspaceId, status: "FAILED" } }),
    prisma.brainFolderFile.count({ where: { workspaceId, status: "SKIPPED" } }),
    prisma.brainFolderFile.findMany({ where: { workspaceId, status: { not: "SYNCED" } }, orderBy: { syncedAt: "desc" }, take: 50 }),
    prisma.brainFolderFile.findMany({ where: { workspaceId, status: "SYNCED" }, orderBy: { syncedAt: "desc" }, take: 20 }),
  ]);
  return {
    enabled: settings?.enabled ?? false,
    folderPath: dir,
    isDefault: !settings?.folderPath,
    exists: fs.existsSync(dir),
    lastSyncAt: settings?.lastSyncAt ? settings.lastSyncAt.toISOString() : null,
    lastError: settings?.lastError ?? null,
    synced,
    failed,
    skipped,
    files: [...attention, ...recent].map((r) => ({
      relPath: r.relPath,
      status: r.status,
      errorMessage: r.errorMessage,
      sizeBytes: r.sizeBytes,
      syncedAt: r.syncedAt.toISOString(),
    })),
  };
}

/**
 * The Second Brain documents that came from this workspace's NEXUS Brain folder (synced files only).
 * A folder file whose content was already uploaded points at that upload, so it is included too.
 */
export async function brainFolderDocumentIds(workspaceId: string): Promise<string[]> {
  const rows = await prisma.brainFolderFile.findMany({
    where: { workspaceId, status: "SYNCED", documentId: { not: null } },
    select: { documentId: true },
  });
  return Array.from(new Set(rows.map((r) => r.documentId).filter((id): id is string => Boolean(id))));
}

/** Opens the workspace's watched folder in Explorer (Finder on a Mac) on this PC. */
export async function openFolder(workspaceId: string): Promise<void> {
  const settings = await prisma.brainFolderSettings.findUnique({ where: { workspaceId } });
  const dir = folderFor(settings);
  const check = checkFolderPath(dir, pathOptions());
  if (!check.ok) throw new BrainFolderError(check.reason);
  ensureFolder(dir);
  const command = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [dir], { detached: true, stdio: "ignore", windowsHide: false });
  child.on("error", () => undefined);
  child.unref();
}
