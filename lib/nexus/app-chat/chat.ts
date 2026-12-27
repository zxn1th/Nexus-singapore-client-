import crypto from "node:crypto";
import type { PendingAction } from "@prisma/client";
import { prisma } from "../../prisma";
import { shortenForPhone } from "../telegram-chat/shorten";
import { PHONE_REFUSAL, phoneRefusal, runAsPhone } from "./phone-rules";
import {
  handleConnectors,
  handleInvoice,
  handleInvoices,
  handleMarkPaid,
  handleShopAdd,
  handleShopping,
  handleShopToggle,
  handleToday,
  MAX_REPLY_BYTES,
  replyBytes,
  type RequestTool,
} from "./business";
import { handleFileChunk, handleFileDone, handleFiles } from "./files";

/**
 * The NEXUS phone app, paired with this PC.
 *
 * The phone sends its messages to the NEXUS cloud, which hands them to this PC through the same
 * inbox pull the Telegram chat uses (items tagged channel "app"). This module handles them and
 * sends the answer back with "app-push". The phone can chat, see what is waiting for approval
 * (list and open one), approve or reject by id, read the list of agents and workspaces, and keep
 * a short list of favourite agents. From step 2 it also reads the six home circles (Today,
 * Invoices, Shopping list, Approvals, Connect apps, My files), ticks or adds shopping list items,
 * asks for an invoice to be marked paid (only ever an approval on this PC) and adds a document to
 * My files (business.ts, files.ts). Nothing else. Chat from the phone runs under the "from a
 * phone" rules (phone-rules.ts), also when it is addressed to one agent.
 *
 * Today the content is encrypted at rest in the cloud with the server key (the same as Telegram).
 * The message shapes here are the ones the end-to-end layer will carry later.
 */

export const MAX_AGE_MS = 24 * 3600 * 1000;
const MAX_CONTENT = 6000; // characters of an action's content sent to the phone
const MAX_LIST = 30;
const MAX_AGENTS = 60;
const MAX_FAVOURITES = 12;
const MAX_DESCRIPTION = 160;
/** The cloud keeps a reply only up to 16 KB; a full answer is cut below that. */
const MAX_FULL_ANSWER_BYTES = 11000;
const AGENT_KEY_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

export interface AppInboxItem {
  id: number;
  channel: "app";
  kind:
    | "chat" | "list" | "detail" | "decision" | "agents" | "workspaces" | "favourite"
    // Step 2: the six home circles (see business.ts and files.ts).
    | "today" | "invoices" | "invoice" | "shopping" | "connectors" | "files"
    | "shop_add" | "shop_toggle" | "mark_paid" | "file_chunk" | "file_done";
  payload: {
    text?: string;
    actionId?: string;
    decision?: string;
    digest?: string;
    date?: number;
    msgId?: number;
    /** chat: the key of the agent the owner picked for this task. */
    agent?: string;
    /** chat: send the whole answer, not the shortened one. */
    full?: boolean;
    /** favourite: which agent, and on or off. */
    agentKey?: string;
    on?: boolean;
    /** invoices: which page of 40. */
    page?: number;
    /** invoice, mark_paid: the invoice's id on this PC. */
    invoiceId?: string;
    /** shop_add: the item and an optional quantity. file_done: the file name. */
    name?: string;
    quantity?: string;
    /** shop_toggle: which item, ticked or not. */
    itemId?: string;
    done?: boolean;
    /** file_chunk, file_done: one document sent in pieces. */
    uploadId?: string;
    index?: number;
    total?: number;
    data?: string;
    mime?: string;
    size?: number;
    sha256?: string;
  };
  receivedAt?: string;
}

interface CommandOutcome {
  status: string;
  content: string;
  conversationId: string;
}

