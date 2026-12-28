import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch } from "../../core/http-client";
import {
  HandoffLink,
  TravelMode,
  cleanText,
  optionalText,
  citymapperUrl,
  googleMapsDirectionsUrl,
} from "../handoff/handoff-links";
import { errorMessage } from "@/lib/error-message";

const TFL_JOURNEY_URL = "https://api.tfl.gov.uk/Journey/JourneyResults";
const PHOTON_URL = "https://photon.komoot.io/api/";
const USER_AGENT = "NEXUS-AI-OS (https://nexusaios.space)";
const LONDON = { lat: 51.5072, lon: -0.1276 };
const GB_BOUNDS = { minLat: 49.8, maxLat: 60.9, minLon: -8.7, maxLon: 1.8 };
const MAX_JOURNEYS = 3;
const DEPART_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const LAT_LON = /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/;
const GB_HINT = /\b(london|england|scotland|wales|united kingdom|uk|britain|heathrow|gatwick|stansted|luton)\b/i;

const MAX_LABEL_LENGTH = 80;
const AIRPORT_WORD = /\b(airport|terminals?|t[1-5])\b/i;

// TfL's own free-text matching prefers hotels named after airports, so the
// London airports are pinned to their rail stations. Towns that share an
// airport's name (Luton, Stansted Mountfitchet, Gatwick Road) only match
// when the text says airport or terminal, or is the bare name.
const AIRPORT_PINS: Array<{ pattern: RegExp; bareName?: string; label: string; point: string }> = [
  { pattern: /\bheathrow\b.*\b(terminal|t)\s?5\b/i, label: "Heathrow Terminal 5", point: "51.4723,-0.4889" },
  { pattern: /\bheathrow\b.*\b(terminal|t)\s?4\b/i, label: "Heathrow Terminal 4", point: "51.4598,-0.4456" },
  { pattern: /\bheathrow\b/i, label: "Heathrow Terminals 2 & 3", point: "51.4713,-0.4525" },
  { pattern: /\bgatwick\b/i, bareName: "gatwick", label: "Gatwick Airport", point: "51.1564,-0.1611" },
  { pattern: /\bstansted\b/i, bareName: "stansted", label: "Stansted Airport", point: "51.8886,0.2610" },
  { pattern: /\bluton\b/i, bareName: "luton", label: "Luton Airport", point: "51.8798,-0.3763" },
  { pattern: /\blondon city airport\b/i, label: "London City Airport", point: "51.5036,0.0487" },
];

function airportPin(text: string) {
  return AIRPORT_PINS.find(
    (p) => p.pattern.test(text) && (!p.bareName || AIRPORT_WORD.test(text) || text.trim().toLowerCase() === p.bareName)
  );
}

interface ResolvedPoint {
  label: string;
  param: string;
}

function liveRoutesSupported(mode: TravelMode, ...texts: Array<string | undefined>): boolean {
  return mode === "transit" && texts.some((t) => t && GB_HINT.test(t));
}

function tflDateParams(departAt: string | undefined): string {
  if (!departAt) return "";
  const m = DEPART_AT.exec(departAt);
  if (!m) throw new Error("departAt must be local time as YYYY-MM-DDTHH:mm, e.g. 2026-12-10T15:00.");
  return `&date=${m[1]}${m[2]}${m[3]}&time=${m[4]}${m[5]}&timeIs=Departing`;
}

