import { prisma } from "../../prisma";
import { SAME_ISSUE, matchKey, similarity, type ItemStatus, type ItemType } from "./items";
import { removeImportDir, sweepStaleDirs } from "./workdir";

/**
 * Everything the weekly chat summary keeps in the database. Every read and write is limited to
 * one workspace. Chat message text is never stored; only the safety items NEXUS found.
 */

const DAY_MS = 24 * 3600 * 1000;
export const PHOTO_MODES = ["all", "near", "none"] as const;
export type PhotoMode = (typeof PHOTO_MODES)[number];
export const MIN_RETENTION = 7;
export const MAX_RETENTION = 365;
const MAX_GROUPS = 30;
const ACTIVE = ["UPLOADING", "READY", "PROCESSING"];

export class ChatReaderError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
  }
}

export interface ChatReaderSettingsView {
  noticeAccepted: boolean;
  photosMode: PhotoMode;
  retentionDays: number;
  groups: string[];
}

function parseGroups(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((g): g is string => typeof g === "string") : [];
  } catch {
    return [];
  }
}

export async function getChatSettings(workspaceId: string): Promise<ChatReaderSettingsView> {
  const row = await prisma.chatReaderSettings.findUnique({ where: { workspaceId } });
  return {
    noticeAccepted: Boolean(row?.noticeAcceptedAt),
    photosMode: (PHOTO_MODES as readonly string[]).includes(row?.photosMode ?? "") ? (row!.photosMode as PhotoMode) : "all",
    retentionDays: row?.retentionDays ?? 90,
    groups: row ? parseGroups(row.groupsJson) : [],
  };
}

export interface ChatSettingsPatch {
  acceptNotice?: boolean;
  photosMode?: PhotoMode;
  retentionDays?: number;
}

export async function saveChatSettings(workspaceId: string, userId: string, patch: ChatSettingsPatch): Promise<ChatReaderSettingsView> {
  if (patch.retentionDays !== undefined && (!Number.isInteger(patch.retentionDays) || patch.retentionDays < MIN_RETENTION || patch.retentionDays > MAX_RETENTION)) {
    throw new ChatReaderError(`Keep items between ${MIN_RETENTION} and ${MAX_RETENTION} days.`);
  }
  const data = {
    ...(patch.acceptNotice ? { noticeAcceptedAt: new Date(), noticeAcceptedBy: userId } : {}),
    ...(patch.photosMode ? { photosMode: patch.photosMode } : {}),
    ...(patch.retentionDays !== undefined ? { retentionDays: patch.retentionDays } : {}),
  };
  await prisma.chatReaderSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
  if (patch.retentionDays !== undefined) await applyRetention(workspaceId, patch.retentionDays);
  return getChatSettings(workspaceId);
}

/** A shorter retention applies to items already kept, too. */
async function applyRetention(workspaceId: string, days: number): Promise<void> {
  const items = await prisma.chatSafetyItem.findMany({ where: { workspaceId }, select: { id: true, updatedAt: true, expiresAt: true } });
  for (const it of items) {
    const latest = new Date(it.updatedAt.getTime() + days * DAY_MS);
    if (latest < it.expiresAt) await prisma.chatSafetyItem.update({ where: { id: it.id }, data: { expiresAt: latest } });
  }
}

/** Cleans a group name the owner typed: one line, no odd characters, 1 to 80 characters. */
export function cleanGroupName(value: unknown): string {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim() : "";
  if (!text) throw new ChatReaderError("Type the name of the WhatsApp group this file is from.");
  return text.slice(0, 80);
}

/** Adds a group the owner confirmed to the list. */
export async function rememberGroup(workspaceId: string, groupName: string): Promise<void> {
  const settings = await getChatSettings(workspaceId);
  if (settings.groups.some((g) => g.toLowerCase() === groupName.toLowerCase())) return;
  if (settings.groups.length >= MAX_GROUPS) throw new ChatReaderError(`You can keep up to ${MAX_GROUPS} groups. Remove one first.`);
  const groupsJson = JSON.stringify([...settings.groups, groupName]);
  await prisma.chatReaderSettings.upsert({ where: { workspaceId }, create: { workspaceId, groupsJson }, update: { groupsJson } });
}

export async function getImport(workspaceId: string, importId: string) {
  const row = await prisma.chatImport.findFirst({ where: { id: importId, workspaceId } });
  if (!row) throw new ChatReaderError("That import was not found.", 404);
  return row;
}

export async function listImports(workspaceId: string, take = 20) {
  return prisma.chatImport.findMany({ where: { workspaceId, status: { not: "DISCARDED" } }, orderBy: { createdAt: "desc" }, take });
}

export interface NewItem {
  groupName: string;
  weekStart: string;
  importId: string | null;
  type: ItemType;
  what: string;
  place: string | null;
  whenText: string | null;
  raisedBy: string | null;
  status: ItemStatus;
  evidenceAt: Date;
  photoRef: string | null;
  photoNote: string | null;
  reminder: string | null;
}

