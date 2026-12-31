import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
  OAuthTokenResult,
} from "../../core/types";
import { confirmedReceipt, connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { GoogleAuthHelper } from "./google-auth";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const listEventsInput = z.object({
  timeMin: z.string().optional().describe("ISO datetime string for start of window (default: now)"),
  timeMax: z.string().optional().describe("ISO datetime string for end of window (default: 7 days from now)"),
  query: z.string().optional().describe("Free text search terms to filter events"),
  maxResults: z.number().int().min(1).max(50).default(20),
});

const getEventInput = z.object({
  eventId: z.string().describe("Google Calendar event ID"),
});

const findFreeTimeInput = z.object({
  startDate: z.iso.date().describe("Start date YYYY-MM-DD"),
  endDate: z.iso.date().describe("End date YYYY-MM-DD"),
  durationMinutes: z.number().int().min(15).max(240).default(60),
  timeZone: z.string().default("Asia/Singapore"),
});

const createEventInput = z.object({
  summary: z.string().describe("Event title"),
  startDateTime: z.string().describe("ISO 8601 start datetime (e.g. 2026-10-15T14:00:00+08:00)"),
  endDateTime: z.string().describe("ISO 8601 end datetime (e.g. 2026-10-15T15:00:00+08:00)"),
  description: z.string().optional().describe("Event notes or agenda"),
  location: z.string().optional().describe("Location or meeting link"),
  attendees: z.array(z.string().email()).optional().describe("List of attendee email addresses"),
  timeZone: z.string().default("Asia/Singapore"),
});

const deleteEventInput = z.object({
  eventId: z.string().describe("ID of the event to delete"),
});

const calendarInfo = z.object({ id: z.string(), summary: z.string().optional(), timeZone: z.string().optional() });
const eventTime = z.object({ dateTime: z.string().optional(), date: z.string().optional(), timeZone: z.string().optional() });
const calendarEvent = z.object({
  id: z.string(),
  summary: z.string().optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  status: z.string().optional(),
  start: eventTime.optional(),
  end: eventTime.optional(),
  attendees: z.array(z.object({ email: z.string().optional(), responseStatus: z.string().optional() })).optional(),
  htmlLink: z.string().optional(),
});
const eventList = z.object({ items: z.array(calendarEvent).optional(), timeZone: z.string().optional() });

export class GoogleCalendarConnector implements NexusConnector {
  readonly key = "google_calendar";
  readonly name = "Google Calendar";
  readonly category = "PRODUCTIVITY" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Real schedule and availability engine. Find open meeting slots, inspect upcoming events, and coordinate calendars in Singapore time.";
  readonly docsUrl = "https://developers.google.com/calendar/api";
  readonly iconKey = "calendar";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://www.googleapis.com/calendar/v3/calendars/primary";

  private static SCOPES = [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/userinfo.email",
  ];

  async getAuthorizationUrl(params: {
    state: string;
    redirectUri: string;
    scopes?: string[];
  }): Promise<string> {
    return GoogleAuthHelper.getAuthorizationUrl({
      state: params.state,
      redirectUri: params.redirectUri,
      scopes: params.scopes && params.scopes.length > 0 ? params.scopes : GoogleCalendarConnector.SCOPES,
    });
  }

  async handleOAuthCallback(params: {
    code: string;
    redirectUri: string;
    state?: string;
  }): Promise<OAuthTokenResult> {
    const tokens = await GoogleAuthHelper.exchangeCode(params);
    let accountIdentifier: string | undefined;

    try {
      const calRes = await connectorFetch(GoogleCalendarConnector.BASE_URL, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      if (calRes.ok) {
        const cal = calendarInfo.parse(await calRes.json());
        accountIdentifier = cal.id;
      }
    } catch {
      // Fallback
    }

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: tokens.expiresIn,
      scopes: tokens.scopes,
      accountIdentifier,
    };
  }

  async refreshCredentials(credentials: Record<string, unknown>): Promise<OAuthTokenResult> {
    if (typeof credentials.refreshToken !== "string" || !credentials.refreshToken) {
      throw new Error("No refresh token available for Google Calendar connection.");
    }
    const refreshed = await GoogleAuthHelper.refreshAccessToken(credentials.refreshToken);
    return {
      accessToken: refreshed.accessToken,
      refreshToken: credentials.refreshToken,
      expiresIn: refreshed.expiresIn,
    };
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const res = await connectorFetch(GoogleCalendarConnector.BASE_URL, {
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Google Calendar verification returned HTTP ${res.status}`,
        };
      }

      const cal = calendarInfo.parse(await res.json());
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: cal.id,
        latencyMs: Date.now() - startTime,
        message: `Connected calendar: ${cal.summary || cal.id} (${cal.timeZone || "Asia/Singapore"}).`,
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
        key: "calendar.list_events",
        name: "List Calendar Events",
        description:
          "Retrieve events from primary calendar within a time window. Defaults to Asia/Singapore timezone.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
        inputSchema: listEventsInput,
      },
      {
        key: "calendar.get_event",
        name: "Get Calendar Event",
        description: "Fetch full details of a specific calendar event by ID.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
        inputSchema: getEventInput,
      },
      {
        key: "calendar.find_free_time",
        name: "Find Free Meeting Slots",
        description:
          "Inspect calendar busy times and calculate available 30-min or 60-min meeting slots during business hours (09:00 - 18:00 SGT).",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.readonly"],
        inputSchema: findFreeTimeInput,
      },
      {
        key: "calendar.create_event",
        name: "Create Calendar Event",
        description:
          "Schedule an event on the user's primary calendar. WRITE action: creates event with timezone Asia/Singapore by default.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.events"],
        inputSchema: createEventInput,
        // Inviting attendees emails them, so that needs the user's approval; a private event does not.
        approvalWhen: (input) => Array.isArray(input?.attendees) && input.attendees.length > 0,
      },
      {
        key: "calendar.delete_event",
        name: "Delete Calendar Event",
        description: "Cancel and remove an event from primary calendar. High risk: requires approval in production.",
        actionClass: "DELETE_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["https://www.googleapis.com/auth/calendar.events"],
        inputSchema: deleteEventInput,
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    const token = context.credentials.accessToken;
    if (typeof token !== "string" || !token) {
      return {
        success: false,
        status: "FAILED",
        error: { code: "AUTH_MISSING", message: "No access token in connection." },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    try {
      switch (toolKey) {
        case "calendar.list_events": {
          const now = new Date();
          const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
          const { timeMin, timeMax, maxResults, query } = listEventsInput.parse(input);

          const url = new URL(`${GoogleCalendarConnector.BASE_URL}/events`);
          url.searchParams.set("timeMin", timeMin || now.toISOString());
          url.searchParams.set("timeMax", timeMax || in7Days.toISOString());
          url.searchParams.set("singleEvents", "true");
          url.searchParams.set("orderBy", "startTime");
          url.searchParams.set("maxResults", String(maxResults));
          if (query) url.searchParams.set("q", query);

          const res = await connectorFetch(url.toString(), {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "CALENDAR_FETCH_FAILED", "Failed to retrieve calendar events.");
          }

          const data = eventList.parse(await res.json());
          const normalized = (data.items || []).map((e) => ({
            id: e.id,
            summary: e.summary || "(No title)",
            start: e.start?.dateTime || e.start?.date,
            end: e.end?.dateTime || e.end?.date,
            timeZone: e.start?.timeZone || "Asia/Singapore",
            location: e.location || null,
            status: e.status,
            attendeesCount: e.attendees?.length || 0,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              timeZone: data.timeZone || "Asia/Singapore",
              eventsCount: normalized.length,
              events: normalized,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "calendar.get_event": {
          const { eventId } = getEventInput.parse(input);
          const res = await connectorFetch(
            `${GoogleCalendarConnector.BASE_URL}/events/${encodeURIComponent(eventId)}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "NOT_FOUND", `Event ${eventId} not found.`);
          }

          const e = calendarEvent.parse(await res.json());
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: e.id,
              summary: e.summary,
              description: e.description,
              start: e.start?.dateTime || e.start?.date,
              end: e.end?.dateTime || e.end?.date,
              location: e.location,
              attendees: (e.attendees || []).map((a) => ({ email: a.email, responseStatus: a.responseStatus })),
              htmlLink: e.htmlLink,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "calendar.find_free_time": {
          const { startDate, endDate, durationMinutes, timeZone } = findFreeTimeInput.parse(input);
          // List events in that range to compute open slots
          const startIso = `${startDate}T00:00:00+08:00`;
          const endIso = `${endDate}T23:59:59+08:00`;

          const url = new URL(`${GoogleCalendarConnector.BASE_URL}/events`);
          url.searchParams.set("timeMin", startIso);
          url.searchParams.set("timeMax", endIso);
          url.searchParams.set("singleEvents", "true");
          url.searchParams.set("orderBy", "startTime");

          const res = await connectorFetch(url.toString(), {
            headers: { Authorization: `Bearer ${token}` },
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "CALENDAR_BUSY_FAILED", "Failed to calculate free time.");
          }

          const data = eventList.parse(await res.json());
          const busyIntervals = (data.items || []).filter((event) => event.status !== "cancelled").map((event) => {
            const start = Date.parse(event.start?.dateTime || event.start?.date || "");
            const end = Date.parse(event.end?.dateTime || event.end?.date || "");
            if (!Number.isFinite(start) || !Number.isFinite(end)) {
              throw new Error("Google Calendar returned an event without valid start and end times.");
            }
            return { start, end };
          });

          // Compute business hour slots (09:00 - 18:00 SGT)
          const freeSlots: Array<{ start: string; end: string; durationMinutes: number }> = [];
          const cur = new Date(startDate);
          const end = new Date(endDate);
          const durationMs = (durationMinutes) * 60 * 1000;

          while (cur <= end) {
            const dateStr = cur.toISOString().split("T")[0];
            // Day window: 09:00 to 18:00 SGT (+08:00)
            const dayStartMs = new Date(`${dateStr}T09:00:00+08:00`).getTime();
            const dayEndMs = new Date(`${dateStr}T18:00:00+08:00`).getTime();

            let slotStart = dayStartMs;
            while (slotStart + durationMs <= dayEndMs) {
              const slotEnd = slotStart + durationMs;
              const overlaps = busyIntervals.some(
                (b) => slotStart < b.end && slotEnd > b.start
              );
              if (!overlaps) {
                freeSlots.push({
                  start: new Date(slotStart).toISOString(),
                  end: new Date(slotEnd).toISOString(),
                  durationMinutes,
                });
                if (freeSlots.length >= 10) break; // Limit suggestions
              }
              // Advance 30 mins
              slotStart += 30 * 60 * 1000;
            }

            if (freeSlots.length >= 10) break;
            cur.setDate(cur.getDate() + 1);
          }

          return {
            success: true,
            status: "SUCCESS",
            data: {
              timeZone,
              freeSlotsCount: freeSlots.length,
              availableSlots: freeSlots,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "calendar.create_event": {
          const event = createEventInput.parse(input);
          const body = {
            summary: event.summary,
            description: event.description,
            location: event.location,
            start: { dateTime: event.startDateTime, timeZone: event.timeZone },
            end: { dateTime: event.endDateTime, timeZone: event.timeZone },
            attendees: event.attendees?.length ? event.attendees.map((email) => ({ email })) : undefined,
          };

          const res = await connectorFetch(`${GoogleCalendarConnector.BASE_URL}/events`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "CREATE_EVENT_FAILED", "Failed to create event.");
          }

          const created = await confirmedReceipt(res, calendarEvent.extend({ id: z.string().trim().min(1) }), "Google Calendar");
          return {
            success: true,
            status: "SUCCESS",
            data: {
              eventId: created.id,
              summary: created.summary,
              start: created.start?.dateTime,
              end: created.end?.dateTime,
              htmlLink: created.htmlLink,
              status: "CREATED",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "calendar.delete_event": {
          const { eventId } = deleteEventInput.parse(input);
          if (input.__nexus_approved !== true) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "DELETE_CALENDAR_EVENT",
                eventId,
                connectionId: context.connectionId,
              },
              data: {
                message: "Deleting calendar events requires explicit confirmation.",
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const res = await connectorFetch(
            `${GoogleCalendarConnector.BASE_URL}/events/${encodeURIComponent(eventId)}`,
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` },
            }
          );

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "DELETE_EVENT_FAILED", "Failed to delete event.");
          }

          return {
            success: true,
            status: "SUCCESS",
            data: { eventId, status: "DELETED" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Calendar connector.` },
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
          message: errorMessage(err, "Google Calendar error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
