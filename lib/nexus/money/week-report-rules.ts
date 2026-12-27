import { sgd } from "./chaser-rules";

/**
 * Weekly "What NEXUS did for you" report: pure rules. The counts come from real records
 * (see week-report.ts); this file only adds them up and words them. Hours saved is an ESTIMATE
 * from the conservative minutes below, always shown as "about", and rounded down.
 *   npm run test:money-chaser
 */

export interface WeekCounts {
  quotes: number;
  invoices: number;
  replies: number;
  reminders: number;
  /** SGD covered by this week's payment reminder drafts. */
  chasedAmount: number;
  approvedActions: number;
  reelsPosted: number;
}

/**
 * Conservative minutes saved per task: lower than the time a small business owner usually spends
 * doing it by hand, so the total is never overstated. Change these only with a reason.
 */
export const MINUTES_PER_QUOTE = 15;
export const MINUTES_PER_INVOICE = 5;
export const MINUTES_PER_REPLY = 5;
export const MINUTES_PER_PAYMENT_REMINDER = 5;
export const MINUTES_PER_APPROVED_ACTION = 2;
export const MINUTES_PER_REEL_POSTED = 3;

export function emptyCounts(): WeekCounts {
  return { quotes: 0, invoices: 0, replies: 0, reminders: 0, chasedAmount: 0, approvedActions: 0, reelsPosted: 0 };
}

export function estimateMinutes(c: WeekCounts): number {
  return (
    c.quotes * MINUTES_PER_QUOTE +
    c.invoices * MINUTES_PER_INVOICE +
    c.replies * MINUTES_PER_REPLY +
    c.reminders * MINUTES_PER_PAYMENT_REMINDER +
    c.approvedActions * MINUTES_PER_APPROVED_ACTION +
    c.reelsPosted * MINUTES_PER_REEL_POSTED
  );
}

/** "about 5 hours", "about 1.5 hours", "about 40 minutes". Always rounded down. */
export function timeSavedText(minutes: number): string {
  if (minutes < 60) {
    const m = Math.floor(minutes / 5) * 5;
    return m <= 0 ? "a few minutes" : `about ${m} minutes`;
  }
  const halfHours = Math.floor(minutes / 30) / 2;
  return `about ${halfHours} hour${halfHours === 1 ? "" : "s"}`;
}

export function isQuietWeek(c: WeekCounts): boolean {
  return estimateMinutes(c) === 0 && c.chasedAmount === 0;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Same words in the headline and the list: customer replies and emails count together. */
const REPLY_ONE = "reply or email";
const REPLY_MANY = "replies and emails";

/** One line per thing NEXUS did, only for counts above zero. */
export function reportItems(c: WeekCounts): string[] {
  const items: string[] = [];
  if (c.quotes) items.push(`Wrote ${plural(c.quotes, "quote", "quotes")}`);
  if (c.replies) items.push(`Wrote ${plural(c.replies, REPLY_ONE, REPLY_MANY)}`);
  if (c.invoices) items.push(`Made ${plural(c.invoices, "invoice", "invoices")}`);
  if (c.reminders) items.push(`Drafted ${plural(c.reminders, "payment reminder", "payment reminders")}, chasing ${sgd(c.chasedAmount)}`);
  if (c.approvedActions) items.push(`Did ${plural(c.approvedActions, "thing", "things")} after you pressed Approve`);
  if (c.reelsPosted) items.push(`Posted ${plural(c.reelsPosted, "reel", "reels")}`);
  return items;
}

/** "This past week NEXUS wrote 6 quotes, 11 replies, chased S$2,000, about 5 hours saved." */
export function reportHeadline(c: WeekCounts): string {
  if (isQuietWeek(c)) return "NEXUS did no work for you this past week.";
  const parts: string[] = [];
  if (c.quotes) parts.push(`wrote ${plural(c.quotes, "quote", "quotes")}`);
  if (c.replies) parts.push(`${parts.length ? "" : "wrote "}${plural(c.replies, REPLY_ONE, REPLY_MANY)}`);
  if (c.invoices) parts.push(`made ${plural(c.invoices, "invoice", "invoices")}`);
  if (c.chasedAmount > 0) parts.push(`chased ${sgd(c.chasedAmount)}`);
  if (c.approvedActions) parts.push(`did ${plural(c.approvedActions, "approved task", "approved tasks")}`);
  if (c.reelsPosted) parts.push(`posted ${plural(c.reelsPosted, "reel", "reels")}`);
  return `This past week NEXUS ${parts.join(", ")}: ${timeSavedText(estimateMinutes(c))} saved.`;
}

/** One thing to try when the week was quiet. */
export function quietWeekTip(hasInvoiceSettings: boolean): string {
  return hasInvoiceSettings
    ? "Try this: ask NEXUS \"Write a quote for [client name]\" with your own prices. You check it, then send it."
    : "Try this: add your PayNow details on the Invoices page, then ask NEXUS \"Make an invoice for [client name], $[amount]\".";
}

export const HOURS_NOTE = `Time saved is an estimate: ${MINUTES_PER_QUOTE} minutes a quote, ${MINUTES_PER_REPLY} a reply or email, ${MINUTES_PER_INVOICE} an invoice, ${MINUTES_PER_PAYMENT_REMINDER} a payment reminder, ${MINUTES_PER_APPROVED_ACTION} an approved task, ${MINUTES_PER_REEL_POSTED} a reel.`;
