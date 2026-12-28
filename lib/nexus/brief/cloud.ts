import { prisma } from "../../prisma";
import { connectorService } from "../connectors/service";
import { cloudCall } from "../reels/cloud";
import { localDate, runAtFor } from "../reels/scheduler";
import { errorText } from "./rules";

/**
 * Cloud brief: with cloud posting on, the NEXUS cloud sends the daily brief to the
 * user's Telegram at the chosen time, so it arrives even when this PC is asleep. The
 * PC hands over the Telegram bot token and chat id (encrypted in the cloud like the
 * Instagram token) and stops sending its own copy while the cloud is doing it. If the
 * cloud reports a failed send, or has not sent well past the time, the PC sends.
 */

const STATUS_CACHE_MS = 5 * 60 * 1000;
const CLOUD_GRACE_MS = 45 * 60 * 1000; // the cloud tick runs every two minutes; this is "clearly missed"

interface CloudBriefState {
  active: boolean;
  error: string | null;
  checkedAt: number;
}
interface CloudBriefStatus {
  enabled: boolean;
  lastSentDate: string | null;
  lastError: string | null;
}

const states = new Map<string, CloudBriefState>();
const statusCache = new Map<string, { at: number; status: CloudBriefStatus }>();

/** Test hook: forget what the cloud said. */
export function resetCloudBriefForTests(): void {
  states.clear();
  statusCache.clear();
}

/** What this PC last learned about the cloud brief for a workspace (no secrets). */
export function cloudBriefState(workspaceId: string): { active: boolean; error: string | null } {
  const s = states.get(workspaceId);
  return { active: s?.active ?? false, error: s?.error ?? null };
}

export async function telegramChatId(connection: { id: string; metadata: string | null }, override: string | null): Promise<string | null> {
  if (override) return override;
  try {
    const meta = connection.metadata ? JSON.parse(connection.metadata) : {};
    if (meta?.defaultChatId) return String(meta.defaultChatId);
  } catch {
    // unreadable metadata: try the saved credentials
  }
  const creds = await connectorService.getDecryptedCredentials(connection.id).catch(() => null);
  return creds?.defaultChatId ? String(creds.defaultChatId) : null;
}

/**
 * Hands the Telegram bot token, chat and time to the cloud when the brief, "send to Telegram"
 * and cloud posting are all on; otherwise removes them from the cloud. Never throws.
 */
export async function syncBriefToCloud(workspaceId: string): Promise<{ active: boolean; error: string | null }> {
  const now = Date.now();
  const remember = (active: boolean, error: string | null) => {
    states.set(workspaceId, { active, error, checkedAt: now });
    statusCache.delete(workspaceId);
    return { active, error };
  };
  try {
    const [settings, reels] = await Promise.all([
      prisma.briefSettings.findUnique({ where: { workspaceId } }),
      prisma.reelSettings.findUnique({ where: { workspaceId }, select: { cloudPosting: true } }),
    ]);
    const wanted = Boolean(settings?.enabled && settings.sendTelegram && reels?.cloudPosting);
    if (!wanted) {
      if (states.get(workspaceId)?.active) await cloudCall("brief", { remove: true }).catch(() => undefined);
      return remember(false, null);
    }
    const connection = await prisma.connectorConnection.findFirst({
      where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "telegram" } },
      orderBy: { connectedAt: "desc" },
    });
    if (!connection) return remember(false, "Telegram isn't connected.");
    const chatId = await telegramChatId(connection, settings!.telegramChatId);
    if (!chatId) return remember(false, "NEXUS doesn't know which Telegram chat to use.");
    const creds = await connectorService.getDecryptedCredentials(connection.id);
    const botToken = String(creds?.apiKey || creds?.token || creds?.botToken || "").trim();
    if (!botToken) return remember(false, "The Telegram bot token is missing.");
    const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { timezone: true } });
    await cloudCall("brief", { botToken, chatId, time: settings!.time, timezone: workspace?.timezone || "Asia/Singapore" });
    return remember(true, null);
  } catch (err) {
    return remember(false, errorText(err) || "The NEXUS cloud did not accept the brief settings.");
  }
}

const RESYNC_EVERY_MS = 6 * 3600 * 1000;
const lastResync = new Map<string, number>();

/**
 * Keeps the cloud's copy of every workspace's brief settings fresh (first scheduler tick after
 * start, then every six hours), so a reinstall or a lost cloud row never silently stops the brief.
 */
export async function resyncBriefsToCloud(now = new Date()): Promise<number> {
  const enabled = await prisma.briefSettings.findMany({ where: { enabled: true, sendTelegram: true }, select: { workspaceId: true } });
  let synced = 0;
  for (const { workspaceId } of enabled) {
    const last = lastResync.get(workspaceId) || 0;
    if (now.getTime() - last < RESYNC_EVERY_MS) continue;
    lastResync.set(workspaceId, now.getTime());
    const result = await syncBriefToCloud(workspaceId);
    if (result.active) synced += 1;
  }
  return synced;
}

/** Asks the cloud (at most every few minutes) whether it sent today's brief. */
export async function cloudBriefStatus(workspaceId: string, now = new Date()): Promise<CloudBriefStatus | null> {
  const cached = statusCache.get(workspaceId);
  if (cached && now.getTime() - cached.at < STATUS_CACHE_MS) return cached.status;
  try {
    const res = await cloudCall("brief", { status: true }, 15000);
    const status = {
      enabled: Boolean(res.enabled),
      lastSentDate: typeof res.lastSentDate === "string" ? res.lastSentDate : null,
      lastError: typeof res.lastError === "string" ? res.lastError : null,
    };
    statusCache.set(workspaceId, { at: now.getTime(), status });
    return status;
  } catch {
    return null;
  }
}

/**
 * Whether this PC should send today's brief to Telegram itself. True when the cloud is not
 * doing it, when the cloud tried today and failed, or when the cloud has not sent well past the time.
 */
export async function pcShouldSendTelegram(workspaceId: string, settings: { time: string }, now = new Date()): Promise<boolean> {
  if (!cloudBriefState(workspaceId).active) return true;
  const status = await cloudBriefStatus(workspaceId, now);
  if (!status || !status.enabled) return true; // the cloud could not be asked, or lost the settings: send
  const today = localDate(now);
  if (status.lastSentDate === today) return Boolean(status.lastError);
  return now.getTime() >= runAtFor(today, settings.time).getTime() + CLOUD_GRACE_MS;
}
