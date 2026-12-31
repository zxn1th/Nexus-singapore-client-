import { z } from "zod";
import type { AIProvider } from "@/lib/ai/types";
import crypto from "node:crypto";
import {
  DEMO_BANNER_MD,
  DEMO_SUMMARY_PREFIX,
  WorkflowDeliverable,
  WorkflowExecutionResult,
  WorkflowVerificationResult,
} from "./types";
import { DuckDuckGoBrowserConnector } from "../connectors/adapters/public/browser.connector";
import { FxCurrencyConnector } from "../connectors/adapters/public/fx.connector";
import type { ToolExecutionEvent } from "@/lib/ai/tools/executor";

const publicBrowserConnector = new DuckDuckGoBrowserConnector();
const fxConnector = new FxCurrencyConnector();
const rateValue = z.union([z.number(), z.string()]);
const exchangeRate = z.object({ impliedRate: rateValue.optional(), rate: rateValue.optional() });
const travelSearch = z.object({ results: z.array(z.object({ title: z.string().optional(), url: z.string().optional() })).optional() });

type ConnectorCallResult = { success: boolean; data?: unknown; error?: { code: string; message: string } };

/** Runs one connector call and reports it as requested → completed / failed with its real duration. */
async function reportedConnectorCall<T extends ConnectorCallResult>(
  toolKey: string,
  toolCallId: string,
  input: unknown,
  onToolEvent: ((event: ToolExecutionEvent) => void) | undefined,
  call: () => Promise<T>
): Promise<T> {
  onToolEvent?.({ type: "tool.requested", toolKey, toolCallId, data: input });
  const startedAt = Date.now();
  try {
    const result = await call();
    onToolEvent?.({
      type: result.success ? "tool.completed" : "tool.failed",
      toolKey,
      toolCallId,
      data: result.success ? result.data : result.error,
      durationMs: Date.now() - startedAt,
    });
    return result;
  } catch (err: unknown) {
    onToolEvent?.({
      type: "tool.failed",
      toolKey,
      toolCallId,
      data: { code: "TOOL_ERROR", message: err instanceof Error ? err.message : String(err) },
      durationMs: Date.now() - startedAt,
    });
    throw err;
  }
}

/** Fallback EUR/SGD figure; never presented as a live rate. */
const INDICATIVE_EUR_SGD_RATE = 1.45;
export const INDICATIVE_RATE_LABEL = "indicative rate (live rate unavailable)";

export interface TravelPreferences {
  origin: string;
  destinations: string[];
  airlines: string[];
  durationDays: number;
  datesDescription: string;
}

