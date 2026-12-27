import { prisma } from "../../prisma";
import { addDays, runAtFor } from "../reels/scheduler";
import { sgToday } from "../invoices/invoices";
import { mondayOf } from "./chaser-rules";
import {
  HOURS_NOTE,
  estimateMinutes,
  isQuietWeek,
  quietWeekTip,
  reportHeadline,
  reportItems,
  timeSavedText,
  type WeekCounts,
} from "./week-report-rules";

/**
 * Counts what NEXUS really did in one week (Monday to Sunday, Singapore time), straight from the
 * local database. Nothing is estimated except the time saved, which is labelled "about".
 */

const QUOTE_AGENTS = ["quote_proposal_writer"];
const REPLY_AGENTS = ["customer_reply_helper", "email_writer"];
/** Automatic sends (the brief, reminders, auto-approved reels) are created already approved; a user's Approve comes later. */
const USER_DECISION_GAP_MS = 1000;
const MAX_ROWS = 5000;

export interface WeekReportView {
  weekStart: string;
  weekEnd: string;
  counts: WeekCounts;
  minutes: number;
  timeSaved: string;
  headline: string;
  items: string[];
  quiet: boolean;
  tip: string | null;
  hoursNote: string;
}

/** The last full week before `now`: Monday to Sunday. */
export function lastFullWeek(now = new Date()): { weekStart: string; weekEnd: string; from: Date; to: Date } {
  const thisMonday = mondayOf(sgToday(now));
  const weekStart = addDays(thisMonday, -7);
  return { weekStart, weekEnd: addDays(thisMonday, -1), from: runAtFor(weekStart, "00:00"), to: runAtFor(thisMonday, "00:00") };
}

export async function completedRuns(workspaceId: string, keys: string[], from: Date, to: Date): Promise<number> {
  return prisma.agentRun.count({
    where: { workspaceId, status: "COMPLETED", createdAt: { gte: from, lt: to }, agentDeployment: { agentDefinition: { key: { in: keys } } } },
  });
}

export async function weekCounts(workspaceId: string, from: Date, to: Date): Promise<WeekCounts> {
  const range = { gte: from, lt: to };
  const [quotes, replies, invoices, reminders, decided, reelsPosted] = await Promise.all([
    completedRuns(workspaceId, QUOTE_AGENTS, from, to),
    completedRuns(workspaceId, REPLY_AGENTS, from, to),
    prisma.invoice.count({ where: { workspaceId, createdAt: range } }),
    prisma.paymentReminderDraft.findMany({ where: { workspaceId, createdAt: range }, select: { amount: true }, take: MAX_ROWS }),
    prisma.pendingAction.findMany({ where: { workspaceId, status: "EXECUTED", decidedAt: range }, select: { createdAt: true, decidedAt: true }, take: MAX_ROWS }),
    prisma.scheduledPost.count({ where: { workspaceId, status: "PUBLISHED", runAt: range } }),
  ]);
  const approvedActions = decided.filter((a) => a.decidedAt && a.decidedAt.getTime() - a.createdAt.getTime() > USER_DECISION_GAP_MS).length;
  const chasedAmount = Math.round(reminders.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  return { quotes, invoices, replies, reminders: reminders.length, chasedAmount, approvedActions, reelsPosted };
}

export async function weekReport(workspaceId: string, now = new Date()): Promise<WeekReportView> {
  const week = lastFullWeek(now);
  const counts = await weekCounts(workspaceId, week.from, week.to);
  const quiet = isQuietWeek(counts);
  const hasPayNow = quiet ? Boolean(await prisma.invoiceSettings.findUnique({ where: { workspaceId }, select: { workspaceId: true } })) : true;
  const minutes = estimateMinutes(counts);
  return {
    weekStart: week.weekStart,
    weekEnd: week.weekEnd,
    counts,
    minutes,
    timeSaved: timeSavedText(minutes),
    headline: reportHeadline(counts),
    items: reportItems(counts),
    quiet,
    tip: quiet ? quietWeekTip(hasPayNow) : null,
    hoursNote: HOURS_NOTE,
  };
}
