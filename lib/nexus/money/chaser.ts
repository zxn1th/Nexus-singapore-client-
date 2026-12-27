import { createHash } from "node:crypto";
import { prisma } from "../../prisma";
import { getInvoiceSettings, listInvoices, MAX_INVOICES, sgToday } from "../invoices/invoices";
import type { ConnectorToolResult } from "../connectors/core/types";
import { chaserBriefNote, chaserHeadline, customerLine, mondayOf, owingCustomers, reminderDraft, totalOwed, type OwingCustomer } from "./chaser-rules";

/**
 * Money Chaser: finds overdue invoices, groups them by customer and writes one polite payment
 * reminder DRAFT per customer per week. The drafts stay in NEXUS; they go to Gmail Drafts only
 * when the user taps "Save drafts to Gmail", or on Mondays when the user switched on "Put Monday
 * reminders in my Gmail Drafts automatically" (off by default). NEXUS never sends a reminder: the
 * only connector tool this file may call is DRAFT_TOOL, and the user sends from Gmail.
 */

export const DRAFT_TOOL = "gmail.create_draft";
const GMAIL_CONNECTOR = "google_gmail";
/** A "SAVING" claim older than this is treated as a crashed run and may be taken again. */
export const SAVING_CLAIM_MS = 10 * 60 * 1000;
/** How far back (in days) a Gmail draft for a customer who no longer owes is still flagged. */
const PAID_FLAG_DAYS = 7;

export type GmailStatus = "NOT_TRIED" | "SAVING" | "SAVED" | "FAILED" | "NO_EMAIL" | "PICK_EMAIL" | "NOT_CONNECTED";

export interface ChaserToolCall {
  workspaceId: string;
  userId: string;
  connectionId: string;
  toolKey: typeof DRAFT_TOOL;
  input: { to: string; subject: string; bodyText: string };
}

export interface ChaserDeps {
  /** Runs the Gmail draft tool. Left out: drafts are kept in NEXUS only (shown to copy). */
  executeTool?: (call: ChaserToolCall) => Promise<ConnectorToolResult>;
}

export interface ChaserCustomerView {
  key: string;
  name: string;
  line: string;
  amount: number;
  daysOverdue: number;
  invoiceNumbers: string[];
  /** Who the Gmail draft goes to. Null until there is exactly one email, or the user picked one. */
  email: string | null;
  /** Two or more emails on the invoices: the user picks one on the Today page. */
  emailChoices: string[];
  subject: string;
  body: string;
  gmailStatus: GmailStatus;
  /** The Gmail draft was saved with different text or to a different email than NEXUS has now. */
  gmailStale: boolean;
  /** Last week's Gmail draft for this customer may still be in Gmail Drafts. */
  olderGmailDraft: boolean;
}

export interface ChaserView {
  weekStart: string;
  today: string;
  headline: string;
  total: number;
  customers: ChaserCustomerView[];
  gmailConnected: boolean;
  /** "Put Monday reminders in my Gmail Drafts automatically" (off by default). */
  autoGmail: boolean;
  /** Customers who no longer owe but whose reminder is still in Gmail Drafts: delete it there. */
  paidGmailDrafts: Array<{ name: string }>;
}

export interface RunChaserOptions {
  userId: string;
  now?: Date;
  /** Put the drafts in Gmail Drafts (the user tapped the button, or the Monday opt-in is on). */
  saveToGmail?: boolean;
  /** The email the user picked for a customer with more than one, by customer key. */
  recipients?: Record<string, string>;
  deps?: ChaserDeps;
  /** false: read only (for showing the page). */
  persist?: boolean;
}

async function gmailConnection(workspaceId: string) {
  return prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: GMAIL_CONNECTOR } },
    orderBy: { connectedAt: "desc" },
    select: { id: true },
  });
}

/** Whether the Monday run may put reminder drafts in Gmail Drafts. Off unless the user switched it on. */
export async function chaserAutoGmail(workspaceId: string): Promise<boolean> {
  const row = await prisma.briefSettings.findUnique({ where: { workspaceId }, select: { chaserAutoGmail: true } });
  return Boolean(row?.chaserAutoGmail);
}

