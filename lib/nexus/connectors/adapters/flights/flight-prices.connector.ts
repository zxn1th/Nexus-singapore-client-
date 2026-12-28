import { z } from "zod";
import { travelLinks } from "../handoff/affiliate-links";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";
import {
  AlexandriaCall,
  FirecrawlTransport,
  executeTravelDiscoveryTool,
  isTravelDiscoveryTool,
  travelDiscoveryTools,
} from "./travel-discovery";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

interface AlexandriaResponse<T> {
  data?: { alexandria?: { error?: { message?: string; code?: string }; data: T }[] };
}
interface ExtractResponse<T> {
  json?: T;
  data?: { json?: T; metadata?: { sourceURL?: string } };
}
interface GoogleFlightSegment {
  airline?: string;
  airline_name?: string;
  flight_number?: string;
  origin?: string;
  destination?: string;
  departure_local?: string;
  arrival_local?: string;
  aircraft?: string;
  duration_minutes?: number;
}
interface GoogleFlightResult {
  segments?: GoogleFlightSegment[];
  price?: { amount?: number; currency?: string };
  duration_minutes?: number;
  stops?: number;
  bags_included?: { carry_on?: boolean };
  cabin_matches_request?: boolean;
}
interface GoogleFlightSearch {
  flights?: GoogleFlightResult[];
  price_scope?: string;
  available_results?: number;
  notices?: unknown[];
  search_url?: string;
  baggage_policies?: unknown[];
  observed_at_ms?: number;
}
interface HotelResult {
  is_sold_out?: boolean;
  name?: string;
  display_location?: string;
  address?: string;
  star_rating?: number;
  review_score?: number;
  review_score_word?: string;
  review_count?: number;
  price?: { amount?: number; currency?: string };
  excluded_charges?: { amount?: number };
  free_cancellation?: boolean;
  no_prepayment?: boolean;
  is_sponsored?: boolean;
  url?: string;
}
interface HotelSearch {
  results?: HotelResult[];
  resolved_name?: string;
  resolved_location?: unknown;
  checkin?: string;
  checkout?: string;
  nights?: number;
  adults?: number;
  rooms?: number;
  sort_label?: string;
  total_results?: number;
  source_url?: string;
  observed_at_ms?: number;
}
interface RouteOverview {
  origin?: string;
  destination?: string;
  distance?: string;
  recommended?: string;
  options?: unknown[];
}
interface DatedTransport {
  route?: string;
  summary?: string;
  options?: (Record<string, unknown> & { price?: string })[];
}

/**
 * Flight prices connector: live Google Flights fares for any market, fetched through
 * Firecrawl's Alexandria data provider. No airline KYC or booking balance needed.
 * Booking is a handoff: every result carries a Google Flights deep link and the
 * airline's own site, the user completes payment there.
 */
export class FlightPricesConnector implements NexusConnector {
  readonly key = "flight_prices";
  readonly name = "Travel Prices (Flights, Hotels & Transport)";
  readonly category = "TRAVEL" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Live Google Flights fares, Booking.com hotel prices, and ground transport options worldwide (Rome2Rio) with bookable bus, train and transfer tickets across Asia (12Go), cheapest travel dates (Skyscanner), and tours and activities (GetYourGuide, Klook, Viator, Tripadvisor, Trip.com). Compare, then book via the links. Powered by Firecrawl.";
  readonly docsUrl = "https://docs.firecrawl.dev/features/alexandria";
  readonly iconKey = "flights";
  readonly supportsWebhooks = false;

  private static BASE_URL = "https://api.firecrawl.dev";
  private static DEFAULT_MARKET = "SG";
  private static DEFAULT_CURRENCY = "SGD";

  private getKey(credentials: Record<string, unknown>): string {
    const key = credentials.apiKey || credentials.token || credentials.firecrawlApiKey;
    if (!key) throw new Error("Firecrawl API key (fc-...) is required.");
    return String(key).trim();
  }

  private async postFirecrawl<T>(
    credentials: Record<string, unknown>,
    path: string,
    body: Record<string, unknown>,
    timeoutMs: number,
    errorCode: string
  ): Promise<T> {
    const res = await connectorFetch(`${FlightPricesConnector.BASE_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.getKey(credentials)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      timeoutMs,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ConnectorHttpError(res.status, errorCode, `Travel data request failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
    }
    return res.json();
  }

