import fs from "node:fs";
import { prisma } from "../../prisma";
import { folderFor, syncFolder } from "./sync";
import { brainFolderWatcherAllowed } from "./rules";

/**
 * While NEXUS runs, syncs each watched "NEXUS Brain" folder once a minute, and a few
 * seconds after Windows reports a change in it. Started from instrumentation.ts, only in
 * the desktop app (NEXUS_DESKTOP=1), `next dev` or tests; NEXUS_BRAIN_FOLDER=off disables it.
 */

const TICK_MS = 60 * 1000;
const FIRST_TICK_MS = 25 * 1000;
const CHANGE_DELAY_MS = 3000;

const watchers = new Map<string, { dir: string; watcher: fs.FSWatcher; timer: ReturnType<typeof setTimeout> | null }>();

function watch(workspaceId: string, dir: string): void {
  const current = watchers.get(workspaceId);
  if (current?.dir === dir) return;
  unwatch(workspaceId);
  try {
    const watcher = fs.watch(dir, { recursive: true, persistent: false }, () => {
      const entry = watchers.get(workspaceId);
      if (!entry) return;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        entry.timer = null;
        void syncFolder(workspaceId).catch((err) => console.warn(`[NEXUS Brain folder] Sync failed: ${err?.message || err}`));
      }, CHANGE_DELAY_MS);
    });
    watcher.on("error", () => unwatch(workspaceId)); // the minute tick keeps it in sync anyway
    watchers.set(workspaceId, { dir, watcher, timer: null });
  } catch {
    // Change events aren't available here; the minute tick still syncs.
  }
}

function unwatch(workspaceId: string): void {
  const entry = watchers.get(workspaceId);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  try {
    entry.watcher.close();
  } catch {
    // already closed
  }
  watchers.delete(workspaceId);
}

let running = false;
export async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const enabled = await prisma.brainFolderSettings.findMany({ where: { enabled: true } });
    const active = new Set(enabled.map((s) => s.workspaceId));
    for (const id of [...watchers.keys()]) if (!active.has(id)) unwatch(id);
    for (const settings of enabled) {
      const dir = folderFor(settings);
      if (fs.existsSync(dir)) watch(settings.workspaceId, dir);
      else unwatch(settings.workspaceId);
      await syncFolder(settings.workspaceId).catch((err) => console.warn(`[NEXUS Brain folder] Sync failed: ${err?.message || err}`));
    }
  } catch (err) {
    console.error("[NEXUS Brain folder] Watcher tick failed:", err instanceof Error ? err.message : String(err));
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startBrainFolderWatcher(): void {
  if (timer || process.env.NEXUS_BRAIN_FOLDER === "off" || !brainFolderWatcherAllowed()) return;
  timer = setInterval(() => void tick(), TICK_MS);
  setTimeout(() => void tick(), FIRST_TICK_MS);
}
