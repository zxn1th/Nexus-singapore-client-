/**
 * Money Chaser rules: pure functions, no server imports, so tests and the Today page can use them.
 * Works only from the user's own invoices. Nothing here sends anything.
 *   npm run test:money-chaser
 */

export interface ChaserInvoice {
  number: string;
  payee?: PayNowDetails | null;
  customerName: string;
  customerContact: string | null;
  total: number;
  dueOn: string; // YYYY-MM-DD (Singapore)
  status: "UNPAID" | "PAID" | "CANCELLED";
}

export interface OwingCustomer {
  key: string;
  name: string;
  /** The one email address on this customer's invoices; null when there is none or more than one. */
  email: string | null;
  /** Every distinct email found on this customer's invoices. Two or more: the user picks, NEXUS never guesses. */
  emailChoices: string[];
  invoices: Array<{ number: string; total: number; dueOn: string; daysOverdue: number; payee?: PayNowDetails | null }>;
  amount: number;
  /** Days overdue of the oldest invoice. */
  daysOverdue: number;
}

export interface PayNowDetails {
  businessName: string;
  proxyType: "MOBILE" | "UEN";
  proxyValue: string;
}

export interface ReminderDraft {
  subject: string;
  body: string;
}

const DAY_MS = 86400000;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Whole days from one date to another (positive when `to` is later). */
export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The Monday on or before a date, as "YYYY-MM-DD". */
export function mondayOf(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  const back = (at.getUTCDay() + 6) % 7;
  at.setUTCDate(at.getUTCDate() - back);
  return at.toISOString().slice(0, 10);
}

export function isMonday(day: string): boolean {
  return new Date(`${day}T00:00:00Z`).getUTCDay() === 1;
}

