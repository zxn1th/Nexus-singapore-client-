import { z } from "zod";
import { prisma } from "../../prisma";
import { connectorFetch } from "../connectors/core/http-client";
import { connectorService } from "../connectors/service";
import { cloudCall } from "../reels/cloud";
import { telegramChatId } from "../brief/cloud";
import { balanceTags, escapeHtml, splitForTelegram, toTelegramHtml } from "./format";
import { SHORTEN_SYSTEM_PROMPT, shortenForPhone } from "./shorten";
import { handleAppItem, pairedAppLink, type AppChatDeps, type AppInboxItem } from "../app-chat/chat";
import { errorMessage } from "@/lib/error-message";

/**
 * Chat with NEXUS from your phone through your own Telegram bot.
 *
 * Telegram delivers messages to the NEXUS cloud (nexusaios.space), which keeps them in an inbox for
 * this PC and answers "your PC is off" when the PC hasn't checked in. While NEXUS runs, this module
 * pulls the inbox every few seconds, runs each message exactly like a command typed into NEXUS, and
 * replies through the bot. Anything that needs approval comes back with Approve / Reject buttons; a
 * press approves or rejects it exactly as the Approvals page does. Only the user's own chat reaches
 * the inbox (the cloud filters on chat id; this side checks it again).
 */

export const POLL_EVERY_MS = 4000;
export const MAX_AGE_MS = 24 * 3600 * 1000;
const MAX_ROUNDS_PER_TICK = 5;

export interface InboxItem {
  id: number;
  /** Missing for Telegram items; "app" for messages from the paired NEXUS phone app. */
  channel?: string;
  kind: "message" | "callback";
  payload: { text?: string; data?: string; callbackId?: string; messageId?: number; date?: number };
  receivedAt?: string;
}

interface CommandOutcome {
  status: string;
  content: string;
  conversationId: string;
}

export interface TelegramChatDeps {
  cloud: AppChatDeps["cloud"];
  telegram: (token: string, method: string, payload: Record<string, unknown>) => Promise<unknown>;
  runCommand: (params: { userId: string; workspaceId: string; command: string; conversationId?: string }) => Promise<CommandOutcome>;
  approve: (params: { id: string; workspaceId: string; userId: string }) => Promise<{ status: string; toolName: string; errorMessage: string | null }>;
  reject: (params: { id: string; workspaceId: string; userId: string }) => Promise<{ status: string; toolName: string }>;
  /** Rewrites a long answer short, in simple English, with the workspace's own AI. */
  rewriteShort: (params: { workspaceId: string; userId: string; text: string }) => Promise<string>;
  now: () => Date;
  /** Phone app only: runs one connector tool under the "from a phone" rules (e.g. queue "mark paid"). */
  requestTool: AppChatDeps["requestTool"];
}

async function realTelegram(token: string, method: string, payload: Record<string, unknown>): Promise<unknown> {
  const res = await connectorFetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    timeoutMs: 15000,
    maxRetries: 1,
  });
  const envelope = z.object({ ok: z.boolean(), description: z.string().optional(), result: z.unknown() });
  const data = envelope.safeParse(await res.json().catch(() => null)).data;
  if (!data?.ok) throw new Error(`Telegram ${method} failed: ${String(data?.description || `HTTP ${res.status}`).slice(0, 160)}`);
  return data.result;
}

function defaultDeps(): TelegramChatDeps {
  return {
    cloud: (route, body) => cloudCall(route, body, 20000),
    telegram: realTelegram,
    runCommand: async ({ userId, workspaceId, command, conversationId }) => {
      const { executeNexusCommand } = await import("../orchestration/service");
      const res = await executeNexusCommand({ userId, workspaceId, contextType: "WORKSPACE", command, conversationId });
      return { status: res.status, content: res.result?.content || res.result?.summary || "", conversationId: res.conversationId };
    },
    approve: async (p) => {
      const { pendingActions } = await import("../connectors/pending-actions");
      return pendingActions.approveAndExecute(p);
    },
    reject: async (p) => {
      const { pendingActions } = await import("../connectors/pending-actions");
      return pendingActions.reject(p);
    },
    rewriteShort: async ({ workspaceId, userId, text }) => {
      const { connectionService } = await import("@/lib/ai/connection.service");
      const runtime = await connectionService.resolveActiveProvider(workspaceId, { userId });
      if (String(runtime.providerType) === "DETERMINISTIC") return ""; // no real AI: the rule-based cut is used
      const res = await runtime.adapter.generate(
        [
          { role: "system" as const, content: SHORTEN_SYSTEM_PROMPT },
          { role: "user" as const, content: text.slice(0, 6000) },
        ],
        { model: runtime.model, temperature: 0.2, timeoutMs: 20000 },
        runtime.config
      );
      return res.text || "";
    },
    now: () => new Date(),
    requestTool: async (p) => {
      const { connectorService } = await import("../connectors/service");
      const { runAsPhone } = await import("../app-chat/phone-rules");
      return runAsPhone(() => connectorService.executeTool(p));
    },
  };
}

