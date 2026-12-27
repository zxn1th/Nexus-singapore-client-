/**
 * The chat week: Monday 00:00 to Sunday 23:59:59, Singapore time (UTC+8, no daylight saving).
 * Weeks are named by their Monday, "YYYY-MM-DD". Pure code.
 */

const SG_OFFSET_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** The Monday ("YYYY-MM-DD") of the Singapore week a moment falls in. */
export function weekStartFor(at: Date): string {
  const local = new Date(at.getTime() + SG_OFFSET_MS);
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow));
  return monday.toISOString().slice(0, 10);
}

/** The first moment of a week and the first moment of the next one. */
export function weekBounds(weekStart: string): { start: Date; end: Date } {
  if (!isWeekStart(weekStart)) throw Object.assign(new Error("Pick a week that starts on a Monday."), { statusCode: 400 });
  const start = new Date(new Date(`${weekStart}T00:00:00Z`).getTime() - SG_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

export function isWeekStart(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && d.getUTCDay() === 1;
}

export function inWeek(at: Date, weekStart: string): boolean {
  const { start, end } = weekBounds(weekStart);
  return at.getTime() >= start.getTime() && at.getTime() < end.getTime();
}

/** The last full week before the week a moment falls in. */
export function lastFullWeek(now: Date): string {
  return addWeeks(weekStartFor(now), -1);
}

export function addWeeks(weekStart: string, weeks: number): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}

/** "17 to 23 Nov 2026" for people to read. */
export function weekLabel(weekStart: string): string {
  const start = new Date(`${weekStart}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  const fmt = (d: Date, withMonth: boolean, withYear: boolean) =>
    new Intl.DateTimeFormat("en-SG", { timeZone: "UTC", day: "numeric", ...(withMonth ? { month: "short" } : {}), ...(withYear ? { year: "numeric" } : {}) }).format(d);
  const sameMonth = start.getUTCMonth() === end.getUTCMonth();
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  return `${fmt(start, !sameMonth, !sameYear)} to ${fmt(end, true, true)}`;
}

/** Day of the week in Singapore, Monday = 1 ... Sunday = 7, and the hour. */
export function sgDayAndHour(at: Date): { dow: number; hour: number } {
  const local = new Date(at.getTime() + SG_OFFSET_MS);
  return { dow: ((local.getUTCDay() + 6) % 7) + 1, hour: local.getUTCHours() };
}

/** "Mon 17 Nov, 8:15 am" in Singapore time. */
export function sgMoment(at: Date): string {
  return new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
}
