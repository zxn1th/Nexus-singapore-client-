import path from "node:path";
import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import type { ConnectorToolResult } from "../connectors/core/types";
import type { PendingActionView } from "../connectors/pending-actions";
import { ENQUIRY_DAILY_CAP, SAME_SUPPLIER_DAILY_CAP, Settings, enquiryProblem, orderDraft, runIsDue, sgDateHour } from "./automation-rules";
import { EMPTY_DATA, SupplierSend, type ProductData } from "./rules";
import {
  FinderError,
  finderAccess,
  requireFinder,
  sendToSystems,
  userIsOwner,
  writeReelBrief,
  briefsDir,
  type FinderUser,
  type SupplierToolCall,
} from "./service";

/**
 * Product Finder automation (Owner only). See automation-rules.ts for the Owner's decisions.
 *
 * How an automatic enquiry is sent: it goes through the SAME approval queue as everything else
 * (connectorService.executeTool queues it as a PendingAction), and is then approved by the Owner's
 * standing setting, as him. So every automatic send leaves the usual audit rows (queued, APPROVED,
 * then COMPLETED or FAILED). Orders never take this path. Durga must review this before it goes live.
 */

export interface AutoSendDeps {
  executeTool: (call: SupplierToolCall) => Promise<ConnectorToolResult>;
  /** pendingActions.approveAndExecute, called as the Owner. */
  approve: (p: { id: string; workspaceId: string; userId: string }) => Promise<PendingActionView>;
  now?: Date;
}

export interface FinderSettingsView {
  autoSendEnquiries: boolean;
  scheduleOn: boolean;
  scheduleHour: number;
  picksPerRun: number;
  stopped: boolean;
  lastRunOn: string | null;
  lastRunSummary: string | null;
  sentToday: number;
  dailyCap: number;
}

async function ensureSettings(user: FinderUser, workspaceId: string) {
  return prisma.finderSettings.upsert({ where: { workspaceId }, create: { workspaceId, ownerUserId: user.id }, update: {} });
}

function sgDayStart(now: Date): Date {
  return new Date(`${sgToday(now)}T00:00:00+08:00`);
}

export async function autoSentToday(workspaceId: string, now = new Date()): Promise<number> {
  return prisma.finderSupplierMessage.count({ where: { workspaceId, sentBy: "AUTO", status: "SENT", sentAt: { gte: sgDayStart(now) } } });
}

/** Automatic sends today across ALL workspaces: the cap is per Owner (one Gmail), not per workspace. */
export async function autoSentTodayAll(now = new Date()): Promise<number> {
  return prisma.finderSupplierMessage.count({ where: { sentBy: "AUTO", status: "SENT", sentAt: { gte: sgDayStart(now) } } });
}

/** Automatic sends today to one supplier email (any workspace; case and spaces ignored). */
export async function autoSentTodayTo(email: string, now = new Date()): Promise<number> {
  const want = email.trim().toLowerCase();
  const rows = await prisma.finderSupplierMessage.findMany({ where: { sentBy: "AUTO", status: "SENT", sentAt: { gte: sgDayStart(now) } }, select: { toEmail: true } });
  return rows.filter((r) => (r.toEmail || "").trim().toLowerCase() === want).length;
}

/** One automatic send at a time, so two sends can never both pass the daily cap check. */
let autoSendQueue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const run = autoSendQueue.then(fn, fn);
  autoSendQueue = run.catch(() => undefined);
  return run;
}

function view(row: Awaited<ReturnType<typeof ensureSettings>>, sentToday: number): FinderSettingsView {
  return {
    autoSendEnquiries: row.autoSendEnquiries && !row.stoppedAt,
    scheduleOn: row.scheduleOn && !row.stoppedAt,
    scheduleHour: row.scheduleHour,
    picksPerRun: row.picksPerRun,
    stopped: Boolean(row.stoppedAt),
    lastRunOn: row.lastRunOn,
    lastRunSummary: row.lastRunSummary,
    sentToday,
    dailyCap: ENQUIRY_DAILY_CAP,
  };
}

export async function getFinderSettings(user: FinderUser, workspaceId: string, now = new Date()): Promise<FinderSettingsView> {
  await requireFinder(user, workspaceId);
  return view(await ensureSettings(user, workspaceId), await autoSentToday(workspaceId, now));
}

