import { stripeAmount } from "@/lib/stripe/amounts";
import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const customersInput = z.object({
  limit: z.number().int().min(1).max(50).default(15),
  email: z.string().optional().describe("Filter by customer email address"),
});

const paymentsInput = z.object({
  limit: z.number().int().min(1).max(50).default(15),
});

const invoicesInput = z.object({
  limit: z.number().int().min(1).max(50).default(15),
  status: z.enum(["paid", "open", "void", "uncollectible"]).optional(),
});

const currencyAmount = z.object({ amount: z.number(), currency: z.string() });
const stripeBalance = z.object({
  available: z.array(currencyAmount).optional(),
  pending: z.array(currencyAmount).optional(),
  livemode: z.boolean().optional(),
});
const customerReference = z.union([z.string(), z.object({ id: z.string() }).passthrough()]).nullish();
const stripeCustomers = z.object({ data: z.array(z.object({
  id: z.string(),
  email: z.string().nullish(),
  name: z.string().nullish(),
  currency: z.string().nullish(),
  created: z.number(),
})).optional() });
const stripePayments = z.object({ data: z.array(currencyAmount.extend({
  id: z.string(),
  status: z.string().optional(),
  customer: customerReference,
  created: z.number(),
})).optional() });
const stripeInvoices = z.object({ data: z.array(z.object({
  id: z.string(),
  number: z.string().nullish(),
  customer: customerReference,
  customer_email: z.string().nullish(),
  status: z.string().nullish(),
  amount_due: z.number(),
  amount_paid: z.number(),
  currency: z.string(),
  due_date: z.number().nullish(),
})).optional() });

export class StripeConnector implements NexusConnector {
  readonly key = "stripe";
  readonly name = "Stripe";
  readonly category = "FINANCE" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Real-time financial payment intelligence. Inspect account balances, query charges, list customers, and review customer invoices.";
  readonly docsUrl = "https://dashboard.stripe.com/apikeys";
  readonly iconKey = "stripe";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.stripe.com/v1";

  private getAuthHeader(credentials: Record<string, unknown>): string {
    const token = credentials.apiKey || credentials.secretKey || credentials.accessToken;
    if (typeof token !== "string" || !token.trim()) throw new Error("No Stripe secret API key (sk_live_... / sk_test_...) provided.");
    return `Bearer ${token}`;
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const authHeader = this.getAuthHeader(credentials);
      const res = await connectorFetch(`${StripeConnector.BASE_URL}/balance`, {
        headers: {
          Authorization: authHeader,
          "User-Agent": "NEXUS-AIOS/1.0",
        },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Stripe verification returned HTTP ${res.status}`,
        };
      }

      const balance = stripeBalance.parse(await res.json());
      const availableCurrencies = (balance.available || [])
        .map((a) => `${(stripeAmount(a.amount, a.currency)).toFixed(2)} ${a.currency.toUpperCase()}`)
        .join(", ");

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `Stripe Live Account (${availableCurrencies || "Active"})`,
        latencyMs: Date.now() - startTime,
        message: `Verified Stripe integration. Available: ${availableCurrencies || "0.00 SGD"}`,
      };
    } catch (err) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: errorMessage(err, ""),
      };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "stripe.get_balance",
        name: "Get Stripe Account Balance",
        description: "Retrieve current available and pending balances by currency from Stripe.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "stripe.list_customers",
        name: "List Stripe Customers",
        description: "List registered customers with email, name, description, and currency.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: customersInput,
      },
      {
        key: "stripe.list_payments",
        name: "List Payment Transactions",
        description: "Fetch recent charges and payment intents with amount, status, customer ID, and date.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: paymentsInput,
      },
      {
        key: "stripe.list_invoices",
        name: "List Stripe Invoices",
        description: "Retrieve customer invoices, due dates, paid status, and total amount due.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: invoicesInput,
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const authHeader = this.getAuthHeader(context.credentials);
      const headers = {
        Authorization: authHeader,
        "User-Agent": "NEXUS-AIOS/1.0",
      };

      switch (toolKey) {
        case "stripe.get_balance": {
          const res = await connectorFetch(`${StripeConnector.BASE_URL}/balance`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_BALANCE_FAILED", "Failed to retrieve balance.");

          const data = stripeBalance.parse(await res.json());
          const available = (data.available || []).map((a) => ({
            currency: a.currency.toUpperCase(),
            amount: stripeAmount(a.amount, a.currency),
          }));
          const pending = (data.pending || []).map((p) => ({
            currency: p.currency.toUpperCase(),
            amount: stripeAmount(p.amount, p.currency),
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { available, pending, livemode: data.livemode, isUntrustedExternalData: true },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "stripe.list_customers": {
          const { limit, email } = customersInput.parse(input);
          let url = `${StripeConnector.BASE_URL}/customers?limit=${limit}`;
          if (email) url += `&email=${encodeURIComponent(email)}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_CUSTOMERS_FAILED", "Failed to list customers.");

          const data = stripeCustomers.parse(await res.json());
          const customers = (data.data || []).map((c) => ({
            id: c.id,
            email: c.email,
            name: c.name,
            currency: c.currency ? c.currency.toUpperCase() : null,
            created: new Date(c.created * 1000).toISOString(),
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: customers.length, customers },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "stripe.list_payments": {
          const { limit } = paymentsInput.parse(input);
          const res = await connectorFetch(`${StripeConnector.BASE_URL}/payment_intents?limit=${limit}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_PAYMENTS_FAILED", "Failed to list payments.");

          const data = stripePayments.parse(await res.json());
          const payments = (data.data || []).map((p) => ({
            id: p.id,
            amount: stripeAmount(p.amount, p.currency),
            currency: p.currency.toUpperCase(),
            status: p.status,
            customer: p.customer,
            created: new Date(p.created * 1000).toISOString(),
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: payments.length, payments },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "stripe.list_invoices": {
          const { limit, status } = invoicesInput.parse(input);
          let url = `${StripeConnector.BASE_URL}/invoices?limit=${limit}`;
          if (status) url += `&status=${encodeURIComponent(status)}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_INVOICES_FAILED", "Failed to list invoices.");

          const data = stripeInvoices.parse(await res.json());
          const invoices = (data.data || []).map((inv) => ({
            id: inv.id,
            number: inv.number,
            customer: inv.customer,
            customerEmail: inv.customer_email,
            status: inv.status,
            amountDue: stripeAmount(inv.amount_due, inv.currency),
            amountPaid: stripeAmount(inv.amount_paid, inv.currency),
            currency: inv.currency.toUpperCase(),
            dueDate: inv.due_date ? new Date(inv.due_date * 1000).toISOString() : null,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: invoices.length, invoices },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Stripe connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: errorString(err, "code") || "CONNECTOR_ERROR",
          message: errorMessage(err, "Stripe operation failed."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
