import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
  ConnectorCategory,
} from "../../core/types";
import {
  HandoffLink,
  cleanText,
  optionalText,
  normaliseCountry,
  foodDeliveryLinks,
  rideLinks,
  groceryLinks,
} from "./handoff-links";
import { travelLinks } from "./affiliate-links";
import * as shoppingList from "../../../groceries/list";
import { errorMessage } from "@/lib/error-message";

const HANDOFF_NOTE =
  "NEXUS cannot place orders, book rides or pay. Open a link to finish in the provider's own app; prices, menus, stock and delivery times are shown there.";

const MAX_GROCERY_ITEMS = 10;

/**
 * Base for no-auth handoff connectors: each tool turns a request into links
 * that open the provider's own app or site. Nothing is ordered or paid here.
 */
abstract class HandoffConnector implements NexusConnector {
  abstract readonly key: string;
  abstract readonly name: string;
  abstract readonly category: ConnectorCategory;
  abstract readonly description: string;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;

  abstract listTools(): ConnectorToolDefinition[];
  protected abstract buildLinks(toolKey: string, input: Record<string, unknown>): { request: Record<string, unknown>; links: HandoffLink[] };

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return {
      success: true,
      status: "CONNECTED",
      accountIdentifier: "Link handoff (no account needed)",
      latencyMs: 0,
      message: "Builds links to the provider's own app. Nothing is ordered or paid by NEXUS.",
    };
  }

  async executeTool(
    toolKey: string,
    _context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    if (!this.listTools().some((t) => t.key === toolKey)) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} is not supported by ${this.name}.` },
        fetchedAt,
        isLive: false,
      };
    }
    try {
      const { request, links } = this.buildLinks(toolKey, input || {});
      return {
        success: true,
        status: "SUCCESS",
        data: { ...request, canPlaceOrder: false, links, note: HANDOFF_NOTE },
        fetchedAt,
        isLive: false,
      };
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "INVALID_INPUT", message: errorMessage(err, "Invalid input."), recoverable: true },
        fetchedAt,
        isLive: false,
      };
    }
  }
}

export class FoodDeliveryHandoffConnector extends HandoffConnector {
  readonly key = "grab_food";
  readonly name = "Food Delivery (GrabFood, foodpanda, Deliveroo)";
  readonly category = "COMMERCE" as const;
  readonly description =
    "Finds where to order a dish or restaurant in Singapore and opens GrabFood, foodpanda, Deliveroo or McDelivery with the search ready. You order and pay in their app.";
  readonly iconKey = "utensils";

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "food.find_delivery",
        name: "Find Food Delivery Options",
        description:
          "Get links that open food delivery apps (GrabFood, foodpanda, Deliveroo, McDelivery for McDonald's) searched for a dish or restaurant, plus a Google Maps link to nearby outlets. Delivery apps are set up for Singapore; other countries get the maps link. Cannot place the order or pay.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          query: z.string().describe("Dish or restaurant, e.g. 'McSpicy meal' or 'chicken rice'"),
          area: z.string().optional().describe("Delivery area or address, e.g. 'Tampines'"),
          country: z.string().optional().describe("Two-letter country code, default SG"),
        }),
      },
    ];
  }

  protected buildLinks(_toolKey: string, input: Record<string, unknown>) {
    const query = cleanText(input.query, "query");
    const area = optionalText(input.area);
    const country = normaliseCountry(input.country);
    return { request: { query, area: area ?? null, country }, links: foodDeliveryLinks(query, area, country) };
  }
}

export class RideHandoffConnector extends HandoffConnector {
  readonly key = "grab_ride";
  readonly name = "Rides & Taxis (Grab, Gojek, Uber)";
  readonly category = "TRAVEL" as const;
  readonly description =
    "Opens Grab, Gojek or Uber for a ride to the destination, with a Google Maps driving route to check the time. The fare is shown and paid in their app.";
  readonly iconKey = "car";

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "rides.get_ride_links",
        name: "Get Ride Booking Links",
        description:
          "Get links to book a ride or taxi to a destination: Grab (Singapore and South-East Asia), Gojek (Singapore), Uber (elsewhere), plus a Google Maps driving route. Cannot book or pay; fares are shown in the app.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          destination: z.string().describe("Where to go, e.g. 'Changi Airport Terminal 3'"),
          pickup: z.string().optional().describe("Pickup place; omit to use the phone's location"),
          country: z.string().optional().describe("Two-letter country code, default SG"),
        }),
      },
    ];
  }

  protected buildLinks(_toolKey: string, input: Record<string, unknown>) {
    const destination = cleanText(input.destination, "destination");
    const pickup = optionalText(input.pickup);
    const country = normaliseCountry(input.country);
    return { request: { destination, pickup: pickup ?? null, country }, links: rideLinks(destination, pickup, country) };
  }
}

const itemNames = z.array(z.string().min(1).max(80)).min(1).max(30);

/** Saved shopping list tools (one list per workspace). Kept in this connector so they need no login. */
const SHOPPING_LIST_TOOLS: ConnectorToolDefinition[] = [
  {
    key: "groceries.list_add",
    name: "Add to Shopping List",
    description: "Add items to the saved shopping list, optionally with a quantity. Adding an item already on the list updates its quantity; adding one already ticked off puts it back.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({
      items: z
        .array(z.union([z.string().min(1).max(80), z.object({ name: z.string().min(1).max(80), quantity: z.string().max(30).optional() })]))
        .min(1)
        .max(30)
        .describe("Items, e.g. ['eggs', {name: 'Meiji fresh milk', quantity: '2 cartons'}]"),
    }),
  },
  {
    key: "groceries.list_show",
    name: "Show Shopping List",
    description: "Show the saved shopping list: items still to buy and items ticked off, plus the weekly reminder if one is set.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({}),
  },
  {
    key: "groceries.list_tick",
    name: "Tick Off Shopping List Items",
    description: "Mark items as bought (done=true, default) or put them back on the list (done=false).",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({ items: itemNames, done: z.boolean().optional() }),
  },
  {
    key: "groceries.list_remove",
    name: "Remove from Shopping List",
    description: "Delete items from the saved shopping list.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({ items: itemNames }),
  },
  {
    key: "groceries.list_clear",
    name: "Clear Shopping List",
    description: "Remove ticked-off items (default) or, with everything=true and only when the user clearly asks to empty the whole list, every item.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({ everything: z.boolean().optional() }),
  },
  {
    key: "groceries.list_fairprice",
    name: "Open Shopping List on FairPrice",
    description: "One FairPrice search link per item still to buy (up to 30). NEXUS cannot see prices, fill a cart or pay; the user buys on FairPrice.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({}),
  },
  {
    key: "groceries.list_reminder",
    name: "Weekly Shopping List Reminder",
    description: "Set a weekly reminder (day and time, Singapore time) sent to Telegram and shown in the daily brief, or turn it off with off=true.",
    actionClass: "READ_EXTERNAL",
    riskLevel: "LOW",
    requiredScopes: [],
    inputSchema: z.object({
      day: z.string().max(12).optional().describe("Day of the week, e.g. 'Saturday'"),
      time: z.string().max(8).optional().describe("Time, e.g. '9am' or '18:30'; default 09:00"),
      off: z.boolean().optional(),
    }),
  },
];

const LIST_NOTE = "Saved on this PC. NEXUS cannot see FairPrice prices or stock, fill a cart or pay; you buy on FairPrice.";

async function runShoppingListTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
  const fetchedAt = new Date().toISOString();
  const ok = (data: Record<string, unknown>): ConnectorToolResult => ({ success: true, status: "SUCCESS", data: { ...data, note: LIST_NOTE }, fetchedAt, isLive: false });
  const fail = (message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code: "INVALID_INPUT", message, recoverable: true }, fetchedAt, isLive: false });
  const ws = context.workspaceId;
  const names = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "").trim()).filter(Boolean);
  const summary = (items: shoppingList.ListItemView[]) => ({
    toBuy: items.filter((i) => !i.done).map(shoppingList.itemLine),
    bought: items.filter((i) => i.done).map(shoppingList.itemLine),
  });
  try {
    switch (toolKey) {
      case "groceries.list_add": {
        const raw: unknown[] = Array.isArray(input.items) ? input.items : [input.items];
        const items = raw
          .flatMap((item): Array<{ name: string; quantity?: string }> => {
            if (typeof item === "string") return [{ name: item }];
            if (!item || typeof item !== "object" || !("name" in item)) return [];
            const name = String(item.name ?? "");
            const quantity = "quantity" in item && item.quantity != null ? String(item.quantity) : undefined;
            return [{ name, quantity }];
          })
          .filter((x) => String(x.name ?? "").trim());
        if (items.length === 0) return fail("Say which items to add, for example eggs and milk.");
        const r = await shoppingList.addItems(ws, context.userId, items);
        return ok({ added: r.added, updated: r.updated, notAddedListFull: r.skipped, ...summary(r.items) });
      }
      case "groceries.list_show": {
        const items = await shoppingList.listItems(ws);
        return ok({ ...summary(items), reminder: await shoppingList.reminderLine(ws) });
      }
      case "groceries.list_tick": {
        const r = await shoppingList.tickItems(ws, names(input.items), input.done !== false);
        return ok({ changed: r.changed, notFound: r.notFound, ...summary(r.items) });
      }
      case "groceries.list_remove": {
        const r = await shoppingList.removeItems(ws, names(input.items));
        return ok({ removed: r.removed, notFound: r.notFound, ...summary(r.items) });
      }
      case "groceries.list_clear": {
        const r = await shoppingList.clearList(ws, input.everything === true);
        return ok({ cleared: r.cleared, ...summary(r.items) });
      }
      case "groceries.list_fairprice": {
        const r = await shoppingList.fairPriceLinks(ws);
        if (r.count === 0) return ok({ count: 0, links: [], message: "Nothing to buy on the list." });
        return ok({ count: r.count, links: r.links, moreNotShown: r.more });
      }
      case "groceries.list_reminder": {
        if (input.off === true) return ok(await shoppingList.clearReminder(ws));
        return ok({ reminder: (await shoppingList.setReminder(ws, input.day, input.time)).line, sentTo: "Telegram (when connected and the daily brief has Telegram on) and the daily brief" });
      }
      default:
        return fail(`Tool ${toolKey} is not supported.`);
    }
  } catch (err) {
    return fail(errorMessage(err, "The shopping list could not be updated."));
  }
}

export class GroceryHandoffConnector extends HandoffConnector {
  readonly key = "lifestyle_shopping";
  readonly name = "Groceries (FairPrice, Amazon.sg)";
  readonly category = "COMMERCE" as const;
  readonly description =
    "A saved shopping list (add, tick off, weekly reminder on Telegram and in the daily brief) and FairPrice and Amazon.sg searches for each item. You add to cart and pay on their site.";
  readonly iconKey = "shopping-bag";

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "groceries.search_links",
        name: "Get Grocery Search Links",
        description:
          "Get FairPrice and Amazon.sg search links for each item on a shopping list (Singapore). Cannot add to cart or pay.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          items: z.array(z.string()).min(1).max(MAX_GROCERY_ITEMS).describe("Shopping list items, e.g. ['eggs', 'milk']"),
          country: z.string().optional().describe("Two-letter country code, default SG"),
        }),
      },
      ...SHOPPING_LIST_TOOLS,
    ];
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    if (!toolKey.startsWith("groceries.list_")) return super.executeTool(toolKey, context, input);
    return runShoppingListTool(toolKey, context, input || {});
  }

  protected buildLinks(_toolKey: string, input: Record<string, unknown>) {
    const raw: unknown[] = Array.isArray(input.items) ? input.items : [];
    const items = raw.map((i) => optionalText(i)).filter((i): i is string => Boolean(i));
    if (items.length === 0) throw new Error("items needs at least one shopping list item.");
    const limited = items.slice(0, MAX_GROCERY_ITEMS);
    const country = normaliseCountry(input.country);
    return {
      request: { items: limited, droppedItems: items.length - limited.length, country },
      links: groceryLinks(limited, country),
    };
  }
}

export class TravelHandoffConnector extends HandoffConnector {
  readonly key = "travel_links";
  readonly name = "Hotels & Activities (Agoda, Booking.com, Trip.com, Klook)";
  readonly category = "TRAVEL" as const;
  readonly description =
    "Opens Agoda, Booking.com and Trip.com for a stay, or Klook and Trip.com for tours and tickets, with the destination and dates filled in. You compare, book and pay on their site. Uses no credits. Some links are affiliate links and say so.";
  readonly iconKey = "bed";

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "travel.booking_links",
        name: "Get Hotel or Activity Booking Links",
        description:
          "Links that open Agoda, Booking.com and Trip.com searched for a destination and dates (kind 'stays'), or Klook and Trip.com for tours and tickets (kind 'activities'). Free and instant; use before the credit-based hotels.search_prices when the user just wants to look. Cannot book or pay. Links marked affiliate may earn NEXUS a commission; tell the user when you show them.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          destination: z.string().describe("City, area or hotel name, e.g. Bangkok or Sapa"),
          kind: z.enum(["stays", "activities"]).default("stays"),
          checkIn: z.string().optional().describe("YYYY-MM-DD"),
          checkOut: z.string().optional().describe("YYYY-MM-DD"),
          adults: z.number().int().min(1).max(9).optional(),
          rooms: z.number().int().min(1).max(5).optional(),
        }),
      },
    ];
  }

  protected buildLinks(_toolKey: string, input: Record<string, unknown>) {
    const destination = cleanText(input.destination, "destination");
    const kind = input.kind === "activities" ? "activities" : "stays";
    const links = travelLinks({ destination, kind, checkIn: typeof input.checkIn === "string" ? input.checkIn : undefined,
      checkOut: typeof input.checkOut === "string" ? input.checkOut : undefined,
      adults: typeof input.adults === "number" ? input.adults : undefined,
      rooms: typeof input.rooms === "number" ? input.rooms : undefined,
    });
    return {
      request: { destination, kind, checkIn: input.checkIn ?? null, checkOut: input.checkOut ?? null, adults: input.adults ?? null, rooms: input.rooms ?? null, affiliateLinks: links.some((l) => l.affiliate) },
      links,
    };
  }
}
