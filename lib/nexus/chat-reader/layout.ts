/**
 * WhatsApp "Export chat" line layouts. This is the only place that knows what an export line
 * looks like, so a new layout (another phone language or date setting) is added here only.
 *
 * NOT VERIFIED against a real export yet: the patterns follow the commonly seen formats
 *   Android:        17/11/2026, 08:15 - Name: message      (also "8:15 am", "17/11/26")
 *   iPhone/desktop: [17/11/2026, 08:15:22] Name: message   (also "8:15:22 AM")
 * Pure code, no imports, so tests and the page can use it.
 */

export type LayoutId = "ANDROID" | "BRACKET";
export type DateOrder = "DMY" | "MDY";

export interface HeaderParts {
  a: number; // first date number (day in DMY)
  b: number; // second date number (month in DMY)
  year: number;
  hour: number; // 0-23 after the am/pm fix
  minute: number;
  second: number;
  rest: string; // "Name: message" or a system line
}

// Invisible marks WhatsApp puts at the start of lines and before "am"/"pm".
const INVISIBLE = /[‎‏‪-‮⁦-⁩﻿]/g;
const SPACES = /[   ]/g;

const TIME = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s?([aApP])\.?\s?[mM]\.?)?`;
const DATE = String.raw`(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})`;

const PATTERNS: Record<LayoutId, RegExp> = {
  ANDROID: new RegExp(`^${DATE},?\\s${TIME}\\s[-–]\\s(.*)$`),
  BRACKET: new RegExp(`^\\[${DATE},?\\s${TIME}\\]\\s?(.*)$`),
};

export const LAYOUT_LABELS: Record<LayoutId, string> = {
  ANDROID: "Android style (date, time - name: message)",
  BRACKET: "iPhone or desktop style ([date, time] name: message)",
};

/** A line without invisible direction marks and with odd spaces made plain. */
export function cleanLine(line: string): string {
  return line.replace(INVISIBLE, "").replace(SPACES, " ").replace(/\r$/, "");
}

/** The header parts of one line in a layout, or null when the line does not start a message. */
export function matchHeader(layout: LayoutId, rawLine: string): HeaderParts | null {
  const m = PATTERNS[layout].exec(cleanLine(rawLine));
  if (!m) return null;
  let year = Number(m[3]);
  if (m[3].length === 2) year += 2000;
  else if (m[3].length !== 4) return null;
  let hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  const half = m[7]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    if (half === "p" && hour !== 12) hour += 12;
    if (half === "a" && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59 || second > 59) return null;
  return { a: Number(m[1]), b: Number(m[2]), year, hour, minute, second, rest: m[8] ?? "" };
}

export interface LayoutGuess {
  layout: LayoutId;
  matches: number;
}

/** The layout that matches most of the first lines, or null when none does. */
export function detectLayout(lines: string[], sample = 400): LayoutGuess | null {
  const counts: Record<LayoutId, number> = { ANDROID: 0, BRACKET: 0 };
  let seen = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    for (const id of Object.keys(PATTERNS) as LayoutId[]) if (matchHeader(id, line)) counts[id] += 1;
    if (++seen >= sample) break;
  }
  const best = (Object.keys(counts) as LayoutId[]).sort((x, y) => counts[y] - counts[x])[0];
  return counts[best] > 0 ? { layout: best, matches: counts[best] } : null;
}

export interface DateOrderGuess {
  order: DateOrder;
  /** True when every date could be read either way and the order was picked by the sanity check. */
  assumed: boolean;
  /** Both orders are impossible for some lines: the file mixes layouts. */
  conflict: boolean;
}

/** Singapore phones normally write day first; the numbers decide when they can. */
export function detectDateOrder(headers: HeaderParts[]): DateOrderGuess {
  let dayFirstProof = false;
  let monthFirstProof = false;
  for (const h of headers) {
    if (h.a > 12) dayFirstProof = true;
    if (h.b > 12) monthFirstProof = true;
  }
  if (dayFirstProof && monthFirstProof) return { order: "DMY", assumed: false, conflict: true };
  if (dayFirstProof) return { order: "DMY", assumed: false, conflict: false };
  if (monthFirstProof) return { order: "MDY", assumed: false, conflict: false };
  // Sanity check: a chat runs forwards in time, so the right order has fewer jumps back.
  const back = (order: DateOrder) => {
    let jumps = 0;
    let last = -Infinity;
    for (const h of headers) {
      const t = Date.UTC(h.year, (order === "DMY" ? h.b : h.a) - 1, order === "DMY" ? h.a : h.b, h.hour, h.minute);
      if (t < last - 24 * 3600 * 1000) jumps += 1;
      last = t;
    }
    return jumps;
  };
  const dmy = back("DMY");
  const mdy = back("MDY");
  return { order: mdy < dmy ? "MDY" : "DMY", assumed: true, conflict: false };
}

/**
 * The moment a header stands for. Export times are the phone's clock; NEXUS reads them as
 * Singapore time (UTC+8). Returns null for a date that does not exist (31/02).
 */
export function headerMoment(h: HeaderParts, order: DateOrder): Date | null {
  const day = order === "DMY" ? h.a : h.b;
  const month = order === "DMY" ? h.b : h.a;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(h.year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return new Date(Date.UTC(h.year, month - 1, day, h.hour - 8, h.minute, h.second));
}
