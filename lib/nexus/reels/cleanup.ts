import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "../../prisma";
import { ownerReelsWorkspace, sha256Of, sourceRoot, type ImportTarget } from "./auto-import";
import { isLibraryFile, removeLibraryItem } from "./reel-library";
import { CLEANUP_SCRIPT_SHA256, SCRIPT_CHANGED, scriptHashMatches } from "./cleanup-rules";
import { POSTED_ON, VIDEO_NAME, cleanupBriefLine, cleanupDue, parseScriptTotals, qualifies, sgDate } from "./cleanup-rules";

/**
 * Posted-reel clean-up (Owner only, OFF until he switches it on). Once a day from 3am Singapore time,
 * for each library video that last posted 10 or more days ago and has nothing still planned, approved
 * or posting, in this order:
 *   1. reel-cleanup.ps1 -Video <name> -PostedOn <date> -Apply (deletes the video copies in nexus-reels
 *      and the Reel Machine folders, keeps text notes, renames OK-TO-UPLOAD.txt to POSTED-CLEANED.txt);
 *   2. then the library item and NEXUS's own copy are removed.
 * And once a day: reel-cleanup.ps1 -RenderTemp -Apply. Every action is logged (ReelCleanup).
 * Instagram is never touched. Deletion is permanent (no Recycle Bin), so the switch starts OFF.
 */

/** Fixed path: no setting or environment variable can point NEXUS at a different script. */
export function cleanupScript(): string {
  return path.join(os.homedir(), "Projects", "saik-jarvis", "tools", "reel-cleanup.ps1");
}

/** Keep the script's full list of deleted files in the log (it prints one line per file). */
const MAX_LOG_OUTPUT = 20000;

export interface ScriptResult {
  code: number;
  stdout: string;
}
export interface CleanupDeps {
  /** Runs reel-cleanup.ps1 with these arguments (no shell). */
  runScript: (args: string[]) => Promise<ScriptResult>;
  freeGb: () => Promise<number | null>;
  /** SHA-256 (hex) of the script as it is on disk now; null when it cannot be read. */
  scriptSha256?: () => Promise<string | null>;
  now?: Date;
}

export function defaultCleanupDeps(): CleanupDeps {
  return {
    runScript: (args) =>
      new Promise((resolve) => {
        execFile(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", cleanupScript(), ...args],
          { windowsHide: true, timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 },
          (err, stdout, stderr) => {
            const code = err ? (typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code as number) : 1) : 0;
            resolve({ code, stdout: `${stdout || ""}${stderr ? `\n${stderr}` : ""}` });
          }
        );
      }),
    freeGb: async () => {
      try {
        const s = await fsp.statfs(sourceRoot());
        return Math.round(((s.bavail * s.bsize) / 1024 ** 3) * 10) / 10;
      } catch {
        return null;
      }
    },
  };
}

/** Every file in nexus-reels with this exact name. The script cleans every match, so it must be one. */
async function findByName(root: string, leaf: string): Promise<string[]> {
  const hits: string[] = [];
  const want = leaf.toLowerCase();
  const queue = [root];
  let seen = 0;
  while (queue.length && seen < 5000) {
    const dir = queue.shift()!;
    seen += 1;
    let entries: fs.Dirent[] = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      // Symlinks and junctions count as a match too, so a linked copy is never missed.
      if (e.isDirectory() || e.isSymbolicLink()) queue.push(path.join(dir, e.name));
      if (!e.isDirectory() && e.name.toLowerCase() === want) hits.push(path.join(dir, e.name));
    }
  }
  return hits;
}

const VIDEO_EXT = /\.(mp4|mov)$/i;

/**
 * Why the script must not be run on this released copy, or null when it is safe. The script deletes
 * every non-text file under the copy's folder (subfolders too, and Windows PowerShell 5.1 follows
 * junctions), so the folder must hold this one reel only: not the reels folder itself, no other video,
 * no other released reel, no symlink or junction, and the copy must be the same video NEXUS posted.
 */
async function unsafeReleasedCopy(root: string, hit: string, libraryCopy: string): Promise<string | null> {
  const folder = path.dirname(hit);
  const rel = path.relative(path.resolve(root), path.resolve(folder));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return "The video sits directly in the reels folder (or outside it); the script would clean too much.";
  // The folder and every folder above it (up to the reels folder) must be real folders.
  for (let d = folder; path.resolve(d) !== path.resolve(root); d = path.dirname(d)) {
    const st = await fsp.lstat(d).catch(() => null);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return "The reel's folder is a link or junction.";
    if (path.dirname(d) === d) break;
  }
  const queue = [folder];
  while (queue.length) {
    const dir = queue.shift()!;
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => null);
    if (!entries) return "The reel's folder could not be read.";
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) return "The reel's folder has a link or junction inside it.";
      if (e.isDirectory()) {
        queue.push(full);
        continue;
      }
      if (VIDEO_EXT.test(e.name) && path.resolve(full).toLowerCase() !== path.resolve(hit).toLowerCase()) return "The reel's folder has another video in it.";
      if (dir !== folder && e.name.toLowerCase() === "ok-to-upload.txt") return "The reel's folder has another released reel inside it.";
    }
  }
  // Same video as the one NEXUS posted (same size and SHA-256), not just the same name.
  const [a, b] = await Promise.all([fsp.stat(hit).catch(() => null), fsp.stat(libraryCopy).catch(() => null)]);
  if (!a || !b) return "NEXUS's copy or the released copy is missing, so they cannot be compared.";
  if (a.size !== b.size || (await sha256Of(hit)) !== (await sha256Of(libraryCopy))) return "The file in nexus-reels with this name is a different video.";
  return null;
}

