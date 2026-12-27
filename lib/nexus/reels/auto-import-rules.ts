import { BRANDS, brandFromPath } from "./brand-routing";
import { parseCaptionFile } from "./import-rules";

/**
 * Reel auto-import: pure rules (no server imports), shared by the importer and the tests.
 * Owner's request (2 Dec 2026): "let the reels run by itself automatically". Released reels in his
 * nexus-reels folder go into the NEXUS reels library without a Chrome upload. Local files only.
 *
 * A folder is imported when it has OK-TO-UPLOAD.txt, has no ON-HOLD.txt and has exactly one .mp4.
 * Never imported: anything under PRODUCT-BRIEFS or shiok-gadgets, any folder with OK-TO-TIKTOK.txt,
 * and anything the brand rule marks as Shiok Gadgets SG (those reels must never reach Instagram).
 */

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MiB
export const SCAN_EVERY_MS = 10 * 60 * 1000;
export const MAX_SCAN_DEPTH = 6;
export const MAX_FOLDERS = 2000;

export const MARKERS = {
  ok: "ok-to-upload.txt",
  hold: "on-hold.txt",
  tiktok: "ok-to-tiktok.txt",
  /** Written by reel-cleanup.ps1 after a posted reel is cleaned: never imported again. */
  cleaned: "posted-cleaned.txt",
  caption: "caption.txt",
  series: "series.txt",
} as const;

const NEVER_PATH = /(^|[\\/])(product-briefs|shiok-gadgets)([\\/]|$)/i;

/** Why a folder must never be imported, or null. Checked on the full path. */
export function neverImportReason(folderPath: string, fileNamesLower: string[]): string | null {
  if (NEVER_PATH.test(folderPath)) return "Product brief or Shiok Gadgets folder";
  if (fileNamesLower.includes(MARKERS.tiktok)) return "Marked for TikTok (OK-TO-TIKTOK.txt)";
  if (brandFromPath(folderPath) !== BRANDS.NEXUS) return "Shiok Gadgets SG reel (TikTok only)";
  // The video's own name counts too (e.g. "shiok-fan-9x16.mp4" in a folder with a plain name).
  if (fileNamesLower.some((n) => /\.(mp4|mov)$/.test(n) && brandFromPath(n) !== BRANDS.NEXUS)) return "Shiok Gadgets SG reel (TikTok only)";
  return null;
}

/** TOO_LARGE is set by the importer (from the video's size), never by folderState. */
export type FolderState = "READY" | "HELD" | "NOT_RELEASED" | "NO_VIDEO" | "MANY_VIDEOS" | "NEVER" | "CLEANED" | "TOO_LARGE";

/** Series names match without case or extra spaces: "Last price ah?" = "LAST PRICE AH?". */
export function seriesKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * States that never hold up a series: held (ON-HOLD.txt, skipped completely), not released yet,
 * never-import folders, and posted-and-cleaned ones. A released episode that cannot go in
 * (no video, two videos, too big) does hold up the episodes after it.
 */
const NEVER_BLOCKS: FolderState[] = ["HELD", "NOT_RELEASED", "NEVER", "CLEANED"];

/** What one folder is, from its file names (lower case). */
export function folderState(folderPath: string, fileNamesLower: string[]): { state: FolderState; reason: string | null; video: string | null } {
  const never = neverImportReason(folderPath, fileNamesLower);
  if (never) return { state: "NEVER", reason: never, video: null };
  // Posted and cleaned (reel-cleanup.ps1 renamed OK-TO-UPLOAD.txt): never again, whatever else is there.
  if (fileNamesLower.includes(MARKERS.cleaned)) return { state: "CLEANED", reason: "Posted and cleaned (POSTED-CLEANED.txt)", video: null };
  const videos = fileNamesLower.filter((n) => n.endsWith(".mp4"));
  if (!fileNamesLower.includes(MARKERS.ok)) return { state: "NOT_RELEASED", reason: null, video: null };
  if (fileNamesLower.includes(MARKERS.hold)) return { state: "HELD", reason: "On hold (ON-HOLD.txt)", video: null };
  if (videos.length === 0) return { state: "NO_VIDEO", reason: "No .mp4 in the folder", video: null };
  if (videos.length > 1) return { state: "MANY_VIDEOS", reason: "More than one .mp4 in the folder", video: null };
  return { state: "READY", reason: null, video: videos[0] };
}