/** Turning anything back on clears the kill switch for that thing. */
export async function updateFinderSettings(user: FinderUser, workspaceId: string, raw: unknown): Promise<FinderSettingsView> {
  await requireFinder(user, workspaceId);
  const patch = Settings.parse(raw);
  await ensureSettings(user, workspaceId);
  const turningOn = patch.autoSendEnquiries === true || patch.scheduleOn === true;
  const row = await prisma.finderSettings.update({
    where: { workspaceId },
    data: { ...patch, ownerUserId: user.id, ...(turningOn ? { stoppedAt: null } : {}) },
  });
  return view(row, await autoSentToday(workspaceId));
}

/** The kill switch: stops automatic enquiries and the daily run at once. Nothing already sent is undone. */
export async function stopAllAutomation(user: FinderUser, workspaceId: string): Promise<FinderSettingsView> {
  await requireFinder(user, workspaceId);
  await ensureSettings(user, workspaceId);
  const row = await prisma.finderSettings.update({ where: { workspaceId }, data: { autoSendEnquiries: false, scheduleOn: false, stoppedAt: new Date() } });
  return view(row, await autoSentToday(workspaceId));
}

async function gmailConnectionId(workspaceId: string): Promise<string | null> {
  const row = await prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "google_gmail" } },
    orderBy: { connectedAt: "desc" },
    select: { id: true },
  });
  return row?.id || null;
}

/**
 * Sends ONE supplier enquiry now, without a per-email Approve, when all of these hold:
 * the Owner, his auto-send setting on, no kill switch, under 10 automatic sends today (Singapore),
 * Gmail connected, and the text passes the enquiry-only check. Every outcome is logged.
 */
export function sendEnquiryAutomatically(user: FinderUser, workspaceId: string, productId: string, raw: unknown, deps: AutoSendDeps) {
  return oneAtATime(() => sendEnquiryNow(user, workspaceId, productId, raw, deps));
}

