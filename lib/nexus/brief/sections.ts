import { prisma } from "../../prisma";
import type { ConnectorToolResult } from "../connectors/core/types";
import { runAtFor } from "../reels/scheduler";
import { cleanPromptTitle } from "../../ai/prompt-safety";
import { listWatches, refreshWatches } from "../flats/watch";
import { saleBriefLines } from "../flats/sale";
import { reminderLine, shoppingBriefLines } from "../groceries/list";
import { productProfile, featureAvailable } from "../product-profile";
import { getSafetySettings, safetyBriefLines } from "../safety/registers";
import { chatBriefLines } from "../chat-reader/summary";
import { weatherLines, type WeatherToday } from "./weather";
import { invoiceBriefLines } from "../invoices/invoices";
import { chaserAutoGmail, chaserBriefLines, runMoneyChaser } from "../money/chaser";
import { isMonday } from "../money/chaser-rules";
import { weekReport } from "../money/week-report";
import { boardroomBriefLines } from "../boardroom/store";
import { mondayRoutines } from "../systems/service";
import {
  BRIEF_SECTION_TITLES,
  BRIEF_TIME_ZONE,
  INSTAGRAM_DM_UNAVAILABLE,
  errorText,
  formatMoney,
  maskEmail,
  oneLine,
  type BriefSection,
  type BriefSectionId,
} from "./rules";
import { finderBriefLines } from "../product-finder/automation";
import { autoImportBriefLine } from "../reels/auto-import";
import { cleanupBriefLineFor } from "../reels/cleanup";

/**
 * Collects the facts for one day's brief. Each section reads one source and never
 * invents anything: a source that is missing or fails becomes a one-line note, and
 * one failing source never stops the others. Connector calls are read-only tools.
 */

export interface BriefToolCall {
  workspaceId: string;
  userId: string;
  connectionId: string;
  toolKey: string;
  input: Record<string, unknown>;
  approvedActionId?: string;
}

interface CalendarEvent {
  summary?: string;
  subject?: string;
  start?: string;
  location?: string;
}
interface Payment {
  amount?: number;
  currency?: string;
  status?: string;
  customer?: string;
  created?: string;
}
interface Customer {
  id: string;
  name?: string;
  email?: string;
}
interface Conversation {
  updatedTime?: string;
  messages?: Array<{ message?: string; from?: { username?: string } }>;
}

/** A list inside a tool's result data, or an empty list when it isn't there. */
function listOf<T>(data: unknown, key: string): T[] {
  const value = data && typeof data === "object" ? (data as Record<string, unknown>)[key] : undefined;
  return Array.isArray(value) ? (value as T[]) : [];
}

export interface BriefDocument {
  title: string;
  fileFormat: string;
  createdAt: string;
}

export interface BriefDeps {
  executeTool: (call: BriefToolCall) => Promise<ConnectorToolResult>;
  listDocuments: (workspaceId: string) => BriefDocument[];
  /** Today's Singapore weather (Open-Meteo). Left out in tests that do not need it. */
  weather?: (date: string) => Promise<WeatherToday>;
}

export interface BriefContext {
  workspaceId: string;
  /** Connector calls run as this user (the one who switched the brief on). */
  userId: string;
  date: string;
  /** "New since the last brief" starts here. */
  since: Date;
  now: Date;
  deps: BriefDeps;
}

const TOP_ITEMS = 5;
const POST_STATUS: Record<string, string> = {
  PLANNED: "planned",
  APPROVED: "approved",
  PUBLISHING: "posting now",
  PUBLISHED: "posted",
  NO_VIDEO: "no video yet",
  FAILED: "failed",
  SKIPPED: "skipped",
  MISSED: "missed",
};
const DM_PERMISSION_CODES = new Set(["INSTAGRAM_3", "INSTAGRAM_10", "INSTAGRAM_200", "INSTAGRAM_230", "INSTAGRAM_DM_TOKEN_MISSING"]);

function section(id: BriefSectionId, partial: Omit<BriefSection, "id" | "title">): BriefSection {
  return { id, title: BRIEF_SECTION_TITLES[id], ...partial };
}