  /** Runs 1 to 10 Alexandria capabilities in one request; returns each capability's data in order. */
  private async runCapabilities<T>(
    credentials: Record<string, unknown>,
    calls: AlexandriaCall[],
    timeoutMs = 60000
  ): Promise<T[]> {
    const payload = await this.postFirecrawl<AlexandriaResponse<T>>(
      credentials,
      "/v2/scrape",
      { alexandria: calls.length === 1 ? calls[0] : calls },
      timeoutMs,
      "FLIGHT_PROVIDER_FAILED"
    );
    const entries = Array.isArray(payload?.data?.alexandria) ? payload.data.alexandria : [];
    if (entries.length < calls.length) throw new Error("Travel data provider returned no result.");
    return entries.slice(0, calls.length).map((entry) => {
      if (entry?.error) {
        throw new Error(`Travel data provider error: ${entry.error.message || entry.error.code || JSON.stringify(entry.error).slice(0, 200)}`);
      }
      return entry?.data;
    });
  }

  private async runCapability<T>(
    credentials: Record<string, unknown>,
    provider: string,
    capability: string,
    options: Record<string, unknown>,
    timeoutMs = 60000
  ): Promise<T> {
    const [data] = await this.runCapabilities<T>(credentials, [{ provider, capability, options }], timeoutMs);
    return data;
  }

  /**
   * Structured extraction from a public page through Firecrawl /v2/scrape (formats: json).
   */
  private async extractFromPage<T>(
    credentials: Record<string, unknown>,
    url: string,
    prompt: string,
    schema: Record<string, unknown>,
    extra: Record<string, unknown> = {},
    timeoutMs = 90000
  ): Promise<{ json: T; sourceUrl: string }> {
    const payload = await this.postFirecrawl<ExtractResponse<T>>(
      credentials,
      "/v2/scrape",
      { url, formats: [{ type: "json", prompt, schema }], onlyMainContent: true, ...extra },
      timeoutMs,
      "TRAVEL_PAGE_FAILED"
    );
    const json = payload?.data?.json ?? payload?.json;
    if (!json) throw new Error("Travel page returned no structured data.");
    return { json, sourceUrl: payload?.data?.metadata?.sourceURL || url };
  }

  private transportFor(credentials: Record<string, unknown>): FirecrawlTransport {
    return {
      runCapabilities: (calls) => this.runCapabilities(credentials, calls),
      search: (body) => this.postFirecrawl(credentials, "/v2/search", body, 60000, "ACTIVITY_SEARCH_FAILED"),
      extract: (url, prompt, schema, extra) => this.extractFromPage(credentials, url, prompt, schema, extra),
    };
  }

