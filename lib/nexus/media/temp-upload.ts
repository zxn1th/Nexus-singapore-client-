import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { connectorFetch } from "../connectors/core/http-client";

/**
 * Uploads a local photo or video to short-lived public storage on the NEXUS
 * license server so Instagram can fetch it. Only real JPEG/MP4/MOV files from
 * the user's media folders are allowed, so a prompt-injected agent cannot
 * publish arbitrary local files. Uploads are deleted after publishing and by a
 * daily cleanup.
 */

const LICENSE_SERVER = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
const MAX_BYTES = 50 * 1024 * 1024;
const ALLOWED_FOLDERS = ["Pictures", "Videos", "Desktop", "Downloads", "Documents", "Movies", "OneDrive"];
const STORAGE_MARKER = "/storage/v1/object/public/ig-media/";

export interface TempUpload {
  publicUrl: string;
  path: string;
  contentType: string;
  sizeBytes: number;
}

function sniffContentType(head: Buffer): string | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp") {
    return head.subarray(8, 10).toString("latin1") === "qt" ? "video/quicktime" : "video/mp4";
  }
  return null;
}

function allowedRoots(): string[] {
  const home = os.homedir();
  const roots = ALLOWED_FOLDERS.map((f) => path.join(home, f));
  // Test runs point this at a scratch folder; the desktop app never sets it.
  if (process.env.NEXUS_MEDIA_TEST_ROOT) roots.push(process.env.NEXUS_MEDIA_TEST_ROOT);
  return roots;
}

function isInside(child: string, parent: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const rel = path.relative(norm(parent), norm(child));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Resolves roots the same way as the file (8.3 short names, junctions, OneDrive-redirected folders). */
async function resolveRoots(roots: string[]): Promise<string[]> {
  const resolved = await Promise.all(roots.map((r) => fs.realpath(r).catch(() => null)));
  return resolved.filter((r): r is string => Boolean(r));
}

function credentials() {
  const deviceId = process.env.NEXUS_DEVICE_ID;
  if (!deviceId) throw new Error("Media upload is only available in the NEXUS desktop app with an active license or trial.");
  return { deviceId, key: process.env.NEXUS_LICENSE_KEY || undefined };
}

/** Validates the file and returns its resolved path, type and size without uploading. */
export const INSTAGRAM_REEL_MAX_BYTES = 300 * 1024 * 1024;

export async function inspectLocalMedia(filePath: string, roots: string[] = allowedRoots(), maxBytes = MAX_BYTES) {
  if (typeof filePath !== "string" || !filePath.trim()) throw new Error("filePath is required.");
  const resolved = await fs.realpath(path.resolve(filePath.trim())).catch(() => {
    throw new Error(`File not found: ${filePath}`);
  });
  const realRoots = await resolveRoots(roots);
  if (!realRoots.some((root) => isInside(resolved, root))) {
    throw new Error(`For safety, only files in your ${ALLOWED_FOLDERS.join(", ")} folders can be uploaded.`);
  }
  const stat = await fs.stat(resolved);
  if (!stat.isFile()) throw new Error("That path is not a file.");
  if (stat.size === 0 || stat.size > maxBytes) throw new Error(`Files must be between 1 byte and ${Math.round(maxBytes / 1024 / 1024)} MB.`);

  const handle = await fs.open(resolved, "r");
  const head = Buffer.alloc(16);
  try {
    await handle.read(head, 0, 16, 0);
  } finally {
    await handle.close();
  }
  const contentType = sniffContentType(head);
  if (!contentType) throw new Error("Only JPEG photos and MP4/MOV videos can be posted to Instagram. Convert PNG/HEIC photos to JPEG first.");
  return { resolved, contentType, sizeBytes: stat.size };
}

export async function uploadLocalMedia(filePath: string, roots?: string[]): Promise<TempUpload> {
  const { resolved, contentType, sizeBytes } = await inspectLocalMedia(filePath, roots);
  const auth = credentials();

  const linkRes = await connectorFetch(`${LICENSE_SERVER}/api/media/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...auth, contentType, size: sizeBytes }),
    timeoutMs: 20000,
  });
  const link = (await linkRes.json().catch(() => ({}))) as {
    ok?: boolean; uploadUrl?: string; publicUrl?: string; path?: string; message?: string; error?: string;
  };
  if (!linkRes.ok || !link.ok) throw new Error(link.message || `Upload link refused (${link.error || `HTTP ${linkRes.status}`}).`);

  if (!link.uploadUrl || !link.publicUrl || !link.path) throw new Error("The storage server did not return a complete upload link.");
  const file = await fs.readFile(resolved);
  const put = await connectorFetch(link.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
    timeoutMs: 120000,
    maxRetries: 0,
  });
  if (!put.ok) throw new Error(`Upload failed (HTTP ${put.status}).`);
  return { publicUrl: link.publicUrl, path: link.path, contentType, sizeBytes };
}

/** Path of a NEXUS temporary upload inside the storage bucket, or null for any other URL. */
export function tempUploadPath(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const at = url.indexOf(STORAGE_MARKER);
  return at === -1 ? null : decodeURIComponent(url.slice(at + STORAGE_MARKER.length).split("?")[0]);
}

/** Best-effort delete of temporary uploads; the daily cleanup removes anything missed. */
export async function deleteTempUploads(urls: unknown[]): Promise<void> {
  const paths = urls.map(tempUploadPath).filter((p): p is string => Boolean(p));
  if (paths.length === 0 || !process.env.NEXUS_DEVICE_ID) return;
  const auth = credentials();
  await Promise.all(
    paths.map((p) =>
      connectorFetch(`${LICENSE_SERVER}/api/media/delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth, path: p }),
        timeoutMs: 15000,
        maxRetries: 0,
      }).catch((err) => console.warn(`[NEXUS Media] Could not delete temporary upload: ${err?.message || err}`))
    )
  );
}
