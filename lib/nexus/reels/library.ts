import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { INSTAGRAM_REEL_MAX_BYTES } from "../media/temp-upload";

/**
 * Local reels queue: one folder per Instagram account (plus a "trial" subfolder)
 * under Videos/NEXUS Reels. Videos are posted oldest first and moved to a
 * "posted" subfolder afterwards. An optional .txt with the same name holds the
 * caption.
 */

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov"]);
const MAX_NAME_LENGTH = 120;

export function reelsRoot(): string {
  return process.env.NEXUS_REELS_ROOT || path.join(os.homedir(), "Videos", "NEXUS Reels");
}

export function normaliseAccount(account: string): string {
  const name = String(account || "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(name)) throw new Error(`Not a valid Instagram username: ${account}`);
  return name;
}

export function reelsFolder(account: string, trial: boolean): string {
  const base = path.join(reelsRoot(), normaliseAccount(account));
  return trial ? path.join(base, "trial") : base;
}

export interface QueuedReel {
  account: string;
  trial: boolean;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  addedAt: string;
  caption: string | null;
  tooLargeForInstagram: boolean;
}

async function captionFor(filePath: string): Promise<string | null> {
  const sidecar = filePath.replace(/\.[^.]+$/, ".txt");
  try {
    const text = (await fsp.readFile(sidecar, "utf8")).trim();
    return text || null;
  } catch {
    return null;
  }
}

/** Videos waiting in an account's folder (not yet posted), oldest first. */
export async function listQueued(account: string, trial: boolean): Promise<QueuedReel[]> {
  const folder = reelsFolder(account, trial);
  let entries: fs.Dirent[] = [];
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  const reels: QueuedReel[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    const filePath = path.join(folder, entry.name);
    const stat = await fsp.stat(filePath);
    reels.push({
      account: normaliseAccount(account),
      trial,
      fileName: entry.name,
      filePath,
      sizeBytes: stat.size,
      addedAt: stat.mtime.toISOString(),
      caption: await captionFor(filePath),
      tooLargeForInstagram: stat.size > INSTAGRAM_REEL_MAX_BYTES,
    });
  }
  return reels.sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.fileName.localeCompare(b.fileName));
}

export async function countPosted(account: string, trial: boolean): Promise<number> {
  try {
    const entries = await fsp.readdir(path.join(reelsFolder(account, trial), "posted"));
    return entries.filter((n) => VIDEO_EXTENSIONS.has(path.extname(n).toLowerCase())).length;
  } catch {
    return 0;
  }
}

function safeFileName(name: string): string {
  const base = path.basename(String(name || "")).replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, " ").trim();
  const ext = path.extname(base).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(ext)) throw new Error("Only MP4 or MOV videos can be added to the reels queue.");
  const stem = base.slice(0, -ext.length).slice(0, MAX_NAME_LENGTH) || "reel";
  return `${stem}${ext}`;
}

function looksLikeVideo(head: Buffer): boolean {
  return head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp";
}

/**
 * Streams a video into a folder under a safe, unused name. Rejects non-video
 * content and files over Instagram's reel limit; never overwrites a file.
 */
export async function streamVideoFile(folder: string, fileName: string, body: ReadableStream<Uint8Array>): Promise<{ filePath: string; sizeBytes: number }> {
  await fsp.mkdir(folder, { recursive: true });
  const name = safeFileName(fileName);
  const ext = path.extname(name);
  let target = path.join(folder, name);
  for (let n = 2; fs.existsSync(target); n++) target = path.join(folder, `${name.slice(0, -ext.length)} (${n})${ext}`);
  const temp = `${target}.uploading`;

  let bytes = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc: string, done: (err?: Error | null, data?: Buffer) => void) {
      bytes += chunk.length;
      if (bytes > INSTAGRAM_REEL_MAX_BYTES) return done(new Error("Video is larger than Instagram's 300 MB reel limit."));
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(body as NodeReadableStream<Uint8Array>), limiter, fs.createWriteStream(temp));
    const handle = await fsp.open(temp, "r");
    const head = Buffer.alloc(16);
    try {
      await handle.read(head, 0, 16, 0);
    } finally {
      await handle.close();
    }
    if (bytes === 0 || !looksLikeVideo(head)) throw new Error("That file is not an MP4 or MOV video.");
    await fsp.rename(temp, target);
  } catch (err) {
    await fsp.rm(temp, { force: true });
    throw err;
  }
  return { filePath: target, sizeBytes: bytes };
}

/** Streams an uploaded video into an account's queue folder, with an optional caption file. */
export async function saveUploadedReel(params: {
  account: string;
  trial: boolean;
  fileName: string;
  body: ReadableStream<Uint8Array>;
  caption?: string;
}): Promise<QueuedReel> {
  const { filePath: target } = await streamVideoFile(reelsFolder(params.account, params.trial), params.fileName, params.body);
  const caption = params.caption?.trim();
  if (caption) await fsp.writeFile(target.replace(/\.[^.]+$/, ".txt"), caption.slice(0, 2200), "utf8");
  const stat = await fsp.stat(target);
  return {
    account: normaliseAccount(params.account),
    trial: params.trial,
    fileName: path.basename(target),
    filePath: target,
    sizeBytes: stat.size,
    addedAt: stat.mtime.toISOString(),
    caption: caption || null,
    tooLargeForInstagram: false,
  };
}

/** Moves a posted video (and its caption file) into the "posted" subfolder. */
export async function markPosted(filePath: string): Promise<void> {
  const folder = path.join(path.dirname(filePath), "posted");
  await fsp.mkdir(folder, { recursive: true });
  for (const file of [filePath, filePath.replace(/\.[^.]+$/, ".txt")]) {
    try {
      await fsp.rename(file, path.join(folder, path.basename(file)));
    } catch {
      // caption file is optional
    }
  }
}

/** True only for files inside the reels root (scheduled posts may only use these). */
export function isInsideReelsRoot(filePath: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
  const rel = path.relative(norm(reelsRoot()), norm(filePath));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}