export async function setChaserAutoGmail(workspaceId: string, on: boolean): Promise<boolean> {
  const row = await prisma.briefSettings.upsert({ where: { workspaceId }, create: { workspaceId, chaserAutoGmail: on }, update: { chaserAutoGmail: on }, select: { chaserAutoGmail: true } });
  return row.chaserAutoGmail;
}

/** The recipient and text as saved in Gmail, so a later change can be spotted. */
export function gmailTextHash(to: string, subject: string, body: string): string {
  return createHash("sha256").update(`${to}\n${subject}\n${body}`).digest("hex");
}

/** Who the draft goes to: the one email on the invoices, or the user's pick among several. Never a guess. */
function recipientFor(c: OwingCustomer, picked: string | null | undefined): string | null {
  if (c.email) return c.email;
  const choice = String(picked || "").trim().toLowerCase();
  return c.emailChoices.length > 1 && c.emailChoices.includes(choice) ? choice : null;
}

type DraftKey = { workspaceId: string; weekStart: string; customerKey: string };

/** Insert-or-update this week's row. Two runs at once can both try the insert; the loser updates. */
async function writeRow(key: DraftKey, data: Record<string, unknown>, now: Date) {
  const where = { workspaceId_weekStart_customerKey: key };
  try {
    return await prisma.paymentReminderDraft.upsert({ where, create: { ...key, ...data, createdAt: now } as never, update: data });
  } catch (err) {
    if ((err as { code?: string })?.code !== "P2002") throw err;
    return prisma.paymentReminderDraft.update({ where, data });
  }
}

/**
 * Takes the row for one Gmail save. Only one run can move it to SAVING, so two runs at the same
 * time (Monday brief and a tap on the Today page) never make two Gmail drafts.
 */
async function claimForGmail(id: string): Promise<boolean> {
  const staleBefore = new Date(Date.now() - SAVING_CLAIM_MS);
  const res = await prisma.paymentReminderDraft.updateMany({
    where: { id, OR: [{ gmailStatus: { notIn: ["SAVED", "SAVING"] } }, { gmailStatus: "SAVING", updatedAt: { lt: staleBefore } }] },
    data: { gmailStatus: "SAVING" },
  });
  return res.count === 1;
}

async function saveGmailDraft(call: ChaserToolCall, deps: ChaserDeps): Promise<{ status: GmailStatus; draftId: string | null }> {
  if (!deps.executeTool) return { status: "NOT_TRIED", draftId: null };
  try {
    const res = await deps.executeTool(call);
    const draftId = res.success ? String((res.data as { draftId?: unknown } | undefined)?.draftId || "") || null : null;
    return { status: res.success ? "SAVED" : "FAILED", draftId };
  } catch {
    return { status: "FAILED", draftId: null };
  }
}

function dayBefore(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
}

/**
 * Writes this week's reminder drafts (once per customer per week) and returns the summary.
 * Running it again the same week updates the text but never makes a second Gmail draft.
 */