/** 4200 -> "S$4,200"; 1200.5 -> "S$1,200.50". */
export function sgd(amount: number): string {
  const n = Math.round(amount * 100) / 100;
  const whole = Number.isInteger(n);
  return `S$${n.toLocaleString("en-SG", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** Every distinct email address in a free-text contact, lower case (a phone number is not an email). */
export function emailsFrom(contact: string | null | undefined): string[] {
  const found = String(contact || "").match(EMAIL_RE) || [];
  return [...new Set(found.map((e) => e.toLowerCase()))];
}

/** The email address in a free-text contact only when there is exactly one; otherwise null (never a guess). */
export function emailFrom(contact: string | null | undefined): string | null {
  const all = emailsFrom(contact);
  return all.length === 1 ? all[0] : null;
}

export function customerKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Unpaid invoices whose due date has passed (due today is not overdue yet). */
export function isOverdue(inv: ChaserInvoice, today: string): boolean {
  return inv.status === "UNPAID" && daysFrom(inv.dueOn, today) >= 1;
}

/** Overdue invoices grouped by customer, biggest amount first. */
export function owingCustomers(invoices: ChaserInvoice[], today: string): OwingCustomer[] {
  const byKey = new Map<string, OwingCustomer>();
  for (const inv of invoices) {
    if (!isOverdue(inv, today)) continue;
    const key = customerKey(inv.customerName);
    const late = daysFrom(inv.dueOn, today);
    const entry = byKey.get(key) || { key, name: inv.customerName.trim(), email: null, emailChoices: [], invoices: [], amount: 0, daysOverdue: 0 };
    entry.invoices.push({ number: inv.number, total: inv.total, dueOn: inv.dueOn, daysOverdue: late, payee: inv.payee });
    entry.amount = Math.round((entry.amount + inv.total) * 100) / 100;
    entry.daysOverdue = Math.max(entry.daysOverdue, late);
    entry.emailChoices = [...new Set([...entry.emailChoices, ...emailsFrom(inv.customerContact)])];
    entry.email = entry.emailChoices.length === 1 ? entry.emailChoices[0] : null;
    byKey.set(key, entry);
  }
  return [...byKey.values()]
    .map((c) => ({ ...c, invoices: [...c.invoices].sort((a, b) => a.dueOn.localeCompare(b.dueOn)) }))
    .sort((a, b) => b.amount - a.amount || b.daysOverdue - a.daysOverdue);
}

export function totalOwed(customers: OwingCustomer[]): number {
  return Math.round(customers.reduce((s, c) => s + c.amount, 0) * 100) / 100;
}

/** "3 customers owe you S$4,200", or a plain line when nobody is overdue. */
export function chaserHeadline(customers: OwingCustomer[]): string {
  if (customers.length === 0) return "No customer is overdue. Nothing to chase this week.";
  const who = customers.length === 1 ? "1 customer owes" : `${customers.length} customers owe`;
  return `${who} you ${sgd(totalOwed(customers))}`;
}

/** "Tan Ah Kow: S$1,200, 15 days overdue" */
export function customerLine(c: OwingCustomer): string {
  return `${c.name}: ${sgd(c.amount)}, ${c.daysOverdue} day${c.daysOverdue === 1 ? "" : "s"} overdue`;
}

function payLine(pay: PayNowDetails | null): string {
  if (!pay) return "You can pay by [how to pay].";
  const to = pay.proxyType === "UEN" ? `UEN ${pay.proxyValue}` : `${pay.proxyValue}`;
  return `You can pay by PayNow to ${to} (${pay.businessName}). The PayNow QR code is on the invoice.`;
}

/**
 * A polite payment reminder, following the Email Writer's payment-reminder rules: friendly, the
 * amount and due date from the invoice, how to pay, no threats and no late fees. A draft only.
 */
export function reminderDraft(c: OwingCustomer, pay: PayNowDetails | null): ReminderDraft {
  // A single reminder can cover invoices issued before and after a PayNow change.
  const payees = c.invoices.map((invoice) => invoice.payee === undefined ? pay : invoice.payee);
  const first = payees[0];
  const mixed = payees.some((value) => value?.proxyValue !== first?.proxyValue || value?.proxyType !== first?.proxyType || value?.businessName !== first?.businessName);
  const sender = (mixed ? pay : first)?.businessName || "[your business name]";
  const one = c.invoices.length === 1 ? c.invoices[0] : null;
  const subject = one ? `Friendly reminder: invoice ${one.number} (${sgd(one.total)})` : `Friendly reminder: ${c.invoices.length} invoices (${sgd(c.amount)})`;
  const facts = one
    ? [`This is a friendly reminder that invoice ${one.number} for ${sgd(one.total)} was due on ${one.dueOn}.`]
    : [
        `This is a friendly reminder that these invoices are now past their due date:`,
        ...c.invoices.map((i) => `- ${i.number}: ${sgd(i.total)}, due on ${i.dueOn}`),
        `Total: ${sgd(c.amount)}`,
      ];
  const body = [
    `Hi ${c.name},`,
    "",
    "I hope you are well.",
    ...facts,
    "",
    mixed ? "Payment details vary. Please use the PayNow QR code on each original invoice." : payLine(first),
    "If you have already paid, thank you, and please ignore this note.",
    "",
    "Thank you,",
    sender,
  ].join("\n");
  return { subject, body };
}

/**
 * The Monday brief note (also what Telegram gets): totals only, never a customer's name or
 * amount. Says where the drafts are, also when some are in Gmail and the rest only in NEXUS.
 *   "3 customers owe you S$4,200. Reminders are ready in NEXUS. NEXUS has not sent anything."
 */
export function chaserBriefNote(headline: string, customers: number, savedInGmail: number): string {
  if (customers === 0) return headline;
  const rest = customers - savedInGmail;
  const one = customers === 1;
  let where: string;
  if (savedInGmail === 0) where = one ? "The reminder is ready in NEXUS. Copy it from the Today page and send it yourself." : "Reminders are ready in NEXUS. Copy them from the Today page and send them yourself.";
  else if (rest === 0) where = one ? "The reminder draft is in your Gmail Drafts. Check it and send it yourself." : `All ${customers} reminder drafts are in your Gmail Drafts. Check them and send them yourself.`;
  else {
    const inGmail = savedInGmail === 1 ? "1 reminder draft is in your Gmail Drafts" : `${savedInGmail} reminder drafts are in your Gmail Drafts`;
    const inNexus = rest === 1 ? "the other 1 is on the Today page to copy" : `the other ${rest} are on the Today page to copy`;
    where = `${inGmail} and ${inNexus}. Check them and send them yourself.`;
  }
  return `${headline}. ${where} NEXUS has not sent anything.`;
}