let deps: TelegramChatDeps = defaultDeps();
export function setTelegramChatDepsForTests(patch: Partial<TelegramChatDeps> | null): void {
  deps = patch ? { ...defaultDeps(), ...patch } : defaultDeps();
}

/** The same cloud, command runner and approval calls, for the phone app channel. */
export function appChatDeps(): AppChatDeps {
  return deps;
}

/** Hands one phone app item to its handler. Never throws: a failed item is logged and acknowledged. */
async function handleAppChannel(item: InboxItem): Promise<boolean> {
  try {
    return await handleAppItem(deps, item as unknown as AppInboxItem);
  } catch (err) {
    console.warn(`[NEXUS phone app] A message could not be handled: ${String(errorMessage(err, "") || err).slice(0, 200)}`);
    return false;
  }
}

const APP_ACKS = "__app__";

/** The inbox pull for a PC that has a paired phone but no Telegram chat switched on. */
async function pollAppOnly(): Promise<number> {
  let handled = 0;
  for (let round = 0; round < MAX_ROUNDS_PER_TICK; round += 1) {
    const ack = acks.get(APP_ACKS) || [];
    const res = await deps.cloud("inbox", { ack });
    acks.set(APP_ACKS, []);
    const items: InboxItem[] = Array.isArray(res?.items) ? res.items : [];
    if (items.length === 0) break;
    for (const item of items) if (item.channel === "app" && (await handleAppChannel(item))) handled += 1;
    acks.set(APP_ACKS, items.map((i) => i.id));
  }
  return handled;
}

/** The workspace's bot token and chat id, from the Telegram connection (and the brief's chat override). */
async function botFor(workspaceId: string): Promise<{ token: string; chatId: string } | { error: string }> {
  const connection = await prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "telegram" } },
    orderBy: { connectedAt: "desc" },
  });
  if (!connection) return { error: "Connect your Telegram bot first (Integrations, Telegram)." };
  const brief = await prisma.briefSettings.findUnique({ where: { workspaceId }, select: { telegramChatId: true } });
  const chatId = await telegramChatId(connection, brief?.telegramChatId ?? null);
  if (!chatId) return { error: "NEXUS doesn't know your Telegram chat ID yet. Add it under Today, Settings." };
  const creds = await connectorService.getDecryptedCredentials(connection.id);
  const token = String(creds?.apiKey || creds?.token || creds?.botToken || "").trim();
  if (!token) return { error: "The Telegram bot token is missing. Connect Telegram again." };
  return { token, chatId };
}

export async function telegramChatStatus(workspaceId: string) {
  const s = await prisma.telegramChatSettings.findUnique({ where: { workspaceId } });
  return { enabled: Boolean(s?.enabled), lastPullAt: s?.lastPullAt?.toISOString() ?? null, lastError: s?.lastError ?? null };
}

/** Switches the chat on: registers the bot with the NEXUS cloud (which sets Telegram's webhook). */
export async function enableTelegramChat(workspaceId: string, userId: string) {
  const bot = await botFor(workspaceId);
  if ("error" in bot) throw new Error(bot.error);
  // The cloud call needs this PC's licensed device identity; cloudCall explains when it is missing.
  const res = await deps.cloud("chat", { enable: true, botToken: bot.token, chatId: bot.chatId });
  await prisma.telegramChatSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, userId, enabled: true },
    update: { userId, enabled: true, lastError: null },
  });
  await deps
    .telegram(bot.token, "sendMessage", {
      chat_id: bot.chatId,
      text: "NEXUS is connected. Message me anytime. I will ask before I send, post or pay anything.",
    })
    .catch(() => undefined);
  return { enabled: true, bot: res?.bot ? String(res.bot) : null };
}

export async function disableTelegramChat(workspaceId: string) {
  await deps.cloud("chat", { remove: true }).catch(() => undefined);
  await prisma.telegramChatSettings.updateMany({ where: { workspaceId }, data: { enabled: false } });
  return { enabled: false };
}