/** What this module needs from outside. The Telegram chat passes its own (shared) set in. */
export interface AppChatDeps {
  cloud: (route: string, body: Record<string, unknown>) => Promise<any>;
  runCommand: (params: { userId: string; workspaceId: string; command: string; conversationId?: string }) => Promise<CommandOutcome>;
  approve: (params: { id: string; workspaceId: string; userId: string }) => Promise<{ status: string; toolName: string; errorMessage: string | null }>;
  reject: (params: { id: string; workspaceId: string; userId: string }) => Promise<{ status: string; toolName: string }>;
  rewriteShort: (params: { workspaceId: string; userId: string; text: string }) => Promise<string>;
  now: () => Date;
  /** Runs one connector tool as a request from the phone. Used to queue "mark paid" for approval. */
  requestTool: RequestTool;
}

export type PairState = "none" | "code" | "confirm" | "paired";
export interface AppLinkStatus {
  state: PairState;
  phoneLabel: string | null;
  check: string | null;
  expiresAt: string | null;
  /** True when the phone is paired with another workspace on this PC. */
  elsewhere: boolean;
}

export class AppLinkError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
    this.name = "AppLinkError";
  }
}

const NONE: AppLinkStatus = { state: "none", phoneLabel: null, check: null, expiresAt: null, elsewhere: false };

// ---------------------------------------------------------------- pairing (called from the PC's own screen)

/** A new pairing code for this workspace. Any phone paired before stops working. */
export async function startAppPairing(deps: AppChatDeps, workspaceId: string, userId: string): Promise<{ code: string; expiresAt: string }> {
  const res = await deps.cloud("app-pair-start", {});
  await prisma.appLinkSettings.deleteMany({ where: { workspaceId: { not: workspaceId } } });
  await prisma.appLinkSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, userId, paired: false },
    update: { userId, paired: false, phoneLabel: null, conversationId: null, pairedAt: null, favouriteAgents: null },
  });
  return { code: String(res.code), expiresAt: String(res.expiresAt) };
}

/** Where pairing stands, read from the cloud and kept in step locally. */
export async function appLinkStatus(deps: AppChatDeps, workspaceId: string): Promise<AppLinkStatus> {
  const mine = await prisma.appLinkSettings.findUnique({ where: { workspaceId } });
  if (!mine) {
    const other = await prisma.appLinkSettings.findFirst({ where: { paired: true } });
    return { ...NONE, elsewhere: Boolean(other) };
  }
  const res = await deps.cloud("app-pair-status", {});
  const state = (["code", "confirm", "paired"].includes(res?.state) ? res.state : "none") as PairState;
  const paired = state === "paired";
  if (paired !== mine.paired) {
    await prisma.appLinkSettings.update({
      where: { workspaceId },
      data: { paired, phoneLabel: paired ? String(res.phoneLabel || "Phone") : null, pairedAt: paired ? deps.now() : null },
    });
  }
  return {
    state,
    phoneLabel: res?.phoneLabel ? String(res.phoneLabel) : null,
    check: state === "confirm" && res?.check ? String(res.check) : null,
    expiresAt: res?.expiresAt ? String(res.expiresAt) : null,
    elsewhere: false,
  };
}

/** The owner's answer to "Allow this phone?". One try: "no" ends the pairing. */
export async function confirmAppPairing(deps: AppChatDeps, workspaceId: string, userId: string, allow: boolean): Promise<AppLinkStatus> {
  const mine = await prisma.appLinkSettings.findUnique({ where: { workspaceId } });
  if (!mine) throw new AppLinkError("No phone is waiting. Press Pair my phone first.", 409);
  const res = await deps.cloud("app-pair-confirm", { allow });
  const paired = res?.state === "paired";
  await prisma.appLinkSettings.update({
    where: { workspaceId },
    data: { userId, paired, phoneLabel: paired ? String(res.phoneLabel || "Phone") : null, pairedAt: paired ? deps.now() : null, conversationId: null },
  });
  return { ...NONE, state: paired ? "paired" : "none", phoneLabel: paired ? String(res.phoneLabel || "Phone") : null };
}