async function sendEnquiryNow(user: FinderUser, workspaceId: string, productId: string, raw: unknown, deps: AutoSendDeps) {
  await requireFinder(user, workspaceId);
  if (!userIsOwner(user)) throw new FinderError("Only the NEXUS Owner can send automatically.", 403);
  const product = await prisma.finderProduct.findFirst({ where: { id: productId, workspaceId }, select: { id: true } });
  if (!product) throw new FinderError("That product is not in this workspace.", 404);
  const msg = SupplierSend.parse(raw);
  const settings = await ensureSettings(user, workspaceId);
  if (!settings.autoSendEnquiries || settings.stoppedAt) throw new FinderError("Auto-send is off. Use Send for approval, or switch auto-send on.", 409);
  const now = deps.now || new Date();
  const log = (status: string, extra: Record<string, unknown> = {}) =>
    prisma.finderSupplierMessage.create({
      data: { workspaceId, productId, kind: "ENQUIRY", toEmail: msg.to, subject: msg.subject, body: msg.body, status, createdBy: user.id, ...extra },
    });

  const problem = enquiryProblem(msg.subject, msg.body);
  if (problem) {
    await log("BLOCKED", { errorMessage: problem });
    throw new FinderError(problem, 400);
  }
  if ((await autoSentTodayAll(now)) >= ENQUIRY_DAILY_CAP) {
    await log("BLOCKED", { errorMessage: "Daily limit reached." });
    throw new FinderError(`Today's limit of ${ENQUIRY_DAILY_CAP} automatic enquiries is reached. Send this one for approval, or wait until tomorrow.`, 429);
  }
  if ((await autoSentTodayTo(msg.to, now)) >= SAME_SUPPLIER_DAILY_CAP) {
    await log("BLOCKED", { errorMessage: "Daily limit for this supplier reached." });
    throw new FinderError(`This supplier already got ${SAME_SUPPLIER_DAILY_CAP} automatic enquiries today. Send this one for approval, or wait until tomorrow.`, 429);
  }
  const connectionId = await gmailConnectionId(workspaceId);
  if (!connectionId) throw new FinderError("Connect Gmail in Integrations first.", 409);

  // 1. Queue it like any send (PendingAction). 2. Approve it as the Owner, per his standing setting.
  const queued = await deps.executeTool({ workspaceId, userId: user.id, connectionId, toolKey: "gmail.send_message", input: { to: msg.to, subject: msg.subject, bodyText: msg.body } });
  const pendingActionId = queued.status === "APPROVAL_REQUIRED" ? (queued.data as { pendingActionId?: string } | undefined)?.pendingActionId : undefined;
  if (!pendingActionId) {
    await log("FAILED", { errorMessage: queued.error?.message || "Could not queue the email." });
    throw new FinderError("NEXUS could not queue this email. Nothing was sent.", 502);
  }
  let done: PendingActionView;
  try {
    done = await deps.approve({ id: pendingActionId, workspaceId, userId: user.id });
  } catch (err) {
    await log("FAILED", { pendingActionId, errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Send failed." });
    throw new FinderError("The email could not be sent. It is logged as failed.", 502);
  }
  const sent = done.status === "EXECUTED";
  const row = await log(sent ? "SENT" : "FAILED", {
    pendingActionId,
    sentBy: "AUTO",
    sentAt: sent ? now : null,
    errorMessage: sent ? null : done.errorMessage || "Gmail did not send it.",
  });
  if (!sent) throw new FinderError(`Gmail did not send it: ${done.errorMessage || "unknown reason"}. It is logged as failed.`, 502);
  return { id: row.id, status: row.status, sentToday: await autoSentToday(workspaceId, now) };
}

/** "Save for the daily run": keeps the enquiry and the supplier's email; the daily run sends it (auto-send rules apply). */
export async function saveEnquiryForDailyRun(user: FinderUser, workspaceId: string, productId: string, raw: unknown) {
  await requireFinder(user, workspaceId);
  const product = await prisma.finderProduct.findFirst({ where: { id: productId, workspaceId }, select: { id: true } });
  if (!product) throw new FinderError("That product is not in this workspace.", 404);
  const msg = SupplierSend.parse(raw);
  const problem = enquiryProblem(msg.subject, msg.body);
  if (problem) throw new FinderError(problem, 400);
  await prisma.finderSupplierMessage.deleteMany({ where: { workspaceId, productId, kind: "ENQUIRY", status: "DRAFT", toEmail: { not: null } } });
  const row = await prisma.finderSupplierMessage.create({ data: { workspaceId, productId, kind: "ENQUIRY", toEmail: msg.to, subject: msg.subject, body: msg.body, status: "DRAFT", createdBy: user.id } });
  return { id: row.id, status: row.status };
}

// ---------------------------------------------------------------- orders (approval only)

/** Drafts an order with its amount from a supplier price NEXUS saw. It is never sent automatically. */
export async function draftSupplierOrder(user: FinderUser, workspaceId: string, productId: string, input: { supplierIndex: number; quantity: number }) {
  await requireFinder(user, workspaceId);
  const row = await prisma.finderProduct.findFirst({ where: { id: productId, workspaceId } });
  if (!row) throw new FinderError("That product is not in this workspace.", 404);
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 100000) throw new FinderError("Enter a quantity from 1 to 100000.");
  let data: ProductData = EMPTY_DATA;
  try {
    data = { ...EMPTY_DATA, ...JSON.parse(row.dataJson) };
  } catch {
    data = EMPTY_DATA;
  }
  const offer = data.suppliers[input.supplierIndex];
  if (!offer || offer.status !== "seen_on_page" || offer.priceSgd === null) {
    throw new FinderError("Pick a supplier whose price NEXUS saw on the page. The amount is never guessed.", 409);
  }
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, type: true } });
  const d = orderDraft({ productName: row.name, supplierTitle: offer.title, unitPriceSgd: offer.priceSgd, quantity: input.quantity, businessName: ws?.type === "BUSINESS" ? ws.name : null });
  const saved = await prisma.finderSupplierMessage.create({
    data: { workspaceId, productId, kind: "ORDER", subject: d.subject, body: d.body, status: "DRAFT", quantity: input.quantity, unitPriceSgd: offer.priceSgd, amountSgd: d.amountSgd, createdBy: user.id },
  });
  return { id: saved.id, subject: saved.subject, body: saved.body, amountSgd: d.amountSgd, quantity: input.quantity, unitPriceSgd: offer.priceSgd };
}

