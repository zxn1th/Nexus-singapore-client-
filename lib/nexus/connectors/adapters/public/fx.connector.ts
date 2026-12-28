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

export class FxCurrencyConnector implements NexusConnector {
  readonly key = "public_fx";
  readonly name = "Foreign Exchange & Currency Intelligence";
  readonly category = "FINANCE" as const;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Verified real-time multi-currency conversions and institutional exchange rates. Base currency SGD / USD / EUR.";
  readonly docsUrl = "https://frankfurter.dev";
  readonly iconKey = "currency";
  readonly supportsWebhooks = false;

  private static BASE_URL = "https://api.frankfurter.dev/v1";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const res = await connectorFetch(`${FxCurrencyConnector.BASE_URL}/latest?from=SGD&to=USD`);
      if (!res.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: `FX API returned HTTP ${res.status}`,
        };
      }

      const data: { base?: string; date?: string; rates?: Record<string, number> } = await res.json();
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "Frankfurter / ECB Verified Rates",
        latencyMs: Date.now() - startTime,
        message: `Verified live FX rates (1 SGD = ${data.rates?.USD} USD).`,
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
        key: "fx.get_rate",
        name: "Get Foreign Exchange Rates",
        description:
          "Fetch live institutional foreign exchange rates for a base currency (defaults to SGD).",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          from: z.string().default("SGD").describe("Base 3-letter currency code (e.g. 'SGD', 'USD', 'EUR')"),
          to: z.array(z.string()).optional().describe("Optional target currencies (e.g. ['USD', 'MYR', 'EUR'])"),
        }),
      },
      {
        key: "fx.convert",
        name: "Convert Currency Amount",
        description: "Convert a specific monetary amount between two currencies using official live rates.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          amount: z.number().positive().describe("Monetary amount to convert"),
          from: z.string().default("SGD").describe("Source currency code"),
          to: z.string().default("USD").describe("Target currency code"),
        }),
      },
      {
        key: "convert_currency",
        name: "Convert Currency",
        description: "Convert a specific monetary amount between two currencies using official live rates.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          amount: z.number().positive().describe("Monetary amount to convert"),
          from: z.string().default("SGD").describe("Source currency code"),
          to: z.string().default("USD").describe("Target currency code"),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    _context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const from = String(input.from || "SGD").toUpperCase();

      switch (toolKey) {
        case "fx.get_rate": {
          let url = `${FxCurrencyConnector.BASE_URL}/latest?from=${encodeURIComponent(from)}`;
          // The assistant sometimes passes one currency as text ("USD") instead of a list.
          const targets = (Array.isArray(input.to) ? input.to : typeof input.to === "string" ? input.to.split(/[\s,]+/) : [])
            .map((c: unknown) => String(c).trim().toUpperCase())
            .filter((c: string) => /^[A-Z]{3}$/.test(c));
          if (targets.length > 0) {
            url += `&to=${encodeURIComponent(targets.join(","))}`;
          }

          const res = await connectorFetch(url);
          if (!res.ok) throw new ConnectorHttpError(res.status, "FX_API_FAILED", "Failed to get FX rates.");

          const data: { base?: string; date?: string; rates?: Record<string, number> } = await res.json();
          return {
            success: true,
            status: "SUCCESS",
            data: {
              baseCurrency: data.base,
              date: data.date,
              rates: data.rates,
              source: "European Central Bank via Frankfurter API",
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "convert_currency":
        case "fx.convert": {
          const to = String(input.to || "USD").toUpperCase();
          const amount = Number(input.amount);
          if (!Number.isFinite(amount)) throw new Error("Enter a valid amount to convert.");

          if (from === to) {
            return {
              success: true,
              status: "SUCCESS",
              data: {
                from,
                to,
                sourceAmount: amount,
                convertedAmount: amount,
                rate: 1.0,
                date: new Date().toISOString().split("T")[0],
                source: "Parity (Same Currency)",
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const url = `${FxCurrencyConnector.BASE_URL}/latest?amount=${amount}&from=${encodeURIComponent(
            from
          )}&to=${encodeURIComponent(to)}`;

          const res = await connectorFetch(url);
          if (!res.ok) throw new ConnectorHttpError(res.status, "FX_API_FAILED", "Currency conversion failed.");

          const data: { base?: string; date?: string; rates?: Record<string, number> } = await res.json();
          const rate = data.rates?.[to];

          return {
            success: true,
            status: "SUCCESS",
            data: {
              from,
              to,
              sourceAmount: amount,
              convertedAmount: rate,
              impliedRate: rate ? rate / amount : null,
              date: data.date,
              source: "European Central Bank via Frankfurter API",
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by FX connector.` },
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
          message: errorMessage(err, "Currency exchange error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