/** Unpairs the phone. The local switch goes off even when the cloud cannot be reached, so handling stops at once. */
export async function unpairApp(deps: AppChatDeps, workspaceId: string): Promise<AppLinkStatus> {
  await prisma.appLinkSettings.deleteMany({ where: { workspaceId } });
  await deps.cloud("app-unpair", {});
  return NONE;
}

/** The workspace the phone is paired with, if any. */
export async function pairedAppLink() {
  return prisma.appLinkSettings.findFirst({ where: { paired: true } });
}

// ---------------------------------------------------------------- approvals

/** A fingerprint of exactly what will run. A decision from the phone must carry the one it was shown. */
export function actionDigest(action: Pick<PendingAction, "id" | "toolKey" | "inputJson">): string {
  return crypto.createHash("sha256").update(`${action.id}\n${action.toolKey}\n${action.inputJson}`, "utf8").digest("hex");
}

async function riskOf(action: Pick<PendingAction, "connectorKey" | "toolKey">): Promise<string> {
  try {
    const { connectorRegistry } = await import("../connectors/registry");
    const tool = connectorRegistry.get(action.connectorKey)?.listTools().find((t) => t.key === action.toolKey);
    return tool?.riskLevel || "HIGH";
  } catch {
    return "HIGH";
  }
}

async function summaryOf(action: PendingAction) {
  return {
    id: action.id,
    title: action.toolName,
    toolName: action.toolName,
    summary: String(action.summary || "").slice(0, 600),
    risk: await riskOf(action),
    digest: actionDigest(action),
    createdAt: action.createdAt.toISOString(),
    expiresAt: action.expiresAt.toISOString(),
  };
}

/** The full content of an action in plain lines, so the owner reads what will happen before approving. */
function contentOf(action: PendingAction): string {
  let input: unknown;
  try {
    input = JSON.parse(action.inputJson);
  } catch {
    input = action.inputJson;
  }
  const lines: string[] = [];
  const walk = (value: unknown, label: string, depth: number) => {
    if (value === null || value === undefined || value === "") return;
    if (Array.isArray(value)) {
      if (value.every((v) => typeof v !== "object" || v === null)) lines.push(`${label}: ${value.join(", ")}`);
      else value.forEach((v, i) => walk(v, `${label} ${i + 1}`, depth + 1));
      return;
    }
    if (typeof value === "object") {
      if (depth > 4) return;
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (k.startsWith("__")) continue;
        walk(v, label ? `${label} / ${k}` : k, depth + 1);
      }
      return;
    }
    lines.push(label ? `${label}: ${String(value)}` : String(value));
  };
  walk(input, "", 0);
  const text = lines.join("\n");
  return text.length > MAX_CONTENT ? `${text.slice(0, MAX_CONTENT)}\n(The rest is too long for the phone. Open NEXUS on your PC to read all of it.)` : text;
}

async function pendingFor(workspaceId: string, id: string) {
  return prisma.pendingAction.findFirst({ where: { id, workspaceId } });
}

// ---------------------------------------------------------------- handling one item

type Reply = Record<string, unknown>;
interface Link {
  workspaceId: string;
  userId: string;
  conversationId: string | null;
  favouriteAgents?: string | null;
}

// ---------------------------------------------------------------- agents, workspaces, favourites

function favouritesOf(link: Link): string[] {
  try {
    const list = JSON.parse(link.favouriteAgents || "[]");
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string" && AGENT_KEY_RE.test(k)) : [];
  } catch {
    return [];
  }
}