/**
 * "Send order for approval": the drafted order (its text and amount unchanged) goes to Approvals as a
 * Gmail send. It is sent only when the Owner presses Approve there. Payment is always his own step.
 */
export async function sendOrderForApproval(user: FinderUser, workspaceId: string, orderId: string, to: string, deps: Pick<AutoSendDeps, "executeTool">) {
  await requireFinder(user, workspaceId);
  const email = SupplierSend.shape.to.parse(to);
  const order = await prisma.finderSupplierMessage.findFirst({ where: { id: orderId, workspaceId, kind: "ORDER" } });
  if (!order) throw new FinderError("That order draft was not found.", 404);
  if (order.status !== "DRAFT") throw new FinderError("This order was already sent for approval.", 409);
  const connectionId = await gmailConnectionId(workspaceId);
  if (!connectionId) throw new FinderError("Connect Gmail in Integrations first.", 409);
  const queued = await deps.executeTool({ workspaceId, userId: user.id, connectionId, toolKey: "gmail.send_message", input: { to: email, subject: order.subject, bodyText: order.body } });
  const pendingActionId = queued.status === "APPROVAL_REQUIRED" ? (queued.data as { pendingActionId?: string } | undefined)?.pendingActionId : undefined;
  if (!pendingActionId) throw new FinderError("NEXUS could not put this order in Approvals. Nothing was sent.", 502);
  await prisma.finderSupplierMessage.update({ where: { id: order.id }, data: { toEmail: email, status: "WAITING_APPROVAL", pendingActionId, sentBy: "APPROVAL" } });
  return { pendingActionId, amountSgd: order.amountSgd };
}

// ---------------------------------------------------------------- daily brief and Telegram

/** Lines for the morning brief (which also goes to Telegram if he switched that on). No email addresses. */
export async function finderBriefLines(workspaceId: string, now = new Date()): Promise<{ items: string[]; note: string } | null> {
  const settings = await prisma.finderSettings.findUnique({ where: { workspaceId } });
  if (!settings) return null;
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const [sent, failedCount, blocked] = await Promise.all([
    prisma.finderSupplierMessage.findMany({
      where: { workspaceId, sentBy: "AUTO", status: "SENT", sentAt: { gte: since } },
      include: { product: { select: { name: true } } },
      orderBy: { sentAt: "asc" },
    }),
    prisma.finderSupplierMessage.count({ where: { workspaceId, kind: "ENQUIRY", status: "FAILED", createdAt: { gte: since } } }),
    prisma.finderSupplierMessage.count({ where: { workspaceId, kind: "ENQUIRY", status: "BLOCKED", createdAt: { gte: since } } }),
  ]);
  const failed = { length: failedCount };
  const items: string[] = [];
  items.push(
    sent.length
      ? `${sent.length} supplier enquir${sent.length === 1 ? "y" : "ies"} sent automatically (max ${ENQUIRY_DAILY_CAP} a day): ${[...new Set(sent.map((r) => r.product.name))].join(", ")}.`
      : "No supplier enquiries were sent automatically."
  );
  if (failed.length) items.push(`${failed.length} automatic enquir${failed.length === 1 ? "y" : "ies"} failed. See Product Finder.`);
  if (blocked) items.push(`${blocked} message${blocked === 1 ? " was" : "s were"} not sent automatically (an order, payment or limit). Check Product Finder.`);
  if (settings.lastRunSummary) items.push(`Daily run${settings.lastRunOn ? ` (${settings.lastRunOn})` : ""}: ${settings.lastRunSummary}`);
  const note = settings.stoppedAt ? "Automatic actions are stopped (kill switch)." : settings.autoSendEnquiries ? "Orders and payments always wait for your Approve." : "Auto-send is off.";
  return { items, note };
}

// ---------------------------------------------------------------- the daily run

export interface DailyDeps {
  find: (owner: FinderUser, workspaceId: string) => Promise<{ outcome: string; productIds: string[] }>;
  exportFile: (owner: FinderUser, workspaceId: string, productIds: string[]) => Promise<{ file: string }>;
  autoSend: AutoSendDeps;
  briefDir?: string;
}

