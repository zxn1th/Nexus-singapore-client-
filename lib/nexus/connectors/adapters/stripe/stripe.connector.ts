import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";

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

  private getAuthHeader(credentials: Record<string, any>): string {
    const token = credentials.apiKey || credentials.secretKey || credentials.accessToken;
    if (!token) throw new Error("No Stripe secret API key (sk_live_... / sk_test_...) provided.");
    return `Bearer ${token}`;
  }

  async testConnection(
    credentials: Record<string, any>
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

      const balance = (await res.json()) as any;
      const availableCurrencies = (balance.available || [])
        .map((a: any) => `${(a.amount / 100).toFixed(2)} ${a.currency.toUpperCase()}`)
        .join(", ");

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `Stripe Live Account (${availableCurrencies || "Active"})`,
        latencyMs: Date.now() - startTime,
        message: `Verified Stripe integration. Available: ${availableCurrencies || "0.00 SGD"}`,
      };
    } catch (err: any) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: err.message,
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
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).default(15),
          email: z.string().optional().describe("Filter by customer email address"),
        }),
      },
      {
        key: "stripe.list_payments",
        name: "List Payment Transactions",
        description: "Fetch recent charges and payment intents with amount, status, customer ID, and date.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).default(15),
        }),
      },
      {
        key: "stripe.list_invoices",
        name: "List Stripe Invoices",
        description: "Retrieve customer invoices, due dates, paid status, and total amount due.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).default(15),
          status: z.enum(["paid", "open", "void", "uncollectible"]).optional(),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, any>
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

          const data = (await res.json()) as any;
          const available = (data.available || []).map((a: any) => ({
            currency: a.currency.toUpperCase(),
            amount: a.amount / 100,
          }));
          const pending = (data.pending || []).map((p: any) => ({
            currency: p.currency.toUpperCase(),
            amount: p.amount / 100,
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
          const limit = Math.min(input.limit || 15, 50);
          let url = `${StripeConnector.BASE_URL}/customers?limit=${limit}`;
          if (input.email) url += `&email=${encodeURIComponent(input.email)}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_CUSTOMERS_FAILED", "Failed to list customers.");

          const data = (await res.json()) as any;
          const customers = (data.data || []).map((c: any) => ({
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
          const limit = Math.min(input.limit || 15, 50);
          const res = await connectorFetch(`${StripeConnector.BASE_URL}/payment_intents?limit=${limit}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_PAYMENTS_FAILED", "Failed to list payments.");

          const data = (await res.json()) as any;
          const payments = (data.data || []).map((p: any) => ({
            id: p.id,
            amount: p.amount / 100,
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
          const limit = Math.min(input.limit || 15, 50);
          let url = `${StripeConnector.BASE_URL}/invoices?limit=${limit}`;
          if (input.status) url += `&status=${encodeURIComponent(input.status)}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "STRIPE_INVOICES_FAILED", "Failed to list invoices.");

          const data = (await res.json()) as any;
          const invoices = (data.data || []).map((inv: any) => ({
            id: inv.id,
            number: inv.number,
            customer: inv.customer,
            customerEmail: inv.customer_email,
            status: inv.status,
            amountDue: inv.amount_due / 100,
            amountPaid: inv.amount_paid / 100,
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
    } catch (err: any) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: err.code || "CONNECTOR_ERROR",
          message: err.message || "Stripe operation failed.",
          retryAfterMs: err.retryAfterMs,
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
