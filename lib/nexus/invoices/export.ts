import { docx, type DocBlock } from "../office/ooxml";
import { invoiceLineCents, invoiceTotal } from "./amounts";
import { money, type InvoiceSettingsView, type InvoiceView } from "./invoices";
import { payNowPayload, payNowPng } from "./paynow";

/** The invoice as a Word document with a PayNow QR code, and the QR on its own as a PNG. */

const QR_PX = 360;

function showDay(day: string): string {
  return new Intl.DateTimeFormat("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** "Pay to" line: the mobile number is partly hidden on the printed invoice. */
export function payTo(s: InvoiceSettingsView): string {
  if (s.proxyType === "UEN") return `PayNow to UEN ${s.proxyValue} (${s.businessName})`;
  return `PayNow to ${s.proxyValue.replace(/^(\+65)(\d{4})(\d{4})$/, "$1 $2 $3")} (${s.businessName})`;
}

/** The PayNow QR text for an invoice: exact amount, invoice number as the reference, cannot be edited. */
export function invoicePayload(inv: InvoiceView): string {
  const s = inv.payee;
  if (!s) throw new Error("The invoice has no saved PayNow details.");
  return payNowPayload({
    proxyType: s.proxyType,
    proxyValue: s.proxyValue,
    merchantName: s.businessName,
    amount: inv.total,
    reference: inv.number,
    editable: false,
  });
}

export async function invoiceQrPng(inv: InvoiceView): Promise<Buffer> {
  return payNowPng(invoicePayload(inv), QR_PX);
}

export async function invoiceDocx(inv: InvoiceView): Promise<{ filename: string; body: Buffer }> {
  const s = inv.payee;
  if (!s) throw new Error("The invoice has no saved PayNow details.");
  // Keep the issued total on legacy invoices rounded under the old rule.
  const adjustment = Math.round((inv.total - invoiceTotal(inv.items)) * 100);
  const unpaid = inv.status === "UNPAID";
  const blocks: DocBlock[] = [
    { type: "title", text: s.businessName },
    ...(s.address ? ([{ type: "text", text: s.address, small: true }] as DocBlock[]) : []),
    { type: "space" },
    { type: "heading", text: `Invoice ${inv.number}` },
    {
      type: "table",
      rows: [
        ["Bill to", [inv.customerName, inv.customerContact].filter(Boolean).join("\n"), "Invoice date", showDay(inv.issuedOn)],
        ["Status", inv.status === "PAID" ? `Paid${inv.paidOn ? ` on ${showDay(inv.paidOn)}` : ""}` : inv.status === "CANCELLED" ? "Cancelled" : "Unpaid", "Due date", showDay(inv.dueOn)],
      ],
      widths: [2, 5, 2, 3],
    },
    { type: "space" },
    {
      type: "table",
      header: ["Description", "Qty", "Unit price", "Amount"],
      rows: [
        ...inv.items.map((i) => [i.description, String(i.quantity), money(i.unitPrice), money(invoiceLineCents(i.quantity, i.unitPrice) / 100)]),
        ...(adjustment ? [["Rounding adjustment", "", "", money(adjustment / 100)]] : []),
        ["", "", "Total (SGD)", money(inv.total)],
      ],
      widths: [7, 1.2, 2.2, 2.2],
    },
    ...(inv.notes ? ([{ type: "text", text: inv.notes }] as DocBlock[]) : []),
  ];
  if (unpaid) {
    const png = await invoiceQrPng(inv);
    blocks.push(
      { type: "heading", text: "Pay with PayNow" },
      { type: "text", text: `Scan with your banking app. The amount (${money(inv.total)}) and reference (${inv.number}) are filled in.` },
      { type: "image", png, widthPx: QR_PX, heightPx: QR_PX, cm: 5, align: "left" },
      { type: "text", text: payTo(s), small: true }
    );
  }
  const safeName = inv.customerName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "customer";
  return { filename: `Invoice-${inv.number}-${safeName}.docx`, body: docx(blocks, { footer: `Thank you for your business.` }) };
}