async function resolvePoint(text: string): Promise<ResolvedPoint> {
  if (LAT_LON.test(text)) return { label: text, param: text.replace(/\s/g, "") };
  const pin = airportPin(text);
  if (pin) return { label: pin.label, param: pin.point };

  try {
    const url = `${PHOTON_URL}?q=${encodeURIComponent(text)}&limit=1&lat=${LONDON.lat}&lon=${LONDON.lon}`;
    const res = await connectorFetch(url, { headers: { "User-Agent": USER_AGENT }, timeoutMs: 10000, maxRetries: 1 });
    if (res.ok) {
      const data: { features?: { geometry?: { coordinates?: number[] }; properties?: { name?: string; city?: string } }[] } = await res.json();
      const feature = data?.features?.[0];
      const [lon, lat] = feature?.geometry?.coordinates || [];
      const inGb =
        typeof lat === "number" && typeof lon === "number" &&
        lat >= GB_BOUNDS.minLat && lat <= GB_BOUNDS.maxLat && lon >= GB_BOUNDS.minLon && lon <= GB_BOUNDS.maxLon;
      if (inGb) {
        // OpenStreetMap names are user-edited: clean and cap them before they reach the agent.
        const name = optionalText([feature?.properties?.name, feature?.properties?.city].filter(Boolean).join(", "));
        return { label: name ? name.slice(0, MAX_LABEL_LENGTH) : text, param: `${lat.toFixed(5)},${lon.toFixed(5)}` };
      }
    }
  } catch (err) {
    console.warn(`[NEXUS Transit] Place lookup failed for "${text}": ${errorMessage(err, "") || err}`);
  }
  // Fall back to TfL's own matching.
  return { label: text, param: text };
}

interface JourneyDisambiguation {
  matchStatus?: string;
  disambiguationOptions?: { matchQuality?: number; parameterValue?: string }[];
}
interface JourneyResult {
  startDateTime?: string;
  arrivalDateTime?: string;
  duration?: number;
  fare?: { totalCost?: number };
  legs?: { mode?: { name?: string }; instruction?: { summary?: string }; duration?: number; departureTime?: string }[];
}
interface JourneyResponse {
  journeys?: JourneyResult[];
  fromLocationDisambiguation?: JourneyDisambiguation;
  toLocationDisambiguation?: JourneyDisambiguation;
}
function bestOption(disambiguation: JourneyDisambiguation): string | undefined {
  const options = disambiguation?.disambiguationOptions || [];
  const best = [...options].sort((a, b) => (b.matchQuality || 0) - (a.matchQuality || 0))[0];
  return best?.parameterValue;
}

function summariseJourneys(data: JourneyResponse | null) {
  return (data?.journeys || []).slice(0, MAX_JOURNEYS).map((j) => ({
    departs: j.startDateTime,
    arrives: j.arrivalDateTime,
    durationMinutes: j.duration,
    fareGBP: typeof j.fare?.totalCost === "number" ? j.fare.totalCost / 100 : null,
    legs: (j.legs || []).map((leg) => ({
      mode: leg.mode?.name,
      summary: leg.instruction?.summary,
      durationMinutes: leg.duration,
      departs: leg.departureTime,
    })),
  }));
}

async function fetchTflJourneys(from: ResolvedPoint, to: ResolvedPoint, dateParams: string) {
  let fromParam = from.param;
  let toParam = to.param;
  for (let attempt = 0; attempt < 2; attempt++) {
    const url = `${TFL_JOURNEY_URL}/${encodeURIComponent(fromParam)}/to/${encodeURIComponent(toParam)}?nationalSearch=true${dateParams}`;
    const res = await connectorFetch(url, { timeoutMs: 25000 });
    const body = (await res.json().catch(() => null)) as JourneyResponse | null;
    if (res.status === 300 && attempt === 0) {
      if (body?.fromLocationDisambiguation?.matchStatus === "list") fromParam = bestOption(body.fromLocationDisambiguation) || fromParam;
      if (body?.toLocationDisambiguation?.matchStatus === "list") toParam = bestOption(body.toLocationDisambiguation) || toParam;
      continue;
    }
    if (!res.ok) throw new Error(`Transport for London returned HTTP ${res.status}`);
    const journeys = summariseJourneys(body);
    if (journeys.length === 0) throw new Error("Transport for London found no journeys for these places");
    return journeys;
  }
  throw new Error("Transport for London could not match these places");
}

