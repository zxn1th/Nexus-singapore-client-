import { prisma } from "../../prisma";
import { connectorService } from "../connectors/service";
import { pendingActions } from "../connectors/pending-actions";
import { exportForShopee } from "../shop/export";
import { runDailyIfDue, type DailyDeps } from "./automation";
import { findProducts } from "./research";

/**
 * Product Finder's daily run, while NEXUS is running: checks every 10 minutes whether a workspace's
 * run is due (its own hour, once a day, Singapore time). Only workspaces where the Owner has opened
 * Product Finder have settings, so nothing runs for anyone else. The kill switch stops it.
 * Started from instrumentation.ts; NEXUS_PRODUCT_FINDER_SCHEDULER=off disables it.
 */

const TICK_MS = 10 * 60 * 1000;
const FIRST_TICK_MS = 90 * 1000;

export function defaultDailyDeps(): DailyDeps {
  return {
    find: (owner, workspaceId) => findProducts(owner, workspaceId, {}),
    exportFile: (owner, workspaceId, ids) => exportForShopee(owner, workspaceId, ids),
    autoSend: {
      executeTool: (call) => connectorService.executeTool(call),
      approve: (p) => pendingActions.approveAndExecute(p),
    },
  };
}

let running = false;
export async function tick(now = new Date(), deps: DailyDeps = defaultDailyDeps()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const rows = await prisma.finderSettings.findMany({ where: { scheduleOn: true, stoppedAt: null }, select: { workspaceId: true } });
    for (const r of rows) {
      await runDailyIfDue(r.workspaceId, deps, now).catch((err) => console.error("[NEXUS Product Finder] Daily run failed:", err instanceof Error ? err.name : "error"));
    }
  } catch (err) {
    console.error("[NEXUS Product Finder] Scheduler tick failed:", err instanceof Error ? err.name : "error");
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startProductFinderScheduler(): void {
  if (timer || process.env.NEXUS_PRODUCT_FINDER_SCHEDULER === "off") return;
  timer = setInterval(() => void tick(), TICK_MS);
  setTimeout(() => void tick(), FIRST_TICK_MS);
}
