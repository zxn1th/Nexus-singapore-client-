import { dataRoot } from "@/lib/storage/data-root";
import fs from "node:fs";
import path from "node:path";

/**
 * The private working folder for chat exports: data/chat-reader/<workspace>/<import>/ inside the
 * NEXUS data folder (beside the Second Brain data, never inside it). It holds only the uploaded
 * export file, under a fixed name, and is deleted when reading ends, fails or is cancelled.
 */

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const STALE_MS = 24 * 3600 * 1000;

export function chatDataRoot(): string {
  return process.env.NEXUS_CHAT_READER_DIR || path.join(dataRoot(), "chat-reader");
}

function safeId(id: string): string {
  if (!SAFE_ID.test(id)) throw Object.assign(new Error("Invalid id."), { statusCode: 400 });
  return id;
}

export function importDir(workspaceId: string, importId: string): string {
  return path.join(chatDataRoot(), safeId(workspaceId), safeId(importId));
}

/** The one file in a working folder: the export as uploaded. */
export function uploadPath(workspaceId: string, importId: string): string {
  return path.join(importDir(workspaceId, importId), "export.bin");
}

export function ensureImportDir(workspaceId: string, importId: string): string {
  const dir = importDir(workspaceId, importId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/** Deletes a working folder and everything in it. Never throws. */
export function removeImportDir(workspaceId: string, importId: string): void {
  try {
    fs.rmSync(importDir(workspaceId, importId), { recursive: true, force: true });
  } catch {
    // already gone or locked; the stale sweep tries again later
  }
}

/** Deletes working folders that are older than a day or whose import is not active. */
export function sweepStaleDirs(activeImportIds: Set<string>, now = new Date()): number {
  const root = chatDataRoot();
  let removed = 0;
  if (!fs.existsSync(root)) return 0;
  for (const ws of fs.readdirSync(root, { withFileTypes: true })) {
    if (!ws.isDirectory()) continue;
    const wsDir = path.join(root, ws.name);
    for (const imp of fs.readdirSync(wsDir, { withFileTypes: true })) {
      const dir = path.join(wsDir, imp.name);
      const age = now.getTime() - fs.statSync(dir).mtimeMs;
      if (!activeImportIds.has(imp.name) || age > STALE_MS) {
        fs.rmSync(dir, { recursive: true, force: true });
        removed += 1;
      }
    }
  }
  return removed;
}
