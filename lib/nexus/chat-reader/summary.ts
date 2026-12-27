import { prisma } from "../../prisma";
import { ITEM_TYPES, ITEM_TYPE_LABELS, type ItemType } from "./items";
import { getChatSettings, listImports, purgeExpired } from "./store";
import { lastFullWeek, sgDayAndHour, weekLabel, weekStartFor } from "./week";

/**
 * What the owner sees: the weekly view on the Site Safety page (full detail, this PC only), and
 * counts-only lines for the Monday morning summary and Telegram. Telegram never gets details.
 */

export interface ChatItemView {
  id: string;
  groupName: string;
  weekStart: string;
  lastSeenWeek: string;
  type: ItemType;
  what: string;
  place: string | null;
  whenText: string | null;
  raisedBy: string | null;
  status: string;
  evidenceAt: string;
  photoRef: string | null;
  photoNote: string | null;
  reminder: string | null;
  reminderDone: boolean;
  expiresAt: string;
}

type ItemRow = Awaited<ReturnType<typeof prisma.chatSafetyItem.findMany>>[number];

function view(row: ItemRow): ChatItemView {
  return {
    id: row.id,
    groupName: row.groupName,
    weekStart: row.weekStart,
    lastSeenWeek: row.lastSeenWeek,
    type: (ITEM_TYPES as readonly string[]).includes(row.type) ? (row.type as ItemType) : "other",
    what: row.what,
    place: row.place,
    whenText: row.whenText,
    raisedBy: row.raisedBy,
    status: row.status,
    evidenceAt: row.evidenceAt.toISOString(),
    photoRef: row.photoRef,
    photoNote: row.photoNote,
    reminder: row.reminder,
    reminderDone: row.reminderDone,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export interface WeekCounts {
  weekStart: string;
  newItems: number;
  groups: number;
  openIssues: number;
  reminders: number;
}

/** Counts for a week: new items raised that week, groups read, and what is open now. */
export async function weekCounts(workspaceId: string, weekStart: string): Promise<WeekCounts> {
  const [newItems, openIssues, reminders, imports] = await Promise.all([
    prisma.chatSafetyItem.count({ where: { workspaceId, weekStart } }),
    prisma.chatSafetyItem.count({ where: { workspaceId, status: { not: "closed" } } }),
    prisma.chatSafetyItem.count({ where: { workspaceId, reminder: { not: null }, reminderDone: false } }),
    prisma.chatImport.findMany({ where: { workspaceId, weekStart, status: { in: ["DONE", "STOPPED"] } }, select: { groupName: true } }),
  ]);
  return { weekStart, newItems, groups: new Set(imports.map((i) => i.groupName.toLowerCase())).size, openIssues, reminders };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One plain paragraph from the counts. Written by code, so it never invents anything. */
export function summarySentence(counts: WeekCounts, byType: Record<ItemType, number>): string {
  if (counts.groups === 0 && counts.newItems === 0) return `No chats read yet for ${weekLabel(counts.weekStart)}.`;
  const parts = ITEM_TYPES.filter((t) => byType[t] > 0).map((t) => `${byType[t]} ${ITEM_TYPE_LABELS[t].toLowerCase()}`);
  const found = counts.newItems === 0 ? "no new safety items were found" : `${plural(counts.newItems, "new safety item")} came up (${parts.join(", ")})`;
  return `In ${weekLabel(counts.weekStart)}, ${found} in ${plural(counts.groups, "group")}. ${plural(counts.openIssues, "issue")} still open across all weeks. ${plural(counts.reminders, "reminder")} waiting for you.`;
}

/** Counts only, for Telegram. No names, groups, places or message words. */
export function headlineText(counts: WeekCounts): string {
  return `Weekly chat summary (${weekLabel(counts.weekStart)}): ${plural(counts.newItems, "new safety item")} from ${plural(counts.groups, "group")}. ${plural(counts.openIssues, "open issue")}. ${plural(counts.reminders, "reminder")} for you. Details are in NEXUS, Site Safety.`;
}

export interface WeeklyView {
  weekStart: string;
  weekLabel: string;
  weeks: Array<{ weekStart: string; label: string }>;
  summary: string;
  counts: WeekCounts;
  items: ChatItemView[];
  openIssues: ChatItemView[];
  reminders: ChatItemView[];
  imports: Array<{
    id: string;
    groupName: string;
    weekStart: string;
    status: string;
    error: string | null;
    messagesRead: number;
    linesNotUnderstood: number;
    messagesInWeek: number;
    photosToRead: number;
    chunksTotal: number;
    chunksDone: number;
    photosDone: number;
    itemsFound: number;
    itemsDropped: number;
    bytesExpected: number;
    bytesReceived: number;
    createdAt: string;
  }>;
}

/** The weekly view. Deletes expired items first, so nothing past its date is ever shown. */
export async function weeklyView(workspaceId: string, week?: string, now = new Date()): Promise<WeeklyView> {
  await purgeExpired(now);
  const known = await prisma.chatSafetyItem.findMany({ where: { workspaceId }, select: { weekStart: true }, distinct: ["weekStart"] });
  const importWeeks = await prisma.chatImport.findMany({ where: { workspaceId, status: { in: ["DONE", "STOPPED"] } }, select: { weekStart: true }, distinct: ["weekStart"] });
  const all = new Set([...known.map((k) => k.weekStart), ...importWeeks.map((k) => k.weekStart), lastFullWeek(now)]);
  const weeks = [...all].sort((a, b) => b.localeCompare(a)).slice(0, 26);
  const weekStart = week && all.has(week) ? week : weeks.find((w) => known.some((k) => k.weekStart === w)) ?? lastFullWeek(now);
  const [items, open, reminders, imports] = await Promise.all([
    prisma.chatSafetyItem.findMany({ where: { workspaceId, OR: [{ weekStart }, { lastSeenWeek: weekStart }] }, orderBy: { evidenceAt: "asc" }, take: 500 }),
    prisma.chatSafetyItem.findMany({ where: { workspaceId, status: { not: "closed" } }, orderBy: { evidenceAt: "asc" }, take: 500 }),
    prisma.chatSafetyItem.findMany({ where: { workspaceId, reminder: { not: null }, reminderDone: false }, orderBy: { evidenceAt: "asc" }, take: 200 }),
    listImports(workspaceId, 20),
  ]);
  const counts = await weekCounts(workspaceId, weekStart);
  const byType = Object.fromEntries(ITEM_TYPES.map((t) => [t, items.filter((i) => i.type === t && i.weekStart === weekStart).length])) as Record<ItemType, number>;
  return {
    weekStart,
    weekLabel: weekLabel(weekStart),
    weeks: weeks.map((w) => ({ weekStart: w, label: weekLabel(w) })),
    summary: summarySentence(counts, byType),
    counts,
    items: items.map(view),
    openIssues: open.map(view),
    reminders: reminders.map(view),
    imports: imports.map((i) => ({
      id: i.id,
      groupName: i.groupName,
      weekStart: i.weekStart,
      status: i.status,
      error: i.error,
      messagesRead: i.messagesRead,
      linesNotUnderstood: i.linesNotUnderstood,
      messagesInWeek: i.messagesInWeek,
      photosToRead: i.photosToRead,
      chunksTotal: i.chunksTotal,
      chunksDone: i.chunksDone,
      photosDone: i.photosDone,
      itemsFound: i.itemsFound,
      itemsDropped: i.itemsDropped,
      bytesExpected: i.bytesExpected,
      bytesReceived: i.bytesReceived,
      createdAt: i.createdAt.toISOString(),
    })),
  };
}

/**
 * Lines for the Monday morning summary: counts for last week only. Empty on other days, and
 * for workspaces that have not started using the weekly chat summary.
 */
export async function chatBriefLines(workspaceId: string, now = new Date()): Promise<string[]> {
  if (sgDayAndHour(now).dow !== 1) return [];
  const settings = await getChatSettings(workspaceId);
  if (!settings.noticeAccepted) return [];
  const week = lastFullWeek(now);
  const counts = await weekCounts(workspaceId, week);
  if (counts.groups === 0) return [`Work chats: last week (${weekLabel(week)}) is not read yet. Export your groups and add them on the Site Safety page.`];
  return [`Work chats, ${weekLabel(week)}: ${plural(counts.newItems, "new safety item")} from ${plural(counts.groups, "group")}, ${plural(counts.openIssues, "open issue")}, ${plural(counts.reminders, "reminder")}.`];
}

export interface PendingChatReminder {
  text: string;
  markSent: () => Promise<void>;
}

/** Sunday from 6 pm, Singapore time: one "export your chats" reminder per week. */
export async function pendingExportReminder(workspaceId: string, now = new Date()): Promise<PendingChatReminder | null> {
  const { dow, hour } = sgDayAndHour(now);
  if (dow !== 7 || hour < 18) return null;
  const row = await prisma.chatReaderSettings.findUnique({ where: { workspaceId } });
  if (!row?.noticeAcceptedAt) return null;
  const week = weekStartFor(now);
  if (row.lastExportReminder === week) return null;
  return {
    text: "Weekly chat summary\n• Export this week's work groups from WhatsApp (Export chat, with media) and add them on the Site Safety page tonight or Monday morning.",
    markSent: async () => {
      await prisma.chatReaderSettings.update({ where: { workspaceId }, data: { lastExportReminder: week } });
    },
  };
}