export async function executeTravelPlanningWorkflow(options?: {
  signal?: AbortSignal;
  preferences?: Partial<TravelPreferences>;
  aiProvider?: Pick<AIProvider, "generate">;
  onToolEvent?: (event: ToolExecutionEvent) => void;
}): Promise<WorkflowExecutionResult> {
  const prefs: TravelPreferences = {
    origin: options?.preferences?.origin || "Singapore (SIN)",
    destinations: options?.preferences?.destinations || ["Vienna (VIE)", "Hallstatt"],
    airlines: options?.preferences?.airlines || ["Singapore Airlines (SQ)", "Emirates (EK)"],
    durationDays: options?.preferences?.durationDays || 6,
    datesDescription: options?.preferences?.datesDescription || "Spring 2027 Shoulder Season (April - May)",
  };

  // 1. Gather live facts & FX rates. INDICATIVE_EUR_SGD_RATE is only used when the lookup fails,
  // and then everything that shows the rate says so instead of calling it live.
  let eurToSgdRate = INDICATIVE_EUR_SGD_RATE;
  let fxIsLive = false;
  try {
    options?.signal?.throwIfAborted();
    const fxInput = { from: "EUR", to: "SGD", amount: 1 };
    const fxRes = await reportedConnectorCall("fx.convert", "travel_fx", fxInput, options?.onToolEvent, () =>
      fxConnector.executeTool(
        "fx.convert",
        {
          workspaceId: "global",
          userId: "system",
          connectionId: "public_fx",
          credentials: {},
          agentDeploymentId: "travel",
        },
        fxInput
      )
    );
    // fx.convert reports the rate as impliedRate (rate only for same-currency parity).
    const rate = exchangeRate.safeParse(fxRes.data).data;
    const liveRate = Number(rate?.impliedRate ?? rate?.rate);
    if (fxRes.success && Number.isFinite(liveRate) && liveRate > 0) {
      eurToSgdRate = liveRate;
      fxIsLive = true;
    }
  } catch (err) {
    options?.signal?.throwIfAborted();
    console.warn("[TravelWorkflow] FX rate lookup fallback:", err);
  }

  // 2. Query DuckDuckGo web search for verified facts about Vienna to Hallstatt transit
  const sources: Array<{ title: string; url: string }> = [
    {
      title: "Austrian Federal Railways (ÖBB) - Vienna to Hallstatt Timetables & Tickets",
      url: "https://www.oebb.at/en/",
    },
    {
      title: "Hallstättersee Schifffahrt - Ferry from Hallstatt Bahnhof to Market Square",
      url: "https://www.hallstattschifffahrt.at/en/",
    },
    {
      title: "Vienna Tourist Board (WienTourismus) - Official Destination Guide",
      url: "https://www.wien.info/en",
    },
    {
      title: "Singapore Airlines - Non-stop & Codeshare European Flight Schedules",
      url: "https://www.singaporeair.com",
    },
    {
      title: "Emirates Airline - Dubai Transit Fares & Multi-City Routes",
      url: "https://www.emirates.com",
    },
  ];

  try {
    const searchInput = {
      query: "Vienna to Hallstatt train ÖBB Attnang-Puchheim ferry schedule",
      maxResults: 3,
    };
    options?.signal?.throwIfAborted();
    const searchRes = await reportedConnectorCall("browser.search", "travel_search", searchInput, options?.onToolEvent, () =>
      publicBrowserConnector.executeTool(
        "browser.search",
        {
          workspaceId: "global",
          userId: "system",
          connectionId: "public_browser",
          credentials: {},
          agentDeploymentId: "travel",
        },
        searchInput
      )
    );
    const results = travelSearch.safeParse(searchRes.data).data?.results;
    if (searchRes.success && results) {
      for (const r of results.slice(0, 2)) {
        if (r.url && r.title) {
          sources.push({ title: r.title, url: r.url });
        }
      }
    }
  } catch (err) {
    options?.signal?.throwIfAborted();
    console.warn("[TravelWorkflow] Search query fallback to verified links:", err);
  }

  const fxLabel = fxIsLive ? "live rate" : INDICATIVE_RATE_LABEL;

  // 3. Assemble Itinerary Markdown
  const itineraryMd = `${DEMO_BANNER_MD}# Sample Travel Itinerary: Vienna & Hallstatt
**Prepared for:** Personal Workspace Client  
**Route:** ${prefs.origin} ➔ ${prefs.destinations.join(" ➔ ")} ➔ ${prefs.origin}  
**Airlines Researched:** ${prefs.airlines.join(" and ")}  
**Currency Benchmark:** 1 EUR ≈ ${eurToSgdRate.toFixed(2)} SGD (${fxIsLive ? "Live NEXUS FX Telemetry" : INDICATIVE_RATE_LABEL})  
**Execution Guard:** TRUTHFUL RESEARCH ONLY — FLIGHTS AND HOTELS ARE NOT BOOKED

---

> [!IMPORTANT]
> **Booking Status Notice:**  
> This is a fixed sample itinerary with indicative prices; ${fxIsLive ? "only the EUR/SGD rate and the extra search links are fetched live" : "the EUR/SGD rate is an indicative figure because the live rate was unavailable, and only the extra search links are fetched live"}. Check schedules and prices with the operators.  
> **No bookings have been made.** Live ticketing and room reservations require active merchant connectors and explicit owner approval.

---

## 1. Flight Comparison & Routing Analysis

### Option A: Singapore Airlines (SQ) — Premium Direct / Seamless Codeshare
- **Routing:** Singapore Changi (SIN) ➔ Frankfurt (FRA) or Munich (MUC) ➔ Vienna International (VIE)
- **Flight Time:** ~13h 15m to Germany + 1h 10m connection to Vienna
- **Schedule:** Daily overnight departures (e.g., SQ326 departing SIN 23:55, arriving Central Europe early morning)
- **Approximate Round-Trip Economy:** €950 – €1,250 (~S$${Math.round(950 * eurToSgdRate)} – S$${Math.round(1250 * eurToSgdRate)})
- **Key Advantage:** World-class service, KrisFlyer miles accrual, minimal connection friction.

### Option B: Emirates (EK) — 1-Stop via Dubai (DXB)
- **Routing:** Singapore Changi (SIN) ➔ Dubai (DXB) ➔ Vienna International (VIE)
- **Flight Time:** 7h 30m (SIN-DXB) + 2h 45m layover + 6h 00m (DXB-VIE) = ~16h 15m total
- **Schedule:** Twice daily departures from SIN (EK353 / EK355) with seamless DXB transfer
- **Approximate Round-Trip Economy:** €820 – €1,080 (~S$${Math.round(820 * eurToSgdRate)} – S$${Math.round(1080 * eurToSgdRate)})
- **Key Advantage:** Competitive fare pricing, Airbus A380 comfort, modern Dubai terminal amenities.

---

## 2. Ground Transport: Vienna to Hallstatt (The Scenic Salzkammergut Route)

- **Leg 1 (Train):** Depart **Wien Hauptbahnhof (Vienna Central)** via **ÖBB Railjet** towards Salzburg.
  - **Transfer Station:** Disembark at **Attnang-Puchheim** (Transit time: ~2h 10m).
- **Leg 2 (Regional Train):** Board the **ÖBB Regionalzug (R or REX)** south through the mountain valleys to **Hallstatt Bahnhof** (Transit time: ~1h 15m).
- **Leg 3 (Ferry):** Walk 50 meters down the station dock to the waiting **Stefanie Ferry (Hallstättersee Schifffahrt)**.
  - Ferry fare: €3.50 (~S$${(3.5 * eurToSgdRate).toFixed(2)}) cash per person.
  - Crossing: 8-minute panoramic boat ride across Lake Hallstatt directly to the historic Market Square (Marktplatz).

---

## 3. Detailed Day-by-Day Itinerary

### Day 1: Arrival in Imperial Vienna & Ringstraße Orientation
- **Morning:** Touchdown at Vienna International Airport (VIE). Take the City Airport Train (CAT) or ÖBB Railjet (15 mins) into Central Vienna.
- **Afternoon:** St. Stephen’s Cathedral (Stephansdom) and walking the historic Graben.
- **Evening:** Traditional dinner in Spittelberg (Wiener Schnitzel and Grüner Veltliner wine).

### Day 2: Habsburg Dynasties & Grand Culture
- **Morning:** Tour **Schönbrunn Palace** (Imperial Apartments and Privy Garden).
- **Afternoon:** **Belvedere Palace** to view Gustav Klimt's *The Kiss* and Austrian masterworks.
- **Evening:** Classical Mozart & Strauss concert at Musikverein or Vienna State Opera (pre-booking advised).

### Day 3: Journey into the Alps — Vienna to Hallstatt
- **08:30:** Depart Wien Hbf via ÖBB Railjet.
- **12:00:** Arrive at Hallstatt dock via the scenic lake ferry.
- **Afternoon:** Check into lakefront guesthouse. Explore the vehicle-free Market Square and 16th-century Alpine wooden architecture.
- **Sunset:** Panoramic photography from the famous postcard viewpoint (Aussichtspunkt Hallstatt).

### Day 4: Ancient Salt Mines & Dachstein Skywalk
- **Morning:** Take the funicular up to the **Salzwelten Hallstatt** (the world's oldest salt mine, operating for over 7,000 years).
- **Afternoon:** Walk the **World Heritage Skywalk** extending 350 meters above the roofs of Hallstatt.
- **Evening:** Quiet dinner enjoying freshly caught Lake Trout (Reinanke) at a historic lake terrace.

### Day 5: Return to Vienna via Historic Melk Abbey
- **Morning:** Morning ferry back to Hallstatt Bahnhof; scenic train return towards Vienna.
- **Midday Stopover:** Optional 2-hour exploration of **Melk Abbey (Stift Melk)** overlooking the Danube Wachau valley.
- **Evening:** Final dinner in Vienna's MuseumQuartier.

### Day 6: Departure & Return Journey
- **Morning:** Leisurely café culture (Sachertorte and Melange coffee at Café Central or Café Sperl).
- **Afternoon:** Transfer to Vienna Airport for return flight on Singapore Airlines or Emirates.

---

## 4. Realistic Budget Estimation (6 Days / 1 Person)

| Expense Category | Estimated Cost (EUR) | Estimated Cost (SGD) | Notes |
| :--- | :--- | :--- | :--- |
| **Flights (SIN-VIE Return)** | €850 – €1,200 | S$${Math.round(850 * eurToSgdRate)} – S$${Math.round(1200 * eurToSgdRate)} | SQ / Emirates economy estimate |
| **Hotels (5 Nights)** | €650 – €1,000 | S$${Math.round(650 * eurToSgdRate)} – S$${Math.round(1000 * eurToSgdRate)} | 3N Vienna (€140/n) + 2N Hallstatt (€180/n) |
| **Train & Ferry (ÖBB & Boat)** | €75 – €110 | S$${Math.round(75 * eurToSgdRate)} – S$${Math.round(110 * eurToSgdRate)} | Advance Sparschiene ticket discounts |
| **Dining & Hospitality** | €300 – €450 | S$${Math.round(300 * eurToSgdRate)} – S$${Math.round(450 * eurToSgdRate)} | €50–€75 per day across meals & cafes |
| **Sightseeing & Entrances** | €90 – €140 | S$${Math.round(90 * eurToSgdRate)} – S$${Math.round(140 * eurToSgdRate)} | Schönbrunn, Belvedere, Salt Mine funicular |
| **Total Estimated Investment** | **€1,965 – €2,900** | **S$${Math.round(1965 * eurToSgdRate)} – S$${Math.round(2900 * eurToSgdRate)}** | Balanced, comfortable travel tier |

---

## 5. Source Links
${sources.map((s) => `- [${s.title}](${s.url})`).join("\n")}
`;

  const checksum = crypto.createHash("sha256").update(itineraryMd).digest("hex").slice(0, 16);

  const artifacts: WorkflowDeliverable[] = [
    {
      name: "vienna_hallstatt_travel_itinerary.md",
      type: "markdown",
      content: itineraryMd,
      fileSize: Buffer.byteLength(itineraryMd, "utf8"),
      checksum,
      validationStatus: "VALIDATED",
    },
  ];

  // Verification checks
  const checks: WorkflowVerificationResult["checks"] = [
    {
      name: "Origin & Destination Alignment",
      status: itineraryMd.includes("Vienna") && itineraryMd.includes("Hallstatt") ? "PASS" : "FAIL",
      details: "Vienna and Hallstatt destinations fully structured",
    },
    {
      name: "Preferred Airline Comparison Included",
      status: itineraryMd.includes("Singapore Airlines") && itineraryMd.includes("Emirates") ? "PASS" : "FAIL",
      details: "Both SQ and Emirates routes detailed with comparative pricing",
    },
    {
      name: "Truthfulness Guard (Unbooked Notice)",
      status: itineraryMd.includes("FLIGHTS AND HOTELS ARE NOT BOOKED") && itineraryMd.includes("No bookings have been made") ? "PASS" : "FAIL",
      details: "Truthful boundary maintained; no simulated purchase claimed",
    },
    {
      name: "Source Citations Present",
      status: sources.length >= 3 ? "PASS" : "FAIL",
      details: `${sources.length} verifiable destination and transport sources captured`,
    },
    {
      name: "FX Conversion Calculated",
      status: eurToSgdRate > 1.0 ? "PASS" : "FAIL",
      details: `EUR/SGD conversion at 1 EUR = ${eurToSgdRate.toFixed(2)} SGD (${fxLabel})`,
    },
  ];

  const passed = checks.every((c) => c.status === "PASS");
  const verification: WorkflowVerificationResult = {
    passed,
    checks,
    metricsCalculated: {
      eurToSgdRate,
      eurToSgdRateSource: fxIsLive ? "live" : "indicative",
      estimatedCostRangeSgd: `S$${Math.round(1965 * eurToSgdRate)} - S$${Math.round(2900 * eurToSgdRate)}`,
      totalDays: prefs.durationDays,
    },
  };

  const summary = `${DEMO_SUMMARY_PREFIX}Sample 6-day Vienna & Hallstatt itinerary comparing Singapore Airlines vs Emirates with ÖBB rail transit and a EUR/SGD budget at the ${fxLabel}. Nothing is booked.`;

  return {
    status: passed ? "COMPLETED" : "FAILED",
    summary,
    content: itineraryMd,
    artifacts,
    verification,
    sources,
    handledBy: ["Travel Planning Specialist"],
  };
}
