import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import { mondayOf, sgd } from "../money/chaser-rules";
import { completedRuns, weekReport } from "../money/week-report";
import { USED_STATUSES } from "../reels/reel-library";
import { leadAccount, runAtFor } from "../reels/scheduler";
import { TRADE_PACKS } from "../packs/packs";
import {
  KPI_LABELS,
  PDPA_ITEMS,
  PDPA_PERIOD,
  SYSTEMS,
  UNAVAILABLE_TEXT,
  notTracked,
  type KpiId,
  type KpiView,
} from "./rules";

/**
 * The 24 Business Systems numbers. Each one reads one real table and says where it came from.
 * 19 are counted from the user's own NEXUS data; 5 have no data source and say "Not tracked yet".
 * One failing number never stops the others (see readKpis). Nothing here writes anything.
 */

export interface KpiContext {
  workspaceId: string;
  now: Date;
  /** Monday 00:00 Singapore time, this week. */
  weekFrom: Date;
  today: string;
}

export function kpiContext(workspaceId: string, now = new Date()): KpiContext {
  const today = sgToday(now);
  return { workspaceId, now, today, weekFrom: runAtFor(mondayOf(today), "00:00") };
}

const NEED_YOU_STATUSES = ["EXPIRED", "REAUTH_REQUIRED", "ERROR", "RATE_LIMITED", "PERMISSION_REVOKED", "CONFIGURATION_REQUIRED"] as const;
const SETTLED_SAFETY = ["CLOSED", "REPORTED"];
const FROM_NEXUS = "Counts work done in NEXUS on this PC.";
const DAY_MS = 24 * 3600 * 1000;

