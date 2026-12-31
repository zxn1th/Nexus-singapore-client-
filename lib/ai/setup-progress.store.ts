import { dataRoot } from "@/lib/storage/data-root";
import fs from "fs";
import path from "path";
import { mergeProgress, normaliseProgress, type ProgressPatch, type SetupProgress } from "./setup-tour";

/**
 * Getting started tour progress, one small JSON file per workspace. Kept beside the
 * Second Brain data (data/) rather than in the database: WorkspaceSettings has no JSON
 * column, and this avoids a schema migration for a few timestamps.
 */
function progressDir(): string {
  return process.env.NEXUS_SETUP_PROGRESS_DIR || path.join(dataRoot(), "setup-progress");
}

function progressFile(workspaceId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(workspaceId)) throw new Error("Workspace ID is required.");
  return path.join(progressDir(), `${workspaceId}.json`);
}

export function readSetupProgress(workspaceId: string): SetupProgress {
  const file = progressFile(workspaceId);
  if (!fs.existsSync(file)) return normaliseProgress(null);
  try {
    return normaliseProgress(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (err) {
    console.warn("[NEXUS SETUP] Unreadable tour progress, starting fresh:", (err as Error).message);
    return normaliseProgress(null);
  }
}

export function updateSetupProgress(workspaceId: string, patch: ProgressPatch): SetupProgress {
  const file = progressFile(workspaceId);
  const next = mergeProgress(readSetupProgress(workspaceId), patch);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Write then rename, so a crash mid-write never leaves half a file.
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600, flush: true });
  fs.renameSync(tmp, file);
  return next;
}