export async function runMoneyChaser(workspaceId: string, opts: RunChaserOptions): Promise<ChaserView> {
  const now = opts.now || new Date();
  const today = sgToday(now);
  const weekStart = mondayOf(today);
  const lastWeek = dayBefore(weekStart, PAID_FLAG_DAYS);
  const deps = opts.deps || {};
  const persist = opts.persist !== false;
  const [unpaid, pay, gmail, autoGmail, savedRows] = await Promise.all([
    listInvoices(workspaceId, { status: "UNPAID", limit: MAX_INVOICES }),
    getInvoiceSettings(workspaceId),
    gmailConnection(workspaceId),
    chaserAutoGmail(workspaceId),
    prisma.paymentReminderDraft.findMany({ where: { workspaceId, gmailStatus: "SAVED", weekStart: { gte: lastWeek } }, select: { customerKey: true, customerName: true, weekStart: true } }),
  ]);
  const customers = owingCustomers(unpaid, today);
  const views: ChaserCustomerView[] = [];

  for (const c of customers) {
    const draft = reminderDraft(c, pay);
    const key = { workspaceId, weekStart, customerKey: c.key };
    const existing = await prisma.paymentReminderDraft.findUnique({ where: { workspaceId_weekStart_customerKey: key } });
    const to = recipientFor(c, opts.recipients?.[c.key] ?? existing?.email);
    const noEmail: GmailStatus = c.emailChoices.length > 1 ? "PICK_EMAIL" : "NO_EMAIL";
    let row = existing;
    if (persist) {
      row = await writeRow(
        key,
        { customerName: c.name, email: to, invoiceNumbers: c.invoices.map((i) => i.number).join(","), amount: c.amount, daysOverdue: c.daysOverdue, subject: draft.subject, body: draft.body },
        now
      );
    }
    let status = (row?.gmailStatus as GmailStatus) || "NOT_TRIED";
    let hash = row?.gmailTextHash || null;
    const settled = status === "SAVED" || status === "SAVING";

    if (persist && row && opts.saveToGmail && !settled) {
      if (!to) status = noEmail;
      else if (!gmail) status = "NOT_CONNECTED";
      else if (deps.executeTool && (await claimForGmail(row.id))) {
        const saved = await saveGmailDraft({ workspaceId, userId: opts.userId, connectionId: gmail.id, toolKey: DRAFT_TOOL, input: { to, subject: draft.subject, bodyText: draft.body } }, deps);
        status = saved.status;
        hash = saved.status === "SAVED" ? gmailTextHash(to, draft.subject, draft.body) : null;
        await prisma.paymentReminderDraft.update({ where: { id: row.id }, data: { gmailStatus: status, gmailDraftId: saved.draftId, gmailTextHash: hash } });
      } else {
        status = ((await prisma.paymentReminderDraft.findUnique({ where: { id: row.id }, select: { gmailStatus: true } }))?.gmailStatus as GmailStatus) || status;
      }
      if (status === noEmail || status === "NOT_CONNECTED") await prisma.paymentReminderDraft.update({ where: { id: row.id }, data: { gmailStatus: status } });
    } else if (!settled) {
      // Not saving now: show why it is not in Gmail (no email, pick an email, or Gmail not connected).
      if (!to) status = noEmail;
      else if (!gmail) status = "NOT_CONNECTED";
      else if (status === "NO_EMAIL" || status === "PICK_EMAIL" || status === "NOT_CONNECTED") status = "NOT_TRIED";
    }

    const gmailStale = status === "SAVED" && Boolean(hash) && hash !== gmailTextHash(to || "", draft.subject, draft.body);
    const olderGmailDraft = savedRows.some((r) => r.customerKey === c.key && r.weekStart < weekStart);
    views.push({
      key: c.key,
      name: c.name,
      line: customerLine(c),
      amount: c.amount,
      daysOverdue: c.daysOverdue,
      invoiceNumbers: c.invoices.map((i) => i.number),
      email: to,
      emailChoices: c.emailChoices,
      subject: draft.subject,
      body: draft.body,
      gmailStatus: status,
      gmailStale,
      olderGmailDraft,
    });
  }

  const owingKeys = new Set(customers.map((c) => c.key));
  const paidGmailDrafts = [...new Map(savedRows.filter((r) => !owingKeys.has(r.customerKey)).map((r) => [r.customerKey, { name: r.customerName }])).values()];

  return { weekStart, today, headline: chaserHeadline(customers), total: totalOwed(customers), customers: views, gmailConnected: Boolean(gmail), autoGmail, paidGmailDrafts };
}

/**
 * The Monday brief lines. Totals only, no customer names or amounts per customer: the brief text
 * also goes to Telegram; the names, amounts and drafts are on the Today page.
 */
export function chaserBriefLines(view: ChaserView): { items: string[]; note: string } {
  const saved = view.customers.filter((c) => c.gmailStatus === "SAVED").length;
  return { items: [], note: chaserBriefNote(view.headline, view.customers.length, saved) };
}