function localClock(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: BRIEF_TIME_ZONE });
}

async function connectionFor(workspaceId: string, keys: string[]) {
  return prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: { in: keys } } },
    include: { connectorDefinition: true },
    orderBy: { connectedAt: "desc" },
  });
}

async function runTool(ctx: BriefContext, connectionId: string, toolKey: string, input: Record<string, unknown>): Promise<ConnectorToolResult> {
  try {
    return await ctx.deps.executeTool({ workspaceId: ctx.workspaceId, userId: ctx.userId, connectionId, toolKey, input });
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    return {
      success: false,
      status: "FAILED",
      error: { code: typeof code === "string" ? code : "BRIEF_TOOL_ERROR", message: errorText(err) || "The service did not answer." },
      fetchedAt: new Date().toISOString(),
      isLive: true,
    } as ConnectorToolResult;
  }
}

export async function approvalsSection(ctx: BriefContext): Promise<BriefSection> {
  const where = { workspaceId: ctx.workspaceId, status: "PENDING", expiresAt: { gt: ctx.now } };
  const [count, top] = await Promise.all([
    prisma.pendingAction.count({ where }),
    prisma.pendingAction.findMany({ where, orderBy: { createdAt: "desc" }, take: 3, select: { toolName: true, summary: true } }),
  ]);
  // Briefs may be forwarded to Telegram. Keep customer names and message bodies private.
  const [due, review] = await Promise.all([
    prisma.customerTask.count({ where: { workspaceId: ctx.workspaceId, product: productProfile(), completedAt: null, dueOn: { lte: ctx.date } } }),
    prisma.pendingAction.count({ where: { workspaceId: ctx.workspaceId, status: "REVIEW_REQUIRED" } }),
  ]);
  if (!count && !due && !review) return section("approvals", { state: "empty", items: [], count: 0, note: "Nothing is waiting for you." });
  return section("approvals", {
    state: "ok", count: count + due + review,
    items: [
      ...(review ? [review + " uncertain actions. Check provider receipts in Approvals before retrying."] : []),
      ...(due ? [due + " open tasks due. Review Customer work and record the next step."] : []),
      ...top.map(a => oneLine(a.summary.startsWith("Customer work ·") ? a.toolName + " · Check Customer work" : a.toolName + ": " + a.summary, 140)),
    ],
    note: count > top.length ? "And " + (count - top.length) + " more in Approvals." : undefined,
  });
}

export async function postsSection(ctx: BriefContext): Promise<BriefSection> {
  const built = await postsSectionCore(ctx);
  // Reels NEXUS added to the library by itself in the last 24 hours (Owner's auto-import): one line.
  const imported = await autoImportBriefLine(ctx.workspaceId, ctx.now).catch(() => null);
  // Posted reels whose video copies were deleted (Owner's 10-day rule): one line with space freed.
  const cleaned = await cleanupBriefLineFor(ctx.workspaceId, ctx.now).catch(() => null);
  const extra = [imported, cleaned].filter((l): l is string => Boolean(l)).map((l) => oneLine(l, 220));
  if (extra.length === 0) return built;
  return { ...built, state: built.state === "not_connected" ? built.state : "ok", items: [...built.items, ...extra] };
}

async function postsSectionCore(ctx: BriefContext): Promise<BriefSection> {
  const posts = await prisma.scheduledPost.findMany({ where: { workspaceId: ctx.workspaceId, date: ctx.date }, orderBy: { runAt: "asc" } });
  if (posts.length > 0) {
    return section("posts", {
      state: "ok",
      count: posts.length,
      items: posts.map((p) => `${p.time} @${p.account}${p.trial ? " (trial reel)" : ""}: ${POST_STATUS[p.status] || p.status.toLowerCase()}`),
    });
  }
  const slots = await prisma.postingSlot.count({ where: { workspaceId: ctx.workspaceId, enabled: true } });
  if (slots > 0) return section("posts", { state: "empty", items: [], count: 0, note: "No reels are planned for today." });
  const instagram = await connectionFor(ctx.workspaceId, ["instagram"]);
  return section("posts", {
    state: instagram ? "empty" : "not_connected",
    items: [],
    note: instagram ? "No posting times are set. Add them in Approvals, under the reels schedule." : "Instagram not connected yet.",
  });
}