export interface CleanupSummary {
  ran: boolean;
  reason?: string;
  cleaned: string[];
  skipped: number;
  failed: number;
  bytesFreed: number;
  freeGb: number | null;
}

let running = false;

/** One clean-up run, if it is due (or forced for "Clean up now"). */
export async function runCleanupIfDue(opts: { target?: ImportTarget | null; force?: boolean; deps?: CleanupDeps } = {}): Promise<CleanupSummary> {
  const none = (reason: string): CleanupSummary => ({ ran: false, reason, cleaned: [], skipped: 0, failed: 0, bytesFreed: 0, freeGb: null });
  if (running) return none("A clean-up is already running.");
  running = true;
  try {
    const deps = opts.deps || defaultCleanupDeps();
    const now = deps.now || new Date();
    const target = opts.target === undefined ? await ownerReelsWorkspace() : opts.target;
    if (!target) return none("No NEXUS Owner reels workspace on this PC.");
    const settings = await prisma.reelAutoImportSettings.findUnique({ where: { workspaceId: target.workspaceId } });
    if (!settings?.cleanupEnabled) return none("Clean-up is switched off.");
    if (!opts.force && !cleanupDue(settings, now)) return none("Not due yet.");
    if (!opts.deps && process.platform !== "win32") return none("Clean-up runs on Windows only.");
    if (!opts.deps) {
      try {
        await fsp.access(cleanupScript());
      } catch {
        return none("The clean-up script was not found.");
      }
    }
    // The folder reel-cleanup.ps1 itself searches (fixed in the script). Tests pass their own deps and folder.
    const SCRIPT_RELEASED_ROOT = opts.deps ? sourceRoot() : path.join(os.homedir(), "Projects", "nexus-reels");
    const today = sgDate(now).date;
    // Claim today's run, so two ticks can never run it twice.
    const claim = await prisma.reelAutoImportSettings.updateMany({
      where: { workspaceId: target.workspaceId, cleanupEnabled: true, OR: [{ lastCleanupOn: null }, { lastCleanupOn: { not: today } }] },
      data: { lastCleanupOn: today },
    });
    if (claim.count !== 1 && !opts.force) return none("Already ran today.");

    // Hash pin: the script must be byte-for-byte the reviewed one. Checked now and again before every
    // run of it, so a change part-way through also stops the run. A mismatch keeps everything.
    const readHash = deps.scriptSha256 || (() => sha256Of(cleanupScript()).catch(() => null));
    const pinOk = async () => scriptHashMatches(await readHash());
    const pinFailed = async () => {
      const actual = await readHash();
      await prisma.reelCleanup.create({
        data: { workspaceId: target.workspaceId, videoName: "reel-cleanup.ps1", status: "FAILED", output: `${SCRIPT_CHANGED}: SHA-256 is ${actual || "unreadable"}, expected the reviewed ${CLEANUP_SCRIPT_SHA256}. Nothing was run or deleted.` },
      });
      await prisma.reelAutoImportSettings.update({ where: { workspaceId: target.workspaceId }, data: { lastCleanupSummary: `Not run: ${SCRIPT_CHANGED}. Nothing was deleted.` } });
      console.warn(`[NEXUS Reels] Clean-up not run: ${SCRIPT_CHANGED}.`);
    };
    if (!(await pinOk())) {
      await pinFailed();
      return { ...none(SCRIPT_CHANGED), failed: 1 };
    }

    const summary: CleanupSummary = { ran: true, cleaned: [], skipped: 0, failed: 0, bytesFreed: 0, freeGb: null };
    const log = (data: { libraryItemId?: string | null; videoName: string; postedOn?: string | null; status: string; bytesFreed?: number; freeGbAfter?: number | null; output?: string }) =>
      prisma.reelCleanup.create({ data: { workspaceId: target.workspaceId, ...data, output: data.output?.slice(-MAX_LOG_OUTPUT) } });

    const items = await prisma.reelLibraryItem.findMany({ where: { workspaceId: target.workspaceId } });
    let scriptChanged = false;
    for (const item of items) {
      const uses = await prisma.scheduledPost.findMany({ where: { workspaceId: target.workspaceId, filePath: item.filePath }, select: { status: true, date: true } });
      const q = qualifies(uses, today);
      if (!q.ok) continue;
      const leaf = path.basename(item.originalName.replace(/\\/g, "/")) || path.basename(item.filePath);
      if (!VIDEO_NAME.test(leaf)) {
        await log({ libraryItemId: item.id, videoName: leaf.slice(0, 200), postedOn: q.lastPosted, status: "SKIPPED", output: "Not a plain video file name." });
        summary.skipped += 1;
        continue;
      }
      if (!q.lastPosted || !POSTED_ON.test(q.lastPosted)) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "SKIPPED", output: "The last posting date is not a plain date." });
        summary.skipped += 1;
        continue;
      }
      if (!isLibraryFile(item.filePath)) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "SKIPPED", output: "NEXUS's copy is not in its library folder; left alone." });
        summary.skipped += 1;
        continue;
      }
      const hits = await findByName(SCRIPT_RELEASED_ROOT, leaf);
      if (hits.length > 1) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "SKIPPED", output: "More than one file in nexus-reels has this name; the script would clean them all." });
        summary.skipped += 1;
        continue;
      }
      const unsafe = hits.length === 1 ? await unsafeReleasedCopy(SCRIPT_RELEASED_ROOT, hits[0], item.filePath) : null;
      if (unsafe) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "SKIPPED", output: unsafe });
        summary.skipped += 1;
        continue;
      }
      // The script changed since the run started: stop here and keep everything.
      if (!(await pinOk())) {
        scriptChanged = true;
        break;
      }
      // 1. The script first (released folder, Reel Machine copies, marker renamed).
      const res = await deps.runScript(["-Video", leaf, "-PostedOn", q.lastPosted!, "-Apply"]);
      const totals = parseScriptTotals(res.stdout);
      // Any refusal by the script (exit code 1) or other error: FAILED for this reel, NEXUS's copy kept.
      if (res.code !== 0) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "FAILED", output: `Script refused or failed (exit code ${res.code}); NEXUS's copy kept.
${res.stdout}` });
        summary.failed += 1;
        continue;
      }
      // 2. Then NEXUS's own copy and the library item.
      try {
        await removeLibraryItem(target.workspaceId, item.id);
      } catch (err) {
        await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "FAILED", bytesFreed: totals.freedBytes, output: `${res.stdout}\nLibrary item not removed: ${err instanceof Error ? err.message : "error"}` });
        summary.failed += 1;
        continue;
      }
      const freed = totals.freedBytes + item.sizeBytes;
      await log({ libraryItemId: item.id, videoName: leaf, postedOn: q.lastPosted, status: "CLEANED", bytesFreed: freed, freeGbAfter: totals.freeGb, output: res.stdout });
      summary.cleaned.push(leaf);
      summary.bytesFreed += freed;
    }

    if (scriptChanged || !(await pinOk())) {
      await pinFailed();
      summary.failed += 1;
      summary.freeGb = await deps.freeGb();
      return summary;
    }
    // Once a day: old render temp folders.
    const temp = await deps.runScript(["-RenderTemp", "-Apply"]);
    const tempTotals = parseScriptTotals(temp.stdout);
    await log({ videoName: "render-temp", status: temp.code === 0 ? "CLEANED" : "FAILED", bytesFreed: tempTotals.freedBytes, freeGbAfter: tempTotals.freeGb, output: temp.stdout });
    if (temp.code === 0) summary.bytesFreed += tempTotals.freedBytes;
    else summary.failed += 1;

    summary.freeGb = (await deps.freeGb()) ?? tempTotals.freeGb;
    const line = cleanupBriefLine({ cleaned: summary.cleaned.length, bytesFreed: summary.bytesFreed, freeGb: summary.freeGb, failed: summary.failed }) || "Nothing to clean.";
    await prisma.reelAutoImportSettings.update({ where: { workspaceId: target.workspaceId }, data: { lastCleanupSummary: line } });
    console.log(`[NEXUS Reels] Clean-up: ${line}`);
    return summary;
  } finally {
    running = false;
  }
}

/** The morning brief line: clean-ups in the last 24 hours. Null when nothing was cleaned or failed. */
export async function cleanupBriefLineFor(workspaceId: string, now = new Date()): Promise<string | null> {
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const rows = await prisma.reelCleanup.findMany({ where: { workspaceId, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } });
  const reels = rows.filter((r) => r.videoName !== "render-temp");
  const lastFree = [...rows].reverse().find((r) => r.freeGbAfter !== null)?.freeGbAfter ?? null;
  return cleanupBriefLine({
    cleaned: reels.filter((r) => r.status === "CLEANED").length,
    bytesFreed: rows.filter((r) => r.status === "CLEANED").reduce((n, r) => n + r.bytesFreed, 0),
    freeGb: lastFree,
    failed: rows.filter((r) => r.status === "FAILED").length,
  });
}