async function send(token: string, chatId: string, html: string, extra: Record<string, unknown> = {}) {
  const parts = splitForTelegram(html);
  for (let i = 0; i < parts.length; i += 1) {
    const last = i === parts.length - 1;
    await deps.telegram(token, "sendMessage", {
      chat_id: chatId,
      text: balanceTags(parts[i]),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(last ? extra : {}),
    });
  }
}

const HELP =
  "Ask NEXUS anything. For example:\n• MRT from Jurong East to Raffles Place\n• Add milk to my shopping list\n• Grab to Tampines\n\n/new starts a fresh chat.";

/** Runs one Telegram message as a NEXUS command, replies, and offers buttons for anything waiting. */
async function handleMessage(settings: { workspaceId: string; userId: string; conversationId: string | null }, bot: { token: string; chatId: string }, item: InboxItem) {
  const text = String(item.payload.text || "").trim();
  const replyTo = item.payload.messageId ? { reply_to_message_id: item.payload.messageId, allow_sending_without_reply: true } : {};
  const sentAt = item.payload.date ? item.payload.date * 1000 : Date.parse(item.receivedAt || "") || deps.now().getTime();
  if (deps.now().getTime() - sentAt > MAX_AGE_MS) {
    await send(bot.token, bot.chatId, "That message is more than a day old, so I skipped it. Send it again if you need it.", replyTo);
    return;
  }
  if (!text) return;
  if (/^\/(start|help)\b/i.test(text)) {
    await send(bot.token, bot.chatId, escapeHtml(HELP), replyTo);
    return;
  }
  if (/^\/new\b/i.test(text)) {
    await prisma.telegramChatSettings.update({ where: { workspaceId: settings.workspaceId }, data: { conversationId: null } });
    await send(bot.token, bot.chatId, "Fresh start. What would you like NEXUS to do?", replyTo);
    return;
  }

  await deps.telegram(bot.token, "sendChatAction", { chat_id: bot.chatId, action: "typing" }).catch(() => undefined);
  // Wall-clock time, matching the database's createdAt for anything this request leaves waiting.
  const started = new Date();
  let outcome: CommandOutcome;
  try {
    outcome = await deps.runCommand({
      userId: settings.userId,
      workspaceId: settings.workspaceId,
      command: text.slice(0, 2000),
      conversationId: settings.conversationId || undefined,
    });
  } catch (err) {
    await send(bot.token, bot.chatId, escapeHtml(`NEXUS couldn't do that: ${String(errorMessage(err, "something went wrong")).slice(0, 300)}`), replyTo);
    return;
  }
  if (outcome.conversationId && outcome.conversationId !== settings.conversationId) {
    await prisma.telegramChatSettings.update({ where: { workspaceId: settings.workspaceId }, data: { conversationId: outcome.conversationId } });
    settings.conversationId = outcome.conversationId;
  }
  // NEXUS answers in full on the desktop; on the phone the answer is kept short and simple.
  const answer = outcome.content?.trim()
    ? await shortenForPhone(outcome.content, (text) => deps.rewriteShort({ workspaceId: settings.workspaceId, userId: settings.userId, text }))
    : "";
  const body = answer ? toTelegramHtml(answer) : escapeHtml("Done, but NEXUS had nothing to say back.");
  await send(bot.token, bot.chatId, body, replyTo);

  // Anything this request left waiting for approval gets its own message with buttons.
  const waiting = await prisma.pendingAction.findMany({
    where: { workspaceId: settings.workspaceId, status: "PENDING", createdAt: { gte: new Date(started.getTime() - 1000) } },
    orderBy: { createdAt: "asc" },
    take: 5,
  });
  for (const action of waiting) {
    await send(bot.token, bot.chatId, `<b>Waiting for your OK:</b> ${escapeHtml(action.toolName)}\n${escapeHtml(String(action.summary || "").slice(0, 600))}`, {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Approve", callback_data: `ap:${action.id}` },
            { text: "Reject", callback_data: `rj:${action.id}` },
          ],
        ],
      },
    });
  }
}

