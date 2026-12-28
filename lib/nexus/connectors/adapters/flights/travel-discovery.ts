import { z } from "zod";
import { ConnectorToolDefinition } from "../../core/types";

/**
 * Travel discovery tools for the Travel Prices connector:
 *  - flights.cheapest_dates: Skyscanner cached fare calendars (per day or per month)
 *  - activities.search: tours, tickets and things to do via a Firecrawl web search
 *    limited to the big activity marketplaces
 *  - activities.get_details: structured details of one activity page
 *
 * The connector supplies the Firecrawl transport; this module owns inputs and shaping.
 */

export interface AlexandriaCall {
  provider: string;
  capability: string;
  options: Record<string, unknown>;
}

interface SearchListing { url?: string; title?: string; description?: string }
export interface FirecrawlSearchResponse {
  data?: { web?: SearchListing[] } | SearchListing[];
  creditsUsed?: number;
}

interface SkyscannerPlace {
  place_id?: string;
  iata_code?: string;
  city_id?: string;
  entity_id?: string;
  phrase?: string;
  name?: string;
}
interface FareCalendar {
  currency?: string;
  observed_at_ms?: number;
  source_url?: string;
}
interface MonthlyFares extends FareCalendar {
  trip_type?: string;
  direct_only?: boolean;
  cheapest?: unknown;
  months?: { year: number; month: number; amount?: number; price_category?: string }[];
}
interface DailyFares extends FareCalendar {
  days?: { date: string; amount: number; group?: string }[];
}

export interface FirecrawlTransport {
  /** Runs Alexandria capabilities in one request; returns each capability's data in order. */
  runCapabilities<T>(calls: AlexandriaCall[]): Promise<T[]>;
  /** POST /v2/search; returns the parsed response body. */
  search(body: Record<string, unknown>): Promise<FirecrawlSearchResponse>;
  /** POST /v2/scrape with a JSON extraction format. */
  extract<T>(url: string, prompt: string, schema: Record<string, unknown>, extra?: Record<string, unknown>): Promise<{ json: T; sourceUrl: string }>;
}

export const ACTIVITY_DOMAINS = [
  "getyourguide.com",
  "klook.com",
  "viator.com",
  "tripadvisor.com",
  "trip.com",
];

const ACTIVITY_SEARCH_LIMIT_MAX = 20;
const CALENDAR_DAYS_DEFAULT = 90;
const CALENDAR_DAYS_MAX = 366;
const CHEAPEST_DAYS_SHOWN = 10;

/** Only an exact, already-uppercase 3-letter code skips place lookup; names like "Goa" or "Bali" are always resolved. */
const IATA_CODE_AS_TYPED = /^[A-Z]{3}$/;

export function travelDiscoveryTools(): ConnectorToolDefinition[] {
  return [
    {
      key: "flights.cheapest_dates",
      name: "Cheapest Travel Dates",
      description:
        "Find the cheapest days or months to fly a route, from Skyscanner's cached fare calendar. mode 'days' returns the cheapest departure days in a date window; mode 'months' returns the cheapest month over the next 12 months. Prices are indicative (cached), so confirm the chosen date with flights.search_prices before quoting a fare. Places can be city or airport names or IATA codes. About 5 to 15 Firecrawl credits per call (uppercase IATA codes such as SIN skip the place lookup and cost less).",
      actionClass: "READ_EXTERNAL",
      riskLevel: "LOW",
      requiredScopes: [],
      inputSchema: z.object({
        origin: z.string().min(2).describe("Origin city or airport name, or IATA code, e.g. Singapore or SIN"),
        destination: z.string().min(2).describe("Destination city or airport name, or IATA code, e.g. London or LHR"),
        mode: z.enum(["days", "months"]).default("days").describe("'days' for cheapest departure days, 'months' for cheapest month"),
        fromDate: z.string().optional().describe("days mode: earliest departure YYYY-MM-DD (default today)"),
        toDate: z.string().optional().describe("days mode: latest departure YYYY-MM-DD (default 90 days ahead, max 1 year)"),
        tripType: z.enum(["return", "one_way"]).default("return").describe("months mode only"),
        directOnly: z.boolean().default(false).describe("months mode only: non-stop fares (sparse cache)"),
        currency: z.string().length(3).default("SGD"),
        market: z.string().length(2).default("SG"),
      }),
    },
    {
      key: "activities.search",
      name: "Search Tours & Activities",
      description:
        "Find tours, day trips, tickets and things to do in a destination from GetYourGuide, Klook, Viator, Tripadvisor and Trip.com, with a price hint and rating when the listing shows one, and the link to book. Add interests to focus the search (e.g. 'trekking', 'cooking class', 'Fansipan cable car'). Price hints come from search listings; call activities.get_details on a link for the full price and terms. About 2 Firecrawl credits per call.",
      actionClass: "READ_EXTERNAL",
      riskLevel: "LOW",
      requiredScopes: [],
      inputSchema: z.object({
        destination: z.string().min(2).describe("City or area, e.g. Sapa, London, Kyoto"),
        interests: z.string().optional().describe("Optional focus, e.g. 'trekking homestay' or 'museums for kids'"),
        limit: z.number().int().min(1).max(ACTIVITY_SEARCH_LIMIT_MAX).default(10).describe("Maximum results (max 20)"),
        market: z.string().length(2).default("SG").describe("Two-letter country used to localise results"),
      }),
    },
    {
      key: "activities.get_details",
      name: "Activity Details",
      description:
        "Read one activity or tour page (a link from activities.search on GetYourGuide, Klook, Viator, Tripadvisor or Trip.com) and return its price from, currency, duration, rating, review count, highlights, what is included, meeting point and cancellation policy. Some pages block automated reading; then use the link as is. About 5 Firecrawl credits per call.",
      actionClass: "READ_EXTERNAL",
      riskLevel: "LOW",
      requiredScopes: [],
      inputSchema: z.object({
        url: z.string().url().describe("Activity page link returned by activities.search"),
      }),
    },
  ];
}