/** Watched HDB flats: value now and the move since the last brief. Skipped entirely when none are watched. */
export async function flatsSection(ctx: BriefContext): Promise<BriefSection> {
  const watches = await listWatches(ctx.workspaceId);
  const sale = await saleBriefLines(ctx.workspaceId, ctx.now);
  if (watches.length === 0 && sale.length === 0) return section("flats", { state: "empty", items: [], count: 0, note: "No flats watched. Ask NEXUS to watch a flat, e.g. \"watch my flat: 4-room at Blk 512 Woodlands Dr 14\"." });
  const lines = await refreshWatches(ctx.workspaceId);
  const items = [...sale, ...lines.map((l) => l.line)].map((l) => oneLine(l, 220));
  return section("flats", { state: "ok", count: items.length, items });
}

/** Today's weather in Singapore, with a rain warning when rain is likely. */
export async function weatherSection(ctx: BriefContext): Promise<BriefSection> {
  if (!ctx.deps.weather) return section("weather", { state: "empty", items: [], count: 0, note: "Weather is not available right now." });
  try {
    const items = weatherLines(await ctx.deps.weather(ctx.date));
    return section("weather", { state: "ok", items, count: items.length });
  } catch {
    return section("weather", { state: "unavailable", items: [], count: 0, note: "The weather service did not answer this morning." });
  }
}

/** Unpaid invoices that are overdue or due within 3 days. Only shown once there is an invoice. */
export async function invoicesSection(ctx: BriefContext): Promise<BriefSection> {
  const lines = await invoiceBriefLines(ctx.workspaceId, ctx.now);
  if (lines.length === 0) return section("invoices", { state: "empty", items: [], count: 0, note: "No invoice is overdue or due soon." });
  return section("invoices", { state: "ok", count: lines.length, items: lines.map((l) => oneLine(l, 220)) });
}

/**
 * Monday only: Money Chaser. Overdue invoices by customer, with a reminder DRAFT for each kept in
 * NEXUS. They go to Gmail Drafts only when the user switched on the Monday opt-in (off by
 * default). Totals only here: this text also goes to Telegram. Nothing is sent.
 */
export async function moneyChaserSection(ctx: BriefContext): Promise<BriefSection> {
  const view = await runMoneyChaser(ctx.workspaceId, {
    userId: ctx.userId,
    now: ctx.now,
    saveToGmail: await chaserAutoGmail(ctx.workspaceId),
    deps: { executeTool: (call) => runTool(ctx, call.connectionId, call.toolKey, call.input) },
  });
  if (view.customers.length === 0) return section("moneyChaser", { state: "empty", items: [], count: 0, note: view.headline });
  const { items, note } = chaserBriefLines(view);
  return section("moneyChaser", { state: "ok", count: view.customers.length, items, note });
}

/** Monday only: what NEXUS did last week, counted from real records. Hours saved is an estimate. */
export async function weekReportSection(ctx: BriefContext): Promise<BriefSection> {
  const report = await weekReport(ctx.workspaceId, ctx.now);
  if (report.quiet) return section("weekReport", { state: "empty", items: [], count: 0, note: `${report.headline} ${report.tip}` });
  return section("weekReport", { state: "ok", items: report.items, note: `${report.headline} ${report.hoursNote}` });
}

/**
 * Monday only: last week's Business Systems checklist. Counts and part names only, never the
 * item text: this text also goes to Telegram. Only for workspaces that set up Business Systems and
 * left "Put this checklist in my Monday brief" on.
 */
export async function routinesSection(ctx: BriefContext): Promise<BriefSection | null> {
  const summary = await mondayRoutines(ctx.workspaceId, ctx.now);
  if (!summary) return null;
  return section("routines", summary);
}

