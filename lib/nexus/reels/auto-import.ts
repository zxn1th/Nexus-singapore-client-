import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { prisma } from "../../prisma";
import { isNexusOwner, ownerIdsFrom } from "../product-finder/rules";
import { addLibraryItem } from "./reel-library";
import {
  MARKERS,
  MAX_FOLDERS,
  MAX_IMPORT_BYTES,
  MAX_SCAN_DEPTH,
  SCAN_EVERY_MS,
  briefLine,
  captionFrom,
  folderState,
  importOrder,
  originalNameFor,
  parseSeries,
  seriesKey,
  type Candidate,
} from "./auto-import-rules";

/**
 * Reel auto-import (Owner only). Every 10 minutes, and once when NEXUS starts, released reels in
 * the Owner's nexus-reels folder are copied into the NEXUS reels library, exactly as a Chrome
 * upload would add them. The normal daily plan and auto-approve then give each one a slot.
 * Reads local files only: no network. Shiok Gadgets SG reels are never imported (TikTok only).
 */

export function sourceRoot(): string {
  return process.env.NEXUS_REELS_SOURCE_DIR || path.join(os.homedir(), "Projects", "nexus-reels");
}

export interface ImportTarget {
  workspaceId: string;
  ownerUserId: string;
}

/** The NEXUS Owner's own reels workspace: where his library already is (most videos, then most posting slots). */
export async function ownerReelsWorkspace(): Promise<ImportTarget | null> {
  const admins = await prisma.user.findMany({ where: { isAdmin: true, accountStatus: "ACTIVE" }, select: { id: true, email: true, isAdmin: true } });
  const extra = ownerIdsFrom(process.env.NEXUS_OWNER_IDS);
  const owners: string[] = [];
  for (const a of admins) if (isNexusOwner(a, extra)) owners.push(a.id);
  if (owners.length === 0) return null;
  const memberships = await prisma.workspaceMember.findMany({ where: { userId: { in: owners }, role: "OWNER", status: "ACTIVE" }, select: { workspaceId: true, userId: true } });
  if (memberships.length === 0) return null;
  const scored = await Promise.all(
    memberships.map(async (m) => {
      const [settings, items, slots] = await Promise.all([
        prisma.reelAutoImportSettings.findUnique({ where: { workspaceId: m.workspaceId }, select: { workspaceId: true } }),
        prisma.reelLibraryItem.count({ where: { workspaceId: m.workspaceId } }),
        prisma.postingSlot.count({ where: { workspaceId: m.workspaceId } }),
      ]);
      return { ...m, picked: settings ? 1 : 0, items, slots };
    })
  );
  scored.sort((a, b) => b.picked - a.picked || b.items - a.items || b.slots - a.slots || a.workspaceId.localeCompare(b.workspaceId));
  const best = scored[0];
  // A workspace with no reels and no posting slots is not a reels workspace: nothing to do yet.
  if (!best.picked && best.items === 0 && best.slots === 0) return null;
  return { workspaceId: best.workspaceId, ownerUserId: best.userId };
}

export async function autoImportEnabled(workspaceId: string): Promise<boolean> {
  const row = await prisma.reelAutoImportSettings.findUnique({ where: { workspaceId }, select: { enabled: true } });
  return row ? row.enabled : true;
}

interface FolderInfo {
  folder: string;
  names: string[];
}