/**
 * Saves an item, or updates the matching open issue instead of adding a copy. A match is an
 * item of the same type in the same group that is not closed and shares at least half of its
 * words (place and description). A match from this or an earlier week carries the issue forward:
 * last seen week, retention clock and, when the chat says so, its status.
 */
export async function saveItem(workspaceId: string, item: NewItem, retentionDays: number, now = new Date()): Promise<"added" | "merged"> {
  const key = matchKey(item.type, item.what, item.place);
  const expiresAt = new Date(now.getTime() + retentionDays * DAY_MS);
  const candidates = await prisma.chatSafetyItem.findMany({
    where: { workspaceId, groupName: item.groupName, type: item.type, status: { not: "closed" } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const match = candidates.map((c) => ({ c, s: similarity(c.matchKey, key) })).filter((x) => x.s >= SAME_ISSUE).sort((a, b) => b.s - a.s)[0]?.c;
  if (match) {
    const closing = item.status === "closed";
    await prisma.chatSafetyItem.update({
      where: { id: match.id },
      data: {
        lastSeenWeek: item.weekStart > match.lastSeenWeek ? item.weekStart : match.lastSeenWeek,
        expiresAt,
        ...(closing ? { status: "closed", closedAt: now, closedBy: "chat" } : match.status === "unclear" && item.status === "open" ? { status: "open" } : {}),
        ...(item.photoNote && !match.photoNote ? { photoNote: item.photoNote, photoRef: item.photoRef } : {}),
        ...(item.reminder && !match.reminder ? { reminder: item.reminder } : {}),
      },
    });
    return "merged";
  }
  await prisma.chatSafetyItem.create({
    data: {
      workspaceId,
      importId: item.importId,
      groupName: item.groupName,
      weekStart: item.weekStart,
      lastSeenWeek: item.weekStart,
      type: item.type,
      what: item.what,
      place: item.place,
      whenText: item.whenText,
      raisedBy: item.raisedBy,
      status: item.status,
      evidenceAt: item.evidenceAt,
      photoRef: item.photoRef,
      photoNote: item.photoNote,
      reminder: item.reminder,
      matchKey: key,
      expiresAt,
      ...(item.status === "closed" ? { closedAt: now, closedBy: "chat" } : {}),
    },
  });
  return "added";
}

export async function setItemClosed(workspaceId: string, itemId: string, userId: string, closed: boolean): Promise<void> {
  const res = await prisma.chatSafetyItem.updateMany({
    where: { id: itemId, workspaceId },
    data: closed ? { status: "closed", closedAt: new Date(), closedBy: userId } : { status: "open", closedAt: null, closedBy: null },
  });
  if (res.count !== 1) throw new ChatReaderError("That item was not found.", 404);
}

export async function setReminderDone(workspaceId: string, itemId: string, done: boolean): Promise<void> {
  const res = await prisma.chatSafetyItem.updateMany({ where: { id: itemId, workspaceId, reminder: { not: null } }, data: { reminderDone: done } });
  if (res.count !== 1) throw new ChatReaderError("That reminder was not found.", 404);
}

/** Deletes items past their keep-until date (all workspaces) and leftover working folders. */
export async function purgeExpired(now = new Date()): Promise<number> {
  const res = await prisma.chatSafetyItem.deleteMany({ where: { expiresAt: { lt: now } } });
  // Import rows hold only counts; they go when they are as old as the longest retention.
  await prisma.chatImport.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - MAX_RETENTION * DAY_MS) } } });
  // Imports that never finished (NEXUS closed mid-way) are marked failed so their folders are swept.
  await prisma.chatImport.updateMany({
    where: { status: { in: ACTIVE }, updatedAt: { lt: new Date(now.getTime() - DAY_MS) } },
    data: { status: "FAILED", error: "Reading did not finish. The file was deleted. Choose it again." },
  });
  const active = await prisma.chatImport.findMany({ where: { status: { in: ACTIVE } }, select: { id: true } });
  try {
    sweepStaleDirs(new Set(active.map((a) => a.id)), now);
  } catch {
    // a locked folder is tried again next time
  }
  return res.count;
}

/** "Delete all chat items now": items, import records and any working folders of this workspace. */
export async function deleteAllChatData(workspaceId: string): Promise<{ items: number; imports: number }> {
  const imports = await prisma.chatImport.findMany({ where: { workspaceId }, select: { id: true } });
  for (const imp of imports) removeImportDir(workspaceId, imp.id);
  const items = await prisma.chatSafetyItem.deleteMany({ where: { workspaceId } });
  const gone = await prisma.chatImport.deleteMany({ where: { workspaceId } });
  return { items: items.count, imports: gone.count };
}
