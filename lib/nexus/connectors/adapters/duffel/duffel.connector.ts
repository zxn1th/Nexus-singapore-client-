import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";

/**
 * Duffel flights connector: live airline search and booking through the Duffel API.
 * Test tokens (duffel_test_...) return Duffel Airways sandbox offers; live tokens
 * return real airline inventory and real money moves on booking.
 */
export class DuffelFlightsConnector implements NexusConnector {
  readonly key = "duffel";
  readonly name = "Duffel Flights";
  readonly category = "TRAVEL" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Live flight search and booking across 300+ airlines via the Duffel API. Compare real fares, inspect offers, and book with explicit approval.";
  readonly docsUrl = "https://duffel.com/docs";
  readonly iconKey = "duffel";
  readonly supportsWebhooks = false;

  private static BASE_URL = "https://api.duffel.com";
  private static MAX_OFFERS = 15;

  private getToken(credentials: Record<string, any>): string {
    const token = credentials.apiKey || credentials.token || credentials.accessToken;
    if (!token) throw new Error("Duffel access token (duffel_test_... or duffel_live_...) is required.");
    return String(token).trim();
  }

  private getHeaders(credentials: Record<string, any>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.getToken(credentials)}`,
      "Duffel-Version": "v2",
      Accept: "application/json",
      "Content-Type": "application/json",
    };
  }

  private isLiveToken(credentials: Record<string, any>): boolean {
    return this.getToken(credentials).startsWith("duffel_live_");
  }

  async testConnection(credentials: Record<string, any>): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const headers = this.getHeaders(credentials);
      const res = await connectorFetch(`${DuffelFlightsConnector.BASE_URL}/air/airlines?limit=1`, { headers });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Duffel verification returned HTTP ${res.status}`,
        };
      }

      const mode = this.isLiveToken(credentials) ? "LIVE" : "TEST";
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `Duffel ${mode} mode`,
        latencyMs: Date.now() - startTime,
        message: `Verified Duffel API access (${mode} mode).`,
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
    const passengerSchema = z.object({
      givenName: z.string().describe("First name as on passport"),
      familyName: z.string().describe("Last name as on passport"),
      bornOn: z.string().describe("Date of birth YYYY-MM-DD"),
      gender: z.enum(["m", "f"]).describe("m or f"),
      title: z.enum(["mr", "ms", "mrs", "miss", "dr"]).default("mr"),
      email: z.string().describe("Contact email"),
      phoneNumber: z.string().describe("Contact phone in E.164 form, e.g. +6591234567"),
    });

    return [
      {
        key: "duffel.search_flights",
        name: "Search Flights",
        description:
          "Search live airline offers for a route and date. Returns up to 15 offers sorted by price with airline, total fare, duration and stops. Use IATA airport or city codes (SIN, HAN, KUL).",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          origin: z.string().length(3).describe("Origin IATA code, e.g. SIN"),
          destination: z.string().length(3).describe("Destination IATA code, e.g. HAN"),
          departureDate: z.string().describe("Outbound date YYYY-MM-DD"),
          returnDate: z.string().optional().describe("Return date YYYY-MM-DD for a round trip"),
          adults: z.number().int().min(1).max(9).default(1),
          cabinClass: z.enum(["economy", "premium_economy", "business", "first"]).default("economy"),
          maxConnections: z.number().int().min(0).max(2).optional().describe("0 for non-stop only"),
        }),
      },
      {
        key: "duffel.get_offer",
        name: "Get Flight Offer",
        description: "Fetch full details of one offer by ID: segments, baggage, fare conditions, expiry and total price.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          offerId: z.string().describe("Offer ID from duffel.search_flights (off_...)"),
        }),
      },
      {
        key: "duffel.book_flight",
        name: "Book Flight",
        description:
          "Book an offer and pay from the Duffel balance. FINANCIAL action: always returns APPROVAL_REQUIRED with a summary until the user explicitly confirms. Requires full passenger details.",
        actionClass: "FINANCIAL_WRITE",
        riskLevel: "CRITICAL",
        requiredScopes: [],
        inputSchema: z.object({
          offerId: z.string().describe("Offer ID to book (off_...)"),
          passengers: z.array(passengerSchema).min(1).max(9),
        }),
      },
      {
        key: "duffel.get_order",
        name: "Get Booking",
        description: "Retrieve a booking by order ID: booking reference, passengers, itinerary and payment status.",
        actionClass: "FINANCIAL_READ",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          orderId: z.string().describe("Order ID (ord_...)"),
        }),
      },
    ];
  }

  private summariseOffer(offer: any) {
    const slices = Array.isArray(offer.slices) ? offer.slices : [];
    const summarisedSlices = slices.map((s: any) => {
      const segments = Array.isArray(s.segments) ? s.segments : [];
      return {
        origin: s.origin?.iata_code,
        destination: s.destination?.iata_code,
        duration: s.duration,
        stops: Math.max(segments.length - 1, 0),
        segments: segments.map((seg: any) => ({
          carrier: seg.marketing_carrier?.name,
          carrierCode: seg.marketing_carrier?.iata_code,
          flightNumber: seg.marketing_carrier_flight_number,
          departsAt: seg.departing_at,
          arrivesAt: seg.arriving_at,
          from: seg.origin?.iata_code,
          to: seg.destination?.iata_code,
          aircraft: seg.aircraft?.name,
        })),
      };
    });
    return {
      offerId: offer.id,
      airline: offer.owner?.name,
      airlineCode: offer.owner?.iata_code,
      totalAmount: offer.total_amount,
      currency: offer.total_currency,
      expiresAt: offer.expires_at,
      liveMode: Boolean(offer.live_mode),
      slices: summarisedSlices,
      baggage: offer.passengers?.[0]?.baggages,
      conditions: offer.conditions,
      isUntrustedExternalData: true,
    };
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, any>
  ): Promise<ConnectorToolResult> {
    try {
      const headers = this.getHeaders(context.credentials);
      const base = DuffelFlightsConnector.BASE_URL;

      switch (toolKey) {
        case "duffel.search_flights": {
          const origin = String(input.origin).toUpperCase();
          const destination = String(input.destination).toUpperCase();
          const slices: any[] = [{ origin, destination, departure_date: input.departureDate }];
          if (input.returnDate) {
            slices.push({ origin: destination, destination: origin, departure_date: input.returnDate });
          }
          const passengers = Array.from({ length: Math.min(input.adults || 1, 9) }, () => ({ type: "adult" }));
          const body: any = { data: { slices, passengers, cabin_class: input.cabinClass || "economy" } };
          if (typeof input.maxConnections === "number") body.data.max_connections = input.maxConnections;

          const res = await connectorFetch(`${base}/air/offer_requests?return_offers=true&supplier_timeout=15000`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            timeoutMs: 30000,
          });
          if (!res.ok) {
            const text = await res.text().catch(() => "");
            throw new ConnectorHttpError(res.status, "DUFFEL_SEARCH_FAILED", `Flight search failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
          }

          const payload = (await res.json()) as any;
          const offers: any[] = Array.isArray(payload.data?.offers) ? payload.data.offers : [];
          const sorted = [...offers].sort((a, b) => parseFloat(a.total_amount) - parseFloat(b.total_amount));
          const top = sorted.slice(0, DuffelFlightsConnector.MAX_OFFERS).map((o) => this.summariseOffer(o));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              offerRequestId: payload.data?.id,
              liveMode: Boolean(payload.data?.live_mode),
              totalOffersFound: offers.length,
              returned: top.length,
              note: payload.data?.live_mode
                ? "Live airline inventory."
                : "TEST mode: offers are Duffel Airways sandbox data, not real flights.",
              offers: top,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "duffel.get_offer": {
          const res = await connectorFetch(`${base}/air/offers/${encodeURIComponent(input.offerId)}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Offer ${input.offerId} not found or expired.`);
          const payload = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: this.summariseOffer(payload.data || {}),
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "duffel.book_flight": {
          // Re-fetch the offer so the approval summary carries the current fare
          const offerRes = await connectorFetch(`${base}/air/offers/${encodeURIComponent(input.offerId)}`, { headers });
          if (!offerRes.ok) throw new ConnectorHttpError(offerRes.status, "NOT_FOUND", `Offer ${input.offerId} not found or expired.`);
          const offer = ((await offerRes.json()) as any).data;
          const summary = this.summariseOffer(offer);
          const liveMode = this.isLiveToken(context.credentials);
          const passengerNames = (input.passengers || []).map((p: any) => `${p.givenName} ${p.familyName}`);

          const preparedPayload = {
            action: "BOOK_FLIGHT",
            offerId: input.offerId,
            airline: summary.airline,
            totalAmount: summary.totalAmount,
            currency: summary.currency,
            passengers: passengerNames,
            liveMode,
            connectionId: context.connectionId,
          };

          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload,
              data: {
                message: liveMode
                  ? "Booking charges real money from your Duffel balance and requires explicit confirmation."
                  : "TEST mode booking (no real money) still requires explicit confirmation.",
                preparedSummary: `Book ${summary.airline} for ${passengerNames.join(", ")} at ${summary.totalAmount} ${summary.currency} (offer expires ${summary.expiresAt}).`,
                offer: summary,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const offerPassengers: any[] = Array.isArray(offer.passengers) ? offer.passengers : [];
          const passengers = (input.passengers || []).map((p: any, i: number) => ({
            id: offerPassengers[i]?.id,
            type: "adult",
            given_name: p.givenName,
            family_name: p.familyName,
            born_on: p.bornOn,
            gender: p.gender,
            title: p.title || "mr",
            email: p.email,
            phone_number: p.phoneNumber,
          }));

          const orderBody = {
            data: {
              type: "instant",
              selected_offers: [input.offerId],
              passengers,
              payments: [{ type: "balance", amount: offer.total_amount, currency: offer.total_currency }],
            },
          };

          const orderRes = await connectorFetch(`${base}/air/orders`, {
            method: "POST",
            headers,
            body: JSON.stringify(orderBody),
            timeoutMs: 60000,
          });
          if (!orderRes.ok) {
            const text = await orderRes.text().catch(() => "");
            throw new ConnectorHttpError(orderRes.status, "DUFFEL_BOOKING_FAILED", `Booking failed (HTTP ${orderRes.status}): ${text.slice(0, 300)}`);
          }
          const order = ((await orderRes.json()) as any).data;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              orderId: order.id,
              bookingReference: order.booking_reference,
              totalAmount: order.total_amount,
              currency: order.total_currency,
              liveMode: Boolean(order.live_mode),
              passengers: (order.passengers || []).map((p: any) => `${p.given_name} ${p.family_name}`),
              documents: order.documents,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "duffel.get_order": {
          const res = await connectorFetch(`${base}/air/orders/${encodeURIComponent(input.orderId)}`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Order ${input.orderId} not found.`);
          const order = ((await res.json()) as any).data;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              orderId: order.id,
              bookingReference: order.booking_reference,
              totalAmount: order.total_amount,
              currency: order.total_currency,
              paymentStatus: order.payment_status,
              liveMode: Boolean(order.live_mode),
              passengers: (order.passengers || []).map((p: any) => `${p.given_name} ${p.family_name}`),
              slices: this.summariseOffer(order).slices,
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
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Duffel connector.` },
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
          message: err.message || "Duffel error.",
          retryAfterMs: err.retryAfterMs,
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
