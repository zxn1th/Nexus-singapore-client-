import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SupportedFileFormat } from "../second-brain/types";

/**
 * Rules for the "NEXUS Brain" watched folder: where it lives, which paths are refused,
 * and which files are read. Same formats and 25 MB limit as the Second Brain upload API.
 *   npm run test:brain-folder
 */

export const BRAIN_FOLDER_NAME = "NEXUS Brain";
export const BRAIN_MAX_BYTES = 25 * 1024 * 1024;
export const BRAIN_COLLECTION = "NEXUS Brain folder";
export const README_NAME = "README.txt";
export const README_TEXT = [
  "NEXUS Brain",
  "===========",
  "",
  "Drop documents here and NEXUS adds them to your Second Brain while it is running.",
  "",
  "- Works with PDF, Word (.docx), Excel (.xlsx), CSV, PowerPoint (.pptx), text, Markdown and web pages (.html), up to 25 MB each.",
  "- Change a file and NEXUS reads it again. Delete it and NEXUS removes it from your Second Brain.",
  "- NEXUS only reads this folder. It never changes or deletes your files.",
  "- Sub-folders are fine. Hidden files, temporary files (~$...), .git and node_modules are skipped.",
  "",
  "You can see what was added, and any files NEXUS couldn't read, in NEXUS > Second Brain.",
  "",
].join("\r\n");

export const BRAIN_FORMATS: Record<string, SupportedFileFormat> = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  csv: "csv",
  pptx: "pptx",
  txt: "txt",
  md: "md",
  html: "html",
  htm: "html",
};

const SKIP_NAMES = new Set(["node_modules", "$recycle.bin", "system volume information", "thumbs.db", "desktop.ini", "__macosx", ".ds_store"]);
const TEMP_SUFFIXES = [".tmp", ".temp", ".crdownload", ".part", ".partial", ".download", ".swp", "~"];

/** Why a file or folder is left out, or null when it is read. */
export function skipReason(name: string): string | null {
  const lower = name.toLowerCase();
  if (SKIP_NAMES.has(lower)) return "system";
  if (name.startsWith(".")) return "hidden";
  if (name.startsWith("~$") || name.startsWith("~") || TEMP_SUFFIXES.some((s) => lower.endsWith(s))) return "temporary";
  if (name.startsWith("$")) return "system";
  return null;
}

export function formatFor(fileName: string): SupportedFileFormat | null {
  const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  return Object.hasOwn(BRAIN_FORMATS, ext) ? BRAIN_FORMATS[ext] : null;
}

export interface PathEnv {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
  /** NEXUS's own data folder, which can never be watched. */
  dataDir?: string;
}

function pathApi(win: boolean) {
  return win ? path.win32 : path.posix;
}

function home(opts: PathEnv): string {
  const env = opts.env || process.env;
  return opts.homedir || env.USERPROFILE || env.HOME || os.homedir();
}

/** %USERPROFILE%\NEXUS Brain: the user's own folder, not Documents or Desktop (often moved into OneDrive). */
export function defaultBrainFolder(opts: PathEnv = {}): string {
  return pathApi((opts.platform ?? process.platform) === "win32").join(home(opts), BRAIN_FOLDER_NAME);
}

function norm(p: string, win: boolean): string {
  const resolved = pathApi(win).resolve(p).replace(/[\\/]+$/, "");
  return win ? resolved.toLowerCase() : resolved;
}

function isUnder(child: string, parent: string | undefined, win: boolean): boolean {
  if (!parent) return false;
  const c = norm(child, win);
  const p = norm(parent, win);
  return c === p || c.startsWith(`${p}${pathApi(win).sep}`);
}

function isRoot(p: string, win: boolean): boolean {
  const api = pathApi(win);
  const resolved = api.resolve(p);
  return api.parse(resolved).root === resolved;
}

const ONEDRIVE_REASON =
  "That folder is inside OneDrive. OneDrive moves files to the cloud and back, so NEXUS can't keep it in sync reliably. Pick a folder outside OneDrive, like the default NEXUS Brain folder in your user folder.";
const SYSTEM_REASON = "That's a Windows or program folder. NEXUS doesn't read system folders. Pick a folder of your own, like the default NEXUS Brain folder.";
const NETWORK_REASON = "Network folders aren't supported. Pick a folder on this PC, like the default NEXUS Brain folder.";
const TOO_BIG_REASON = "That's a whole drive or your whole user folder. Make one folder just for NEXUS instead, like the default NEXUS Brain folder.";
const NEXUS_DATA_REASON = "That's where NEXUS keeps its own files. Pick a different folder.";