/** The agents deployed in the paired workspace (working or paused), favourites first. */
async function agentsFor(link: Link) {
  const rows = await prisma.agentDeployment.findMany({
    where: { workspaceId: link.workspaceId, status: { in: ["DEPLOYED", "PAUSED"] }, agentDefinition: { status: "ACTIVE" } },
    include: { agentDefinition: { select: { key: true, name: true, shortDescription: true } } },
  });
  const favourites = favouritesOf(link);
  return rows
    .map((d) => ({
      key: d.agentDefinition.key,
      name: d.displayName || d.agentDefinition.name,
      description: String(d.agentDefinition.shortDescription || "").replace(/\s+/g, " ").trim().slice(0, MAX_DESCRIPTION),
      active: d.status === "DEPLOYED",
      favourite: favourites.includes(d.agentDefinition.key),
    }))
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || a.name.localeCompare(b.name))
    .slice(0, MAX_AGENTS);
}

async function handleAgents(link: Link): Promise<Reply[]> {
  return [{ type: "agents", items: await agentsFor(link) }];
}

/** The owner's own workspaces: id and name only. */
async function handleWorkspaces(link: Link): Promise<Reply[]> {
  const rows = await prisma.workspaceMember.findMany({
    where: { userId: link.userId, workspace: { status: "ACTIVE" } },
    include: { workspace: { select: { id: true, name: true } } },
    take: MAX_LIST,
  });
  const items = rows
    .map((m) => ({ id: m.workspace.id, name: m.workspace.name, current: m.workspace.id === link.workspaceId }))
    .sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name));
  return [{ type: "workspaces", items }];
}

/** Adds or removes one favourite. Only agents of the paired workspace can be marked. */
async function handleFavourite(link: Link, item: AppInboxItem): Promise<Reply[]> {
  const agentKey = String(item.payload.agentKey || "");
  const on = item.payload.on === true;
  const current = favouritesOf(link);
  const refuse = (text: string): Reply[] => [{ type: "favourite", ok: false, agentKey, on, text, favourites: current }];
  if (!AGENT_KEY_RE.test(agentKey) || typeof item.payload.on !== "boolean") return refuse("NEXUS did not understand that.");
  const known = (await agentsFor(link)).some((a) => a.key === agentKey);
  if (on && !known) return refuse("NEXUS can't find this agent on your PC.");
  if (on && !current.includes(agentKey) && current.length >= MAX_FAVOURITES) return refuse(`You can keep ${MAX_FAVOURITES} favourites. Remove one first.`);
  const next = on ? [...new Set([...current, agentKey])] : current.filter((k) => k !== agentKey);
  await prisma.appLinkSettings.update({ where: { workspaceId: link.workspaceId }, data: { favouriteAgents: JSON.stringify(next) } });
  return [{ type: "favourite", ok: true, agentKey, on, favourites: next }];
}

/** A full answer, cut only when it would not fit through the cloud. */
function fullAnswer(text: string): string {
  const clean = text.trim();
  if (Buffer.byteLength(clean, "utf8") <= MAX_FULL_ANSWER_BYTES) return clean;
  let cut = clean.slice(0, MAX_FULL_ANSWER_BYTES);
  while (Buffer.byteLength(cut, "utf8") > MAX_FULL_ANSWER_BYTES) cut = cut.slice(0, Math.floor(cut.length * 0.9));
  return `${cut.trimEnd()}\n(The rest is too long for the phone. Open NEXUS on your PC to read all of it.)`;
}

