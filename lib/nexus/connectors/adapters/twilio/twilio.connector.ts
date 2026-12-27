import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";

export class TwilioConnector implements NexusConnector {
  readonly key = "twilio";
  readonly name = "Twilio Communications";
  readonly category = "COMMUNICATION" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Telephony and carrier SMS messaging. Inspect delivery logs, track sent dispatches, and trigger customer SMS notifications.";
  readonly docsUrl = "https://console.twilio.com";
  readonly iconKey = "twilio";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.twilio.com/2010-04-01";

  private getAuthCredentials(credentials: Record<string, any>, config?: Record<string, any>) {
    const accountSid = config?.accountSid || credentials.accountSid || credentials.apiKey;
    const authToken = credentials.authToken || credentials.secretKey || credentials.token;
    if (!accountSid || !authToken) {
      throw new Error("Twilio Account SID and Auth Token are required.");
    }
    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    return { accountSid, basicAuth };
  }

  async testConnection(
    credentials: Record<string, any>,
    config?: Record<string, any>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const { accountSid, basicAuth } = this.getAuthCredentials(credentials, config);
      const res = await connectorFetch(`${TwilioConnector.BASE_URL}/Accounts/${accountSid}.json`, {
        headers: { Authorization: `Basic ${basicAuth}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Twilio check returned HTTP ${res.status}`,
        };
      }

      const acc = (await res.json()) as any;
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `${acc.friendly_name || accountSid} (${acc.status})`,
        latencyMs: Date.now() - startTime,
        message: `Verified Twilio account '${acc.friendly_name}' (SID: ${acc.sid}).`,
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
        key: "twilio.get_account",
        name: "Get Twilio Account Info",
        description: "Retrieve friendly name, status, and account type from Twilio.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "twilio.list_messages",
        name: "List Sent SMS Messages",
        description: "Retrieve recent outbound and inbound SMS records, delivery status, and timestamps.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          pageSize: z.number().int().min(1).max(50).default(15),
          to: z.string().optional().describe("Filter by recipient phone number"),
        }),
      },
      {
        key: "twilio.send_sms",
        name: "Send SMS Message",
        description: "Send an SMS text message via verified Twilio phone number. SEND_EXTERNAL action.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: z.object({
          from: z.string().describe("Your Twilio phone number (e.g. +1234567890)"),
          to: z.string().describe("Recipient phone number in E.164 format (e.g. +6591234567)"),
          body: z.string().describe("SMS message content"),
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
      const { accountSid, basicAuth } = this.getAuthCredentials(context.credentials, context.config);
      const headers = { Authorization: `Basic ${basicAuth}` };

      switch (toolKey) {
        case "twilio.get_account": {
          const res = await connectorFetch(`${TwilioConnector.BASE_URL}/Accounts/${accountSid}.json`, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "TWILIO_ACCOUNT_FAILED", "Failed to get account.");

          const data = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              sid: data.sid,
              friendlyName: data.friendly_name,
              status: data.status,
              type: data.type,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "twilio.list_messages": {
          const pageSize = Math.min(input.pageSize || 15, 50);
          let url = `${TwilioConnector.BASE_URL}/Accounts/${accountSid}/Messages.json?PageSize=${pageSize}`;
          if (input.to) url += `&To=${encodeURIComponent(input.to)}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "TWILIO_MESSAGES_FAILED", "Failed to list messages.");

          const data = (await res.json()) as any;
          const messages = (data.messages || []).map((m: any) => ({
            sid: m.sid,
            from: m.from,
            to: m.to,
            body: m.body,
            status: m.status,
            dateSent: m.date_sent,
            price: m.price ? `${m.price} ${m.price_unit}` : null,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: messages.length, messages },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "twilio.send_sms": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_TWILIO_SMS",
                from: input.from,
                to: input.to,
                body: input.body,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send SMS to ${input.to} via Twilio. Awaiting confirmation.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = new URLSearchParams({
            From: input.from,
            To: input.to,
            Body: input.body,
          });

          const res = await connectorFetch(`${TwilioConnector.BASE_URL}/Accounts/${accountSid}/Messages.json`, {
            method: "POST",
            headers: {
              ...headers,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: body.toString(),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send SMS.");

          const data = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: { sid: data.sid, status: data.status, to: data.to },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Twilio connector.` },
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
          message: err.message || "Twilio error.",
          retryAfterMs: err.retryAfterMs,
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
