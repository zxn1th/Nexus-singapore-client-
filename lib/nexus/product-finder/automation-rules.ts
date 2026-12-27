import { z } from "zod";

/**
 * Product Finder automation rules (Owner's decision, 1 Dec 2026, about 11:30pm):
 * - Supplier ENQUIRIES (price, MOQ, samples, lead time, plug and safety marks) may be sent
 *   automatically from his Gmail, behind his "Auto-send supplier enquiries" setting, max 10 a day.
 *   An enquiry never places an order, commits to buy, or sends payment details.
 * - Supplier ORDERS and PAYMENTS always wait for his Approve. NEXUS drafts the order with the
 *   amount; he pays himself. NEXUS never pays.
 * - Publishing on Shopee is always his, after he has vetted the product.
 * - Everything else runs on a daily schedule he controls. A kill switch stops all of it.
 * Pure: no server imports.
 */

export const ENQUIRY_DAILY_CAP = 10;
/** No supplier gets more than 2 automatic enquiries a day (Durga's review, 2 Dec 2026). */
export const SAME_SUPPLIER_DAILY_CAP = 2;

/** Words that make a message an order, a promise to buy, or a payment. An enquiry must have none. */
const ORDER_OR_PAYMENT: Array<[RegExp, string]> = [
  [/\bpurchase order\b|\bP\.?O\.? ?(no|number|#)/i, "a purchase order"],
  [/\b(place|placing|confirm|confirming|proceed with)\b[^.\n]{0,20}\border\b/i, "placing or confirming an order"],
  [/\b(we|i)\s+(will|would like to|want to|agree to|shall)\s+(buy|purchase|order)\b/i, "a promise to buy"],
  [/\b(i|we)\s+(accept|agree to) (your|the) (price|quote|offer)\b/i, "accepting a price"],
  [/\b(payment|pay you|paying|paid|deposit|remit|wire transfer|bank transfer|t\/t)\b/i, "payment"],
  [/\b(bank account|account (no|number)|iban|swift|routing number|paypal|alipay|wechat pay|credit card|card number|cvv)\b/i, "payment details"],
  [/\binvoice\b/i, "an invoice"],
];

/** Null when the message is a plain enquiry; otherwise why it cannot be auto-sent. */
export function enquiryProblem(subject: string, body: string): string | null {
  const text = `${subject}\n${body}`;
  for (const [re, what] of ORDER_OR_PAYMENT) {
    if (re.test(text)) return `This message mentions ${what}. Only questions can be sent automatically. Use Send for approval instead.`;
  }
  if (!/\?|could you|can you|please (tell|send|share|let)/i.test(body)) return "An enquiry must ask the supplier something. Add your questions, or use Send for approval.";
  return null;
}

export const Settings = z
  .object({
    autoSendEnquiries: z.boolean().optional(),
    scheduleOn: z.boolean().optional(),
    scheduleHour: z.number().int().min(0).max(23).optional(),
    picksPerRun: z.number().int().min(1).max(10).optional(),
  })
  .strict();
export type SettingsPatch = z.infer<typeof Settings>;

/** Singapore date (YYYY-MM-DD) and hour for a moment. */
export function sgDateHour(now: Date): { date: string; hour: number } {
  const sg = new Date(now.getTime() + 8 * 3600 * 1000);
  return { date: sg.toISOString().slice(0, 10), hour: sg.getUTCHours() };
}

/** The daily run is due: schedule on, not stopped, not yet run today, and the hour has come. */
export function runIsDue(s: { scheduleOn: boolean; stoppedAt: Date | null; lastRunOn: string | null; scheduleHour: number }, now: Date): boolean {
  if (!s.scheduleOn || s.stoppedAt) return false;
  const { date, hour } = sgDateHour(now);
  return s.lastRunOn !== date && hour >= s.scheduleHour;
}

const sgd = (n: number) => `S$${n.toFixed(2)}`;

/**
 * The order draft. The amount is quantity x the unit price from the source; it is shown, never paid.
 * It always goes to Approvals. Payment is the Owner's own step with the supplier.
 */
export function orderDraft(p: {
  productName: string;
  supplierTitle: string | null;
  unitPriceSgd: number;
  quantity: number;
  businessName?: string | null;
}): { subject: string; body: string; amountSgd: number } {
  const amountSgd = Math.round(p.unitPriceSgd * p.quantity * 100) / 100;
  return {
    amountSgd,
    subject: `Order request: ${p.quantity} x ${p.productName}`,
    body: [
      "Hello,",
      "",
      `${p.businessName ? `This is ${p.businessName}. ` : ""}I would like to order ${p.quantity} pieces of ${p.supplierTitle || p.productName}.`,
      `At your listed price of ${sgd(p.unitPriceSgd)} each, that is ${sgd(amountSgd)} before shipping.`,
      "",
      "Please confirm the final price including shipping to Singapore, and the delivery time.",
      "I will arrange payment myself after you confirm.",
      "",
      "Thank you.",
    ].join("\n"),
  };
}