async function handleChat(deps: AppChatDeps, link: Link, item: AppInboxItem): Promise<Reply[]> {
  const text = String(item.payload.text || "").trim();
  const sentAt = item.payload.date ? item.payload.date * 1000 : Date.parse(item.receivedAt || "") || deps.now().getTime();
  if (deps.now().getTime() - sentAt > MAX_AGE_MS) return [{ type: "chat", text: "That message is more than a day old, so I skipped it. Send it again if you need it." }];
  if (!text) return [];
  if (/^\/new\b/i.test(text)) {
    await prisma.appLinkSettings.update({ where: { workspaceId: link.workspaceId }, data: { conversationId: null } });
    return [{ type: "chat", text: "Fresh start. What would you like NEXUS to do?" }];
  }
  const refusal = phoneRefusal(text);
  if (refusal) return [{ type: "chat", text: refusal, refused: true }];

  // A task for one chosen agent. The command pipeline has no "use this agent" switch, so the
  // request names the agent in words the router reads; the router still makes the final choice.
  let command = text.slice(0, 2000);
  const agentKey = String(item.payload.agent || "");
  if (agentKey) {
    const agent = AGENT_KEY_RE.test(agentKey) ? (await agentsFor(link)).find((a) => a.key === agentKey) : undefined;
    if (!agent) return [{ type: "chat", text: "NEXUS can't find this agent on your PC.", error: true }];
    if (!agent.active) return [{ type: "chat", text: `${agent.name} is paused. Resume it in NEXUS on your PC, then try again.`, error: true }];
    const prefix = `Ask the ${agent.name} agent: `;
    command = `${prefix}${text.slice(0, 2000 - prefix.length)}`;
  }

  const started = new Date();
  let outcome: CommandOutcome;
  try {
    outcome = await runAsPhone(() =>
      deps.runCommand({ userId: link.userId, workspaceId: link.workspaceId, command, conversationId: link.conversationId || undefined })
    );
  } catch (err: any) {
    return [{ type: "chat", text: `NEXUS couldn't do that: ${String(err?.message || "something went wrong").slice(0, 300)}`, error: true }];
  }
  if (outcome.conversationId && outcome.conversationId !== link.conversationId) {
    await prisma.appLinkSettings.update({ where: { workspaceId: link.workspaceId }, data: { conversationId: outcome.conversationId } });
  }
  const answer = !outcome.content?.trim()
    ? "Done, but NEXUS had nothing to say back."
    : item.payload.full === true
    ? fullAnswer(outcome.content)
    : await shortenForPhone(outcome.content, (t) => deps.rewriteShort({ workspaceId: link.workspaceId, userId: link.userId, text: t }));

  // Anything this request left waiting for approval is listed with the answer.
  const waiting = await prisma.pendingAction.findMany({
    where: { workspaceId: link.workspaceId, status: "PENDING", createdAt: { gte: new Date(started.getTime() - 1000) } },
    orderBy: { createdAt: "asc" },
    take: 5,
  });
  return [{ type: "chat", text: answer, ...(waiting.length > 0 ? { waitingApprovals: await Promise.all(waiting.map(summaryOf)) } : {}) }];
}