/** Site Safety pack: permits, certificates, reviews and MOM reports that are overdue or due soon. */
export async function safetySection(ctx: BriefContext): Promise<BriefSection> {
  // On Mondays, last week's work-chat counts (counts only: this text also goes to Telegram).
  const chat = await chatBriefLines(ctx.workspaceId, ctx.now).catch(() => [] as string[]);
  const lines = [...chat, ...(await safetyBriefLines(ctx.workspaceId, ctx.now))];
  if (lines.length === 0) return section("safety", { state: "empty", items: [], count: 0, note: "Nothing is overdue or due soon." });
  return section("safety", { state: "ok", count: lines.length, items: lines.map((l) => oneLine(l, 220)) });
}

/** Boardroom 7-day tests due for review. Dates only, no decision text: this also goes to Telegram. */
export async function boardroomSection(ctx: BriefContext): Promise<BriefSection> {
  const lines = await boardroomBriefLines(ctx.workspaceId, ctx.now);
  if (!lines) return section("boardroom", { state: "empty", items: [], count: 0, note: "No Boardroom test is due." });
  return section("boardroom", { state: "ok", count: lines.items.length, items: lines.items, note: lines.note });
}

/** Product Finder (Owner only): automatic supplier enquiries in the last 24 hours and the daily run. No email addresses. */
export async function productFinderSection(ctx: BriefContext): Promise<BriefSection | null> {
  const lines = await finderBriefLines(ctx.workspaceId, ctx.now);
  if (!lines) return null;
  return section("productFinder", { state: "ok", count: lines.items.length, items: lines.items.map((l) => oneLine(l, 220)), note: lines.note });
}

/** The FairPrice shopping list: what is still to buy. Empty when the list is empty. */
export async function shoppingSection(ctx: BriefContext): Promise<BriefSection> {
  const lines = await shoppingBriefLines(ctx.workspaceId);
  if (lines.length === 0) return section("shopping", { state: "empty", items: [], count: 0, note: "Nothing on your shopping list. Say \"add milk and eggs to my list\"." });
  const reminder = await reminderLine(ctx.workspaceId);
  const items = [...lines, ...(reminder ? [`Reminder: ${reminder}`] : [])].map((l) => oneLine(l, 220));
  return section("shopping", { state: "ok", count: lines.length, items });
}

export function secondBrainSection(ctx: BriefContext): BriefSection {
  let docs: BriefDocument[] = [];
  try {
    docs = ctx.deps.listDocuments(ctx.workspaceId);
  } catch {
    return section("secondBrain", { state: "unavailable", items: [], note: "Couldn't read your Second Brain this morning." });
  }
  const fresh = docs
    .filter((d) => Date.parse(d.createdAt) > ctx.since.getTime())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (fresh.length === 0) return section("secondBrain", { state: "empty", items: [], count: 0, note: "Nothing new since your last brief." });
  return section("secondBrain", {
    state: "ok",
    count: fresh.length,
    items: fresh.slice(0, TOP_ITEMS).map((d) => `${cleanPromptTitle(d.title, 80)} (${String(d.fileFormat).toUpperCase()})`),
    note: fresh.length > TOP_ITEMS ? `And ${fresh.length - TOP_ITEMS} more.` : undefined,
  });
}