  private static slugify(place: string): string {
    return String(place)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  async testConnection(credentials: Record<string, unknown>): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      // Cheap credential check: a tiny web search costs ~1 credit and validates the key.
      const res = await connectorFetch(`${FlightPricesConnector.BASE_URL}/v2/search`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.getKey(credentials)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: "Changi airport", limit: 1, sources: ["web"] }),
        timeoutMs: 20000,
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Firecrawl verification returned HTTP ${res.status}`,
        };
      }

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "Firecrawl API key verified",
        latencyMs: Date.now() - startTime,
        message: "Verified Firecrawl access. Google Flights search costs about 5 Firecrawl credits per query.",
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
        key: "flights.search_prices",
        name: "Search Flight Prices",
        description:
          "Live Google Flights fares for a route and date, cheapest first, with airline, flight numbers, local departure and arrival times, duration, stops, and a Google Flights link to book. Prices default to SGD for the Singapore market. Use IATA codes (SIN, HAN, KUL). About 5 Firecrawl credits per call.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          origin: z.string().length(3).describe("Origin IATA airport code, e.g. SIN"),
          destination: z.string().length(3).describe("Destination IATA airport code, e.g. HAN"),
          departureDate: z.string().describe("Outbound date YYYY-MM-DD"),
          returnDate: z.string().optional().describe("Return date YYYY-MM-DD for a round trip (prices then show outbound starting prices)"),
          adults: z.number().int().min(1).max(9).default(1),
          children: z.number().int().min(0).max(8).default(0),
          cabinClass: z.enum(["economy", "premium_economy", "business", "first"]).default("economy"),
          maxStops: z.number().int().min(0).max(2).optional().describe("0 for non-stop only"),
          currency: z.string().length(3).default("SGD").describe("ISO currency for prices"),
          market: z.string().length(2).default("SG").describe("Two-letter sales market, e.g. SG"),
          limit: z.number().int().min(1).max(20).default(10).describe("Maximum results (max 20)"),
        }),
      },
      {
        key: "hotels.search_prices",
        name: "Search Hotel Prices",
        description:
          "Live Booking.com accommodation for a destination and dates: name, area, star rating, review score, total stay price (excluded taxes shown separately), free cancellation and pay-later flags, and a booking link. Destination is free text (city, district, landmark or hotel name) plus its ISO country code. Prices default to SGD. About 5 Firecrawl credits per call.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          destination: z.string().min(2).describe("Free-text destination, e.g. Hanoi Old Quarter, Kuala Lumpur, Marina Bay Sands"),
          countryCode: z.string().length(2).describe("ISO 3166-1 alpha-2 country of the destination, e.g. vn, my, sg"),
          checkIn: z.string().describe("Check-in date YYYY-MM-DD"),
          checkOut: z.string().describe("Check-out date YYYY-MM-DD"),
          adults: z.number().int().min(1).max(30).default(2),
          childrenAges: z.array(z.number().int().min(0).max(17)).optional().describe("One age per child"),
          rooms: z.number().int().min(1).max(30).default(1),
          currency: z.string().length(3).default("SGD").describe("ISO currency for prices"),
          sort: z.enum(["popularity", "price", "review_score_and_price", "class", "distance_from_search"]).default("review_score_and_price"),
          limit: z.number().int().min(1).max(25).default(10).describe("Maximum results (max 25)"),
        }),
      },
      {
        key: "transport.route_options",
        name: "Ground Transport Options (worldwide)",
        description:
          "How to travel between two places anywhere in the world: every mode (train, bus, rideshare, ferry, drive, fly, combinations) with operators, typical duration, price range and frequency, from Rome2Rio. Use for city-to-city legs such as Hanoi to Sapa or London to Edinburgh. Not a timetable; use transport.search_tickets_asia for dated bookable trips in Asia. About 5 Firecrawl credits per call.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          origin: z.string().min(2).describe("Origin city name, e.g. Hanoi (use the city, not the airport)"),
          destination: z.string().min(2).describe("Destination city name, e.g. Sapa"),
        }),
      },
      {
        key: "transport.search_tickets_asia",
        name: "Bus, Train & Transfer Tickets (Asia)",
        description:
          "Dated, bookable intercity trips across Asia from 12Go: sleeper buses, VIP cabins, limousine vans, trains, ferries and private transfers with operator, departure and arrival times, duration and price in USD, plus the booking link. Covers Vietnam, Thailand, Malaysia, Singapore, Indonesia, Philippines, Cambodia, Laos, India, Japan and more. About 5 Firecrawl credits per call.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          origin: z.string().min(2).describe("Origin CITY name only (not an airport or station), e.g. Hanoi"),
          destination: z.string().min(2).describe("Destination CITY name only, e.g. Sapa"),
          date: z.string().describe("Travel date YYYY-MM-DD"),
          travellers: z.number().int().min(1).max(9).default(1),
          limit: z.number().int().min(1).max(30).default(15).describe("Maximum trips to return, cheapest first"),
        }),
      },
      ...travelDiscoveryTools(),
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      if (isTravelDiscoveryTool(toolKey)) {
        const data = await executeTravelDiscoveryTool(toolKey, this.transportFor(context.credentials), input);
        return { success: true, status: "SUCCESS", data, fetchedAt: new Date().toISOString(), isLive: true };
      }

      switch (toolKey) {
        case "flights.search_prices": {
          const options: Record<string, unknown> = {
            origin: String(input.origin).toUpperCase(),
            destination: String(input.destination).toUpperCase(),
            departure_date: input.departureDate,
            adults: input.adults || 1,
            children: input.children || 0,
            cabin_class: input.cabinClass || "economy",
            currency: String(input.currency || FlightPricesConnector.DEFAULT_CURRENCY).toUpperCase(),
            market: String(input.market || FlightPricesConnector.DEFAULT_MARKET).toUpperCase(),
            limit: Math.min(Number(input.limit) || 10, 20),
          };
          if (input.returnDate) options.return_date = input.returnDate;
          if (typeof input.maxStops === "number") options.max_stops = input.maxStops;

          const data = await this.runCapability<GoogleFlightSearch>(context.credentials, "flights-google-com", "flights/search_flights", options);

          const flights = Array.isArray(data?.flights) ? data.flights : [];
          const offers = flights
            .map((f) => ({
              airline: Array.from(new Set((f.segments || []).map((s) => s.airline_name).filter(Boolean))).join(" + "),
              price: f.price?.amount,
              currency: f.price?.currency,
              durationMinutes: f.duration_minutes,
              stops: f.stops,
              departsLocal: f.segments?.[0]?.departure_local,
              arrivesLocal: f.segments?.[f.segments.length - 1]?.arrival_local,
              segments: (f.segments || []).map((s) => ({
                airline: s.airline_name,
                flightNumber: `${s.airline}${s.flight_number}`,
                from: s.origin,
                to: s.destination,
                departsLocal: s.departure_local,
                arrivesLocal: s.arrival_local,
                aircraft: s.aircraft,
                durationMinutes: s.duration_minutes,
              })),
              carryOnIncluded: f.bags_included?.carry_on,
              cabinMatchesRequest: f.cabin_matches_request,
            }))
            .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              route: `${options.origin} -> ${options.destination}`,
              departureDate: options.departure_date,
              returnDate: options.return_date,
              priceScope: data?.price_scope,
              currency: options.currency,
              market: options.market,
              resultsReturned: offers.length,
              resultsAvailable: data?.available_results,
              notices: data?.notices || [],
              bookingLink: data?.search_url,
              bookingNote:
                "Booking is not automated. Open bookingLink (Google Flights) or the airline's own site to buy; the user pays there.",
              baggagePolicies: data?.baggage_policies || [],
              observedAt: data?.observed_at_ms ? new Date(data.observed_at_ms).toISOString() : new Date().toISOString(),
              offers,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "hotels.search_prices": {
          const options: Record<string, unknown> = {
            query: String(input.destination),
            country_code: String(input.countryCode).toLowerCase(),
            checkin: input.checkIn,
            checkout: input.checkOut,
            adults: input.adults || 2,
            rooms: input.rooms || 1,
            currency: String(input.currency || FlightPricesConnector.DEFAULT_CURRENCY).toUpperCase(),
            sort: input.sort || "review_score_and_price",
            rows: Math.min(Number(input.limit) || 10, 25),
          };
          if (Array.isArray(input.childrenAges) && input.childrenAges.length > 0) options.children_ages = input.childrenAges;

          const data = await this.runCapability<HotelSearch>(context.credentials, "booking-com", "hotels/search", options);

          const results = Array.isArray(data?.results) ? data.results : [];
          const round2 = (v: unknown) => (typeof v === "number" ? Math.round(v * 100) / 100 : null);
          const stays = results
            .filter((r) => !r.is_sold_out)
            .map((r) => ({
              name: r.name,
              area: r.display_location,
              address: r.address,
              starRating: r.star_rating,
              reviewScore: r.review_score,
              reviewScoreWord: r.review_score_word,
              reviewCount: r.review_count,
              totalStayPrice: round2(r.price?.amount),
              currency: r.price?.currency,
              taxesAndChargesExcluded: round2(r.excluded_charges?.amount),
              freeCancellation: r.free_cancellation,
              noPrepayment: r.no_prepayment,
              sponsored: r.is_sponsored,
              bookingLink: r.url,
            }));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              destination: data?.resolved_name || input.destination,
              resolvedLocation: data?.resolved_location,
              checkIn: data?.checkin,
              checkOut: data?.checkout,
              nights: data?.nights,
              adults: data?.adults,
              rooms: data?.rooms,
              currency: options.currency,
              sort: data?.sort_label,
              totalResults: data?.total_results,
              resultsReturned: stays.length,
              searchLink: data?.source_url,
              bookingNote: "Booking is not automated. Open bookingLink on Booking.com to reserve; the user pays there.",
              partnerLinks: travelLinks({ destination: String(input.destination), kind: "stays", checkIn: typeof input.checkIn === "string" ? input.checkIn : undefined, checkOut: typeof input.checkOut === "string" ? input.checkOut : undefined, adults: typeof input.adults === "number" ? input.adults : undefined, rooms: typeof input.rooms === "number" ? input.rooms : undefined }),
              observedAt: data?.observed_at_ms ? new Date(data.observed_at_ms).toISOString() : new Date().toISOString(),
              stays,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "transport.route_options": {
          const origin = FlightPricesConnector.slugify(String(input.origin));
          const destination = FlightPricesConnector.slugify(String(input.destination));
          const url = `https://www.rome2rio.com/s/${encodeURIComponent(String(input.origin).trim().replace(/\s+/g, "-"))}/${encodeURIComponent(String(input.destination).trim().replace(/\s+/g, "-"))}`;
          const schema = {
            type: "object",
            properties: {
              origin: { type: "string" },
              destination: { type: "string" },
              distance: { type: "string" },
              recommended: { type: "string" },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    mode: { type: "string" },
                    operators: { type: "array", items: { type: "string" } },
                    duration: { type: "string" },
                    priceRange: { type: "string" },
                    frequency: { type: "string" },
                    description: { type: "string" },
                  },
                },
              },
            },
          };
          const prompt =
            "Extract every way to travel between the origin and destination shown: mode (train, bus, fly, drive, ferry, rideshare, combinations), operator names, typical duration, typical price range with currency, frequency, and a one-line description. Also extract the distance and the page's recommended option.";

          const { json, sourceUrl } = await this.extractFromPage<RouteOverview>(context.credentials, url, prompt, schema);
          const options = Array.isArray(json?.options) ? json.options : [];

          return {
            success: true,
            status: "SUCCESS",
            data: {
              origin: json?.origin || input.origin,
              destination: json?.destination || input.destination,
              distance: json?.distance,
              recommended: json?.recommended,
              optionCount: options.length,
              options,
              sourceLink: sourceUrl,
              note: "Overview from Rome2Rio. Price ranges are typical, not quotes. For dated bookable trips in Asia call transport.search_tickets_asia; elsewhere book on the operator's site.",
              unusedSlugs: { origin, destination },
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "transport.search_tickets_asia": {
          const origin = FlightPricesConnector.slugify(String(input.origin));
          const destination = FlightPricesConnector.slugify(String(input.destination));
          const travellers = Math.min(Math.max(Number(input.travellers) || 1, 1), 9);
          const url = `https://12go.asia/en/travel/${origin}/${destination}?date=${encodeURIComponent(String(input.date))}&people=${travellers}`;
          const schema = {
            type: "object",
            properties: {
              route: { type: "string" },
              date: { type: "string" },
              summary: { type: "string" },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    operator: { type: "string" },
                    vehicleType: { type: "string" },
                    departureTime: { type: "string" },
                    arrivalTime: { type: "string" },
                    duration: { type: "string" },
                    price: { type: "string" },
                    departurePoint: { type: "string" },
                    arrivalPoint: { type: "string" },
                    bookable: { type: "boolean" },
                  },
                },
              },
            },
          };
          const prompt =
            "Extract every transport option listed for the route and date: operator name, vehicle type (bus, sleeper bus, limousine van, train, ferry, private car), departure time, arrival time, duration, price with currency, departure point, arrival point, and whether it can be booked online. Also extract the page's overall summary of route options and typical price range.";

          const { json, sourceUrl } = await this.extractFromPage<DatedTransport>(context.credentials, url, prompt, schema);
          const parsePrice = (p: unknown) => {
            const m = String(p ?? "").replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?)/);
            return m ? parseFloat(m[1]) : Number.POSITIVE_INFINITY;
          };
          const options = (Array.isArray(json?.options) ? json.options : [])
            .slice()
            .sort((a, b) => parsePrice(a.price) - parsePrice(b.price))
            .slice(0, Math.min(Number(input.limit) || 15, 30));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              route: json?.route || `${input.origin} to ${input.destination}`,
              date: input.date,
              travellers,
              summary: json?.summary,
              tripsReturned: options.length,
              trips: options,
              bookingLink: sourceUrl,
              note:
                options.length === 0
                  ? "No trips found on 12Go for this route and date. The route may be outside 12Go's Asian coverage or the city names may not match; try transport.route_options."
                  : "Prices are as listed on 12Go (usually USD). Booking is a handoff: open bookingLink and the user pays there.",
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
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Travel Prices connector.` },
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
          message: errorMessage(err, "Flight prices error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
