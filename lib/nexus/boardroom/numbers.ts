import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import { sgd } from "../money/chaser-rules";
import { weekReport } from "../money/week-report";
import type { BoardroomNumber } from "./rules";

/**
 * The user's own numbers for the Boardroom, read from this PC's database. Nothing is estimated
 * except "hours saved", which is the weekly report's labelled estimate. A number NEXUS does not
 * have is "unknown" with the reason, never a guess or a zero.
 */

const REEL_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;
const MAX_ROWS = 5000;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

async function invoiceNumbers(workspaceId: string, today: string): Promise<BoardroomNumber[]> {
  const invoices = await prisma.invoice.findMany({
    where: { workspaceId, status: { in: ["UNPAID", "PAID"] } },
    select: { status: true, total: true, dueOn: true, paidOn: true },
    take: MAX_ROWS,
  });
  const any = invoices.length > 0 || (await prisma.invoice.count({ where: { workspaceId } })) > 0;
  if (!any) {
    const none = "No invoices in NEXUS yet";
    return [
      { id: "owed", label: "Money owed to you", value: null, source: none },
      { id: "overdue", label: "Overdue invoices", value: null, source: none },
      { id: "paidThisMonth", label: "Paid this month", value: null, source: none },
    ];
  }
  const unpaid = invoices.filter((i) => i.status === "UNPAID");
  const overdue = unpaid.filter((i) => i.dueOn < today);
  const month = today.slice(0, 7);
  const paid = invoices.filter((i) => i.status === "PAID" && (i.paidOn || "").startsWith(month));
  const sum = (list: typeof invoices) => list.reduce((s, i) => s + i.total, 0);
  const source = "From your invoices in NEXUS";
  return [
    { id: "owed", label: "Money owed to you", value: `${sgd(sum(unpaid))} on ${plural(unpaid.length, "unpaid invoice", "unpaid invoices")}`, source },
    { id: "overdue", label: "Overdue invoices", value: `${plural(overdue.length, "invoice", "invoices")}, ${sgd(sum(overdue))}`, source },
    { id: "paidThisMonth", label: "Paid this month", value: `${sgd(sum(paid))} on ${plural(paid.length, "invoice", "invoices")}`, source: `${source} marked paid in ${month}` },
  ];
}

async function reelNumbers(workspaceId: string, now: Date): Promise<BoardroomNumber[]> {
  const from = new Date(now.getTime() - REEL_DAYS * DAY_MS);
  const range = { gte: from, lte: now };
  const [posted, missed, ever, slots] = await Promise.all([
    prisma.scheduledPost.count({ where: { workspaceId, status: "PUBLISHED", runAt: range } }),
    prisma.scheduledPost.count({ where: { workspaceId, status: { in: ["MISSED", "FAILED"] }, runAt: range } }),
    prisma.scheduledPost.count({ where: { workspaceId } }),
    prisma.postingSlot.count({ where: { workspaceId } }),
  ]);
  if (ever === 0 && slots === 0) {
    const none = "No reels scheduled in NEXUS yet";
    return [
      { id: "reelsPosted", label: `Reels posted (last ${REEL_DAYS} days)`, value: null, source: none },
      { id: "reelsMissed", label: `Reels missed or failed (last ${REEL_DAYS} days)`, value: null, source: none },
    ];
  }
  const source = "From your reels schedule in NEXUS";
  return [
    { id: "reelsPosted", label: `Reels posted (last ${REEL_DAYS} days)`, value: String(posted), source },
    { id: "reelsMissed", label: `Reels missed or failed (last ${REEL_DAYS} days)`, value: String(missed), source },
  ];
}

export async function boardroomNumbers(workspaceId: string, now = new Date()): Promise<BoardroomNumber[]> {
  const today = sgToday(now);
  const [invoices, reels, approvals, report] = await Promise.all([
    invoiceNumbers(workspaceId, today),
    reelNumbers(workspaceId, now),
    prisma.pendingAction.count({ where: { workspaceId, status: "PENDING", expiresAt: { gt: now } } }),
    weekReport(workspaceId, now),
  ]);
  return [
    ...invoices,
    ...reels,
    { id: "approvals", label: "Approvals waiting", value: String(approvals), source: "From Approvals in NEXUS" },
    {
      id: "hoursSaved",
      label: "Hours NEXUS saved last week",
      value: report.quiet ? "none (NEXUS did no work for you that week)" : report.timeSaved,
      source: `Estimate from the weekly report, ${report.weekStart} to ${report.weekEnd}`,
    },
  ];
}
