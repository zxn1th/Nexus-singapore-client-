import { z } from "zod";
import type { InvoiceSettings } from "@prisma/client";
import { invoiceTotal } from "./amounts";
import { prisma } from "../../prisma";
import { normaliseProxy, type PayNowProxyType } from "./paynow";
import { sgd } from "../money/chaser-rules";
import { errorMessage } from "@/lib/error-message";

/**
 * Invoices with a PayNow QR code. Each user puts in their own PayNow (mobile number or UEN);
 * customers pay straight into it. NEXUS keeps the list, makes the invoice and QR, and reminds
 * the user who has not paid. It never sends invoices or touches money.
 */

export const MAX_INVOICES = 2000;
const DAY_MS = 86400000;

export class InvoiceInputError extends Error {
  statusCode = 400;
}

const realDay = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31").refine(realDay, "That date does not exist");

export const ItemSchema = z.object({
  description: z.string().trim().min(1).max(200),
  quantity: z.coerce.number().positive().max(100000).default(1),
  unitPrice: z.coerce.number().min(0).max(999999.99),
});
export type InvoiceItem = z.infer<typeof ItemSchema>;

export const InvoiceInputSchema = z.object({
  customerName: z.string().trim().min(1).max(120),
  customerContact: z.string().trim().max(120).optional(),
  items: z.array(ItemSchema).min(1).max(50),
  issuedOn: day.optional(),
  dueOn: day.optional(),
  /** Days after the issue date, when dueOn is left out. */
  dueInDays: z.coerce.number().int().min(0).max(365).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type InvoiceInput = z.input<typeof InvoiceInputSchema>;

export const SettingsSchema = z.object({
  businessName: z.string().trim().min(1).max(80),
  proxyType: z.enum(["MOBILE", "UEN"]),
  proxyValue: z.string().trim().min(1).max(20),
  address: z.string().trim().max(200).optional(),
  prefix: z.string().trim().regex(/^[A-Za-z0-9-]{0,10}$/, "Use up to 10 letters, numbers or dashes").optional(),
});

export interface InvoiceView {
  id: string;
  number: string;
  customerName: string;
  customerContact: string | null;
  items: InvoiceItem[];
  payee: InvoiceSettingsView | null;
  total: number;
  issuedOn: string;
  dueOn: string;
  status: "UNPAID" | "PAID" | "CANCELLED";
  paidOn: string | null;
  notes: string | null;
  createdAt: string;
}

export interface InvoiceSettingsView {
  businessName: string;
  proxyType: PayNowProxyType;
  proxyValue: string;
  address: string | null;
  prefix: string;
}

/** "YYYY-MM-DD" in Singapore. */
export function sgToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(dayText: string, days: number): string {
  const at = new Date(`${dayText}T12:00:00+08:00`);
  at.setUTCDate(at.getUTCDate() + days);
  return sgToday(at);
}

/** Whole days from one Singapore date to another (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function money(n: number): string {
  return `$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export { invoiceTotal };

function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new InvoiceInputError(`${first?.path?.length ? `${first.path.join(".")}: ` : ""}${first?.message || "Some details are missing or wrong."}`);
  }
  return r.data;
}

function view(row: {
  id: string;
  number: string;
  customerName: string;
  customerContact: string | null;
  itemsJson: string;
  payeeJson: string | null;
  total: number;
  issuedOn: string;
  dueOn: string;
  status: string;
  paidOn: string | null;
  notes: string | null;
  createdAt: Date;
}): InvoiceView {
  return {
    id: row.id,
    number: row.number,
    customerName: row.customerName,
    customerContact: row.customerContact,
    items: JSON.parse(row.itemsJson) as InvoiceItem[],
    payee: row.payeeJson ? JSON.parse(row.payeeJson) as InvoiceSettingsView : null,
    total: row.total,
    issuedOn: row.issuedOn,
    dueOn: row.dueOn,
    status: row.status as InvoiceView["status"],
    paidOn: row.paidOn,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------- settings

function settingsView(s: InvoiceSettings): InvoiceSettingsView {
  return { businessName: s.businessName, proxyType: s.proxyType as PayNowProxyType, proxyValue: s.proxyValue, address: s.address, prefix: s.prefix };
}

export async function getInvoiceSettings(workspaceId: string): Promise<InvoiceSettingsView | null> {
  const s = await prisma.invoiceSettings.findUnique({ where: { workspaceId } });
  return s ? settingsView(s) : null;
}

/** Saves the user's own PayNow details. The mobile number or UEN is checked before saving. */
export async function saveInvoiceSettings(workspaceId: string, input: unknown): Promise<InvoiceSettingsView> {
  const d = parse(SettingsSchema, input);
  let proxyValue: string;
  try {
    proxyValue = normaliseProxy(d.proxyType, d.proxyValue);
  } catch (err) {
    throw new InvoiceInputError(errorMessage(err, ""));
  }
  const data = { businessName: d.businessName, proxyType: d.proxyType, proxyValue, address: d.address || null, ...(d.prefix !== undefined ? { prefix: d.prefix } : {}) };
  await prisma.invoiceSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
  return (await getInvoiceSettings(workspaceId))!;
}

// ---------------------------------------------------------------- invoices

export async function createInvoice(workspaceId: string, userId: string | null, input: unknown, now = new Date()): Promise<InvoiceView> {
  const d = parse(InvoiceInputSchema, input);
  const settings = await prisma.invoiceSettings.findUnique({ where: { workspaceId } });
  if (!settings) throw new InvoiceInputError("Add your PayNow details first (Invoices, PayNow details), so the QR code pays you.");
  const issuedOn = d.issuedOn || sgToday(now);
  const dueOn = d.dueOn || addDays(issuedOn, d.dueInDays ?? 14);
  if (dueOn < issuedOn) throw new InvoiceInputError("The due date must be on or after the invoice date.");
  const total = invoiceTotal(d.items);
  if (total <= 0) throw new InvoiceInputError("The invoice total must be more than $0.");
  if (total > 999999.99) throw new InvoiceInputError("The invoice total must be less than $1,000,000.");

  // Take the next number and save in one transaction, so two invoices never share a number.
  const row = await prisma.$transaction(async (tx) => {
    const s = await tx.invoiceSettings.update({ where: { workspaceId }, data: { nextNumber: { increment: 1 } } });
    const count = await tx.invoice.count({ where: { workspaceId } });
    if (count >= MAX_INVOICES) throw new InvoiceInputError(`You have ${MAX_INVOICES} invoices. Remove old ones first.`);
    const number = `${s.prefix}${String(s.nextNumber - 1).padStart(4, "0")}`;
    return tx.invoice.create({
      data: {
        workspaceId,
        number,
        customerName: d.customerName,
        customerContact: d.customerContact || null,
        itemsJson: JSON.stringify(d.items),
        payeeJson: JSON.stringify(settingsView(s)),
        total,
        issuedOn,
        dueOn,
        notes: d.notes || null,
        createdByUserId: userId,
      },
    });
  });
  return view(row);
}

export async function getInvoice(workspaceId: string, id: string): Promise<InvoiceView | null> {
  const row = await prisma.invoice.findFirst({ where: { id, workspaceId } });
  return row ? view(row) : null;
}

export async function listInvoices(workspaceId: string, opts: { status?: InvoiceView["status"]; limit?: number } = {}): Promise<InvoiceView[]> {
  const rows = await prisma.invoice.findMany({
    where: { workspaceId, ...(opts.status ? { status: opts.status } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(opts.limit ?? 200, 1), MAX_INVOICES),
  });
  return rows.map(view);
}

/** Balance and counts cover the workspace, even when the selected page is entirely paid. */
export async function invoicePage(workspaceId: string, filter: "UNPAID" | "ALL", requestedPage: number, today = sgToday()) {
  const pageSize = 50;
  const unpaid = { workspaceId, status: "UNPAID" };
  return prisma.$transaction(async (tx) => {
    const totals = await tx.invoice.aggregate({ where: unpaid, _sum: { total: true }, _count: true });
    const overdueCount = await tx.invoice.count({ where: { ...unpaid, dueOn: { lt: today } } });
    const count = filter === "UNPAID" ? totals._count : await tx.invoice.count({ where: { workspaceId } });
    const pages = Math.max(1, Math.ceil(count / pageSize));
    const page = Math.max(1, Math.min(requestedPage, pages));
    const rows = await tx.invoice.findMany({
      where: filter === "UNPAID" ? unpaid : { workspaceId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      page, pages,
      summary: { unpaidCount: totals._count, overdueCount, owed: Math.round((totals._sum.total ?? 0) * 100) / 100 },
      invoices: rows.map(view).map((invoice) => ({ ...invoice, due: dueText(invoice, today) })),
    };
  });
}

/** Finds an invoice by its number (INV-0003, 3) or by the customer's name. */
export async function findInvoices(workspaceId: string, query: string): Promise<InvoiceView[]> {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const all = await listInvoices(workspaceId, { limit: MAX_INVOICES });
  const exact = all.filter((i) => i.id === query || i.number.toLowerCase() === q);
  if (exact.length) return exact;
  // "3", "#3", "invoice 3", "inv 0003": match on the invoice number's digits.
  const numberOnly = /^(?:invoice|inv)?[\s#-]*0*(\d+)$/.exec(q);
  if (numberOnly) {
    const byNumber = all.filter((i) => i.number.replace(/\D/g, "").replace(/^0+/, "") === numberOnly[1]);
    if (byNumber.length) return byNumber;
  }
  return all.filter((i) => i.customerName.toLowerCase().includes(q));
}

export async function setInvoiceStatus(workspaceId: string, id: string, status: "UNPAID" | "PAID" | "CANCELLED", paidOn?: string, now = new Date()): Promise<InvoiceView> {
  const row = await prisma.invoice.findFirst({ where: { id, workspaceId } });
  if (!row) throw new InvoiceInputError("NEXUS can't find that invoice.");
  if (paidOn !== undefined) parse(day, paidOn);
  // Replaying a paid action later must preserve the original settlement date.
  if (status === row.status && (status !== "PAID" || !paidOn || paidOn === row.paidOn)) return view(row);
  const [updated] = await prisma.invoice.updateManyAndReturn({
    where: { id, workspaceId, status: row.status, paidOn: row.paidOn },
    data: { status, paidOn: status === "PAID" ? paidOn || sgToday(now) : null },
  });
  if (!updated) throw new InvoiceInputError("That invoice changed. Refresh the list and check the payment status.");
  return view(updated);
}

export async function deleteInvoice(workspaceId: string, id: string): Promise<boolean> {
  const res = await prisma.invoice.deleteMany({ where: { id, workspaceId, status: { in: ["PAID", "CANCELLED"] } } });
  return res.count > 0;
}

// ---------------------------------------------------------------- reminders

/** A few words on where an unpaid invoice stands. */
export function dueText(inv: InvoiceView, today: string): { level: "ok" | "soon" | "overdue"; text: string } {
  if (inv.status === "PAID") return { level: "ok", text: `Paid${inv.paidOn ? ` on ${inv.paidOn}` : ""}` };
  if (inv.status === "CANCELLED") return { level: "ok", text: "Cancelled" };
  const left = daysBetween(today, inv.dueOn);
  if (left < 0) return { level: "overdue", text: `${-left} day${left === -1 ? "" : "s"} overdue` };
  if (left === 0) return { level: "soon", text: "Due today" };
  if (left <= 3) return { level: "soon", text: `Due in ${left} day${left === 1 ? "" : "s"}` };
  return { level: "ok", text: `Due ${inv.dueOn}` };
}

/** Lines for the daily brief: unpaid invoices that are overdue or due within 3 days. */
export async function invoiceBriefLines(workspaceId: string, now = new Date()): Promise<string[]> {
  const today = sgToday(now);
  const unpaid = await listInvoices(workspaceId, { status: "UNPAID", limit: MAX_INVOICES });
  return unpaid
    .map((i) => ({ i, d: dueText(i, today) }))
    .filter(({ d }) => d.level !== "ok")
    .sort((a, b) => a.i.dueOn.localeCompare(b.i.dueOn))
    .slice(0, 10)
    .map(({ i, d }) => `${i.number} ${i.customerName}: ${sgd(i.total)}. ${d.text}`);
}

/** Reminder stages: on the due day, and 1, 7, 14 and 30 days after it. Each is sent once. */
const STAGES = [0, 1, 7, 14, 30];

export interface PendingInvoiceReminder {
  text: string;
  markSent: () => Promise<void>;
}

/** The unpaid-invoice reminder due now, for Telegram. Nothing is marked sent until `markSent`. */
export async function pendingInvoiceReminder(workspaceId: string, now = new Date()): Promise<PendingInvoiceReminder | null> {
  const today = sgToday(now);
  const rows = await prisma.invoice.findMany({
    where: { workspaceId, status: "UNPAID", dueOn: { lte: today } },
    select: { id: true, number: true, customerName: true, total: true, dueOn: true, remindedStages: true },
    orderBy: [{ dueOn: "asc" }, { id: "asc" }],
    take: MAX_INVOICES,
  });
  const lines: string[] = [];
  const marks = new Map<string, { previous: string; stages: string; ids: string[] }>();
  for (const row of rows) {
    const late = daysBetween(row.dueOn, today);
    const reached = STAGES.filter((s) => late >= s).map(String);
    const sent = new Set(row.remindedStages.split(",").filter(Boolean));
    if (reached.every((s) => sent.has(s))) continue;
    lines.push(`${row.number} ${row.customerName}: ${money(row.total)}, ${late === 0 ? "due today" : `${late} day${late === 1 ? "" : "s"} overdue`}`);
    for (const s of reached) sent.add(s);
    const stages = [...sent].join(",");
    const key = row.remindedStages + ">" + stages;
    const group = marks.get(key) ?? { previous: row.remindedStages, stages, ids: new Array<string>() };
    group.ids.push(row.id);
    marks.set(key, group);
  }
  if (lines.length === 0) return null;
  const shown = lines.slice(0, 15);
  return {
    text: `Unpaid invoices\n${shown.map((l) => `• ${l}`).join("\n")}${lines.length > shown.length ? `\n…and ${lines.length - shown.length} more in NEXUS.` : ""}`,
    markSent: async () => {
      // Mark the summary atomically, without overwriting later stages or
      // failing if another worker settled an invoice during delivery.
      await prisma.$transaction(async tx => {
        for (const group of marks.values()) {
          for (let i = 0; i < group.ids.length; i += 500) {
            await tx.invoice.updateMany({
              where: { workspaceId, id: { in: group.ids.slice(i, i + 500) }, status: "UNPAID", remindedStages: group.previous },
              data: { remindedStages: group.stages },
            });
          }
        }
      });
    },
  };
}