export class TransitConnector implements NexusConnector {
  readonly key = "transit_rail_maps";
  readonly name = "Transit & Maps (TfL, Google Maps, Citymapper)";
  readonly category = "TRAVEL" as const;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Public transport directions. Live routes, times and fares for London and Great Britain from Transport for London; Google Maps and Citymapper route links everywhere else.";
  readonly docsUrl = "https://api-portal.tfl.gov.uk/";
  readonly iconKey = "map-pin";
  readonly supportsWebhooks = false;

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    const start = Date.now();
    try {
      const res = await connectorFetch(`${TFL_JOURNEY_URL}/51.5007,-0.1246/to/51.5306,-0.1239`, { timeoutMs: 15000, maxRetries: 0 });
      return res.ok
        ? { success: true, status: "CONNECTED", accountIdentifier: "Transport for London (open data)", latencyMs: Date.now() - start, message: "Live London journey planner reachable." }
        : { success: false, status: "ERROR", latencyMs: Date.now() - start, error: `Transport for London returned HTTP ${res.status}` };
    } catch (err) {
      return { success: false, status: "ERROR", latencyMs: Date.now() - start, error: errorMessage(err, "") };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "transit.directions",
        name: "Get Public Transport Directions",
        description:
          "Directions between two places. For London and Great Britain it returns up to 3 live public transport journeys with each leg, times and the fare in GBP (Transport for London). Everywhere it returns Google Maps and Citymapper links. Use for airport to hotel, hotel to sights, and getting around a city.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          from: z.string().describe("Start: place, address, airport or 'lat,lon'"),
          to: z.string().describe("End: place, address, airport or 'lat,lon'"),
          city: z.string().optional().describe("City or country of the trip, e.g. 'London' or 'Singapore'"),
          departAt: z.string().optional().describe("Local departure time YYYY-MM-DDTHH:mm; omit for now"),
          mode: z.enum(["transit", "driving", "walking"]).optional().describe("Default transit"),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    _context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    if (toolKey !== "transit.directions") {
      return {
        success: false,
        status: "FAILED",
        error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by transit connector.` },
        fetchedAt,
        isLive: false,
      };
    }

    let from: string, to: string, dateParams: string;
    const city = optionalText(input?.city);
    const mode: TravelMode = input?.mode === "driving" || input?.mode === "walking" ? input.mode : "transit";
    try {
      from = cleanText(input?.from, "from");
      to = cleanText(input?.to, "to");
      dateParams = tflDateParams(optionalText(input?.departAt));
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "INVALID_INPUT", message: errorMessage(err, ""), recoverable: true },
        fetchedAt,
        isLive: false,
      };
    }

    const links: HandoffLink[] = [
      { provider: "Google Maps", url: googleMapsDirectionsUrl(to, from, mode), howToUse: "Route, times and live delays in Google Maps." },
      { provider: "Citymapper", url: citymapperUrl(to, from), howToUse: "Step-by-step public transport in supported cities." },
    ];

    let liveRoutes: unknown = null;
    let liveRoutesNote: string;
    if (!liveRoutesSupported(mode, city, from, to)) {
      liveRoutesNote =
        mode === "transit"
          ? "Live timetables are built in for London and Great Britain only. Use the Google Maps or Citymapper link for times and fares here."
          : "Use the Google Maps link for the route and travel time.";
    } else {
      try {
        const [fromPoint, toPoint] = await Promise.all([resolvePoint(from), resolvePoint(to)]);
        const journeys = await fetchTflJourneys(fromPoint, toPoint, dateParams);
        liveRoutes = { source: "Transport for London journey planner", from: fromPoint.label, to: toPoint.label, journeys };
        liveRoutesNote =
          "Live journeys from Transport for London. Fares are adult pay-as-you-go in GBP; fareGBP null means TfL does not price that route (e.g. Heathrow Express or some National Rail), so say the fare is shown by the operator. Times can change.";
      } catch (err) {
        liveRoutesNote = `${errorMessage(err, "Transport for London did not answer")}. Use the Google Maps or Citymapper link instead.`;
      }
    }

    return {
      success: true,
      status: "SUCCESS",
      data: { from, to, city: city ?? null, mode, liveRoutes, liveRoutesNote, links, isUntrustedExternalData: true },
      fetchedAt,
      isLive: liveRoutes !== null,
    };
  }
}
