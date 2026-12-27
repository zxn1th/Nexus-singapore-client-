import { runDueBriefs, sendSaleNudges } from "./service";
import { resyncBriefsToCloud } from "./cloud";
import { errorText } from "./rules";
import { purgeExpired } from "../chat-reader/store";

/**
 * Checks once a minute, while NEXUS is running, whether any workspace's daily brief is due.
 * Started from instrumentation.ts; NEXUS_BRIEF_SCHEDULER=off disables it.
 */

const TICK_MS = 60 * 1000;
const FIRST_TICK_MS = 20 * 1000;

let running = false;
export async function tick(now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    await resyncBriefsToCloud(now); // the cloud sends the brief when the PC is off; keep its settings current
    await runDueBriefs(now);
    // Flat sale deadlines (OTP, resale application, completion): a Telegram message 2 days before and on the day.
    await sendSaleNudges(now).catch((err) => console.error("[NEXUS Brief] Sale reminders failed:", errorText(err)));
    // Weekly chat summary: delete safety items past their keep-until date, and leftover export files.
    await purgeExpired(now).catch((err) => console.error("[NEXUS Brief] Chat item clean-up failed:", errorText(err)));
  } catch (err) {
    console.error("[NEXUS Brief] Scheduler tick failed:", errorText(err));
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startBriefScheduler(): void {
  if (timer || process.env.NEXUS_BRIEF_SCHEDULER === "off") return;
  timer = setInterval(() => void tick(), TICK_MS);
  setTimeout(() => void tick(), FIRST_TICK_MS);
}