/** An Approve / Reject button press: decides the waiting action exactly as the Approvals page does. */
async function handleCallback(settings: { workspaceId: string; userId: string }, bot: { token: string; chatId: string }, item: InboxItem) {
  const data = String(item.payload.data || "");
  const match = /^(ap|rj):([A-Za-z0-9_-]{8,64})$/.exec(data);
  const answer = (text: string) =>
    item.payload.callbackId ? deps.telegram(bot.token, "answerCallbackQuery", { callback_query_id: item.payload.callbackId, text }).catch(() => undefined) : Promise.resolve();
  const clearButtons = () =>
    item.payload.messageId
      ? deps.telegram(bot.token, "editMessageReplyMarkup", { chat_id: bot.chatId, message_id: item.payload.messageId, reply_markup: { inline_keyboard: [] } }).catch(() => undefined)
      : Promise.resolve();
  if (!match) {
    await answer("NEXUS doesn't know that button.");
    return;
  }
  const [, verb, id] = match;
  const action = await prisma.pendingAction.findFirst({ where: { id, workspaceId: settings.workspaceId } });
  if (!action || action.status !== "PENDING") {
    await answer(action ? "This was already decided." : "NEXUS can't find this request any more.");
    await clearButtons();
    return;
  }
  try {
    if (verb === "rj") {
      await deps.reject({ id, workspaceId: settings.workspaceId, userId: settings.userId });
      await answer("Rejected");
      await clearButtons();
      await send(bot.token, bot.chatId, escapeHtml(`Rejected: ${action.toolName}. Nothing was done.`));
      return;
    }
    await answer("Approved, working on it");
    await clearButtons();
    const done = await deps.approve({ id, workspaceId: settings.workspaceId, userId: settings.userId });
    const line = done.status === "EXECUTED" ? `Done: ${done.toolName}.` : `${done.toolName} didn't work: ${done.errorMessage || "no reason given"}.`;
    await send(bot.token, bot.chatId, escapeHtml(line));
  } catch (err) {
    await send(bot.token, bot.chatId, escapeHtml(`NEXUS couldn't complete that: ${String(errorMessage(err, "something went wrong")).slice(0, 300)}`));
  }
}

let running = false;
const acks = new Map<string, number[]>();

/** One pass for every workspace with the chat on: pull, handle, acknowledge. Never throws. */
export async function pollTelegramChats(): Promise<number> {
  if (running) return 0;
  running = true;
  let handled = 0;
  try {
    const enabled = await prisma.telegramChatSettings.findMany({ where: { enabled: true } });
    if (enabled.length === 0 && (await pairedAppLink())) {
      try {
        handled += await pollAppOnly();
      } catch (err) {
        console.warn(`[NEXUS phone app] The inbox could not be checked: ${String(errorMessage(err, "") || err).slice(0, 200)}`);
      }
    }
    for (const settings of enabled) {
      try {
        const bot = await botFor(settings.workspaceId);
        for (let round = 0; round < MAX_ROUNDS_PER_TICK; round += 1) {
          const ack = acks.get(settings.workspaceId) || [];
          const res = await deps.cloud("inbox", { ack });
          acks.set(settings.workspaceId, []);
          await prisma.telegramChatSettings.update({ where: { workspaceId: settings.workspaceId }, data: { lastPullAt: deps.now(), lastError: null } });
          const items: InboxItem[] = Array.isArray(res?.items) ? res.items : [];
          if (items.length === 0) break;
          // Messages from the paired phone app share this inbox; they do not need the Telegram bot.
          const appItems = items.filter((i) => i.channel === "app");
          for (const item of appItems) if (await handleAppChannel(item)) handled += 1;
          const telegramItems = items.filter((i) => i.channel !== "app");
          if (telegramItems.length === 0) {
            acks.set(settings.workspaceId, appItems.map((i) => i.id));
            continue;
          }
          if ("error" in bot) {
            await prisma.telegramChatSettings.update({ where: { workspaceId: settings.workspaceId }, data: { lastError: bot.error } });
            acks.set(settings.workspaceId, items.map((i) => i.id));
            break;
          }
          const done: number[] = appItems.map((i) => i.id);
          for (const item of telegramItems) {
            try {
              if (item.kind === "callback") await handleCallback(settings, bot, item);
              else await handleMessage(settings, bot, item);
              handled += 1;
            } catch (err) {
              console.warn(`[NEXUS Telegram chat] A message could not be handled: ${String(errorMessage(err, "") || err).slice(0, 200)}`);
            }
            done.push(item.id);
          }
          acks.set(settings.workspaceId, done);
        }
      } catch (err) {
        await prisma.telegramChatSettings
          .update({ where: { workspaceId: settings.workspaceId }, data: { lastError: String(errorMessage(err, "") || err).slice(0, 300) } })
          .catch(() => undefined);
      }
    }
  } finally {
    running = false;
  }
  return handled;
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startTelegramChatPoller(): void {
  if (timer || process.env.NEXUS_TELEGRAM_CHAT === "off") return;
  timer = setInterval(() => void pollTelegramChats(), POLL_EVERY_MS);
}
