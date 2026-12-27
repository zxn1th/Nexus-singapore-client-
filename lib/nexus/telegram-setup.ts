import { randomInt } from "node:crypto";
import QRCode from "qrcode";
import { prisma } from "../prisma";
import { connectorService } from "./connectors/service";
import { TelegramConnector } from "./connectors/adapters/telegram/telegram.connector";
import { saveBriefSettings } from "./brief/service";

/**
 * The "Get NEXUS on your phone" helper: a QR code that opens BotFather, one pasted code (the bot
 * token), then NEXUS finds the person's chat by itself after they send "hi" to their bot.
 * No @userinfobot, no chat IDs to copy.
 */

export const BOTFATHER_URL = "https://t.me/BotFather";
const API = "https://api.telegram.org";
const TIMEOUT_MS = 10_000;
const MAX_PAGES = 5;

function tg(url: string, init?: RequestInit): Promise<Response | null> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
}

/** A fresh six-digit code the person's phone sends to their bot, so only they can link it. */
export function newLinkCode(): string {
  return String(randomInt(100000, 1000000));
}

/** A Telegram bot token looks like 123456789:AAH...; spaces and quotes from copying are removed. */
export function cleanBotToken(raw: unknown): string {
  return String(raw ?? "").replace(/[\s"'`]/g, "");
}

export function looksLikeBotToken(token: string): boolean {
  return /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token);
}

export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 1, width: 180, color: { dark: "#000000", light: "#ffffff" } });
}

interface Update {
  update_id?: number;
  message?: { text?: string; chat?: { id?: number; type?: string; first_name?: string; username?: string }; date?: number };
}

/**
 * The private chat that sent this link code ("/start 123456" from the QR link, or the code typed
 * on its own), newest first. Anyone else who messages the bot is ignored.
 */
export function pickChat(updates: unknown, code: string): { id: string; name: string } | null {
  if (!Array.isArray(updates) || !/^\d{6}$/.test(code)) return null;
  for (let i = updates.length - 1; i >= 0; i--) {
    const msg = (updates[i] as Update)?.message;
    const chat = msg?.chat;
    const text = String(msg?.text ?? "").trim();
    const matches = text === code || text === `/start ${code}`;
    if (matches && chat && chat.type === "private" && typeof chat.id === "number") {
      return { id: String(chat.id), name: chat.first_name || chat.username || "you" };
    }
  }
  return null;
}

function readMeta(raw: string | null): Record<string, unknown> {
  try {
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function telegramConnection(workspaceId: string) {
  return prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "telegram" } },
    orderBy: { connectedAt: "desc" },
  });
}

async function tokenFor(connectionId: string): Promise<string> {
  const creds = await connectorService.getDecryptedCredentials(connectionId).catch(() => null);
  return String(creds?.apiKey || creds?.token || creds?.botToken || "").trim();
}

async function botUsername(token: string): Promise<string | null> {
  const res = await tg(`${API}/bot${token}/getMe`);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { result?: { username?: string } } | null;
  return data?.result?.username ?? null;
}

function userError(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400 });
}

export interface PhoneStatus {
  botfatherQr: string;
  bot: { username: string; link: string; qr: string; code: string } | null;
  chatReady: boolean;
}

/** The link code for this connection, making one the first time it is needed. */
async function linkCodeFor(connection: { id: string; metadata: string | null }): Promise<string> {
  const meta = readMeta(connection.metadata);
  if (typeof meta.linkCode === "string" && /^\d{6}$/.test(meta.linkCode)) return meta.linkCode;
  const code = newLinkCode();
  await prisma.connectorConnection.update({ where: { id: connection.id }, data: { metadata: JSON.stringify({ ...meta, linkCode: code }) } });
  return code;
}

/** Where the person is: no bot yet, bot connected but chat unknown, or all done. */
export async function phoneStatus(workspaceId: string): Promise<PhoneStatus> {
  const botfatherQr = await qrSvg(BOTFATHER_URL);
  const connection = await telegramConnection(workspaceId);
  if (!connection) return { botfatherQr, bot: null, chatReady: false };
  const brief = await prisma.briefSettings.findUnique({ where: { workspaceId }, select: { telegramChatId: true } });
  const chatReady = Boolean(brief?.telegramChatId) || Boolean(readMeta(connection.metadata).defaultChatId);
  const username = (connection.accountIdentifier || "").replace(/^@/, "") || (await botUsername(await tokenFor(connection.id))) || "";
  if (!username) return { botfatherQr, bot: null, chatReady };
  const code = chatReady ? "" : await linkCodeFor(connection);
  const link = code ? `https://t.me/${username}?start=${code}` : `https://t.me/${username}`;
  return { botfatherQr, bot: { username, link, qr: await qrSvg(link), code }, chatReady };
}

/** Checks the pasted code with Telegram and saves the bot. */
export async function connectBot(workspaceId: string, userId: string, raw: unknown): Promise<PhoneStatus> {
  const token = cleanBotToken(raw);
  if (!looksLikeBotToken(token)) {
    throw userError("That doesn't look like the code from BotFather. It looks like 123456789:AAH… Copy the whole line and paste it again.");
  }
  const test = await new TelegramConnector().testConnection({ apiKey: token });
  if (!test.success) throw userError("Telegram didn't accept that code. Copy it again from BotFather (the long line after 'Use this token').");
  await connectorService.saveConnection({
    workspaceId,
    connectorKey: "telegram",
    connectedByUserId: userId,
    displayName: "My Telegram bot",
    credentials: { apiKey: token },
    accountIdentifier: test.accountIdentifier,
  });
  return phoneStatus(workspaceId);
}

/** Reads the bot's waiting messages, oldest first, a few pages at most. */
async function waitingUpdates(token: string): Promise<unknown[]> {
  const all: unknown[] = [];
  let offset: number | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = `limit=100&timeout=0&allowed_updates=${encodeURIComponent('["message"]')}${offset !== undefined ? `&offset=${offset}` : ""}`;
    const res = await tg(`${API}/bot${token}/getUpdates?${q}`);
    if (!res) throw userError("NEXUS couldn't reach Telegram. Check your internet and try again.");
    const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: Update[]; error_code?: number } | null;
    if (data?.error_code === 409) {
      throw userError("This bot is already sending its messages somewhere else, so NEXUS can't read them. Make a new bot with BotFather, or message Karthik for help.");
    }
    const batch = data?.ok && Array.isArray(data.result) ? data.result : [];
    all.push(...batch);
    if (batch.length < 100) break;
    const last = batch[batch.length - 1]?.update_id;
    if (typeof last !== "number") break;
    offset = last + 1;
  }
  return all;
}

/** Looks for the link code the person sent to their bot and remembers their chat. */
export async function findChat(workspaceId: string, userId: string): Promise<{ status: PhoneStatus; name: string | null }> {
  const connection = await telegramConnection(workspaceId);
  if (!connection) throw userError("Connect your bot first (step 2).");
  const current = await phoneStatus(workspaceId);
  if (current.chatReady) return { status: current, name: null };
  const code = current.bot?.code || "";
  const token = await tokenFor(connection.id);
  if (!token || !code) throw userError("The bot's code is missing. Paste it again in step 2.");
  const chat = pickChat(await waitingUpdates(token), code);
  if (!chat) return { status: current, name: null };
  await saveBriefSettings(workspaceId, userId, { telegramChatId: chat.id });
  await tg(`${API}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chat.id, text: "NEXUS is connected to your phone. ✅" }),
  });
  return { status: await phoneStatus(workspaceId), name: chat.name };
}
