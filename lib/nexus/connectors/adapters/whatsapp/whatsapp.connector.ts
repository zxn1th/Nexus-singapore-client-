import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";

export class WhatsAppBusinessConnector implements NexusConnector {
  readonly key = "whatsapp_business";
  readonly name = "WhatsApp Business Cloud";
  readonly category = "COMMUNICATION" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Official Meta Cloud API WhatsApp business messaging. Send approved conversational templates, notifications, and manage client communications.";
  readonly docsUrl = "https://developers.facebook.com/docs/whatsapp/cloud-api";
  readonly iconKey = "whatsapp";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://graph.facebook.com/v19.0";

  private getCredentials(credentials: Record<string, any>, config?: Record<string, any>) {
    const token = credentials.apiKey || credentials.accessToken || credentials.token;
    const phoneNumberId = config?.phoneNumberId || credentials.phoneNumberId || credentials.phoneId;
    if (!token || !phoneNumberId) {
      throw new Error("WhatsApp Cloud API Access Token and Phone Number ID are required.");
    }
    return { token, phoneNumberId };
  }

  async testConnection(
    credentials: Record<string, any>,
    config?: Record<string, any>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const { token, phoneNumberId } = this.getCredentials(credentials, config);
      const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `WhatsApp verification returned HTTP ${res.status}`,
        };
      }

      const data = (await res.json()) as any;
      const phoneDisplay = data.display_phone_number || phoneNumberId;
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `${phoneDisplay} (${data.verified_name || "Verified"})`,
        latencyMs: Date.now() - startTime,
        message: `Verified WhatsApp Business number ${phoneDisplay} (${data.quality_rating || "GREEN"}).`,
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
        key: "whatsapp.get_phone_number",
        name: "Get Phone Number Status",
        description: "Retrieve verification status, quality rating, and display name of the WhatsApp Business line.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "whatsapp.send_template",
        name: "Send WhatsApp Template",
        description: "Dispatch an approved Meta WhatsApp template to a recipient. SEND_EXTERNAL action.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: z.object({
          to: z.string().describe("Recipient phone number in E.164 format (e.g. 6591234567)"),
          templateName: z.string().describe("Approved Meta template name"),
          languageCode: z.string().default("en_US"),
        }),
      },
      {
        key: "whatsapp.send_message",
        name: "Send WhatsApp Message",
        description: "Send direct text message within active 24-hr customer service window. SEND_EXTERNAL action.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: z.object({
          to: z.string().describe("Recipient phone number in E.164 format"),
          text: z.string().describe("Message text content"),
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
      const { token, phoneNumberId } = this.getCredentials(context.credentials, context.config);
      const headers = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      };

      switch (toolKey) {
        case "whatsapp.get_phone_number": {
          const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}`, {
            headers,
          });
          if (!res.ok) throw new ConnectorHttpError(res.status, "GET_PHONE_FAILED", "Failed to get phone info.");

          const data = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              displayPhoneNumber: data.display_phone_number,
              verifiedName: data.verified_name,
              qualityRating: data.quality_rating,
              codeVerificationStatus: data.code_verification_status,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "whatsapp.send_template": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_WHATSAPP_TEMPLATE",
                to: input.to,
                templateName: input.templateName,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send WhatsApp template '${input.templateName}' to ${input.to}. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            messaging_product: "whatsapp",
            to: input.to.replace(/^\+/, ""),
            type: "template",
            template: {
              name: input.templateName,
              language: { code: input.languageCode || "en_US" },
            },
          };

          const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}/messages`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send template message.");

          const data = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: { messageId: data.messages?.[0]?.id, status: "SENT" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "whatsapp.send_message": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_WHATSAPP_TEXT",
                to: input.to,
                text: input.text,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send WhatsApp message to ${input.to}. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            messaging_product: "whatsapp",
            to: input.to.replace(/^\+/, ""),
            type: "text",
            text: { body: input.text },
          };

          const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}/messages`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send WhatsApp message.");

          const data = (await res.json()) as any;
          return {
            success: true,
            status: "SUCCESS",
            data: { messageId: data.messages?.[0]?.id, status: "SENT" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by WhatsApp connector.` },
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
          message: err.message || "WhatsApp error.",
          retryAfterMs: err.retryAfterMs,
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