/**
 * caption.txt without its first line (the word "CAPTION"), read the same way as a Chrome upload
 * (lib/nexus/reels/import-rules.ts parseCaptionFile: it also stops at the next section header and
 * notices a "hold" line). Null caption when nothing is left.
 */
export function captionFrom(text: string | null | undefined): { caption: string | null; onHold: boolean } {
  if (!text) return { caption: null, onHold: false };
  const clean = text.replace(/^﻿/, "");
  if (/^\s*CAPTION\b/m.test(clean)) return parseCaptionFile(clean);
  const rest = clean.split(/\r?\n/).slice(1).join("\n").trim();
  return { caption: rest ? rest.slice(0, 2200) : null, onHold: false };
}

/** series.txt: line 1 the series name, line 2 the episode number. Null (standalone) when missing or not valid. */
export function parseSeries(text: string | null | undefined): { series: string; episode: number } | null {
  if (!text) return null;
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const series = (lines[0] || "").slice(0, 80);
  const episode = Number((lines[1] || "").replace(/^(ep|episode)\s*/i, ""));
  if (!series || !Number.isInteger(episode) || episode < 1 || episode > 9999) return null;
  return { series, episode };
}

export interface Candidate {
  folder: string;
  state: FolderState;
  series: { series: string; episode: number } | null;
  /** Already in the library (imported before, or the same video uploaded by hand). */
  done: boolean;
}

/**
 * Which ready folders to import this round. Standalone reels: all of them. Within a series:
 * episodes in order, stopping at the first episode that is neither imported yet nor ready
 * (so episode 3 never goes in before episode 2).
 */
export function importOrder<T extends Candidate>(candidates: T[]): T[] {
  const standalone = candidates.filter((c) => !c.series && c.state === "READY" && !c.done).sort((a, b) => a.folder.localeCompare(b.folder));
  const bySeries = new Map<string, T[]>();
  for (const c of candidates) {
    if (!c.series || c.state === "NEVER") continue;
    const key = seriesKey(c.series.series);
    bySeries.set(key, [...(bySeries.get(key) || []), c]);
  }
  const inSeries: T[] = [];
  for (const key of [...bySeries.keys()].sort()) {
    const eps = bySeries.get(key)!.sort((a, b) => a.series!.episode - b.series!.episode || a.folder.localeCompare(b.folder));
    for (const c of eps) {
      // Already in the library, held, not released, or cleaned: it never makes the next episode wait.
      if (c.done || NEVER_BLOCKS.includes(c.state)) continue;
      // Released but cannot go in (no video, two videos, too big): later episodes wait for it.
      if (c.state !== "READY") break;
      inSeries.push(c);
    }
  }
  return [...inSeries, ...standalone];
}

/** The library's original name for an imported file: its path under the reels folder, with forward slashes. */
export function originalNameFor(root: string, filePath: string): string {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root);
  const f = norm(filePath);
  return (f.toLowerCase().startsWith(`${r.toLowerCase()}/`) ? f.slice(r.length + 1) : f.split("/").slice(-3).join("/")).slice(0, 300);
}

/** One line for the morning brief (which also goes to Telegram). */
export function briefLine(imported: string[], skipped: number): string | null {
  if (imported.length === 0 && skipped === 0) return null;
  const parts: string[] = [];
  if (imported.length) {
    const names = imported.slice(0, 3).join(", ") + (imported.length > 3 ? ` and ${imported.length - 3} more` : "");
    parts.push(`${imported.length} new reel${imported.length === 1 ? "" : "s"} added to the library automatically: ${names}.`);
  }
  if (skipped) parts.push(`${skipped} not added (too big or could not be read).`);
  return parts.join(" ");
}