export function isTravelDiscoveryTool(toolKey: string): boolean {
  return toolKey === "flights.cheapest_dates" || toolKey === "activities.search" || toolKey === "activities.get_details";
}

export async function executeTravelDiscoveryTool(
  toolKey: string,
  transport: FirecrawlTransport,
  input: Record<string, unknown>
): Promise<Record<string, unknown>> {
  switch (toolKey) {
    case "flights.cheapest_dates":
      return cheapestDates(transport, input);
    case "activities.search":
      return searchActivities(transport, input);
    case "activities.get_details":
      return activityDetails(transport, input);
    default:
      throw new Error(`Unknown travel discovery tool ${toolKey}`);
  }
}

// ---------------------------------------------------------------- cheapest dates

interface ResolvedPlace {
  placeId: string;
  entityId: string | null;
  name: string;
}

function pickPlace(places: SkyscannerPlace[] | undefined, query: string): ResolvedPlace | null {
  if (!Array.isArray(places) || places.length === 0) return null;
  const code = query.trim().toUpperCase();
  const exact = places.find((p) => String(p.place_id || "").toUpperCase() === code || String(p.iata_code || "").toUpperCase() === code);
  const city = places.find((p) => p.city_id && p.place_id === p.city_id);
  const chosen = exact || city || places[0];
  if (!chosen?.place_id) return null;
  return { placeId: String(chosen.place_id), entityId: chosen.entity_id ? String(chosen.entity_id) : null, name: chosen.phrase || chosen.name || query };
}

async function resolvePlaces(
  transport: FirecrawlTransport,
  origin: string,
  destination: string,
  market: string,
  needEntityIds: boolean
): Promise<{ origin: ResolvedPlace; destination: ResolvedPlace }> {
  const asCode = (q: string): ResolvedPlace | null => {
    const code = q.trim();
    return !needEntityIds && IATA_CODE_AS_TYPED.test(code) ? { placeId: code, entityId: null, name: code } : null;
  };
  let o = asCode(origin);
  let d = asCode(destination);

  const pending: Array<{ which: "o" | "d"; query: string }> = [];
  if (!o) pending.push({ which: "o", query: origin });
  if (!d) pending.push({ which: "d", query: destination });

  if (pending.length > 0) {
    const results = await transport.runCapabilities<{ places?: SkyscannerPlace[] }>(
      pending.map((p) => ({
        provider: "skyscanner-net",
        capability: "flights/suggest_places",
        options: { query: p.query, market, locale: "en-GB", is_destination: p.which === "d" },
      }))
    );
    pending.forEach((p, i) => {
      const place = pickPlace(results[i]?.places, p.query);
      if (p.which === "o") o = place;
      else d = place;
    });
  }

  if (!o) throw new Error(`Could not find a flight place for "${origin}". Try the city name or an IATA code.`);
  if (!d) throw new Error(`Could not find a flight place for "${destination}". Try the city name or an IATA code.`);
  return { origin: o, destination: d };
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 86400000);
}

