import { prisma } from "../../prisma";
import { listBriefs } from "../brief/service";
import { singaporeDate } from "../brief/rules";
import { getInvoice, getInvoiceSettings, listInvoices, MAX_INVOICES, type InvoiceView } from "../invoices/invoices";
import { invoicePayload, payTo } from "../invoices/export";
import { payNowPng } from "../invoices/paynow";
import { addItems, listItems, setItemDone, type ListItemView } from "../groceries/list";

/**
 * The phone's home circles: Today, Invoices, Shopping list and Connect apps (My files is in
 * files.ts). Everything here reads the paired workspace only. The writes are the two low-risk
 * shopping list edits and a request to mark an invoice paid, which only puts it in the PC's
 * approval queue: nothing is marked paid until the owner presses Approve.
 */

type Reply = Record<string, unknown>;

export interface BusinessLink {
  workspaceId: string;
  userId: string;
}

export interface ToolRequest {
  workspaceId: string;
  userId: string;
  connectionId: string;
  toolKey: string;
  input: Record<string, unknown>;
}

/** Runs one connector tool as a request from the phone (the "from a phone" rules apply). */
export type RequestTool = (params: ToolRequest) => Promise<{ status?: string; data?: unknown }>;

/** The cloud keeps a reply only up to 16 KB; replies are kept a little under that. */
export const MAX_REPLY_BYTES = 15 * 1024;
const INVOICE_PAGE = 40;
const MAX_CONNECTORS = 60;
const MAX_INVOICE_LINES = 30;
const QR_SIZES = [360, 280, 220];
const ROW_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export const replyBytes = (reply: Reply) => Buffer.byteLength(JSON.stringify(reply), "utf8");
const fits = (reply: Reply) => replyBytes(reply) <= MAX_REPLY_BYTES;
const clip = (text: unknown, max: number) => {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

// ---------------------------------------------------------------- Today

/** Today's morning summary, the same one the PC's Today page shows, or null when there is none yet. */
export async function handleToday(link: BusinessLink, now: Date): Promise<Reply[]> {
  const [latest] = await listBriefs(link.workspaceId, 1);
  if (!latest || latest.date !== singaporeDate(now)) return [{ type: "today", summary: null }];
  const build = (maxItem: number, maxItems: number): Reply => ({
    type: "today",
    summary: {
      date: latest.date,
      focus: latest.focus ? clip(latest.focus, 1200) : null,
      sections: latest.sections.map((s) => ({
        title: s.title,
        items: s.items.slice(0, maxItems).map((i) => clip(i, maxItem)),
        ...(s.note ? { note: clip(s.note, 300) } : {}),
        // When lines are left out to fit, the full number still shows.
        ...(s.count || s.items.length > maxItems ? { count: s.count || s.items.length } : {}),
      })),
    },
  });
  for (const [maxItem, maxItems] of [[400, 50], [240, 8], [160, 5], [100, 3]] as const) {
    const reply = build(maxItem, maxItems);
    if (fits(reply)) return [reply];
  }
  return [build(80, 2)];
}

// ---------------------------------------------------------------- Invoices

function invoiceLine(inv: InvoiceView) {
  return {
    id: inv.id,
    number: inv.number,
    customerName: clip(inv.customerName, 80),
    total: inv.total,
    issuedOn: inv.issuedOn,
    dueOn: inv.dueOn,
    status: inv.status,
    paidOn: inv.paidOn,
  };
}

/** Unpaid first (soonest due first), then the rest, newest first. */
function phoneOrder(a: InvoiceView, b: InvoiceView): number {
  const au = a.status === "UNPAID" ? 0 : 1;
  const bu = b.status === "UNPAID" ? 0 : 1;
  if (au !== bu) return au - bu;
  if (au === 0) return a.dueOn.localeCompare(b.dueOn) || a.number.localeCompare(b.number);
  return b.issuedOn.localeCompare(a.issuedOn) || b.number.localeCompare(a.number);
}

export async function handleInvoices(link: BusinessLink, page: unknown): Promise<Reply[]> {
  const p = Number.isSafeInteger(page) && (page as number) >= 0 ? (page as number) : 0;
  const all = (await listInvoices(link.workspaceId, { limit: MAX_INVOICES })).sort(phoneOrder);
  const items = all.slice(p * INVOICE_PAGE, (p + 1) * INVOICE_PAGE).map(invoiceLine);
  return [{ type: "invoices", items, page: p, more: all.length > (p + 1) * INVOICE_PAGE }];
}

/** One invoice with its lines, and for an unpaid one the PayNow QR the customer scans. */
export async function handleInvoice(link: BusinessLink, invoiceId: unknown): Promise<Reply[]> {
  const id = String(invoiceId || "");
  const inv = ROW_ID_RE.test(id) ? await getInvoice(link.workspaceId, id) : null;
  if (!inv) return [{ type: "invoice", ok: false, text: "NEXUS can't find this invoice any more." }];
  const settings = await getInvoiceSettings(link.workspaceId);
  const item = {
    ...invoiceLine(inv),
    items: inv.items.slice(0, MAX_INVOICE_LINES).map((i) => ({ description: clip(i.description, 200), quantity: i.quantity, unitPrice: i.unitPrice })),
    payTo: settings ? payTo(settings) : null,
    qrPng: null as string | null,
  };
  if (inv.status === "UNPAID" && settings) {
    const payload = invoicePayload(inv, settings);
    for (const size of QR_SIZES) {
      const withQr = { type: "invoice", ok: true, item: { ...item, qrPng: (await payNowPng(payload, size)).toString("base64") } };
      if (fits(withQr)) return [withQr];
    }
  }
  return [{ type: "invoice", ok: true, item }];
}

/**
 * Asks for an invoice to be marked paid. This never marks it paid: it puts "Mark an Invoice
 * Paid" in the PC's approval queue (the phone rules send it there), and it runs only when the
 * owner approves it. A second request for the same invoice returns the one already waiting.
 */
export async function handleMarkPaid(link: BusinessLink, invoiceId: unknown, requestTool: RequestTool): Promise<Reply[]> {
  const id = String(invoiceId || "");
  const refuse = (text: string): Reply[] => [{ type: "mark_paid", ok: false, text }];
  const inv = ROW_ID_RE.test(id) ? await getInvoice(link.workspaceId, id) : null;
  if (!inv) return refuse("NEXUS can't find this invoice any more.");
  if (inv.status === "PAID") return refuse(`${inv.number} is already marked as paid.`);
  if (inv.status !== "UNPAID") return refuse(`${inv.number} was cancelled, so it can't be marked paid.`);

  const waiting = await prisma.pendingAction.findMany({
    where: { workspaceId: link.workspaceId, status: "PENDING", toolKey: "invoice.mark_paid", expiresAt: { gt: new Date() } },
    select: { id: true, inputJson: true },
  });
  const same = waiting.find((w) => {
    try {
      const input = JSON.parse(w.inputJson);
      return input?.invoice === inv.number || input?.invoice === inv.id;
    } catch {
      return false;
    }
  });
  if (same) return [{ type: "mark_paid", ok: true, approvalId: same.id, text: `Already waiting in Approvals: mark ${inv.number} as paid.` }];

  const connection = await prisma.connectorConnection.findFirst({
    where: { workspaceId: link.workspaceId, status: "CONNECTED", connectorDefinition: { key: "paynow_invoices" } },
    select: { id: true },
  });
  if (!connection) return refuse("Invoices are not set up in NEXUS on your PC yet.");

  let result: { status?: string; data?: unknown };
  try {
    result = await requestTool({ workspaceId: link.workspaceId, userId: link.userId, connectionId: connection.id, toolKey: "invoice.mark_paid", input: { invoice: inv.number } });
  } catch {
    return refuse("NEXUS couldn't put this in Approvals. Try again, or mark it paid on your PC.");
  }
  const approvalId = (result?.data as { pendingActionId?: unknown } | undefined)?.pendingActionId;
  // Fail closed: only a queued approval counts. Anything else is never reported as waiting.
  if (result?.status !== "APPROVAL_REQUIRED" || typeof approvalId !== "string") {
    return refuse("NEXUS couldn't put this in Approvals. Check the invoice on your PC.");
  }
  return [{ type: "mark_paid", ok: true, approvalId, text: `Sent to Approvals: mark ${inv.number} (${clip(inv.customerName, 60)}) as paid. Approve it to finish.` }];
}

// ---------------------------------------------------------------- Shopping list

const shoppingLine = (i: ListItemView) => ({ id: i.id, name: i.name, quantity: i.quantity, done: i.done });
const shoppingReply = (items: ListItemView[], extra: Reply = {}): Reply[] => [{ type: "shopping", ok: true, ...extra, items: items.map(shoppingLine) }];

export async function handleShopping(link: BusinessLink): Promise<Reply[]> {
  return shoppingReply(await listItems(link.workspaceId));
}

export async function handleShopAdd(link: BusinessLink, name: unknown, quantity: unknown): Promise<Reply[]> {
  const clean = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (!clean || clean.length > 80) return [{ type: "shopping", ok: false, text: "Type the name of the item.", items: (await listItems(link.workspaceId)).map(shoppingLine) }];
  const qty = typeof quantity === "string" && quantity.trim() ? quantity.trim().slice(0, 40) : null;
  const res = await addItems(link.workspaceId, link.userId, [{ name: clean, quantity: qty }]);
  if (res.skipped.length > 0) return [{ type: "shopping", ok: false, text: "Your list is full. Tick off or remove some items first.", items: res.items.map(shoppingLine) }];
  return shoppingReply(res.items);
}

export async function handleShopToggle(link: BusinessLink, itemId: unknown, done: unknown): Promise<Reply[]> {
  const id = String(itemId || "");
  const current = await listItems(link.workspaceId);
  // Only items of the paired workspace; another workspace's id looks the same as a missing one.
  if (!ROW_ID_RE.test(id) || typeof done !== "boolean" || !current.some((i) => i.id === id)) {
    return [{ type: "shopping", ok: false, text: "NEXUS can't find this item any more.", items: current.map(shoppingLine) }];
  }
  return shoppingReply(await setItemDone(link.workspaceId, id, done));
}

// ---------------------------------------------------------------- Connect apps (view only)

const ATTENTION_NOTE: Record<string, string> = {
  EXPIRED: "Sign in again in NEXUS on your PC.",
  REAUTH_REQUIRED: "Sign in again in NEXUS on your PC.",
  PERMISSION_REVOKED: "A permission was removed. Fix it in NEXUS on your PC.",
  ERROR: "Not working right now. Check it in NEXUS on your PC.",
  RATE_LIMITED: "Busy for now. It should work again soon.",
  CONFIGURATION_REQUIRED: "Needs setting up in NEXUS on your PC.",
};

/** Each app of the paired workspace: connected, needs attention, or off. No accounts or keys. */
export async function handleConnectors(link: BusinessLink): Promise<Reply[]> {
  const rows = await prisma.connectorConnection.findMany({
    where: { workspaceId: link.workspaceId },
    select: { status: true, connectorDefinition: { select: { key: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: MAX_CONNECTORS,
  });
  const seen = new Set<string>();
  const items = [];
  for (const r of rows) {
    const key = r.connectorDefinition.key;
    if (seen.has(key)) continue; // the newest connection of each app
    seen.add(key);
    const state = r.status === "CONNECTED" ? "connected" : r.status === "DISCONNECTED" ? "off" : "attention";
    items.push({ key, name: clip(r.connectorDefinition.name, 80), state, note: state === "attention" ? ATTENTION_NOTE[r.status] || "Check it in NEXUS on your PC." : null });
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  return [{ type: "connectors", items }];
}
