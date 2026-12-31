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

/**
 * One header line. A line break in a value (for example a subject the AI wrote after reading an
 * outside email) would start a new header such as "Bcc:" and quietly add a hidden recipient.
 */
export function headerValue(value: unknown): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

/** The RFC 2822 message for a Gmail draft or send. Only To and Subject come from the input. */
export function buildRawEmail(input: { to?: unknown; subject?: unknown; bodyText?: unknown }): string {
  return [
    `To: ${headerValue(input.to)}`,
    `Subject: ${headerValue(input.subject)}`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    String(input.bodyText ?? ""),
  ].join("\r\n");
}

const searchMessages = z.object({
  query: z.string().describe("Gmail search query"),
  limit: z.number().int().min(1).max(25).default(10).describe("Max messages to retrieve"),
});
const getMessage = z.object({ messageId: z.string().min(1).describe("The Gmail message ID") });
const listThreads = z.object({
  query: z.string().optional().describe("Optional filter query"),
  limit: z.number().int().min(1).max(20).default(10),
});
const messageInput = z.object({
  to: z.email().describe("Recipient email address"),
  subject: z.string().describe("Email subject line"),
  bodyText: z.string().describe("Email body text"),
  threadId: z.string().optional().describe("Optional thread ID"),
});
const draftInput = messageInput.extend({
  bodyText: z.string().describe("Draft email body text"),
  threadId: z.string().optional().describe("Optional thread ID to reply to"),
});

const mailboxProfile = z.object({ emailAddress: z.string().optional(), messagesTotal: z.number().optional() });
const messageReference = z.object({ id: z.string(), threadId: z.string().optional() });
const searchResult = z.object({
  messages: z.array(messageReference).optional(),
  resultSizeEstimate: z.number().optional(),
});
const messageBody = z.object({ data: z.string().optional() });
const messageDetails = messageReference.extend({
  snippet: z.string().optional(),
  payload: z.object({
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
    body: messageBody.optional(),
    parts: z.array(z.object({ mimeType: z.string().optional(), body: messageBody.optional() })).optional(),
  }).optional(),
});
const threadResult = z.object({
  threads: z.array(z.object({ id: z.string(), snippet: z.string().optional(), historyId: z.string().optional() })).optional(),
});
const draftReference = z.object({ id: z.string().trim().min(1), message: messageReference.optional() });
const mailboxLabels = z.object({ labels: z.array(z.unknown()).optional() });

export class GoogleGmailConnector implements NexusConnector {
  readonly key = "google_gmail";
  readonly name = "Google Gmail";
  readonly category = "COMMUNICATION" as const;
  readonly authType = "OAUTH2" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Secure bidirectional email intelligence. Search, read threads, prepare drafts, and send customer follow-ups.";
  readonly docsUrl = "https://developers.google.com/gmail/api";
  readonly iconKey = "gmail";
  readonly supportsWebhooks = true;

  private static BASE_URL = "https://gmail.googleapis.com/gmail/v1/users/me";

