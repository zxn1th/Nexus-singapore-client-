/**
 * Posted-reel clean-up: pure rules (no server imports). Owner's rule (2 Dec 2026): ten days after a
 * reel's last post, its video copies on this PC are deleted to free space. The Instagram post stays.
 * NEXUS never touches Instagram here: it only reads its own posting history.
 */

export const CLEANUP_AFTER_DAYS = 10;
/**
 * SHA-256 of the reviewed reel-cleanup.ps1 (Durga's hardened version, 2 Dec 2026; render temp age cut
 * from 2 days to 1 hour, Owner-approved 3 Dec 2026, no other change). NEXUS only runs the script when
 * its bytes match exactly; any change to the script needs a new review and a new pin here.
 */
export const CLEANUP_SCRIPT_SHA256 = "3ef8724476b08875d46203b993f3e6bb9f0180fc621c4556238dde17c3e94fd7";
export function scriptHashMatches(actual: string | null | undefined): boolean {
  return typeof actual === "string" && actual.trim().toLowerCase() === CLEANUP_SCRIPT_SHA256;
}
export const SCRIPT_CHANGED = "cleanup script changed";
export const CLEANUP_HOUR_SG = 3;
/**
 * The same video-name rule as reel-cleanup.ps1 (it refuses anything else), plus: it may not start with
 * "-" or "." (a leading "-" could be read by PowerShell as a parameter name).
 */
export const VIDEO_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.\- ]*\.(mp4|mov)$/i;
/** A posting date passed to the script: YYYY-MM-DD only. */
export const POSTED_ON = /^\d{4}-\d{2}-\d{2}$/;

const ACTIVE = new Set(["PLANNED", "APPROVED", "PUBLISHING"]);

export function sgDate(now: Date): { date: string; hour: number } {
  const sg = new Date(now.getTime() + 8 * 3600 * 1000);
  return { date: sg.toISOString().slice(0, 10), hour: sg.getUTCHours() };
}

export function addDaysTo(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * A library video may be cleaned when it has posted at least once, nothing is still planned, approved
 * or posting, and its latest post (Singapore date) is 10 or more days before today.
 */
export function qualifies(uses: Array<{ status: string; date: string }>, today: string): { ok: boolean; lastPosted: string | null; why: string } {
  const posted = uses.filter((u) => u.status === "PUBLISHED").map((u) => u.date).sort();
  if (posted.length === 0) return { ok: false, lastPosted: null, why: "Never posted" };
  if (uses.some((u) => ACTIVE.has(u.status))) return { ok: false, lastPosted: posted[posted.length - 1], why: "Still planned, approved or posting" };
  const last = posted[posted.length - 1];
  if (addDaysTo(last, CLEANUP_AFTER_DAYS) > today) return { ok: false, lastPosted: last, why: "Posted less than 10 days ago" };
  return { ok: true, lastPosted: last, why: "" };
}

/** Due once a day, from 3am Singapore time, when switched on and not stopped. */
export function cleanupDue(s: { cleanupEnabled: boolean; lastCleanupOn: string | null }, now: Date): boolean {
  if (!s.cleanupEnabled) return false;
  const { date, hour } = sgDate(now);
  return s.lastCleanupOn !== date && hour >= CLEANUP_HOUR_SG;
}

/** The script's last line: "Freed: 0.12 GB. C: free now: 40.1 GB" (or "Would free" without -Apply). */
export function parseScriptTotals(stdout: string): { freedBytes: number; freeGb: number | null } {
  const m = stdout.match(/(?:Freed|Would free):\s*([\d.,]+)\s*GB\.\s*C: free now:\s*([\d.,]+)\s*GB/i);
  if (!m) return { freedBytes: 0, freeGb: null };
  const gb = Number(m[1].replace(/,/g, ""));
  const free = Number(m[2].replace(/,/g, ""));
  return { freedBytes: Number.isFinite(gb) ? Math.round(gb * 1024 ** 3) : 0, freeGb: Number.isFinite(free) ? free : null };
}

/** One line for the morning brief (which also goes to Telegram). Null when nothing was cleaned or failed. */
export function cleanupBriefLine(p: { cleaned: number; bytesFreed: number; freeGb: number | null; failed: number }): string | null {
  if (p.cleaned === 0 && p.failed === 0) return null;
  const gb = (p.bytesFreed / 1024 ** 3).toFixed(2);
  const parts = [`Reels cleaned: ${p.cleaned}, ${gb} GB freed`];
  if (p.freeGb !== null) parts.push(`C: free now ${p.freeGb.toFixed(1)} GB`);
  let line = `${parts.join(", ")}.`;
  if (p.failed) line += ` ${p.failed} could not be cleaned.`;
  return line;
}