function live(id: KpiId, count: number, note: string, value = String(count), extra: Partial<KpiView> = {}): KpiView {
  return { id, label: KPI_LABELS[id], state: "live", count, value, note: count === 0 && !extra.estimate ? `Nothing yet. ${note}` : note, ...extra };
}
function notConnected(id: KpiId, text: string, link?: KpiView["link"], note?: string): KpiView {
  return { id, label: KPI_LABELS[id], state: "not_connected", text, link, note };
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function runsKpi(ctx: KpiContext, id: KpiId, agentKeys: string[]): Promise<KpiView> {
  const n = await completedRuns(ctx.workspaceId, agentKeys, ctx.weekFrom, ctx.now);
  return live(id, n, FROM_NEXUS);
}

/** Instagram is "not connected" only when there is no connection and NEXUS never planned a reel. */
async function instagramMissing(ctx: KpiContext): Promise<boolean> {
  const [conn, posts] = await Promise.all([
    prisma.connectorConnection.count({ where: { workspaceId: ctx.workspaceId, status: "CONNECTED", connectorDefinition: { key: "instagram" } } }),
    prisma.scheduledPost.count({ where: { workspaceId: ctx.workspaceId } }),
  ]);
  return conn === 0 && posts === 0;
}
const CONNECT_INSTAGRAM = { label: "Connect Instagram", page: "connections" };

async function reelsKpi(ctx: KpiContext, id: KpiId, statuses: string[]): Promise<KpiView> {
  if (await instagramMissing(ctx)) return notConnected(id, "Instagram not connected yet", CONNECT_INSTAGRAM);
  const n = await prisma.scheduledPost.count({ where: { workspaceId: ctx.workspaceId, status: { in: statuses }, runAt: { gte: ctx.weekFrom, lte: ctx.now } } });
  return live(id, n, "From your reels schedule on this PC.");
}

/**
 * Days of reels left: the lead account's unused, not-held library videos, divided by its normal
 * (non-trial) posting times a day. Same lead-account rule as the reels picker (leadAccount).
 */
async function reelDaysLeft(ctx: KpiContext): Promise<KpiView> {
  const id: KpiId = "marketing.reelDaysLeft";
  const slots = await prisma.postingSlot.findMany({ where: { workspaceId: ctx.workspaceId, enabled: true }, select: { account: true, trial: true } });
  const lead = leadAccount(slots);
  const perDay = slots.filter((s) => s.account === lead && !s.trial).length;
  if (!lead || perDay === 0) return notConnected(id, "No posting times set", { label: "Set posting times", page: "approvals" });
  const [library, used] = await Promise.all([
    prisma.reelLibraryItem.findMany({ where: { workspaceId: ctx.workspaceId, onHold: false }, select: { filePath: true } }),
    prisma.scheduledPost.findMany({ where: { workspaceId: ctx.workspaceId, account: lead, status: { in: USED_STATUSES }, filePath: { not: null } }, select: { filePath: true } }),
  ]);
  const usedPaths = new Set(used.map((u) => u.filePath));
  const left = library.filter((v) => !usedPaths.has(v.filePath)).length;
  const days = Math.floor(left / perDay);
  return live(id, days, `${plural(left, "video", "videos")} not posted yet, ${perDay} a day on @${lead}.`, plural(days, "day", "days"));
}

async function packsOn(ctx: KpiContext): Promise<KpiView> {
  const [packs, safety] = await Promise.all([
    prisma.tradePackSettings.findMany({ where: { workspaceId: ctx.workspaceId, enabled: true }, select: { packKey: true } }),
    prisma.safetyPackSettings.findUnique({ where: { workspaceId: ctx.workspaceId }, select: { enabled: true } }),
  ]);
  const names = packs.map((p) => TRADE_PACKS.find((t) => t.key === p.packKey)?.name).filter((n): n is string => Boolean(n));
  if (safety?.enabled) names.push("Site Safety Pack");
  return live("product.packsOn", names.length, names.length ? names.join(", ") : "Switch one on in Trade packs.");
}

async function approvalsWaiting(ctx: KpiContext): Promise<KpiView> {
  const n = await prisma.pendingAction.count({ where: { workspaceId: ctx.workspaceId, status: "PENDING", expiresAt: { gt: ctx.now } } });
  return live("operations.approvalsWaiting", n, "From Approvals on this PC.");
}

/** Same rule as the weekly report: an automatic send is created already approved, a user's Approve comes later. */
const USER_DECISION_GAP_MS = 1000;
async function approvedThisWeek(ctx: KpiContext): Promise<KpiView> {
  const rows = await prisma.pendingAction.findMany({
    where: { workspaceId: ctx.workspaceId, status: "EXECUTED", decidedAt: { gte: ctx.weekFrom, lte: ctx.now } },
    select: { createdAt: true, decidedAt: true },
    take: 5000,
  });
  const n = rows.filter((a) => a.decidedAt && a.decidedAt.getTime() - a.createdAt.getTime() > USER_DECISION_GAP_MS).length;
  return live("operations.approvedThisWeek", n, "From Approvals on this PC.");
}

async function timeSaved(ctx: KpiContext): Promise<KpiView> {
  const report = await weekReport(ctx.workspaceId, ctx.now);
  return live("operations.timeSaved", report.minutes, `Last week, ${report.weekStart} to ${report.weekEnd}.`, report.timeSaved, {
    estimate: true,
    hint: report.hoursNote,
  });
}

async function invoicesMissing(ctx: KpiContext): Promise<boolean> {
  const [settings, count] = await Promise.all([
    prisma.invoiceSettings.findUnique({ where: { workspaceId: ctx.workspaceId }, select: { workspaceId: true } }),
    prisma.invoice.count({ where: { workspaceId: ctx.workspaceId } }),
  ]);
  return !settings && count === 0;
}
const ADD_PAYNOW = "Add your PayNow details on the Invoices page to start.";
const FROM_INVOICES = "From your NEXUS invoices on this PC, not your bank.";

async function financeKpi(ctx: KpiContext, id: KpiId): Promise<KpiView> {
  if (await invoicesMissing(ctx)) return notConnected(id, ADD_PAYNOW, { label: "Open Invoices", page: "invoices" });
  const round = (n: number) => Math.round(n * 100) / 100;
  if (id === "finance.owed") {
    const rows = await prisma.invoice.findMany({ where: { workspaceId: ctx.workspaceId, status: "UNPAID" }, select: { total: true } });
    const sum = round(rows.reduce((s, r) => s + r.total, 0));
    return live(id, sum, FROM_INVOICES, sgd(sum));
  }
  if (id === "finance.overdue") {
    const rows = await prisma.invoice.findMany({ where: { workspaceId: ctx.workspaceId, status: "UNPAID", dueOn: { lt: ctx.today } }, select: { total: true } });
    const sum = round(rows.reduce((s, r) => s + r.total, 0));
    return live(id, rows.length, rows.length ? `${sgd(sum)} in total. ${FROM_INVOICES}` : `Nothing overdue. ${FROM_INVOICES}`, String(rows.length));
  }
  const monthStart = `${ctx.today.slice(0, 8)}01`;
  const rows = await prisma.invoice.findMany({ where: { workspaceId: ctx.workspaceId, status: "PAID", paidOn: { gte: monthStart, lte: ctx.today } }, select: { total: true } });
  const sum = round(rows.reduce((s, r) => s + r.total, 0));
  return live(id, sum, `Invoices you marked paid. ${FROM_INVOICES}`, sgd(sum));
}

async function people(ctx: KpiContext): Promise<KpiView> {
  const n = await prisma.workspaceMember.count({ where: { workspaceId: ctx.workspaceId, status: "ACTIVE" } });
  return live("hr.people", n, "People who can sign in to this workspace.");
}

const AS_OF = "As of the last time each app was used or tested.";
async function connections(ctx: KpiContext, id: KpiId): Promise<KpiView> {
  const statuses = id === "it.working" ? ["CONNECTED"] : [...NEED_YOU_STATUSES];
  const n = await prisma.connectorConnection.count({ where: { workspaceId: ctx.workspaceId, status: { in: statuses as never } } });
  return { ...live(id, n, AS_OF), note: AS_OF };
}

async function pdpaOpen(ctx: KpiContext): Promise<KpiView> {
  const done = await prisma.systemCheck.count({ where: { workspaceId: ctx.workspaceId, systemKey: "legal", period: PDPA_PERIOD, itemId: { in: PDPA_ITEMS.map((i) => i.id) } } });
  const open = PDPA_ITEMS.length - done;
  return { ...live("legal.pdpaOpen", open, ""), note: `Of ${PDPA_ITEMS.length} on the PDPA starter list below.` };
}

/** Site Safety pack users: certificates that expire in the next 30 days. Everyone else: not tracked. */
async function renewals(ctx: KpiContext): Promise<KpiView> {
  const safety = await prisma.safetyPackSettings.findUnique({ where: { workspaceId: ctx.workspaceId }, select: { enabled: true } });
  if (!safety?.enabled) return notTracked("legal.renewals", "Only counted for Site Safety certificates today.");
  const n = await prisma.safetyRecord.count({
    where: { workspaceId: ctx.workspaceId, kind: "CERT", status: { notIn: SETTLED_SAFETY }, dueAt: { gte: ctx.now, lte: new Date(ctx.now.getTime() + 30 * DAY_MS) } },
  });
  return live("legal.renewals", n, "Certificates in your Site Safety register.");
}

/** One reader per number. Replaceable in tests (to make one throw). */
export const kpiReaders: Record<KpiId, (ctx: KpiContext) => Promise<KpiView>> = {
  "marketing.reelsPosted": (c) => reelsKpi(c, "marketing.reelsPosted", ["PUBLISHED"]),
  "marketing.reelsMissed": (c) => reelsKpi(c, "marketing.reelsMissed", ["FAILED", "MISSED"]),
  "marketing.reelDaysLeft": reelDaysLeft,
  "sales.quotes": (c) => runsKpi(c, "sales.quotes", ["quote_proposal_writer"]),
  "sales.followUps": (c) => runsKpi(c, "sales.followUps", ["email_writer"]),
  "sales.quotesWon": async () => notTracked("sales.quotesWon", "NEXUS doesn't know which quotes were accepted."),
  "product.replies": (c) => runsKpi(c, "product.replies", ["customer_reply_helper"]),
  "product.packsOn": packsOn,
  "product.packJobs": async () => notTracked("product.packJobs", "NEXUS doesn't record which jobs came from a pack."),
  "operations.approvalsWaiting": approvalsWaiting,
  "operations.approvedThisWeek": approvedThisWeek,
  "operations.timeSaved": timeSaved,
  "finance.owed": (c) => financeKpi(c, "finance.owed"),
  "finance.overdue": (c) => financeKpi(c, "finance.overdue"),
  "finance.paidMonth": (c) => financeKpi(c, "finance.paidMonth"),
  "hr.drafts": (c) => runsKpi(c, "hr.drafts", ["hr_helper"]),
  "hr.people": people,
  "hr.openRoles": async () => notTracked("hr.openRoles", "NEXUS doesn't keep a list of open roles."),
  "it.working": (c) => connections(c, "it.working"),
  "it.needYou": (c) => connections(c, "it.needYou"),
  "it.lastBackup": async () => notTracked("it.lastBackup", "NEXUS doesn't back up your files."),
  "legal.drafts": (c) => runsKpi(c, "legal.drafts", ["legal_helper"]),
  "legal.pdpaOpen": pdpaOpen,
  "legal.renewals": renewals,
};

/** A short code for logs, never the message (it can hold customer details). */
function errorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  if (typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code)) return code;
  return err instanceof Error && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : "unknown error";
}

/** All 24 numbers. A reader that throws becomes "Couldn't read this right now"; the rest still show. */
export async function readKpis(workspaceId: string, now = new Date()): Promise<Record<KpiId, KpiView>> {
  const ctx = kpiContext(workspaceId, now);
  const ids = SYSTEMS.flatMap((s) => s.kpis);
  const views = await Promise.all(
    ids.map(async (id) => {
      try {
        return await kpiReaders[id](ctx);
      } catch (err) {
        console.warn(`[NEXUS Business Systems] The number ${id} could not be read (${errorCode(err)}).`);
        return { id, label: KPI_LABELS[id], state: "unavailable", text: UNAVAILABLE_TEXT } as KpiView;
      }
    })
  );
  return Object.fromEntries(views.map((v) => [v.id, v])) as Record<KpiId, KpiView>;
}