async function cheapestDates(transport: FirecrawlTransport, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const mode = input.mode === "months" ? "months" : "days";
  const currency = String(input.currency || "SGD").toUpperCase();
  const market = String(input.market || "SG").toUpperCase();
  const places = await resolvePlaces(transport, String(input.origin), String(input.destination), market, mode === "months");

  if (mode === "months") {
    if (!places.origin.entityId || !places.destination.entityId) throw new Error("Could not resolve both places for a monthly price lookup.");
    const [data] = await transport.runCapabilities<MonthlyFares>([
      {
        provider: "skyscanner-net",
        capability: "flights/monthly_prices",
        options: {
          origin_entity_id: places.origin.entityId,
          destination_entity_id: places.destination.entityId,
          trip_type: input.tripType === "one_way" ? "one_way" : "return",
          direct_only: Boolean(input.directOnly),
          currency,
          market,
          locale: "en-GB",
        },
      },
    ]);
    const months = Array.isArray(data?.months) ? data.months : [];
    return {
      route: `${places.origin.name} -> ${places.destination.name}`,
      mode,
      tripType: data?.trip_type,
      directOnly: data?.direct_only,
      currency: data?.currency || currency,
      cheapestMonth: data?.cheapest || null,
      months: months.map((m) => ({ year: m.year, month: m.month, fromPrice: m.amount, band: m.price_category })),
      priceBasis: "Skyscanner cached indicative fares, not live quotes. Confirm with flights.search_prices on a concrete date.",
      emptyNote: months.length === 0 ? "No cached fares for this route. Try directOnly false, or flights.search_prices on concrete dates." : undefined,
      observedAt: data?.observed_at_ms ? new Date(data.observed_at_ms).toISOString() : new Date().toISOString(),
      sourceLink: data?.source_url,
      isUntrustedExternalData: true,
    };
  }

  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  for (const field of ["fromDate", "toDate"]) {
    if (input[field] && (!isoDate.test(String(input[field])) || Number.isNaN(Date.parse(String(input[field]))))) {
      throw new Error(`${field} must be a date in YYYY-MM-DD format.`);
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const fromDate = typeof input.fromDate === "string" && input.fromDate > today ? input.fromDate : today;
  const defaultTo = new Date(Date.parse(fromDate) + CALENDAR_DAYS_DEFAULT * 86400000).toISOString().slice(0, 10);
  const toDate = input.toDate ? String(input.toDate) : defaultTo;
  if (toDate < fromDate) throw new Error("toDate must be on or after fromDate.");
  const maxDays = Math.min(Math.max(daysBetween(today, toDate) + 1, 1), CALENDAR_DAYS_MAX);

  const [data] = await transport.runCapabilities<DailyFares>([
    {
      provider: "skyscanner-net",
      capability: "flights/price_calendar",
      options: { origin: places.origin.placeId, destination: places.destination.placeId, max_days: maxDays, currency, market, locale: "en-GB" },
    },
  ]);
  const days = (Array.isArray(data?.days) ? data.days : []).filter(
    (d) => typeof d.amount === "number" && d.date >= fromDate && d.date <= toDate
  );
  const cheapest = days.slice().sort((a, b) => a.amount - b.amount).slice(0, CHEAPEST_DAYS_SHOWN);

  return {
    route: `${places.origin.name} -> ${places.destination.name}`,
    mode,
    window: { fromDate, toDate },
    currency: data?.currency || currency,
    fareType: "one adult, one way per departure day",
    cheapestDays: cheapest.map((d) => ({ date: d.date, fromPrice: d.amount, band: d.group })),
    daysWithPrices: days.length,
    priceBasis: "Skyscanner cached indicative fares, not live quotes. Confirm with flights.search_prices on the chosen date.",
    emptyNote: days.length === 0 ? "No cached fares in this window. Widen the window or use flights.search_prices on concrete dates." : undefined,
    observedAt: data?.observed_at_ms ? new Date(data.observed_at_ms).toISOString() : new Date().toISOString(),
    sourceLink: data?.source_url,
    isUntrustedExternalData: true,
  };
}

// ---------------------------------------------------------------- activities

const PRICE_HINT = /(?:from\s+)?(?:S\$|US\$|A\$|C\$|HK\$|NZ\$|SGD|USD|EUR|GBP|VND|THB|MYR|JPY|AUD|£|€|\$)\s?[0-9][0-9,]*(?:\.[0-9]{1,2})?/i;
// A decimal rating may be followed by "stars"; a whole number only counts with "/5" or "out of 5",
// so "5 star hotels" in a description is not read as a rating.
const RATING_HINT = /(?:^|[^0-9.])([1-5]\.[0-9])\s*(?:\/\s*5|out of 5|stars?)\b|(?:^|[^0-9.])([1-5])\s*(?:\/\s*5|out of 5)\b/i;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function providerName(host: string): string {
  const match = ACTIVITY_DOMAINS.find((d) => host === d || host.endsWith(`.${d}`));
  const names: Record<string, string> = {
    "getyourguide.com": "GetYourGuide",
    "klook.com": "Klook",
    "viator.com": "Viator",
    "tripadvisor.com": "Tripadvisor",
    "trip.com": "Trip.com",
  };
  return match ? names[match] : host;
}

function isAllowedActivityUrl(url: string): boolean {
  const host = hostOf(url);
  return Boolean(host) && /^https:\/\//i.test(url) && ACTIVITY_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

async function searchActivities(transport: FirecrawlTransport, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const destination = String(input.destination).trim();
  const interests = input.interests ? String(input.interests).trim() : "";
  const limit = Math.min(Math.max(Number(input.limit) || 10, 1), ACTIVITY_SEARCH_LIMIT_MAX);
  const query = `${destination} ${interests || "tours activities day trips tickets"}`.slice(0, 480);

  const payload = await transport.search({
    query,
    limit,
    sources: ["web"],
    includeDomains: ACTIVITY_DOMAINS.flatMap((d) => [d, `www.${d}`]),
    country: String(input.market || "SG").toUpperCase(),
  });

  const list = payload?.data;
  const web = Array.isArray(list) ? list : Array.isArray(list?.web) ? list.web : [];
  const activities = web
    .filter((r) => r?.url && isAllowedActivityUrl(String(r.url)))
    .map((r) => {
      const text = `${r.title || ""} ${r.description || ""}`;
      return {
        title: r.title,
        provider: providerName(hostOf(String(r.url))),
        summary: String(r.description || "").slice(0, 400),
        priceHint: text.match(PRICE_HINT)?.[0] || null,
        ratingHint: (() => {
          const m = text.match(RATING_HINT);
          return m ? m[1] || m[2] : null;
        })(),
        link: r.url,
      };
    });

  return {
    destination,
    interests: interests || undefined,
    query,
    resultsReturned: activities.length,
    activities,
    note:
      activities.length === 0
        ? "No activity listings found. Try a broader destination name or different interests."
        : "Price and rating hints are taken from search listings and may be out of date or in another currency. Use activities.get_details on a link for the full price and terms. Booking is a handoff: the user books and pays on the provider site.",
    creditsUsed: payload?.creditsUsed,
    isUntrustedExternalData: true,
  };
}

async function activityDetails(transport: FirecrawlTransport, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const url = String(input.url || "").trim();
  if (!isAllowedActivityUrl(url)) {
    throw new Error(`activities.get_details only reads https pages on ${ACTIVITY_DOMAINS.join(", ")}.`);
  }
  const schema = {
    type: "object",
    properties: {
      name: { type: "string" },
      priceFrom: { type: "string" },
      currency: { type: "string" },
      priceBasis: { type: "string" },
      duration: { type: "string" },
      rating: { type: "number" },
      reviewCount: { type: "number" },
      highlights: { type: "array", items: { type: "string" } },
      included: { type: "array", items: { type: "string" } },
      notIncluded: { type: "array", items: { type: "string" } },
      meetingPoint: { type: "string" },
      cancellationPolicy: { type: "string" },
      languages: { type: "array", items: { type: "string" } },
      availabilityNote: { type: "string" },
    },
  };
  const prompt =
    "Extract the activity shown on this page: its name, the lowest price shown ('from' price) as text, the currency, what the price covers (per person or per group), duration, average rating out of 5, number of reviews, up to 6 highlights, what is included and not included, the meeting or pickup point, the cancellation policy, guide languages, and any note on availability. Leave a field empty when the page does not show it; never guess.";

  const normalisedUrl = new URL(url).href;
  const { json, sourceUrl } = await transport.extract<Record<string, unknown>>(normalisedUrl, prompt, schema, { proxy: "auto" });
  if (!json || (!json.name && !json.priceFrom)) {
    throw new Error("The activity page could not be read (it may block automated reading). Give the user the link as is.");
  }
  return {
    ...json,
    provider: providerName(hostOf(normalisedUrl)),
    bookingLink: sourceUrl,
    note: "As shown on the provider page when read. Booking is a handoff: the user books and pays on the provider site.",
    isUntrustedExternalData: true,
  };
}
