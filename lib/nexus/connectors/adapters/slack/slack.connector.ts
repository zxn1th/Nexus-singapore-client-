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

type SlackResponse<T> = T & { ok: boolean; error?: string };

interface SlackChannel {
  id: string;
  name: string;
  is_private?: boolean;
  num_members?: number;
  topic?: { value: string };
  purpose?: { value: string };
}

interface SlackMessage {
  ts: string;
  user?: string;
  text?: string;
  thread_ts?: string;
  reply_count?: number;
}

export class SlackConnector implements NexusConnector {
  readonly key = "slack";
  readonly name = "Slack";
  readonly category = "COMMUNICATION" as const;
  readonly authType = "API_KEY" as const; // Supports Bot User OAuth Token (xoxb-...) or User Token (xoxp-...)
  readonly status = "ACTIVE" as const;
  readonly description =
    "Team messaging and channel collaboration. Read conversation threads, inspect channels, and compose updates.";
  readonly docsUrl = "https://api.slack.com/methods";
  readonly iconKey = "slack";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://slack.com/api";

  private getAuthHeader(credentials: Record<string, unknown>): string {
    const token = credentials.botToken || credentials.apiKey || credentials.accessToken || credentials.token;
    if (typeof token !== "string" || !token) throw new Error("No Slack bot token (xoxb-...) or API token provided.");
    return `Bearer ${token}`;
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const authHeader = this.getAuthHeader(credentials);
      const res = await connectorFetch(`${SlackConnector.BASE_URL}/auth.test`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Slack verification returned HTTP ${res.status}`,
        };
      }

      const data = (await res.json()) as SlackResponse<{ team: string; user: string }>;
      if (!data.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: data.error || "Slack auth.test rejected token.",
        };
      }

      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: `#${data.team} (@${data.user})`,
        latencyMs: Date.now() - startTime,
        message: `Connected to Slack team '${data.team}' as user/bot '${data.user}'.`,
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
        key: "slack.list_channels",
        name: "List Slack Channels",
        description: "List public and accessible private channels in the connected Slack workspace.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["channels:read"],
        inputSchema: z.object({
          types: z.string().default("public_channel,private_channel").describe("Comma-separated channel types"),
          limit: z.number().int().min(1).max(50).default(25),
        }),
      },
      {
        key: "slack.search_messages",
        name: "Read Channel Messages",
        description: "Fetch recent message history from a specific Slack channel.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["channels:history"],
        inputSchema: z.object({
          channelId: z.string().describe("Slack channel ID (e.g. C01234567)"),
          limit: z.number().int().min(1).max(30).default(15),
        }),
      },
      {
        key: "slack.get_thread",
        name: "Get Thread Replies",
        description: "Retrieve complete discussion thread replies for a message.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["channels:history"],
        inputSchema: z.object({
          channelId: z.string().describe("Slack channel ID"),
          threadTs: z.string().describe("Parent message timestamp (ts)"),
          limit: z.number().int().min(1).max(30).default(20),
        }),
      },
      {
        key: "slack.post_message",
        name: "Post Message to Channel",
        description: "Send a message to a Slack channel. SEND_EXTERNAL action: requires confirmation in production.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["chat:write"],
        inputSchema: z.object({
          channelId: z.string().describe("Slack channel ID"),
          text: z.string().describe("Message text content"),
          threadTs: z.string().optional().describe("Optional parent thread timestamp to reply in thread"),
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
      const authHeader = this.getAuthHeader(context.credentials);
      const headers = {
        Authorization: authHeader,
        "Content-Type": "application/json; charset=utf-8",
      };

      switch (toolKey) {
        case "slack.list_channels": {
          const limit = Math.min(Number(input.limit) || 25, 50);
          const url = `${SlackConnector.BASE_URL}/conversations.list?types=${encodeURIComponent(
            typeof input.types === "string" && input.types ? input.types : "public_channel"
          )}&limit=${limit}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "SLACK_API_FAILED", "Failed to list channels.");

          const data = (await res.json()) as SlackResponse<{ channels?: SlackChannel[] }>;
          if (!data.ok) throw new Error(data.error || "Slack conversations.list failed.");

          const channels = (data.channels || []).map((c) => ({
            id: c.id,
            name: c.name,
            isPrivate: c.is_private,
            numMembers: c.num_members,
            topic: c.topic?.value,
            purpose: c.purpose?.value,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { count: channels.length, channels },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "slack.search_messages": {
          const limit = Math.min(Number(input.limit) || 15, 30);
          const url = `${SlackConnector.BASE_URL}/conversations.history?channel=${encodeURIComponent(String(input.channelId ?? ""))}&limit=${limit}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "SLACK_API_FAILED", "Failed to get channel history.");

          const data = (await res.json()) as SlackResponse<{ messages?: SlackMessage[] }>;
          if (!data.ok) throw new Error(data.error || "Slack conversations.history failed.");

          const messages = (data.messages || []).map((m) => ({
            ts: m.ts,
            user: m.user,
            text: (m.text || "").slice(0, 5000),
            threadTs: m.thread_ts,
            replyCount: m.reply_count,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { channelId: input.channelId, count: messages.length, messages },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "slack.get_thread": {
          const limit = Math.min(Number(input.limit) || 20, 30);
          const url = `${SlackConnector.BASE_URL}/conversations.replies?channel=${encodeURIComponent(String(input.channelId ?? ""))}&ts=${encodeURIComponent(String(input.threadTs ?? ""))}&limit=${limit}`;

          const res = await connectorFetch(url, { headers });
          if (!res.ok) throw new ConnectorHttpError(res.status, "SLACK_API_FAILED", "Failed to get replies.");

          const data = (await res.json()) as SlackResponse<{ messages?: SlackMessage[] }>;
          if (!data.ok) throw new Error(data.error || "Slack conversations.replies failed.");

          const replies = (data.messages || []).map((m) => ({
            ts: m.ts,
            user: m.user,
            text: (m.text || "").slice(0, 5000),
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { channelId: input.channelId, threadTs: input.threadTs, count: replies.length, replies },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "slack.post_message": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "POST_SLACK_MESSAGE",
                channelId: input.channelId,
                text: input.text,
                threadTs: input.threadTs,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to post message to Slack channel ${input.channelId}. Awaiting user approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const body = {
            channel: input.channelId,
            text: input.text,
            thread_ts: input.threadTs || undefined,
          };

          const res = await connectorFetch(`${SlackConnector.BASE_URL}/chat.postMessage`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "POST_FAILED", "Failed to post Slack message.");

          const data = await confirmedReceipt(res, z.discriminatedUnion("ok", [
            z.object({ ok: z.literal(true), channel: z.string().trim().min(1), ts: z.string().trim().min(1) }),
            z.object({ ok: z.literal(false) }),
          ]), "Slack");
          if (!data.ok) throw new ConnectorHttpError(422, "POST_FAILED", "Slack declined the post.");

          return {
            success: true,
            status: "SUCCESS",
            data: {
              channelId: data.channel,
              ts: data.ts,
              status: "POSTED",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Slack connector.` },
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
          message: errorMessage(err, "Slack error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
