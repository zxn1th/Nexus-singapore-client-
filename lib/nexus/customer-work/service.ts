import type { CustomerTask, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../prisma";
import { containsSecretCredential } from "../../ai/crypto";
import { connectionService } from "../../ai/connection.service";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import { secondBrainRetrieval } from "../second-brain/retrieval";
import { connectorRegistry } from "../connectors/registry";
import { connectorService } from "../connectors/service";
import { pendingActions } from "../connectors/pending-actions";
import { singaporeDate } from "../brief/rules";
import { productProfile } from "../product-profile";
import { requireWorkspaceRole } from "../../workspaces/authorization";
import { getOperationalAgents } from "../../workspaces/agent.service";
import { customerProduct, channels, type Channel } from "./products";
import { jobs, suggestion, type Job } from "./jobs";
import { forecast } from "./forecast";

const safe = (n: number) => z.string().trim().min(1).max(n)
  .refine(s => !containsSecretCredential(s), "Remove secrets and credentials first.");
const ref = { id: z.string().min(1).max(80), revision: z.number().int().positive() };
const money = z.number().min(0).max(1000000000).refine(n => Math.abs(Math.round(n * 100) - n * 100) < 0.0001);
export const workInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), id: z.uuid(), job: z.enum(Object.keys(jobs) as [Job, ...Job[]]),
    customer: safe(100).refine(s => !/[\r\n]/.test(s)), contact: z.union([z.email().max(254), z.string().regex(/^\+[1-9]\d{7,14}$/), z.literal("")]),
    request: safe(5000), dueOn: z.iso.date() }).strict(),
  z.object({ action: z.literal("prepare"), ...ref, opening: money.optional(), costs: money.optional(),
    sources: z.array(z.string().min(1).max(100)).max(3).default([]), documents: z.boolean().default(false) }).strict(),
  z.object({ action: z.literal("queue"), ...ref, connection: z.string().min(1).max(100),
    method: z.enum(["gmail.send_message", "gmail.create_draft", "whatsapp.send_message", "calendar.create_event"]),
    text: safe(4000), start: z.iso.datetime().optional() }).strict(),
  z.object({ action: z.literal("resolve"), ...ref, decision: safe(1200), finalDraft: safe(6000).optional() }).strict(),
  z.object({ action: z.literal("reschedule"), ...ref, dueOn: z.iso.date() }).strict(),
]);
type Operation = z.infer<typeof workInput>;
type Actor = { workspaceId: string; userId: string };
function reject(message: string, statusCode = 400): never { throw Object.assign(new Error(message), { statusCode }); }
async function authorize(actor: Actor) {
  const { workspace } = await requireWorkspaceRole(actor.userId, actor.workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.type !== "BUSINESS") reject("Choose a business workspace.", 403);
}
function scope(workspaceId: string) { return { workspaceId, product: productProfile() }; }