function refusal(p: string, opts: PathEnv): string | null {
  const env = opts.env || process.env;
  const win = (opts.platform || process.platform) === "win32";
  if (isNetworkPath(p)) return NETWORK_REASON;
  const segments = pathApi(win).resolve(p).split(/[\\/]+/).filter(Boolean);
  if (segments.some((s) => /^onedrive(\b|$)/i.test(s))) return ONEDRIVE_REASON;
  for (const key of ["OneDrive", "OneDriveCommercial", "OneDriveConsumer"]) {
    if (isUnder(p, env[key], win)) return ONEDRIVE_REASON;
  }
  if (isRoot(p, win) || norm(p, win) === norm(home(opts), win)) return TOO_BIG_REASON;
  if (opts.dataDir && (isUnder(p, opts.dataDir, win) || isUnder(opts.dataDir, p, win))) return NEXUS_DATA_REASON;
  if (win) {
    const systemDirs = [
      env.SystemRoot || env.windir || "C:\\Windows",
      env.ProgramFiles || "C:\\Program Files",
      env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
      env.ProgramData || "C:\\ProgramData",
      env.APPDATA,
      env.LOCALAPPDATA,
      path.win32.join(home(opts), "AppData"),
    ];
    if (systemDirs.some((d) => isUnder(p, d, true))) return SYSTEM_REASON;
    if (segments.some((s) => /^(\$recycle\.bin|system volume information)$/i.test(s))) return SYSTEM_REASON;
  } else {
    const systemDirs = ["/etc", "/usr", "/bin", "/sbin", "/var", "/proc", "/dev", "/sys", "/boot", "/System", "/Library", "/Applications", "/private"];
    if (systemDirs.some((d) => isUnder(p, d, false))) return SYSTEM_REASON;
  }
  return null;
}

/** \\server\share, //server/share and \\?\ device paths. */
export function isNetworkPath(p: string): boolean {
  return /^[\\/]{2}/.test(p);
}

export type FolderCheck = { ok: true; path: string } | { ok: false; reason: string };

/** Checks a folder the user typed. Junctions and links are followed, so a shortcut into OneDrive is refused too. */
export function checkFolderPath(input: unknown, opts: PathEnv = {}): FolderCheck {
  const raw = typeof input === "string" ? input.trim().replace(/^["']|["']$/g, "").trim() : "";
  if (!raw) return { ok: false, reason: "Enter a folder path." };
  if (isNetworkPath(raw)) return { ok: false, reason: NETWORK_REASON }; // checked before any file system call
  const win = (opts.platform ?? process.platform) === "win32";
  const api = pathApi(win);
  if (!api.isAbsolute(raw)) return { ok: false, reason: `Use the full folder path, like ${defaultBrainFolder(opts)}.` };
  const resolved = api.resolve(raw);
  const reason = refusal(resolved, opts);
  if (reason) return { ok: false, reason };
  // A path for another platform can only be checked lexically on this host.
  if (win !== (process.platform === "win32")) return { ok: true, path: resolved };
  const real = realPathOfNearest(resolved);
  const realReason = real && real !== resolved ? refusal(real, opts) : null;
  if (realReason) return { ok: false, reason: realReason };
  try {
    if (!fs.statSync(resolved).isDirectory()) return { ok: false, reason: "That's a file, not a folder. Pick a folder." };
  } catch {
    // The folder doesn't exist yet; NEXUS creates it.
  }
  return { ok: true, path: resolved };
}

/** The real location of a path, through links, using its nearest existing parent when it doesn't exist yet. */
function realPathOfNearest(p: string): string | null {
  let current = p;
  const rest: string[] = [];
  for (let i = 0; i < 64; i += 1) {
    try {
      return path.join(fs.realpathSync.native(current), ...rest.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      rest.push(path.basename(current));
      current = parent;
    }
  }
  return null;
}

/**
 * True only inside the NEXUS desktop app, whose server sets NEXUS_DESKTOP=1 (desktop/lib/server.js).
 * The request's Host header is never trusted for this: anyone can send any Host.
 */
export function brainFolderAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NEXUS_DESKTOP === "1";
}

/** The watcher also runs under `next dev` and in tests; it only acts for workspaces that switched it on. */
export function brainFolderWatcherAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return brainFolderAvailable(env) || env.NODE_ENV === "development" || env.NODE_ENV === "test";
}