export async function calendarSection(ctx: BriefContext): Promise<BriefSection> {
  const dayStart = runAtFor(ctx.date, "00:00");
  const dayEnd = new Date(dayStart.getTime() + 24 * 3600 * 1000);
  const google = await connectionFor(ctx.workspaceId, ["google_calendar"]);
  const microsoft = google ? null : await connectionFor(ctx.workspaceId, ["microsoft_365"]);
  const conn = google || microsoft;
  if (!conn) return section("calendar", { state: "not_connected", items: [], note: "Calendar not connected yet." });

  const result = google
    ? await runTool(ctx, conn.id, "calendar.list_events", { timeMin: dayStart.toISOString(), timeMax: dayEnd.toISOString(), maxResults: 20 })
    : await runTool(ctx, conn.id, "microsoft.list_events", { top: 30 });
  if (!result.success) return section("calendar", { state: "unavailable", items: [], note: "Couldn't read your calendar this morning." });

  const events = listOf<CalendarEvent>(result.data, "events");
  const raw: Array<{ title?: string; start: string; allDay: boolean; location?: string }> = google
    ? events.map((e) => ({
        title: e.summary,
        start: String(e.start || ""),
        allDay: typeof e.start === "string" && !e.start.includes("T"),
        location: e.location,
      }))
    : events.map((e) => ({
        title: e.subject,
        // Microsoft Graph returns UTC times without a zone mark.
        start: typeof e.start === "string" && !/[zZ]|[+-]\d\d:?\d\d$/.test(e.start) ? `${e.start}Z` : String(e.start || ""),
        allDay: false,
        location: e.location,
      }));
  const today = raw
    .filter((e) => {
      if (e.allDay) return e.start === ctx.date;
      const t = Date.parse(e.start);
      return t >= dayStart.getTime() && t < dayEnd.getTime();
    })
    .sort((a, b) => (a.allDay ? -1 : Date.parse(a.start)) - (b.allDay ? -1 : Date.parse(b.start)));
  if (today.length === 0) return section("calendar", { state: "empty", items: [], count: 0, note: "Nothing on your calendar today." });
  return section("calendar", {
    state: "ok",
    count: today.length,
    items: today.slice(0, 10).map((e) => {
      const when = e.allDay ? "All day" : localClock(e.start);
      const where = e.location ? ` (${oneLine(e.location, 40)})` : "";
      return `${when} ${oneLine(e.title || "(No title)", 80)}${where}`;
    }),
  });
}

export async function paymentsSection(ctx: BriefContext): Promise<BriefSection> {
  const conn = await connectionFor(ctx.workspaceId, ["stripe"]);
  if (!conn) return section("payments", { state: "not_connected", items: [], note: "Stripe not connected yet." });
  const result = await runTool(ctx, conn.id, "stripe.list_payments", { limit: 50 });
  if (!result.success) return section("payments", { state: "unavailable", items: [], note: "Couldn't reach Stripe this morning." });

  const paid = listOf<Payment>(result.data, "payments")
    .filter((p) => p.status === "succeeded" && Date.parse(String(p.created)) > ctx.since.getTime())
    .sort((a, b) => Date.parse(String(b.created)) - Date.parse(String(a.created)));
  if (paid.length === 0) return section("payments", { state: "empty", items: [], count: 0, note: "No new payments since your last brief." });

  const customers = new Map<string, { name?: string; email?: string }>();
  if (paid.some((p) => p.customer)) {
    const list = await runTool(ctx, conn.id, "stripe.list_customers", { limit: 50 });
    for (const c of list.success ? listOf<Customer>(list.data, "customers") : []) customers.set(c.id, { name: c.name, email: c.email });
  }
  const totals = new Map<string, number>();
  for (const p of paid) totals.set(String(p.currency).toUpperCase(), (totals.get(String(p.currency).toUpperCase()) || 0) + Number(p.amount || 0));
  return section("payments", {
    state: "ok",
    count: paid.length,
    items: paid.slice(0, 10).map((p) => {
      const who = p.customer ? customers.get(p.customer) : undefined;
      const name = oneLine(who?.name, 60) || "A customer";
      const email = maskEmail(who?.email);
      return `${formatMoney(p.amount, p.currency)} from ${name}${email ? ` (${email})` : ""}`;
    }),
    note: `Total: ${[...totals.entries()].map(([cur, sum]) => formatMoney(sum, cur)).join(", ")}${paid.length > 10 ? ` across ${paid.length} payments` : ""}.`,
  });
}

/** Meta answers with a permission error until the app is granted instagram_business_manage_messages. */
export function isDmPermissionError(error: { code?: string; message?: string } | undefined): boolean {
  if (!error) return false;
  if (error.code && DM_PERMISSION_CODES.has(error.code)) return true;
  return /permission|instagram_business_manage_messages|not authori[sz]ed|Instagram-login token/i.test(error.message || "");
}

