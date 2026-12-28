import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import {
  InvoiceInputError,
  InvoiceInputSchema,
  createInvoice,
  dueText,
  findInvoices,
  getInvoiceSettings,
  listInvoices,
  money,
  setInvoiceStatus,
  sgToday,
  type InvoiceView,
} from "../../../invoices/invoices";
import { errorMessage } from "@/lib/error-message";

/**
 * Invoices with a PayNow QR code. The user's own PayNow details go on every invoice, so the
 * customer pays the user directly. NEXUS makes the invoice and reminds about unpaid ones; it
 * never sends invoices to customers and never handles money.
 */

const NOTE = "NEXUS does not send invoices or touch money. The customer pays straight into your PayNow.";

const invoiceStatus = z.enum(["UNPAID", "PAID", "CANCELLED"]);
const invoicePaidOn = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

function brief(inv: InvoiceView, today: string) {
  return { id: inv.id, number: inv.number, customer: inv.customerName, total: money(inv.total), issuedOn: inv.issuedOn, dueOn: inv.dueOn, status: dueText(inv, today).text };
}

export class PayNowInvoicesConnector implements NexusConnector {
  readonly key = "paynow_invoices";
  readonly name = "Invoices with PayNow QR";
  readonly category = "FINANCE" as const;
  readonly description =
    "Make invoices with a PayNow QR code so customers pay you straight from their bank app, and get reminded who hasn't paid. Your own PayNow number or UEN goes on every invoice. Download as Word, or the QR on its own to send on WhatsApp.";
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;
  readonly iconKey = "receipt";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return { success: true, status: "CONNECTED", accountIdentifier: "Invoices (kept in this workspace)", latencyMs: 0, message: NOTE };
  }

  listTools(): ConnectorToolDefinition[] {
    const base = { actionClass: "READ_EXTERNAL" as const, riskLevel: "LOW" as const, requiredScopes: [] };
    const ref = z.string().min(1).max(120).describe("The invoice number (INV-0003 or 3) or the customer's name");
    return [
      {
        ...base,
        key: "invoice.create",
        name: "Make an Invoice with PayNow QR",
        description:
          "Make an invoice for a customer: items with quantity and unit price in SGD. Due in 14 days unless the user says otherwise (dueInDays or dueOn as YYYY-MM-DD). The invoice gets a PayNow QR code for the exact amount. Only use prices the user gave; never guess one.",
        inputSchema: InvoiceInputSchema,
      },
      {
        ...base,
        key: "invoice.list",
        name: "List Invoices",
        description: "List invoices, newest first. status UNPAID shows who still owes money.",
        inputSchema: z.object({ status: invoiceStatus.optional(), limit: z.number().int().min(1).max(50).optional() }),
      },
      {
        ...base,
        key: "invoice.unpaid",
        name: "Who Hasn't Paid",
        description: "Unpaid invoices with how many days overdue, and the total still owed.",
        inputSchema: z.object({}),
      },
      {
        ...base,
        key: "invoice.mark_paid",
        name: "Mark an Invoice Paid",
        description: "Mark an invoice as paid when the user says the money came in. paidOn defaults to today.",
        inputSchema: z.object({ invoice: ref, paidOn: invoicePaidOn }),
      },
      {
        ...base,
        key: "invoice.cancel",
        name: "Cancel an Invoice",
        description: "Cancel an invoice the user no longer wants to collect. It stays in the list as cancelled.",
        inputSchema: z.object({ invoice: ref }),
      },
    ];
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const ws = context.workspaceId;
    const today = sgToday();
    const where = `Open Invoices in NEXUS (Integrations, Invoices with PayNow QR) to download it as Word or get the QR code.`;
    const ok = (data: Record<string, unknown>): ConnectorToolResult => ({ success: true, status: "SUCCESS", data: { ...data, note: NOTE }, fetchedAt, isLive: true });
    const fail = (code: string, message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code, message, recoverable: true }, fetchedAt, isLive: false });
    const one = async (q: string): Promise<InvoiceView | ConnectorToolResult> => {
      const found = await findInvoices(ws, q);
      if (found.length === 0) return fail("NOT_FOUND", `NEXUS found no invoice matching "${q}".`);
      if (found.length > 1) return fail("AMBIGUOUS", `More than one invoice matches "${q}": ${found.slice(0, 5).map((i) => `${i.number} ${i.customerName}`).join("; ")}. Say which number.`);
      return found[0];
    };
    try {
      switch (toolKey) {
        case "invoice.create": {
          if (!(await getInvoiceSettings(ws))) return fail("NO_PAYNOW", "Add your PayNow details first: Integrations, Invoices with PayNow QR, Open, PayNow details.");
          const inv = await createInvoice(ws, context.userId, input);
          return ok({ ...brief(inv, today), items: inv.items, message: `Invoice ${inv.number} made, with a PayNow QR code for ${money(inv.total)}. NEXUS has not sent it to the customer. ${where}` });
        }
        case "invoice.list": {
          const status = invoiceStatus.optional().safeParse(input.status);
          if (!status.success) return fail("INVALID_INPUT", "Choose UNPAID, PAID, or CANCELLED.");
          const list = await listInvoices(ws, { status: status.data, limit: Number(input.limit) || 20 });
          return ok({ count: list.length, invoices: list.map((i) => brief(i, today)) });
        }
        case "invoice.unpaid": {
          const list = await listInvoices(ws, { status: "UNPAID", limit: 2000 });
          const owed = Math.round(list.reduce((s, i) => s + i.total, 0) * 100) / 100;
          return ok({ count: list.length, totalOwed: money(owed), invoices: list.sort((a, b) => a.dueOn.localeCompare(b.dueOn)).map((i) => brief(i, today)) });
        }
        case "invoice.mark_paid": {
          const found = await one(String(input.invoice || ""));
          if ("success" in found) return found;
          const paidOn = invoicePaidOn.safeParse(input.paidOn);
          if (!paidOn.success) return fail("INVALID_INPUT", "Enter the paid date as YYYY-MM-DD.");
          const inv = await setInvoiceStatus(ws, found.id, "PAID", paidOn.data);
          return ok({ ...brief(inv, today), message: `${inv.number} marked as paid. NEXUS stops reminding you about it.` });
        }
        case "invoice.cancel": {
          const found = await one(String(input.invoice || ""));
          if ("success" in found) return found;
          const inv = await setInvoiceStatus(ws, found.id, "CANCELLED");
          return ok({ ...brief(inv, today), message: `${inv.number} cancelled.` });
        }
        default:
          return fail("UNKNOWN_TOOL", `Tool ${toolKey} is not supported by ${this.name}.`);
      }
    } catch (err) {
      if (err instanceof InvoiceInputError) return fail("INVALID_INPUT", errorMessage(err, ""));
      return fail("INVOICE_TOOL_FAILED", errorMessage(err, "The invoice could not be saved."));
    }
  }
}
