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

type TelegramResponse<T> = { ok: true; result: T } | { ok: false; description?: string };

interface TelegramBot {
  id: number;
  username: string;
  first_name: string;
}

interface TelegramUpdate {
  update_id: number;
  message?: {
    chat?: { id: number; title?: string; username?: string };
    from?: { first_name?: string };
    text?: string;
    date?: number;
  };
}

export class TelegramConnector implements NexusConnector {
  readonly key = "telegram";
  readonly name = "Telegram Bot";
  readonly category = "COMMUNICATION" as const;
  readonly authType = "API_KEY" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Direct secure messaging via Telegram Bot API. Receive inbound user updates, inspect chats, and broadcast operational alerts.";
  readonly docsUrl = "https://core.telegram.org/bots/api";
  readonly iconKey = "telegram";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://api.telegram.org";

  private getBotToken(credentials: Record<string, unknown>): string {
    const token = credentials.apiKey || credentials.token || credentials.botToken;
    if (typeof token !== "string" || !token) throw new Error("Telegram bot token (e.g. 123456:ABC-DEF...) is required.");
    return token;
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const token = this.getBotToken(credentials);
      const res = await connectorFetch(`${TelegramConnector.BASE_URL}/bot${token}/getMe`);

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Telegram bot verification returned HTTP ${res.status}`,
        };
      }

      const data = (await res.json()) as TelegramResponse<TelegramBot>;
      if (!data.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: data.description || "Invalid Telegram bot token.",
        };
      }

      const bot = data.result;
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `@${bot.username} (${bot.first_name})`,
        latencyMs: Date.now() - startTime,
        message: `Verified Telegram Bot @${bot.username} (ID: ${bot.id}).`,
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
        key: "telegram.get_me",
        name: "Get Bot Identity",
        description: "Retrieve verified profile info, bot username, and permission flags for the Telegram bot.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({}),
      },
      {
        key: "telegram.get_updates",
        name: "Get Recent Messages",
        description: "Fetch recent inbound message updates, active chat IDs, and user inquiries.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          limit: z.number().int().min(1).max(50).default(10),
        }),
      },
      {
        key: "telegram.send_message",
        name: "Send Telegram Message",
        description: "Send a message or notification to a Telegram user or group chat. SEND_EXTERNAL action.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: [],
        inputSchema: z.object({
          chatId: z.string().describe("Telegram Chat ID or @channelusername"),
          text: z.string().describe("Message text content to send"),
          parseMode: z.enum(["Markdown", "HTML"]).default("Markdown"),
        }),
      },
      {
        key: "telegram.get_chat",
        name: "Get Chat Information",
        description: "Retrieve title, type, and member count of a Telegram chat.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          chatId: z.string().describe("Telegram Chat ID"),
        }),
      },
    ];
  }

  async executeTool(
    toolKey: string,
    context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const token = this.getBotToken(context.credentials);
      const urlBase = `${TelegramConnector.BASE_URL}/bot${token}`;

      switch (toolKey) {
        case "telegram.get_me": {
          const res = await connectorFetch(`${urlBase}/getMe`);
          if (!res.ok) throw new ConnectorHttpError(res.status, "GET_ME_FAILED", "Failed to get bot info.");

          const data = (await res.json()) as TelegramResponse<TelegramBot>;
          if (!data.ok) throw new Error(data.description || "Telegram did not return bot information.");
          return {
            success: true,
            status: "SUCCESS",
            data: { bot: data.result, isUntrustedExternalData: true },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "telegram.get_updates": {
          const limit = Math.min(Number(input.limit) || 10, 50);
          const res = await connectorFetch(`${urlBase}/getUpdates?limit=${limit}`);
          if (!res.ok) throw new ConnectorHttpError(res.status, "UPDATES_FAILED", "Failed to get updates.");

          const data = (await res.json()) as TelegramResponse<TelegramUpdate[]>;
          if (!data.ok) throw new Error(data.description || "Telegram did not return updates.");
          const messages = (data.result || []).map((u) => ({
            updateId: u.update_id,
            chatId: u.message?.chat?.id,
            chatTitle: u.message?.chat?.title || u.message?.chat?.username,
            from: u.message?.from?.first_name,
            text: u.message?.text,
            date: u.message?.date ? new Date(u.message.date * 1000).toISOString() : null,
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

        case "telegram.send_message": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "SEND_TELEGRAM_MESSAGE",
                chatId: input.chatId,
                text: input.text,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to send Telegram message to chat ${input.chatId}. Awaiting user confirmation.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const res = await connectorFetch(`${urlBase}/sendMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: input.chatId,
              text: input.text,
              parse_mode: input.parseMode || "Markdown",
            }),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send message.");

          const data = await confirmedReceipt(res, z.discriminatedUnion("ok", [
            z.object({ ok: z.literal(true), result: z.object({ message_id: z.number().int().positive() }) }),
            z.object({ ok: z.literal(false) }),
          ]), "Telegram");
          if (!data.ok) throw new ConnectorHttpError(422, "SEND_FAILED", "Telegram declined the message.");
          return {
            success: true,
            status: "SUCCESS",
            data: { messageId: data.result.message_id, status: "SENT" },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "telegram.get_chat": {
          const res = await connectorFetch(`${urlBase}/getChat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: input.chatId }),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "GET_CHAT_FAILED", "Failed to get chat info.");

          const data = (await res.json()) as TelegramResponse<Record<string, unknown>>;
          if (!data.ok) throw new Error(data.description || "Telegram did not return chat information.");
          return {
            success: true,
            status: "SUCCESS",
            data: { chat: data.result, isUntrustedExternalData: true },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Telegram connector.` },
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
          message: errorMessage(err, "Telegram error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