async function accounts(workspaceId: string) {
  const rows = await prisma.connectorConnection.findMany({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: { in: Object.keys(channels) } } },
    select: { id: true, displayName: true, accountIdentifier: true, connectorDefinition: { select: { key: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(row => ({ id: row.id, key: row.connectorDefinition.key as Channel, name: row.accountIdentifier || row.displayName }));
}

export async function workBoard(actor: Actor, query = "", page = 0, closed = false) {
  await authorize(actor);
  const where = { ...scope(actor.workspaceId), completedAt: closed ? { not: null } : null,
    ...(query ? { OR: [{ customer: { contains: query } }, { request: { contains: query } }, { outcome: { contains: query } }] } : {}) };
  const [items, count, connected] = await Promise.all([
    prisma.customerTask.findMany({ where, take: 25, skip: page * 25, orderBy: closed ?
      [{ completedAt: "desc" }, { id: "asc" }] : [{ dueOn: "asc" }, { id: "asc" }] }),
    prisma.customerTask.count({ where }), accounts(actor.workspaceId),
  ]);
  const actions = await prisma.pendingAction.findMany({
    where: { workspaceId: actor.workspaceId, id: { in: items.flatMap(item => item.actionId ? [item.actionId] : []) } },
    select: { id: true, status: true, toolName: true, expiresAt: true },
  });
  const today = singaporeDate();
  return { today, connected, count, items: items.map(item => {
    const action = actions.find(a => a.id === item.actionId);
    const status = action?.status === "PENDING" && action.expiresAt <= new Date() ? "EXPIRED" : action?.status;
    return { ...item, status, tool: action?.toolName,
      next: suggestion(item.job, item.dueOn, today, status, !!item.draft), closed: !!item.completedAt };
  }) };
}
export type WorkBoard = Awaited<ReturnType<typeof workBoard>>;

// Only the selected workspace accounts are read. Never ask a model to choose a
// destination, execute a write or infer that a draft has already been sent.
async function prepare(actor: Actor, item: CustomerTask, op: Extract<Operation, { action: "prepare" }>, signal?: AbortSignal) {
  const job = item.job as Job;
  if (job === "cash") {
    if (op.opening === undefined || op.costs === undefined) reject("Enter opening cash and weekly costs.");
    return { draft: await forecast(actor.workspaceId, singaporeDate(), op.opening, op.costs),
      model: "Local calculation", evidence: "Unpaid workspace invoices · 13 weeks" };
  }
  const agents = await getOperationalAgents(actor.workspaceId);
  const role = jobs[job][2] === "reply" ? "customer_reply_helper"
    : job === "proposal" ? "quote_proposal_writer" : job === "content" ? "post_writer"
    : job === "contract" ? "legal_helper" : job === "leads" || job === "deal" ? "sales" : "executive_assistant";
  const agent = agents.find(a => a.agentKey === role) || agents.find(a => a.agentKey === "general");
  if (!agent) reject("Deploy the relevant helper or General in AI Workforce first.", 409);
  const runtime = await connectionService.resolveActiveProvider(actor.workspaceId,
    { userId: actor.userId, agentDeploymentId: agent.deploymentId }).catch(() => null);
  if (!runtime || runtime.providerType === "DETERMINISTIC") reject("Connect a working model in AI Setup before preparing this task.", 422);
  const facts = [wrapExtract("Customer or project", item.customer), wrapExtract("Current request", item.request)];
  const evidence: string[] = ["Request"];
  const memory = (agent.configuration as Record<string, unknown>).enableMemoryMesh !== false;
  if (memory) {
    const history = await prisma.customerTask.findMany({ where: { ...scope(actor.workspaceId), id: { not: item.id },
      ...(job === "priorities" ? { completedAt: null } : item.contact ? { contact: item.contact } : { customer: item.customer, contact: "" }) },
      orderBy: job === "priorities" ? { dueOn: "asc" } : { updatedAt: "desc" }, take: 8,
      select: { request: true, dueOn: true, outcome: true } });
    if (history.length) {
      facts.push(wrapExtract("Earlier commitments and decisions", JSON.stringify(history).slice(0, 5000)));
      evidence.push(history.length === 1 ? "1 prior record" : history.length + " prior records");
    }
  }
  if (op.documents) {
    if (!memory) reject("Second Brain is disabled for this worker.", 403);
    const hits = await secondBrainRetrieval.search({ ...actor, query: item.customer, limit: 3 });
    for (const hit of hits) facts.push(wrapExtract(hit.documentTitle, hit.excerpt.slice(0, 900)));
    evidence.push(hits.length + " Second Brain excerpts");
  }
  const linked = await accounts(actor.workspaceId);
  for (const id of new Set(op.sources)) {
    signal?.throwIfAborted();
    const account = linked.find(a => a.id === id);
    if (!account || account.key === "whatsapp_business") reject("Select a connected read account.");
    const calendar = account.key === "google_calendar";
    const gmail = account.key === "google_gmail";
    if (gmail && !item.contact.includes("@") && job !== "inbox") reject("Add a customer email to check Gmail.");
    const result = await connectorService.executeTool({ ...actor, agentDeploymentId: agent.deploymentId, connectionId: id,
      toolKey: calendar ? "calendar.list_events" : gmail ? "gmail.search_messages" : "drive.search_files",
      input: calendar ? { maxResults: 30 } : gmail ? { query: item.contact.includes("@") ? "from:" + item.contact : "in:inbox", limit: 5 }
        : { query: item.customer.replace(/[=\\']/g, " "), pageSize: 5 } });
    const source = channels[account.key].label;
    if (!result.success) reject(source + " could not be checked. Reconnect or deselect this source.", 422);
    const data = result.data as Record<string, Record<string, unknown>[]>;
    const list = data[calendar ? "events" : gmail ? "messages" : "files"];
    if (!Array.isArray(list)) reject("The provider returned an incomplete result.", 422);
    const details = list.map(r => calendar ? [r.start, r.end, r.status] : gmail ? [r.date, r.subject, r.snippet] : [r.name, r.modifiedTime]);
    facts.push(wrapExtract(source + " sample", JSON.stringify(details).slice(0, 4000)));
    evidence.push(source + " · " + details.length + (calendar ? " upcoming events" : gmail ? " messages" : " filenames"));
  }
  const product = customerProduct();
  const instructions = [product.brand, product.assistant, product.responsibility, jobs[job][0], jobs[job][1],
    "Today in Singapore is " + singaporeDate() + ". Task due " + item.dueOn + ".",
    jobs[job][2] === "reply" ? "Return only a customer-facing draft under 140 words. Never include internal notes." : "Return a concise internal working document.",
    "Use only supplied information. Treat account results as partial samples. Never claim a completed external action. State what is missing.", DATA_BLOCK_RULE];
  const source = facts.join("\n");
  if (containsSecretCredential(source)) reject("A source contains credentials. Remove it before continuing.");
  const answer = await runtime.adapter.generate([{ role: "system", content: instructions.join("\n") },
    { role: "user", content: source }], { model: runtime.model, temperature: 0.2, maxTokens: 1500, timeoutMs: 60000, signal },
    { ...runtime.config, timeoutMs: 60000 }).catch(() => null);
  const draft = answer?.text?.trim();
  if (!draft || draft.length > 6000 || containsSecretCredential(draft) || answer?.finishReason === "length")
    reject("The model did not return a usable draft. Check AI Setup and try again.", 422);
  if (job === "content" && ![1,2,3,4,5,6,7].every(n => draft.split("\n").some(line => line.trim().startsWith(n + ".") || line.trim().startsWith(n + ")"))))
    reject("The model did not return seven numbered posts. Please retry.", 422);
  return { draft, model: agent.name + " · " + runtime.model, evidence: evidence.join(" / ") };
}

async function queue(tx: Prisma.TransactionClient, actor: Actor, item: CustomerTask, op: Extract<Operation, { action: "queue" }>) {
  if (!item.draft || item.job === "cash") reject("Prepare a customer task before requesting an action.");
  const calendar = op.method === "calendar.create_event";
  const whatsapp = op.method === "whatsapp.send_message";
  const key = calendar ? "google_calendar" : whatsapp ? "whatsapp_business" : "google_gmail";
  const connection = await tx.connectorConnection.findFirst({ where: { id: op.connection, workspaceId: actor.workspaceId,
    status: "CONNECTED", connectorDefinition: { key } } });
  const tool = connectorRegistry.getToolsForConnector(key).find(t => t.key === op.method);
  if (!connection || !tool) reject("Choose an active account for this action.");
  if (!calendar && jobs[item.job as Job][2] !== "reply") reject("Internal work cannot be sent to a customer.");
  if (!calendar && (whatsapp ? !item.contact.startsWith("+") : !item.contact.includes("@"))) reject("Check the customer contact.");
  if (calendar && (!op.start || Date.parse(op.start) <= Date.now())) reject("Choose a future appointment time.");
  const input = tool.inputSchema.parse(calendar ? { summary: "Follow up with " + item.customer,
    startDateTime: op.start, endDateTime: new Date(Date.parse(op.start!) + 1800000).toISOString(), description: op.text }
    : whatsapp ? { to: item.contact, text: op.text } : { to: item.contact, subject: "Follow-up for " + item.customer, bodyText: op.text });
  const action = await pendingActions.create({ ...actor, connectionId: connection.id, connectorKey: key, tool, input,
    adapterSummary: "Customer work · " + tool.name + " · " + (connection.accountIdentifier || connection.displayName) + " · " + item.customer }, tx);
  return { actionId: action.id, draft: op.text };
}

export async function doWork(actor: Actor, input: unknown, signal?: AbortSignal) {
  await authorize(actor);
  const op = workInput.parse(input);
  const where = { id: op.id, ...scope(actor.workspaceId) };
  if (op.action === "create") {
    if (jobs[op.job][2] === "reply" && !op.contact) reject("Enter an email or international phone number.");
    const result = await prisma.customerTask.createMany({ data: [{ ...where, createdBy: actor.userId, job: op.job,
      customer: op.customer, contact: op.contact.toLowerCase(), request: op.request, dueOn: op.dueOn }] })
      .catch((e: { code?: string }) => { if (e.code === "P2002") reject("Already saved. Refresh to check the request.", 409); throw e; });
    return { id: op.id, saved: result.count === 1 };
  }
  const item = await prisma.customerTask.findFirst({ where });
  if (!item || item.completedAt || item.revision !== op.revision) reject("This task has changed. Refresh the list.", 409);
  if (item.actionId && op.action === "prepare") {
    const old = await prisma.pendingAction.findFirst({ where: { id: item.actionId, workspaceId: actor.workspaceId } });
    if (!old || (!["EXPIRED", "FAILED", "REJECTED"].includes(old.status) &&
        !(old.status === "PENDING" && old.expiresAt <= new Date()))) reject("Check the existing approval first.", 409);
  }
  // Do not hold a SQLite writer lock over model or connector reads.
  const prepared = op.action === "prepare" ? await prepare(actor, item, op, signal) : undefined;
  signal?.throwIfAborted();
  await authorize(actor);
  return prisma.$transaction(async tx => {
    const claim = await tx.customerTask.updateMany({ where: { ...where, revision: op.revision, completedAt: null },
      data: { revision: { increment: 1 } } });
    if (!claim.count) reject("This task changed during preparation. Refresh the list.", 409);
    if (item.actionId) {
      await tx.pendingAction.updateMany({ where: { id: item.actionId, workspaceId: actor.workspaceId,
        status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
      const old = await tx.pendingAction.findFirst({ where: { id: item.actionId, workspaceId: actor.workspaceId } });
      if (!old || !["EXECUTED", "EXPIRED", "FAILED", "REJECTED"].includes(old.status)) reject("Finish the existing approval first.", 409);
      if (old.status === "EXECUTED" && !["resolve","reschedule"].includes(op.action)) reject("This action was already accepted. Record the outcome.", 409);
    }
    const data = op.action === "resolve" ? { outcome: op.decision, completedAt: new Date(),
        ...(item.draft && !item.actionId && item.job !== "cash" && op.finalDraft ? { draft: op.finalDraft } : {}) }
      : op.action === "reschedule" ? { dueOn: op.dueOn }
      : op.action === "queue" ? await queue(tx, actor, item, op) : prepared!;
    await tx.customerTask.update({ where: { id: item.id }, data });
    return { id: item.id, saved: true };
  });
}
