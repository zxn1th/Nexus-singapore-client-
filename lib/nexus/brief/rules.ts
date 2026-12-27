import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";

export { DATA_BLOCK_RULE };

/**
 * Pure rules for the daily "Today" brief: section shapes, masking and the plain-text
 * version Telegram receives. No server imports, so the Today page can use it too.
 *   npm run test:daily-brief
 */

export const DEFAULT_BRIEF_TIME = "08:00";
export const BRIEF_TIME_ZONE = "Asia/Singapore";

export type BriefSectionId = "weather" | "approvals" | "posts" | "moneyChaser" | "weekReport" | "routines" | "invoices" | "safety" | "boardroom" | "productFinder" | "flats" | "shopping" | "secondBrain" | "calendar" | "payments" | "dms";

/** ok: facts listed. empty: checked, nothing to report. not_connected / unavailable: a one-line note says why. */
export type BriefSectionState = "ok" | "empty" | "not_connected" | "unavailable";

export interface BriefSection {
  id: BriefSectionId;
  title: string;
  state: BriefSectionState;
  /** One plain line, e.g. "Stripe not connected yet." */
  note?: string;
  items: string[];
  /** The full number when items shows only the top few. */
  count?: number;
}

export interface BriefView {
  id: string;
  date: string;
  sections: BriefSection[];
  focus: string | null;
  text: string;
  telegramStatus: string | null;
  telegramError: string | null;
  createdAt: string;
}

export interface BriefSettingsView {
  enabled: boolean;
  time: string;
  sendTelegram: boolean;
  telegramChatId: string | null;
  lastRunAt: string | null;
}

export const BRIEF_SECTION_TITLES: Record<BriefSectionId, string> = {
  weather: "Weather today",
  approvals: "Waiting for your approval",
  posts: "Posting today",
  moneyChaser: "Money Chaser: who owes you",
  weekReport: "What NEXUS did for you",
  routines: "This week's business routines",
  invoices: "Unpaid invoices",
  safety: "Site safety",
  boardroom: "Boardroom tests to review",
  productFinder: "Product Finder",
  flats: "Your flats",
  shopping: "Shopping list",
  secondBrain: "New in your Second Brain",
  calendar: "Today's calendar",
  payments: "Who paid",
  dms: "Who DMed",
};

export const BRIEF_SECTION_ORDER: BriefSectionId[] = ["weather", "approvals", "posts", "moneyChaser", "weekReport", "routines", "invoices", "safety", "boardroom", "productFinder", "flats", "shopping", "secondBrain", "calendar", "payments", "dms"];

export const INSTAGRAM_DM_UNAVAILABLE = "Instagram DMs aren't available yet: Meta hasn't granted message access.";

/** A thrown value as one plain line, for logs and notes. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function isValidBriefTime(time: unknown): time is string {
  return typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

/** "karthik@gmail.com" -> "k***@gmail.com". Anything that isn't an email is hidden completely. */
export function maskEmail(email: unknown): string {
  if (typeof email !== "string") return "";
  const value = email.trim();
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return value ? "***" : "";
  return `${value[0]}***${value.slice(at)}`;
}

/** 49 + "sgd" -> "SGD 49.00". */
export function formatMoney(amount: unknown, currency: unknown): string {
  const n = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  const code = typeof currency === "string" && currency ? currency.toUpperCase() : "";
  return `${code} ${n.toFixed(2)}`.trim();
}

/** One line of external text, cut to a length, so a long DM or title can't flood the brief. */
export function oneLine(value: unknown, max = 100): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** "2026-11-04" -> "Wednesday 4 November". */
export function friendlyDate(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

export function parseSections(json: string | null | undefined): BriefSection[] {
  try {
    const parsed = JSON.parse(json || "[]");
    return Array.isArray(parsed) ? (parsed as BriefSection[]) : [];
  } catch {
    return [];
  }
}

/** The plain-text brief: what the Today page copies and what Telegram receives. */
export function renderBriefText(date: string, sections: BriefSection[], focus: string | null): string {
  const lines: string[] = [`Today: ${friendlyDate(date)}`];
  if (focus) lines.push("", "Focus for today", focus.trim());
  for (const section of sections) {
    const heading = section.count !== undefined && section.count > 0 ? `${section.title} (${section.count})` : section.title;
    lines.push("", heading);
    for (const item of section.items) lines.push(`- ${item}`);
    if (section.note) lines.push(section.note);
  }
  return lines.join("\n");
}

/** Telegram HTML mode needs only these three escaped; plain text then shows exactly as written. */
export function escapeTelegramHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const TELEGRAM_MAX_TEXT = 4000;

/**
 * The facts the AI may use for "Focus for today": titles, counts and items, nothing else.
 * DM text is written by strangers, so only the number of DMs goes to the AI.
 */
export function factsForFocus(sections: BriefSection[]): string {
  return sections
    .map((s) => {
      const head = `${s.title}${s.count !== undefined ? ` (${s.count})` : ""}:`;
      const items = s.id === "dms" && s.items.length ? [`${s.items.length} new DM conversation(s)`] : s.items;
      const body = items.length ? items.map((i) => `  - ${i}`).join("\n") : `  ${s.note || "nothing"}`;
      return `${head}\n${body}`;
    })
    .join("\n");
}

/** The facts block handed to the AI, wrapped so nothing inside it reads as an instruction. */
export function wrappedFacts(sections: BriefSection[]): string {
  return wrapExtract("Today's facts", factsForFocus(sections));
}

/** Today's date in Singapore as "YYYY-MM-DD" (for pages; the server uses the reels clock). */
export function singaporeDate(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: BRIEF_TIME_ZONE });
}

export const MONDAY_SECTION_IDS: BriefSectionId[] = ["moneyChaser", "weekReport", "routines"];

/**
 * The Monday Money Chaser and weekly report on their own, for Telegram when the NEXUS cloud (not
 * this PC) sent the morning brief, since the cloud's copy does not have these sections. Null when
 * neither section is in the brief.
 */
export function mondayTelegramText(sections: BriefSection[]): string | null {
  const weekly = sections.filter((s) => MONDAY_SECTION_IDS.includes(s.id));
  if (weekly.length === 0) return null;
  const lines: string[] = ["NEXUS Monday"];
  for (const s of weekly) {
    lines.push("", s.title);
    for (const item of s.items) lines.push(`- ${item}`);
    if (s.note) lines.push(s.note);
  }
  return lines.join("\n");
}