/** Every folder under the root (depth and count capped). Folders starting with "." or "_" are skipped. */
async function walk(root: string): Promise<FolderInfo[]> {
  const out: FolderInfo[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length && out.length < MAX_FOLDERS) {
    const { dir, depth } = queue.shift()!;
    let entries: fs.Dirent[] = [];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    out.push({ folder: dir, names: entries.filter((e) => e.isFile()).map((e) => e.name) });
    if (depth >= MAX_SCAN_DEPTH) continue;
    for (const e of entries) {
      if (e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_") && e.name !== "node_modules") queue.push({ dir: path.join(dir, e.name), depth: depth + 1 });
    }
  }
  return out;
}

async function readText(file: string): Promise<string | null> {
  try {
    const stat = await fsp.stat(file);
    if (stat.size > 64 * 1024) return null;
    return await fsp.readFile(file, "utf8");
  } catch {
    return null;
  }
}

export async function sha256Of(file: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

interface Ready extends Candidate {
  videoPath: string | null;
  sizeBytes: number;
  mtimeMs: number;
}

export interface ImportSummary {
  ran: boolean;
  reason?: string;
  imported: string[];
  duplicates: number;
  tooLarge: number;
  failed: number;
}

/** Already looked at (any outcome except FAILED, which is tried again). */
async function alreadyLogged(workspaceId: string, sourcePath: string, sizeBytes: number, mtimeMs: number) {
  return prisma.reelAutoImport.findFirst({ where: { workspaceId, sourcePath, sizeBytes, mtimeMs, status: { not: "FAILED" } } });
}

/** Statuses that mean "this video is in the library". */
const IN_LIBRARY = ["IMPORTED", "DUPLICATE"];

async function log(workspaceId: string, c: Ready, status: string, extra: { sha256?: string | null; reason?: string | null; libraryItemId?: string | null; title?: string | null }) {
  const key = { workspaceId, sourcePath: c.videoPath!, sizeBytes: c.sizeBytes, mtimeMs: c.mtimeMs };
  await prisma.reelAutoImport.upsert({
    where: { workspaceId_sourcePath_sizeBytes_mtimeMs: key },
    create: { ...key, status, sha256: extra.sha256 ?? null, reason: extra.reason ?? null, libraryItemId: extra.libraryItemId ?? null, title: extra.title ?? null },
    update: { status, sha256: extra.sha256 ?? null, reason: extra.reason ?? null, libraryItemId: extra.libraryItemId ?? null, title: extra.title ?? null },
  });
}

/** Same size + same SHA-256 as something already in this workspace's library or import log. */
async function duplicateOf(workspaceId: string, sizeBytes: number, sha: string): Promise<string | null> {
  const logged = await prisma.reelAutoImport.findFirst({ where: { workspaceId, sizeBytes, sha256: sha, status: { in: ["IMPORTED", "DUPLICATE"] } }, select: { libraryItemId: true } });
  if (logged) return logged.libraryItemId || "logged";
  const sameSize = await prisma.reelLibraryItem.findMany({ where: { workspaceId, sizeBytes }, select: { id: true, filePath: true } });
  for (const item of sameSize) {
    try {
      if ((await sha256Of(item.filePath)) === sha) return item.id;
    } catch {
      // The library copy is missing: it cannot be a duplicate of it.
    }
  }
  return null;
}

let running = false;

/** One scan. Safe to call any time; a second call while one runs returns at once. */
export async function runAutoImport(opts: { root?: string; target?: ImportTarget | null; now?: Date } = {}): Promise<ImportSummary> {
  const empty = (reason: string): ImportSummary => ({ ran: false, reason, imported: [], duplicates: 0, tooLarge: 0, failed: 0 });
  if (running) return empty("A scan is already running.");
  running = true;
  try {
    const target = opts.target === undefined ? await ownerReelsWorkspace() : opts.target;
    if (!target) return empty("No NEXUS Owner reels workspace on this PC.");
    if (!(await autoImportEnabled(target.workspaceId))) return empty("Switched off.");
    const root = opts.root || sourceRoot();
    try {
      if (!(await fsp.stat(root)).isDirectory()) return empty("The reels folder was not found.");
    } catch {
      return empty("The reels folder was not found.");
    }

    // Series episodes already in the library (however they got there) count as done and are never
    // changed: hold state, series, caption and plan stay exactly as they are. Names match without case.
    const libEps = await prisma.reelLibraryItem.findMany({ where: { workspaceId: target.workspaceId, series: { not: null }, episode: { not: null } }, select: { series: true, episode: true } });
    const libraryHas = new Set(libEps.map((i) => `${seriesKey(i.series!)}#${i.episode}`));
    const librarySpelling = new Map(libEps.map((i) => [seriesKey(i.series!), i.series!]));
    const summary: ImportSummary = { ran: true, imported: [], duplicates: 0, tooLarge: 0, failed: 0 };

    const candidates: Ready[] = [];
    for (const f of await walk(root)) {
      const lower = f.names.map((n) => n.toLowerCase());
      const hasSeries = lower.includes(MARKERS.series);
      const st = folderState(f.folder, lower);
      if ((st.state === "NOT_RELEASED" || st.state === "CLEANED") && !hasSeries) continue;
      if (st.state === "NEVER") continue;
      const series = hasSeries ? parseSeries(await readText(path.join(f.folder, f.names[lower.indexOf(MARKERS.series)]))) : null;
      if (st.state !== "READY" && !series) continue;
      let videoPath: string | null = null;
      let sizeBytes = 0;
      let mtimeMs = 0;
      let state = st.state;
      let done = series ? libraryHas.has(`${seriesKey(series.series)}#${series.episode}`) : false;
      if (st.state === "READY" && st.video && !done) {
        videoPath = path.join(f.folder, f.names[lower.indexOf(st.video)]);
        const stat = await fsp.stat(videoPath).catch(() => null);
        if (!stat) continue;
        sizeBytes = stat.size;
        mtimeMs = Math.floor(stat.mtimeMs);
        const logged = await alreadyLogged(target.workspaceId, videoPath, sizeBytes, mtimeMs);
        if (logged && IN_LIBRARY.includes(logged.status)) done = true;
        else if (sizeBytes > MAX_IMPORT_BYTES) {
          // Released but too big: never imported, and later episodes of its series wait for it.
          state = "TOO_LARGE";
          if (!logged) {
            await log(target.workspaceId, { folder: f.folder, state, series, done, videoPath, sizeBytes, mtimeMs }, "TOO_LARGE", {
              title: path.basename(f.folder).slice(0, 120),
              reason: `Over 10 MB (${(sizeBytes / 1048576).toFixed(1)} MB)`,
            });
            summary.tooLarge += 1;
          }
        }
      }
      candidates.push({ folder: f.folder, state, series, done, videoPath, sizeBytes, mtimeMs });
    }

    const stoppedSeries = new Set<string>();
    for (const c of importOrder(candidates)) {
      const key = c.series ? seriesKey(c.series.series) : null;
      if (key && stoppedSeries.has(key)) continue;
      const title = path.basename(c.folder).slice(0, 120);
      const stop = () => key && stoppedSeries.add(key);
      try {
        const sha = await sha256Of(c.videoPath!);
        const dup = await duplicateOf(target.workspaceId, c.sizeBytes, sha);
        if (dup) {
          await log(target.workspaceId, c, "DUPLICATE", { sha256: sha, title, libraryItemId: dup === "logged" ? null : dup, reason: "Already in the library" });
          summary.duplicates += 1;
          continue;
        }
        const { caption, onHold } = captionFrom(await readText(path.join(c.folder, "caption.txt")));
        if (onHold) {
          // The caption file itself says hold: treated like ON-HOLD.txt, skipped completely and never
          // holding up other episodes. Looked at again next scan.
          continue;
        }
        const added = await addLibraryItem({
          workspaceId: target.workspaceId,
          originalName: originalNameFor(root, c.videoPath!),
          expectedSize: c.sizeBytes,
          title,
          caption,
          // The library's own spelling of an existing series, so case never splits a series in two.
          series: c.series ? (librarySpelling.get(seriesKey(c.series.series)) ?? c.series.series) : null,
          episode: c.series?.episode ?? null,
          body: Readable.toWeb(fs.createReadStream(c.videoPath!)) as ReadableStream<Uint8Array>,
        });
        await log(target.workspaceId, c, added.duplicate ? "DUPLICATE" : "IMPORTED", { sha256: sha, title, libraryItemId: added.id });
        if (added.duplicate) summary.duplicates += 1;
        else summary.imported.push(title);
      } catch (err) {
        await log(target.workspaceId, c, "FAILED", { title, reason: err instanceof Error ? err.message.slice(0, 200) : "Could not import" }).catch(() => undefined);
        summary.failed += 1;
        stop();
      }
    }
    const line = `${summary.imported.length} added, ${summary.duplicates} already there, ${summary.tooLarge} too big, ${summary.failed} failed.`;
    await prisma.reelAutoImportSettings.upsert({
      where: { workspaceId: target.workspaceId },
      create: { workspaceId: target.workspaceId, lastScanAt: opts.now || new Date(), lastScanSummary: line },
      update: { lastScanAt: opts.now || new Date(), lastScanSummary: line },
    });
    if (summary.imported.length || summary.failed || summary.tooLarge) console.log(`[NEXUS Reels] Auto-import: ${line}`);
    return summary;
  } finally {
    running = false;
  }
}

/** The morning brief line (it also goes to Telegram): what came in during the last 24 hours. Null when nothing. */
export async function autoImportBriefLine(workspaceId: string, now = new Date()): Promise<string | null> {
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const rows = await prisma.reelAutoImport.findMany({ where: { workspaceId, updatedAt: { gte: since }, status: { in: ["IMPORTED", "TOO_LARGE", "FAILED"] } }, orderBy: { updatedAt: "asc" } });
  return briefLine(
    rows.filter((r) => r.status === "IMPORTED").map((r) => r.title || "reel"),
    rows.filter((r) => r.status !== "IMPORTED").length
  );
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Started from instrumentation.ts: once shortly after start, then every 10 minutes. NEXUS_REEL_AUTO_IMPORT=off disables it. */
export function startReelAutoImport(): void {
  if (timer || process.env.NEXUS_REEL_AUTO_IMPORT === "off") return;
  const tick = () => {
    void runAutoImport().catch((err) => console.error("[NEXUS Reels] Auto-import failed:", err instanceof Error ? err.name : "error"));
    // The posted-reel clean-up shares the tick; it only acts once a day from 3am, when switched on.
    void import("./cleanup")
      .then((m) => m.runCleanupIfDue())
      .catch((err) => console.error("[NEXUS Reels] Clean-up failed:", err instanceof Error ? err.name : "error"));
  };
  setTimeout(tick, 45 * 1000);
  timer = setInterval(tick, SCAN_EVERY_MS);
}