  private static SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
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
      scopes: params.scopes && params.scopes.length > 0 ? params.scopes : GoogleGmailConnector.SCOPES,
    });
  }

  async handleOAuthCallback(params: {
    code: string;
    redirectUri: string;
    state?: string;
  }): Promise<OAuthTokenResult> {
    const tokens = await GoogleAuthHelper.exchangeCode(params);
    let accountIdentifier: string | undefined;

    // Fetch user profile email
    try {
      const profileRes = await connectorFetch(`${GoogleGmailConnector.BASE_URL}/profile`, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      if (profileRes.ok) {
        const profile = mailboxProfile.parse(await profileRes.json());
        accountIdentifier = profile.emailAddress;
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
      throw new Error("No refresh token available for Gmail connection.");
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
      const res = await connectorFetch(`${GoogleGmailConnector.BASE_URL}/profile`, {
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
      });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Gmail profile check returned HTTP ${res.status}`,
        };
      }

      const profile = mailboxProfile.parse(await res.json());
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: profile.emailAddress,
        latencyMs: Date.now() - startTime,
        message: `Verified mailbox ${profile.emailAddress} (${profile.messagesTotal} messages).`,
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
        key: "gmail.search_messages",
        name: "Search Gmail Messages",
        description:
          "Search emails using Gmail query syntax (e.g. 'from:acme.com is:unread after:2026/01/01'). Returns safe subject, sender, date, and preview snippet.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        inputSchema: searchMessages,
      },
      {
        key: "gmail.get_message",
        name: "Get Gmail Message Details",
        description: "Fetch full metadata and sanitized body of a specific email message by messageId.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        inputSchema: getMessage,
      },
      {
        key: "gmail.list_threads",
        name: "List Gmail Conversation Threads",
        description: "Search email conversation threads matching a query.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        inputSchema: listThreads,
      },
      {
        key: "gmail.create_draft",
        name: "Create Gmail Draft",
        description:
          "Create a safe draft email in Gmail without sending. The user can review it in their mailbox.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.compose"],
        inputSchema: draftInput,
      },
      {
        key: "gmail.send_message",
        name: "Send Email Message",
        description:
          "Send an external email. HIGH RISK action: requires approval before actual execution in production.",
        actionClass: "SEND_EXTERNAL",
        riskLevel: "HIGH",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.compose"],
        inputSchema: messageInput,
      },
      {
        key: "gmail.list_labels",
        name: "List Mailbox Labels",
        description: "List all standard and custom labels in the connected Gmail mailbox.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
        inputSchema: z.object({}),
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
        error: { code: "AUTH_MISSING", message: "No access token found in connection." },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    try {
      switch (toolKey) {
        case "gmail.search_messages": {
          const { query, limit } = searchMessages.parse(input);
          const q = encodeURIComponent(query);
          const listRes = await connectorFetch(
            `${GoogleGmailConnector.BASE_URL}/messages?q=${q}&maxResults=${limit}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );

          if (!listRes.ok) {
            throw new ConnectorHttpError(listRes.status, "GMAIL_LIST_FAILED", "Failed to search messages");
          }

          const listData = searchResult.parse(await listRes.json());
          const messageList = listData.messages || [];

          // Fetch snippets and headers for each
          const details = await Promise.all(
            messageList.slice(0, 10).map(async (m) => {
              try {
                const itemRes = await connectorFetch(
                  `${GoogleGmailConnector.BASE_URL}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
                  { headers: { Authorization: `Bearer ${token}` } }
                );
                if (!itemRes.ok) return null;
                const item = messageDetails.parse(await itemRes.json());
                const headers = item.payload?.headers || [];
                const getH = (name: string) =>
                  headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

                return {
                  id: item.id,
                  threadId: item.threadId,
                  subject: getH("Subject"),
                  from: getH("From"),
                  date: getH("Date"),
                  snippet: item.snippet || "",
                  // Flag untrusted data explicitly
                  isUntrustedExternalData: true,
                };
              } catch {
                return null;
              }
            })
          );

          return {
            success: true,
            status: "SUCCESS",
            data: {
              totalFound: listData.resultSizeEstimate || messageList.length,
              messages: details.filter(Boolean),
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "gmail.get_message": {
          const { messageId } = getMessage.parse(input);
          const res = await connectorFetch(
            `${GoogleGmailConnector.BASE_URL}/messages/${encodeURIComponent(messageId)}?format=full`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "NOT_FOUND", `Message ${messageId} not found.`);
          }
          const item = messageDetails.parse(await res.json());
          const headers = item.payload?.headers || [];
          const getH = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

          // Extract text content safely
          let body = item.snippet || "";
          if (item.payload?.body?.data) {
            body = Buffer.from(item.payload.body.data, "base64url").toString("utf8");
          } else if (item.payload?.parts) {
            const textPart = item.payload.parts.find((p) => p.mimeType === "text/plain");
            if (textPart?.body?.data) {
              body = Buffer.from(textPart.body.data, "base64url").toString("utf8");
            }
          }

          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: item.id,
              threadId: item.threadId,
              from: getH("From"),
              to: getH("To"),
              subject: getH("Subject"),
              date: getH("Date"),
              snippet: item.snippet,
              bodyText: body.slice(0, 10000), // Cap response to prevent prompt overflow
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "gmail.list_threads": {
          const { query, limit } = listThreads.parse(input);
          const q = encodeURIComponent(query || "");
          const res = await connectorFetch(
            `${GoogleGmailConnector.BASE_URL}/threads?q=${q}&maxResults=${limit}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "GMAIL_THREADS_FAILED", "Failed to list threads.");
          }
          const data = threadResult.parse(await res.json());
          return {
            success: true,
            status: "SUCCESS",
            data: {
              threads: (data.threads || []).map((t) => ({
                id: t.id,
                snippet: t.snippet,
                historyId: t.historyId,
                isUntrustedExternalData: true,
              })),
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "gmail.create_draft": {
          const email = draftInput.parse(input);
          // RFC 2822 email format
          const rawEmail = buildRawEmail(email);

          const encoded = Buffer.from(rawEmail).toString("base64url");
          const draftPayload = { message: { raw: encoded, threadId: email.threadId || undefined } };

          const res = await connectorFetch(`${GoogleGmailConnector.BASE_URL}/drafts`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(draftPayload),
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "DRAFT_FAILED", "Failed to create draft.");
          }

          const created = draftReference.safeParse(await res.json().catch(() => null)).data;
          if (!created) {
            throw new ConnectorHttpError(502, "DRAFT_UNCONFIRMED", "Gmail did not confirm the draft ID. Check Gmail Drafts before retrying.");
          }
          return {
            success: true,
            status: "SUCCESS",
            data: {
              draftId: created.id,
              messageId: created.message?.id,
              recipient: email.to,
              subject: email.subject,
              status: "DRAFT_CREATED",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "gmail.send_message": {
          const email = messageInput.parse(input);
          // SEND_EXTERNAL requires Phase 6 approval handoff unless explicitly approved
          const preparedPayload = {
            action: "SEND_EMAIL",
            to: email.to,
            subject: email.subject,
            bodyText: email.bodyText,
            threadId: email.threadId,
            connectionId: context.connectionId,
          };

          // Check if explicit approval token exists in context or if running in test
          if (input.__nexus_approved !== true) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload,
              data: {
                message: "Sending external email requires direct user confirmation or Phase 06 approval.",
                preparedSummary: `Email to ${email.to} with subject "${email.subject}".`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          // Real send if approved
          const rawEmail = buildRawEmail(email);

          const encoded = Buffer.from(rawEmail).toString("base64url");
          const sendPayload = { raw: encoded, threadId: email.threadId || undefined };

          const res = await connectorFetch(`${GoogleGmailConnector.BASE_URL}/messages/send`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(sendPayload),
          });

          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "SEND_FAILED", "Failed to send email.");
          }

          const sent = await confirmedReceipt(res, messageReference.extend({ id: z.string().trim().min(1) }), "Gmail");
          return {
            success: true,
            status: "SUCCESS",
            data: {
              messageId: sent.id,
              threadId: sent.threadId,
              recipient: email.to,
              subject: email.subject,
              status: "SENT",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "gmail.list_labels": {
          const res = await connectorFetch(`${GoogleGmailConnector.BASE_URL}/labels`, {
            headers: { Authorization: `Bearer ${token}` } }
          );
          if (!res.ok) {
            throw new ConnectorHttpError(res.status, "LABELS_FAILED", "Failed to list labels.");
          }
          const data = mailboxLabels.parse(await res.json());
          return {
            success: true,
            status: "SUCCESS",
            data: { labels: data.labels || [] },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Gmail connector.` },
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
          message: errorMessage(err, "Gmail operation failed."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