async function handleList(link: Link): Promise<Reply[]> {
  await prisma.pendingAction.updateMany({ where: { workspaceId: link.workspaceId, status: "PENDING", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED" } });
  const rows = await prisma.pendingAction.findMany({ where: { workspaceId: link.workspaceId, status: "PENDING" }, orderBy: { createdAt: "desc" }, take: MAX_LIST });
  return [{ type: "approvals", items: await Promise.all(rows.map(summaryOf)) }];
}

async function handleDetail(link: Link, item: AppInboxItem): Promise<Reply[]> {
  const id = String(item.payload.actionId || "");
  const action = await pendingFor(link.workspaceId, id);
  if (!action || action.status !== "PENDING") {
    return [{ type: "approval", actionId: id, ok: false, text: action ? "This was already decided." : "NEXUS can't find this request any more." }];
  }
  return [{ type: "approval", actionId: id, ok: true, item: { ...(await summaryOf(action)), content: contentOf(action) } }];
}

async function handleDecision(deps: AppChatDeps, link: Link, item: AppInboxItem): Promise<Reply[]> {
  const id = String(item.payload.actionId || "");
  const decision = String(item.payload.decision || "");
  // `status` is the PC's own approval state (EXECUTED, FAILED, REJECTED) once a decision was made; null when it was refused.
  const result = (ok: boolean, text: string, status: string | null = null, toolName = ""): Reply[] => [{ type: "decision", actionId: id, decision, ok, text, status, toolName }];
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id) || !["approve", "reject"].includes(decision)) return result(false, "NEXUS did not understand that.");
  // Only actions of the paired workspace; another workspace's id looks the same as a missing one.
  const action = await pendingFor(link.workspaceId, id);
  if (!action) return result(false, "NEXUS can't find this request any more.");
  if (action.status !== "PENDING") return result(false, "This was already decided.");
  if (String(item.payload.digest || "") !== actionDigest(action)) return result(false, "This request changed after you opened it. Open it again and check it.");
  try {
    if (decision === "reject") {
      await deps.reject({ id, workspaceId: link.workspaceId, userId: link.userId });
      return result(true, `Rejected: ${action.toolName}. Nothing was done.`, "REJECTED", action.toolName);
    }
    const done = await deps.approve({ id, workspaceId: link.workspaceId, userId: link.userId });
    return done.status === "EXECUTED"
      ? result(true, `Done: ${done.toolName}.`, "EXECUTED", done.toolName)
      : result(false, `${done.toolName} didn't work: ${done.errorMessage || "no reason given"}.`, "FAILED", done.toolName);
  } catch (err: any) {
    return result(false, `NEXUS couldn't complete that: ${String(err?.message || "something went wrong").slice(0, 300)}`);
  }
}

/**
 * Handles one item from the phone and sends the answer back. Does nothing when no phone is
 * paired (for example a message that was already on its way when the owner unpaired).
 * Returns true when the item was handled.
 */
export async function handleAppItem(deps: AppChatDeps, item: AppInboxItem): Promise<boolean> {
  const link = await pairedAppLink();
  if (!link) return false;
  let replies: Reply[];
  if (item.kind === "chat") replies = await handleChat(deps, link, item);
  else if (item.kind === "list") replies = await handleList(link);
  else if (item.kind === "detail") replies = await handleDetail(link, item);
  else if (item.kind === "decision") replies = await handleDecision(deps, link, item);
  else if (item.kind === "agents") replies = await handleAgents(link);
  else if (item.kind === "workspaces") replies = await handleWorkspaces(link);
  else if (item.kind === "favourite") replies = await handleFavourite(link, item);
  else if (item.kind === "today") replies = await handleToday(link, deps.now());
  else if (item.kind === "invoices") replies = await handleInvoices(link, item.payload.page);
  else if (item.kind === "invoice") replies = await handleInvoice(link, item.payload.invoiceId);
  else if (item.kind === "mark_paid") replies = await handleMarkPaid(link, item.payload.invoiceId, deps.requestTool);
  else if (item.kind === "shopping") replies = await handleShopping(link);
  else if (item.kind === "shop_add") replies = await handleShopAdd(link, item.payload.name, item.payload.quantity);
  else if (item.kind === "shop_toggle") replies = await handleShopToggle(link, item.payload.itemId, item.payload.done);
  else if (item.kind === "connectors") replies = await handleConnectors(link);
  else if (item.kind === "files") replies = await handleFiles(link);
  else if (item.kind === "file_chunk") replies = handleFileChunk(link, item.payload as Record<string, unknown>, deps.now().getTime());
  else if (item.kind === "file_done") replies = await handleFileDone(link, item.payload as Record<string, unknown>, deps.now().getTime());
  else return false; // the phone can do nothing else
  // `re` is the phone's own number for the request, so it can match the answer to what it asked.
  const re = Number.isSafeInteger(item.payload.msgId) ? item.payload.msgId : undefined;
  for (const reply of replies) {
    // Last guard: a reply the cloud would refuse (over 16 KB) becomes a short plain line instead.
    const message = replyBytes(reply) <= MAX_REPLY_BYTES ? reply : { type: reply.type, ok: false, text: "This is too big to show on the phone. Open NEXUS on your PC to see it." };
    await deps.cloud("app-push", { messages: [{ ...message, ...(re ? { re } : {}) }] });
  }
  return true;
}

export { PHONE_REFUSAL };
