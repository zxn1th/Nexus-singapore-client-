import { prisma } from "../../prisma";

/**
 * The FairPrice shopping list: a saved list per workspace, FairPrice search links for what is
 * still to buy, and an optional weekly reminder (Telegram + daily brief), Singapore time.
 * NEXUS has no access to FairPrice carts or prices; the user buys on FairPrice.
 */

export const MAX_LIST_ITEMS = 60;
export const MAX_LINK_ITEMS = 30;
const TIME_ZONE = "Asia/Singapore";
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface ListItemInput {
  name: string;
  quantity?: string | null;
}

export interface ListItemView {
  id: string;
  name: string;
  quantity: string | null;
  done: boolean;
}

export function nameKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

function cleanName(name: unknown): string {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function cleanQuantity(q: unknown): string | null {
  const s = String(q ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  return s || null;
}

function view(row: { id: string; name: string; quantity: string | null; done: boolean }): ListItemView {
  return { id: row.id, name: row.name, quantity: row.quantity, done: row.done };
}

export function fairPriceUrl(item: string): string {
  return `https://www.fairprice.com.sg/search?query=${encodeURIComponent(item)}`;
}

export function itemLine(i: ListItemView): string {
  return i.quantity ? `${i.name} (${i.quantity})` : i.name;
}

/** Items to buy first, then items already ticked off; each group oldest first. */
export async function listItems(workspaceId: string): Promise<ListItemView[]> {
  const rows = await prisma.shoppingListItem.findMany({
    where: { workspaceId },
    orderBy: [{ done: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(view);
}

/**
 * Adds items, or updates the quantity of one already on the list. Re-adding an item that was
 * ticked off puts it back on the list.
 */
export async function addItems(workspaceId: string, userId: string | null, items: ListItemInput[]) {
  const added: string[] = [];
  const updated: string[] = [];
  const skipped: string[] = [];
  for (const raw of items) {
    const name = cleanName(raw?.name);
    if (!name) continue;
    const key = nameKey(name);
    const quantity = cleanQuantity(raw?.quantity);
    const existing = await prisma.shoppingListItem.findUnique({ where: { workspaceId_nameKey: { workspaceId, nameKey: key } } });
    if (existing) {
      await prisma.shoppingListItem.update({
        where: { id: existing.id },
        data: { done: false, quantity: quantity ?? existing.quantity, name },
      });
      updated.push(name);
      continue;
    }
    const count = await prisma.shoppingListItem.count({ where: { workspaceId } });
    if (count >= MAX_LIST_ITEMS) {
      skipped.push(name);
      continue;
    }
    await prisma.shoppingListItem.create({ data: { workspaceId, name, nameKey: key, quantity, addedByUserId: userId } });
    added.push(name);
  }
  return { added, updated, skipped, items: await listItems(workspaceId) };
}

/** Finds list items by name: exact match first, then a single item containing the words. */
async function matchItems(workspaceId: string, names: string[]) {
  const all = await prisma.shoppingListItem.findMany({ where: { workspaceId } });
  const found: typeof all = [];
  const notFound: string[] = [];
  for (const raw of names) {
    const key = nameKey(cleanName(raw));
    if (!key) continue;
    const exact = all.find((r) => r.nameKey === key);
    const partial = all.filter((r) => r.nameKey.includes(key) || key.includes(r.nameKey));
    const hit = exact || (partial.length === 1 ? partial[0] : undefined);
    if (hit && !found.some((f) => f.id === hit.id)) found.push(hit);
    else if (!hit) notFound.push(String(raw));
  }
  return { found, notFound };
}

export async function tickItems(workspaceId: string, names: string[], done = true) {
  const { found, notFound } = await matchItems(workspaceId, names);
  if (found.length) await prisma.shoppingListItem.updateMany({ where: { id: { in: found.map((f) => f.id) } }, data: { done } });
  return { changed: found.map((f) => f.name), notFound, items: await listItems(workspaceId) };
}

export async function removeItems(workspaceId: string, names: string[]) {
  const { found, notFound } = await matchItems(workspaceId, names);
  if (found.length) await prisma.shoppingListItem.deleteMany({ where: { id: { in: found.map((f) => f.id) } } });
  return { removed: found.map((f) => f.name), notFound, items: await listItems(workspaceId) };
}

/** Clears ticked-off items only (default) or the whole list. */
export async function clearList(workspaceId: string, everything = false) {
  const res = await prisma.shoppingListItem.deleteMany({ where: everything ? { workspaceId } : { workspaceId, done: true } });
  return { cleared: res.count, items: await listItems(workspaceId) };
}

/** One FairPrice search link per item still to buy. */
export async function fairPriceLinks(workspaceId: string) {
  const open = (await listItems(workspaceId)).filter((i) => !i.done);
  const shown = open.slice(0, MAX_LINK_ITEMS);
  return {
    count: open.length,
    links: shown.map((i) => ({ item: itemLine(i), url: fairPriceUrl(i.name) })),
    more: Math.max(0, open.length - shown.length),
  };
}

// ---------------------------------------------------------------------------------------------
// Weekly reminder
// ---------------------------------------------------------------------------------------------

export function parseDay(day: unknown): number | null {
  if (typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6) return day;
  const s = String(day ?? "").trim().toLowerCase();
  if (!s) return null;
  const i = DAY_NAMES.findIndex((d) => d.toLowerCase().startsWith(s.slice(0, 3)));
  return i >= 0 ? i : null;
}

export function parseTime(time: unknown): string | null {
  const s = String(time ?? "").trim().toLowerCase().replace(/\s+/g, "");
  const m = /^(\d{1,2})(?::?(\d{2}))?(am|pm)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Day of week (0 = Sunday), "HH:MM" and "YYYY-MM-DD" in Singapore. */
export function singaporeClock(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { day, time: `${parts.hour}:${parts.minute}`, date: `${parts.year}-${parts.month}-${parts.day}` };
}

export async function setReminder(workspaceId: string, day: unknown, time: unknown) {
  const d = parseDay(day);
  const t = parseTime(time ?? "09:00");
  if (d === null) throw new Error("Tell me which day, for example Saturday.");
  if (!t) throw new Error("Tell me the time, for example 9am or 18:30.");
  await prisma.shoppingListSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, reminderDay: d, reminderTime: t },
    update: { reminderDay: d, reminderTime: t, lastRemindedOn: null },
  });
  return { day: DAY_NAMES[d], time: t, line: `Every ${DAY_NAMES[d]} at ${t} (Singapore time)` };
}

export async function clearReminder(workspaceId: string) {
  await prisma.shoppingListSettings.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: { reminderDay: null, reminderTime: null, lastRemindedOn: null },
  });
  return { line: "Weekly reminder turned off." };
}

export async function reminderLine(workspaceId: string): Promise<string | null> {
  const s = await prisma.shoppingListSettings.findUnique({ where: { workspaceId } });
  if (!s || s.reminderDay === null || !s.reminderTime) return null;
  return `Every ${DAY_NAMES[s.reminderDay]} at ${s.reminderTime} (Singapore time)`;
}

/**
 * The reminder text when it is due now (the set day, at or after the set time, not yet sent today)
 * and the list has something to buy. Marks it sent so each week reminds once.
 */
export async function dueShoppingReminder(workspaceId: string, now = new Date()): Promise<string | null> {
  const s = await prisma.shoppingListSettings.findUnique({ where: { workspaceId } });
  if (!s || s.reminderDay === null || !s.reminderTime) return null;
  const clock = singaporeClock(now);
  if (clock.day !== s.reminderDay || clock.time < s.reminderTime || s.lastRemindedOn === clock.date) return null;
  const open = (await listItems(workspaceId)).filter((i) => !i.done);
  await prisma.shoppingListSettings.update({ where: { workspaceId }, data: { lastRemindedOn: clock.date } });
  if (open.length === 0) return null;
  const names = open.slice(0, 15).map(itemLine).join(", ");
  const more = open.length > 15 ? ` and ${open.length - 15} more` : "";
  return `Shopping list (${open.length}): ${names}${more}. Ask NEXUS "open my list on FairPrice" for the links.`;
}

/** Workspaces with a reminder set, for the scheduler. */
export async function workspacesWithReminders(): Promise<string[]> {
  const rows = await prisma.shoppingListSettings.findMany({ where: { reminderDay: { not: null } }, select: { workspaceId: true } });
  return rows.map((r) => r.workspaceId);
}

/** Lines for the daily brief: what is still to buy. */
export async function shoppingBriefLines(workspaceId: string): Promise<string[]> {
  const open = (await listItems(workspaceId)).filter((i) => !i.done);
  if (open.length === 0) return [];
  const names = open.slice(0, 8).map(itemLine).join(", ");
  return [`${open.length} to buy: ${names}${open.length > 8 ? ` and ${open.length - 8} more` : ""}`];
}

/** Ticks one item on or off by id (the Shopping list page). Returns the fresh list. */
export async function setItemDone(workspaceId: string, id: string, done: boolean) {
  await prisma.shoppingListItem.updateMany({ where: { id, workspaceId }, data: { done } });
  return listItems(workspaceId);
}

/** Removes one item by id (the Shopping list page). Returns the fresh list. */
export async function removeItemById(workspaceId: string, id: string) {
  await prisma.shoppingListItem.deleteMany({ where: { id, workspaceId } });
  return listItems(workspaceId);
}