/** One daily run for one workspace, if it is due. Returns the summary line, or null when not due. */
export async function runDailyIfDue(workspaceId: string, deps: DailyDeps, now = new Date()): Promise<string | null> {
  const settings = await prisma.finderSettings.findUnique({ where: { workspaceId } });
  if (!settings || !runIsDue(settings, now)) return null;
  const owner = await prisma.user.findUnique({ where: { id: settings.ownerUserId }, select: { id: true, email: true, isAdmin: true } });
  const user: FinderUser | null = owner;
  const today = sgDateHour(now).date;
  // Claim today's run first, so two ticks can never run it twice.
  const claim = await prisma.finderSettings.updateMany({ where: { workspaceId, OR: [{ lastRunOn: null }, { lastRunOn: { not: today } }] }, data: { lastRunOn: today, lastRunSummary: "Running..." } });
  if (claim.count !== 1) return null;
  const finish = (summary: string) => prisma.finderSettings.update({ where: { workspaceId }, data: { lastRunSummary: summary } }).then(() => summary);
  if (!user || !(await finderAccess(user)).allowed) return finish("Skipped: Product Finder is off or the Owner's account was not found.");

  const parts: string[] = [];
  let picks: string[] = [];
  try {
    const found = await deps.find(user, workspaceId);
    if (found.outcome !== "FOUND") return finish(found.outcome === "NO_AI" ? "No AI connected, so no products were found." : "Your AI did not give a usable answer today.");
    const rows = await prisma.finderProduct.findMany({ where: { workspaceId, id: { in: found.productIds }, status: "READY" }, orderBy: { score: "desc" }, take: settings.picksPerRun, select: { id: true, name: true } });
    picks = rows.map((r) => r.id);
    parts.push(`found ${found.productIds.length}, picked ${rows.map((r) => r.name).join(", ") || "none"}`);
  } catch (err) {
    return finish(`Find products failed: ${err instanceof Error ? err.message.slice(0, 120) : "unknown"}`);
  }
  let handoffs = 0;
  let briefs = 0;
  for (const id of picks) {
    // Count each destination independently so one failure cannot mask a successful delivery.
    const [system, brief] = await Promise.allSettled([
      sendToSystems(user, workspaceId, id),
      writeReelBrief(user, workspaceId, id, { dir: deps.briefDir || briefsDir(), now }),
    ]);
    if (system.status === "fulfilled") handoffs++;
    if (brief.status === "fulfilled") briefs++;
  }
  if (picks.length) {
    parts.push(`${handoffs}/${picks.length} sent to Business Systems`, `${briefs}/${picks.length} briefs written`);
  }
  try {
    // File name only: this summary goes to the brief and Telegram, so no folder path (it names the PC user).
    if (picks.length) parts.push(`Shopee file: ${path.basename((await deps.exportFile(user, workspaceId, picks)).file)} (in the shopee-exports folder)`);
  } catch (err) {
    parts.push(`no Shopee file (${err instanceof Error ? err.message.slice(0, 100) : "error"})`);
  }
  // Enquiries go out only where the Owner has given a supplier's email (NEXUS does not guess emails).
  let sent = 0;
  let needEmail = 0;
  let unsent = 0;
  for (const id of picks) {
    const draft = await prisma.finderSupplierMessage.findFirst({ where: { workspaceId, productId: id, kind: "ENQUIRY", status: "DRAFT", toEmail: { not: null } }, orderBy: { createdAt: "desc" } });
    if (!draft?.toEmail) {
      needEmail += 1;
      continue;
    }
    try {
      await sendEnquiryAutomatically(user, workspaceId, id, { to: draft.toEmail, subject: draft.subject, body: draft.body }, { ...deps.autoSend, now });
      sent += 1;
    } catch {
      unsent++;
    }
  }
  if (sent) parts.push(`${sent} enquir${sent === 1 ? "y" : "ies"} sent`);
  if (unsent) parts.push(`${unsent} supplier ${unsent === 1 ? "enquiry" : "enquiries"} could not be confirmed. Check the send log before retrying`);
  if (needEmail) parts.push(`${needEmail} pick${needEmail === 1 ? " needs" : "s need"} a supplier email before NEXUS can send an enquiry`);
  return finish(`${parts.join("; ")}.`);
}
