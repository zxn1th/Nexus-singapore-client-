import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { isQuestion, listWatches, lookupFlat, money, refreshWatches, unwatchFlat, watchFlat } from "../../../flats/watch";
import { saleStatus, startSale, updateSale, type SaleEvent } from "../../../flats/sale";
import { checkAgent } from "../../../flats/cea";
import { errorMessage } from "@/lib/error-message";

/**
 * HDB flat value: the same free valuation as nexusaios.space/flat-worth, inside the assistant,
 * plus "watch this flat" so the daily brief reports how the value moves. Data: HDB resale and
 * rental transactions on data.gov.sg. Indicative only; NEXUS is not a property agent.
 */

const NOTE = "Indicative only, based on HDB resale transactions. NEXUS is not a property agent.";

export class HdbFlatConnector implements NexusConnector {
  readonly key = "hdb_flat";
  readonly name = "HDB Flat Value (data.gov.sg)";
  readonly category = "COMMERCE" as const;
  readonly description =
    "What an HDB flat is worth from the last 12 months of resale sales on its street, recent comparable sales, the 3-year trend and typical rent. Watch a flat and the daily brief reports when its value moves.";
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;
  readonly iconKey = "home";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return { success: true, status: "CONNECTED", accountIdentifier: "HDB resale data (no account needed)", latencyMs: 0, message: NOTE };
  }

  listTools(): ConnectorToolDefinition[] {
    const flat = z.string().min(3).max(300).describe("The flat in plain words, e.g. '4-room at Blk 512 Woodlands Dr 14' or 'is $620k fair for a 5 room in Punggol Field?'");
    return [
      {
        key: "flat.value",
        name: "What's This HDB Flat Worth",
        description:
          "Value range (median, 25th and 75th percentile) from the last 12 months of HDB resale sales on the flat's street (town-wide when fewer than 3), the latest comparable sales, the 36-month monthly trend, typical monthly rent, and a line on any asking price the user gave. Ask the user for the town and flat type if the answer says what is missing.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({ flat }),
      },
      {
        key: "flat.watch",
        name: "Watch an HDB Flat",
        description: "Save a flat so the daily brief reports its value and how it moved. Up to 10 flats per workspace. Returns today's value too.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({ flat }),
      },
      {
        key: "flat.list",
        name: "List Watched Flats",
        description: "The flats this workspace watches, with the latest value of each (refreshes them).",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "flat.unwatch",
        name: "Stop Watching a Flat",
        description: "Remove a watched flat by its id or by words from its name, e.g. 'Northshore 421B'.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({ flat: z.string().min(1).max(300).describe("Watch id, or words that identify the flat") }),
      },
      {
        key: "flat.sell_start",
        name: "Start Selling My HDB Flat",
        description:
          "Start the 'sell my flat' journey for an HDB resale without an agent (an agent is optional). Values the flat, suggests an asking band, watches the flat, and returns the first checklist with official HDB links. One sale at a time. NEXUS never acts on the HDB Flat Portal: the user does each official step with Singpass.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({ flat: z.string().min(3).max(300).describe("The flat being sold, e.g. 'blk 487A choa chu kang ave 5 5 room'") }),
      },
      {
        key: "flat.sale_status",
        name: "Where Am I With My Flat Sale",
        description: "The open sale: stage, next step, deadlines (Option to Purchase 21 days, resale application 7 days), checklist with official links, and a draft listing text while listing.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "flat.sale_update",
        name: "Update My Flat Sale",
        description:
          "Record what happened, from what the user says: 'asking' (amount), 'intent_registered', 'listed' (where: HDB_PORTAL/AGENT/OTHER, agentName, agentRegNo), 'offer' (amount, optionFee $1-$1,000; starts the 21-day OTP timer), 'otp_exercised' (starts the 7-day resale application timer), 'otp_lapsed', 'application_submitted', 'hdb_accepted', 'completion_date' (date), 'completed' (amount), 'cancelled', 'note' (text). Dates YYYY-MM-DD, default today.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          event: z.enum(["asking", "intent_registered", "listed", "offer", "otp_exercised", "otp_lapsed", "application_submitted", "hdb_accepted", "completion_date", "completed", "cancelled", "note"]),
          date: z.string().optional(),
          amount: z.number().optional(),
          optionFee: z.number().optional(),
          where: z.string().optional(),
          agentName: z.string().optional(),
          agentRegNo: z.string().optional(),
          text: z.string().optional(),
        }),
      },
      {
        key: "flat.check_agent",
        name: "Check a Property Agent (CEA)",
        description: "Is this person a registered property salesperson in Singapore? Name or CEA registration number (e.g. R012345A); returns registration, agency and whether it is current, from the CEA Public Register on data.gov.sg.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({ agent: z.string().min(3).max(80) }),
      },
    ];
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const ok = (data: Record<string, unknown>, isLive = true): ConnectorToolResult => ({ success: true, status: "SUCCESS", data: { ...data, note: NOTE }, fetchedAt, isLive });
    const fail = (code: string, message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code, message, recoverable: true }, fetchedAt, isLive: false });
    try {
      switch (toolKey) {
        case "flat.value": {
          const value = await lookupFlat(String(input?.flat || ""));
          if (isQuestion(value)) return ok({ needs: value.needs, answered: false }, false);
          return ok({
            answered: true,
            label: value.label,
            flat: value.parsed,
            salesTo: value.latestMonth,
            value: value.sale.range ? { median: value.sale.range.median, low: value.sale.range.p25, high: value.sale.range.p75, salesUsed: value.sale.range.n, basis: value.sale.basis } : null,
            valueLine: value.sale.range ? `${value.label}: about ${money(value.sale.range.median)} (${money(value.sale.range.p25)} to ${money(value.sale.range.p75)}, ${value.sale.range.n} sales in ${value.sale.windowMonths} months${value.sale.basis === "town" ? ", town-wide" : ""})` : `${value.label}: no recent sales found`,
            askingLine: value.asking?.line ?? null,
            comparables: value.sale.comparables.slice(0, 5),
            rent: value.rent.range ? { median: value.rent.range.median, low: value.rent.range.p25, high: value.rent.range.p75, rentals: value.rent.range.n, basis: value.rent.basis } : null,
            trend: value.trend.length ? { from: value.trend[0], to: value.trend[value.trend.length - 1] } : null,
            webPage: `https://nexusaios.space/flat-worth?q=${encodeURIComponent(String(input.flat))}`,
            source: value.source,
          });
        }
        case "flat.watch": {
          const { watch, value, alreadyWatched } = await watchFlat(context.workspaceId, context.userId, String(input?.flat || ""));
          return ok({
            watchId: watch.id,
            label: watch.label,
            alreadyWatched,
            valueLine: value.sale.range ? `${watch.label}: about ${money(value.sale.range.median)} today (${value.sale.range.n} sales)` : `${watch.label}: no recent sales`,
            message: alreadyWatched ? "Already watched; refreshed." : "Watching. The daily brief will report when the value moves.",
          });
        }
        case "flat.list": {
          const lines = await refreshWatches(context.workspaceId);
          return ok({ count: lines.length, flats: lines.map((l) => ({ id: l.id, label: l.label, line: l.line, median: l.median, change: l.change })) });
        }
        case "flat.unwatch": {
          const removed = await unwatchFlat(context.workspaceId, String(input?.flat || ""));
          const left = await listWatches(context.workspaceId);
          return ok({ removed, remaining: left.map((w) => ({ id: w.id, label: w.label })), message: removed ? "Stopped watching." : "No watched flat matched that." }, false);
        }
        case "flat.sell_start": {
          const { sale, value } = await startSale(context.workspaceId, context.userId, String(input?.flat || ""));
          const status = await saleStatus(context.workspaceId);
          return ok({
            saleId: sale.id,
            label: sale.label,
            valueLine: value.sale.range ? `${sale.label}: recent buyers paid ${money(value.sale.range.p25)} to ${money(value.sale.range.p75)} (middle ${money(value.sale.range.median)})` : `${sale.label}: no recent sales`,
            ...status,
            message: "Sale started. NEXUS keeps the steps and deadlines; you do each official step on the HDB Flat Portal with Singpass.",
          });
        }
        case "flat.sale_status": {
          const status = await saleStatus(context.workspaceId);
          return ok(status ? { open: true, ...status } : { open: false, message: "No sale in progress. Say 'sell my flat at <block and street>' to start." }, false);
        }
        case "flat.sale_update": {
          const event = String(input?.event || "") as SaleEvent;
          await updateSale(context.workspaceId, event, input || {});
          const status = await saleStatus(context.workspaceId);
          return ok(status ? { open: true, event, ...status } : { open: false, event, message: event === "completed" ? "Sale completed and closed. Want to start the buying side?" : "Sale closed." }, false);
        }
        case "flat.check_agent": {
          const result = await checkAgent(String(input?.agent || ""));
          return ok({ ...result, found: result.matches.length > 0, message: result.matches.length ? undefined : "No registered salesperson matched. Check the spelling or ask for the CEA registration number." });
        }
        default:
          return fail("UNKNOWN_TOOL", `Tool ${toolKey} is not supported by ${this.name}.`);
      }
    } catch (err) {
      return fail("FLAT_LOOKUP_FAILED", errorMessage(err, "The flat could not be valued right now."));
    }
  }
}
