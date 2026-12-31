import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { confirmedReceipt, connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

const sendTemplateInput = z.object({
  to: z.string().describe("Recipient phone number in E.164 format (e.g. 6591234567)"),
  templateName: z.string().describe("Approved Meta template name"),
  languageCode: z.string().default("en_US"),
});
const sendMessageInput = z.object({
  to: z.string().describe("Recipient phone number in E.164 format"),
  text: z.string().describe("Message text content"),
});
const phoneDetails = z.object({
  display_phone_number: z.string().optional(),
  verified_name: z.string().optional(),
  quality_rating: z.string().optional(),
  code_verification_status: z.string().optional(),
});
const messageReceipt = z.object({ messages: z.array(z.object({ id: z.string().trim().min(1) })).min(1) });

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

  private static BASE_URL = "https://graph.facebook.com/v25.0";

  private getCredentials(credentials: Record<string, unknown>, config?: Record<string, unknown>) {
    const token = [credentials.apiKey, credentials.accessToken, credentials.token]
      .find((value): value is string => typeof value === "string" && Boolean(value.trim()));
    const rawPhoneNumberId = config?.phoneNumberId || credentials.phoneNumberId || credentials.phoneId;
    if (!token || (typeof rawPhoneNumberId !== "string" && typeof rawPhoneNumberId !== "number")) {
      throw new Error("WhatsApp Cloud API Access Token and Phone Number ID are required.");
    }
    const phoneNumberId = String(rawPhoneNumberId).trim();
    if (!/^\d+$/.test(phoneNumberId)) {
      throw new Error("Enter the numeric Phone Number ID from Meta’s WhatsApp API Setup page.");
    }
    return { token, phoneNumberId };
  }

  async testConnection(
    credentials: Record<string, unknown>,
    config?: Record<string, unknown>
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

      const data = phoneDetails.parse(await res.json());
      const phoneDisplay = data.display_phone_number || phoneNumberId;
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `${phoneDisplay} (${data.verified_name || "Verified"})`,
        latencyMs: Date.now() - startTime,
        message: `Verified WhatsApp Business number ${phoneDisplay}.`,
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
        inputSchema: sendTemplateInput,
      },
      {
        key: "whatsapp.send_message",
        name: "Send WhatsApp Message",
        description: "Send direct text message within active 24-hr customer service window. SEND_EXTERNAL action.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: sendMessageInput,
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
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

          const data = phoneDetails.parse(await res.json());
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
          const { to, templateName, languageCode } = sendTemplateInput.parse(input);
          if (input.__nexus_approved !== true) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_WHATSAPP_TEMPLATE",
                to,
                templateName,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send WhatsApp template '${templateName}' to ${to}. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            messaging_product: "whatsapp",
            to: to.replace(/^\+/, ""),
            type: "template",
            template: {
              name: templateName,
              language: { code: languageCode || "en_US" },
            },
          };

          const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}/messages`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send template message.");

          const data = await confirmedReceipt(res, messageReceipt, "WhatsApp");
          return {
            success: true,
            status: "SUCCESS",
            data: { messageId: data.messages[0].id, status: "SENT" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "whatsapp.send_message": {
          const { to, text } = sendMessageInput.parse(input);
          if (input.__nexus_approved !== true) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_WHATSAPP_TEXT",
                to,
                text,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send WhatsApp message to ${to}. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            messaging_product: "whatsapp",
            to: to.replace(/^\+/, ""),
            type: "text",
            text: { body: text },
          };

          const res = await connectorFetch(`${WhatsAppBusinessConnector.BASE_URL}/${phoneNumberId}/messages`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send WhatsApp message.");

          const data = await confirmedReceipt(res, messageReceipt, "WhatsApp");
          return {
            success: true,
            status: "SUCCESS",
            data: { messageId: data.messages[0].id, status: "SENT" },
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
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: errorString(err, "code") || "CONNECTOR_ERROR",
          message: errorMessage(err, "WhatsApp error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