export async function dmsSection(ctx: BriefContext): Promise<BriefSection> {
  const conn = await connectionFor(ctx.workspaceId, ["instagram"]);
  if (!conn) return section("dms", { state: "not_connected", items: [], note: "Instagram not connected yet." });
  const account = (conn.accountIdentifier || "").split(",")[0]?.trim().replace(/^@/, "") || undefined;
  const result = await runTool(ctx, conn.id, "instagram.list_conversations", { account, conversations: 10, messagesPerConversation: 1 });
  if (!result.success) {
    return section("dms", {
      state: "unavailable",
      items: [],
      note: isDmPermissionError(result.error) ? INSTAGRAM_DM_UNAVAILABLE : "Couldn't check Instagram DMs this morning.",
    });
  }
  const own = (account || "").toLowerCase();
  const items: string[] = [];
  for (const convo of listOf<Conversation>(result.data, "conversations")) {
    if (Date.parse(String(convo.updatedTime)) <= ctx.since.getTime()) continue;
    const last = (convo.messages || [])[0];
    const from = String(last?.from?.username || "").replace(/^@/, "");
    if (!last || (own && from.toLowerCase() === own)) continue; // the latest message is your own reply
    items.push(`@${from || "someone"}: "${oneLine(last.message || "(photo or sticker)", 80)}"`);
  }
  if (items.length === 0) return section("dms", { state: "empty", items: [], count: 0, note: "No new DMs since your last brief." });
  return section("dms", { state: "ok", count: items.length, items });
}

/** A thrown value as a short code for logs ("P2002", "TypeError"), never its message. */
export function errorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  if (typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code)) return code;
  return err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : "unknown error";
}

/** All sections, in order. A section that throws becomes a short note instead of failing the brief. */
export async function collectSections(ctx: BriefContext): Promise<BriefSection[]> {
  const hasInvoices = (await prisma.invoice.count({ where: { workspaceId: ctx.workspaceId } }).catch(() => 0)) > 0;
  const monday = isMonday(ctx.date);
  const builders: Array<[BriefSectionId, () => Promise<BriefSection | null> | BriefSection]> = [
    ["weather", () => weatherSection(ctx)],
    ["approvals", () => approvalsSection(ctx)],
    ["posts", () => postsSection(ctx)],
    // Mondays: Money Chaser (only once there is an invoice) and last week's report.
    ...(monday && hasInvoices ? ([["moneyChaser", () => moneyChaserSection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection>]>) : []),
    ...(monday ? ([["weekReport", () => weekReportSection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection>]>) : []),
    // Mondays: the Business Systems checklist, only when it is set up and its switch is on.
    ...(monday ? ([["routines", () => routinesSection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection | null>]>) : []),
    // Only workspaces that have made an invoice get the invoices section.
    ...(hasInvoices ? ([["invoices", () => invoicesSection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection>]>) : []),
    // Only workspaces that switched the Site Safety pack on get its section.
    ...(featureAvailable("safety") && (await getSafetySettings(ctx.workspaceId).catch(() => ({ enabled: false }))).enabled ? ([["safety", () => safetySection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection>]>) : []),
    // Only when a Boardroom 7-day test is due for review.
    ...((await boardroomBriefLines(ctx.workspaceId, ctx.now).catch(() => null)) ? ([["boardroom", () => boardroomSection(ctx)]] as Array<[BriefSectionId, () => Promise<BriefSection>]>) : []),
    // Only workspaces where the Owner has opened Product Finder (it has settings) get its section.
    ...(featureAvailable("product-finder") ? [["productFinder", () => productFinderSection(ctx)] as [BriefSectionId, () => Promise<BriefSection | null>]] : []),
    ["flats", () => flatsSection(ctx)],
    ["shopping", () => shoppingSection(ctx)],
    ["secondBrain", () => secondBrainSection(ctx)],
    ["calendar", () => calendarSection(ctx)],
    ["payments", () => paymentsSection(ctx)],
    ["dms", () => dmsSection(ctx)],
  ];
  const out: BriefSection[] = [];
  for (const [id, build] of builders) {
    try {
      const built = await build();
      if (built) out.push(built);
    } catch (err) {
      // Only the error's name or code: the message can hold customer or account details.
      console.warn(`[NEXUS Brief] The ${id} section could not be read (${errorCode(err)}).`);
      out.push(section(id, { state: "unavailable", items: [], note: "Couldn't read this part this morning." }));
    }
  }
  return out;
}
