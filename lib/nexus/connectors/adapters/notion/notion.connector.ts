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

interface NotionRichText {
  plain_text?: string;
}

interface NotionItem {
  id: string;
  object: string;
  url: string;
  created_time: string;
  last_edited_time: string;
  title?: NotionRichText[];
  properties?: Record<string, { type?: string; title?: NotionRichText[] }>;
}

interface NotionBlock extends Record<string, unknown> {
  id: string;
  type: string;
  has_children?: boolean;
}

interface NotionBlockContent {
  checked?: boolean;
  title?: string;
  rich_text?: NotionRichText[];
}

interface NotionList<T> {
  results?: T[];
  has_more?: boolean;
}

export class NotionConnector implements NexusConnector {
  readonly key = "notion";
  readonly name = "Notion";
  readonly category = "PRODUCTIVITY" as const;
  readonly authType = "API_KEY" as const; // Internal integration token / API key
  readonly status = "ACTIVE" as const;
  readonly description =
    "Knowledge base and structured databases. Search team wikis, query project boards, and capture structured notes.";
  readonly docsUrl = "https://developers.notion.com";
  readonly iconKey = "notion";
  readonly supportsWebhooks = false;

  private static BASE_URL = "https://api.notion.com/v1";
  private static NOTION_VERSION = "2022-06-28";

  private getAuthHeaders(credentials: Record<string, unknown>) {
    const token = credentials.apiKey || credentials.accessToken || credentials.token;
    if (typeof token !== "string" || !token) throw new Error("No Notion integration token provided.");
    return {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NotionConnector.NOTION_VERSION,
      "Content-Type": "application/json",
    };
  }

  async testConnection(
    credentials: Record<string, unknown>
  ): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const headers = this.getAuthHeaders(credentials);
      const res = await connectorFetch(`${NotionConnector.BASE_URL}/users/me`, { headers });

      if (!res.ok) {
        return {
          success: false,
          status: res.status === 401 ? "EXPIRED" : "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Notion verification returned HTTP ${res.status}`,
        };
      }

      const bot = (await res.json()) as { name?: string; bot?: { owner?: { workspace_name?: string } } };
      const name = bot.name || bot.bot?.owner?.workspace_name || "Notion Bot";
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: name,
        latencyMs: Date.now() - startTime,
        message: `Verified Notion workspace integration for '${name}'.`,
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
        key: "notion.search",
        name: "Search Notion",
        description: "Search pages and databases shared with the Notion integration.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          query: z.string().describe("Search keywords"),
          filter: z.enum(["page", "database"]).optional().describe("Filter by object type"),
          pageSize: z.number().int().min(1).max(50).default(15),
        }),
      },
      {
        key: "notion.get_page",
        name: "Get Notion Page",
        description: "Retrieve properties, title, and metadata of a Notion page.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          pageId: z.string().describe("Notion page ID"),
        }),
      },
      {
        key: "notion.get_page_content",
        name: "Read Notion Page Content",
        description:
          "Read the body text of a Notion page (headings, paragraphs, lists, to-dos, quotes, code) as plain text. Use after notion.search or notion.get_page when the actual written content is needed.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          pageId: z.string().describe("Notion page ID"),
          maxBlocks: z.number().int().min(1).max(100).default(100).describe("Maximum top-level blocks to read (max 100)"),
        }),
      },
      {
        key: "notion.query_database",
        name: "Query Notion Database",
        description: "Filter and query rows/pages inside a specific Notion database.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          databaseId: z.string().describe("Notion database ID"),
          pageSize: z.number().int().min(1).max(50).default(20),
        }),
      },
      {
        key: "notion.create_page",
        name: "Create Notion Page",
        description: "Create a new page in a database or parent page. WRITE action.",
        actionClass: "WRITE_EXTERNAL",
        riskLevel: "MEDIUM",
        requiredScopes: [],
        inputSchema: z.object({
          parentDatabaseId: z.string().describe("Target database ID"),
          title: z.string().describe("Page title"),
          contentMarkdown: z.string().optional().describe("Optional body content"),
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
      const headers = this.getAuthHeaders(context.credentials);

      switch (toolKey) {
        case "notion.search": {
          const body = {
            query: input.query,
            page_size: Math.min(Number(input.pageSize) || 15, 50),
            filter: input.filter ? { value: input.filter, property: "object" } : undefined,
          };

          const res = await connectorFetch(`${NotionConnector.BASE_URL}/search`, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOTION_SEARCH_FAILED", "Notion search failed.");

          const data = (await res.json()) as NotionList<NotionItem>;
          const items = (data.results || []).map((r) => {
            let title = "(Untitled)";
            if (r.object === "page") {
              const titleProp = Object.values(r.properties || {}).find((property) => property?.type === "title");
              title = titleProp?.title?.[0]?.plain_text || title;
            } else if (r.object === "database") {
              title = r.title?.[0]?.plain_text || title;
            }

            return {
              id: r.id,
              type: r.object,
              title,
              url: r.url,
              createdTime: r.created_time,
              lastEditedTime: r.last_edited_time,
              isUntrustedExternalData: true,
            };
          });

          return {
            success: true,
            status: "SUCCESS",
            data: { count: items.length, results: items },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "notion.get_page": {
          const res = await connectorFetch(`${NotionConnector.BASE_URL}/pages/${encodeURIComponent(String(input.pageId ?? ""))}`, {
            headers,
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Notion page ${input.pageId} not found.`);

          const page = (await res.json()) as NotionItem;
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: page.id,
              url: page.url,
              createdTime: page.created_time,
              lastEditedTime: page.last_edited_time,
              properties: page.properties,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "notion.get_page_content": {
          const pageSize = Math.min(Number(input.maxBlocks) || 100, 100);
          const res = await connectorFetch(
            `${NotionConnector.BASE_URL}/blocks/${encodeURIComponent(String(input.pageId ?? ""))}/children?page_size=${pageSize}`,
            { headers }
          );

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOT_FOUND", `Notion page ${input.pageId} content not readable.`);

          const payload = (await res.json()) as NotionList<NotionBlock>;
          const blocks = Array.isArray(payload.results) ? payload.results : [];
          const richTextToPlain = (rt: NotionRichText[] | undefined) =>
            Array.isArray(rt) ? rt.map((t) => t?.plain_text ?? "").join("") : "";
          const lines = blocks.map((b) => {
            const type = b.type;
            const inner = (b[type] || {}) as NotionBlockContent;
            const text = richTextToPlain(inner.rich_text);
            const prefix: Record<string, string> = {
              heading_1: "# ",
              heading_2: "## ",
              heading_3: "### ",
              bulleted_list_item: "- ",
              numbered_list_item: "1. ",
              to_do: inner.checked ? "[x] " : "[ ] ",
              quote: "> ",
              callout: "> ",
              code: "```\n",
            };
            const suffix = type === "code" ? "\n```" : "";
            const body = text || (type === "child_page" ? `[child page] ${inner.title ?? ""}` : type === "child_database" ? `[database] ${inner.title ?? ""}` : "");
            return { type, text: `${prefix[type] ?? ""}${body}${suffix}`, hasChildren: Boolean(b.has_children), id: b.id };
          });

          return {
            success: true,
            status: "SUCCESS",
            data: {
              pageId: input.pageId,
              blockCount: blocks.length,
              hasMore: Boolean(payload.has_more),
              contentText: lines.map((l) => l.text).filter((t) => t.trim().length > 0).join("\n"),
              blocks: lines,
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "notion.query_database": {
          const pageSize = Math.min(Number(input.pageSize) || 20, 50);
          const res = await connectorFetch(
            `${NotionConnector.BASE_URL}/databases/${encodeURIComponent(String(input.databaseId ?? ""))}/query`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({ page_size: pageSize }),
            }
          );

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOTION_DB_FAILED", "Database query failed.");

          const data = (await res.json()) as NotionList<NotionItem>;
          const rows = (data.results || []).map((r) => ({
            id: r.id,
            url: r.url,
            properties: r.properties,
            isUntrustedExternalData: true,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: { databaseId: input.databaseId, count: rows.length, rows },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "notion.create_page": {
          if (!input.__nexus_approved) {
            return {
              success: false,
              status: "APPROVAL_REQUIRED",
              preparedPayload: {
                action: "CREATE_NOTION_PAGE",
                databaseId: input.parentDatabaseId,
                title: input.title,
                content: input.contentMarkdown,
                connectionId: context.connectionId,
              },
              data: {
                message: `Ready to create page '${input.title}' in Notion database. Awaiting approval.`,
              },
              fetchedAt: new Date().toISOString(),
              isLive: true,
            };
          }

          const pageBody = {
            parent: { database_id: input.parentDatabaseId },
            properties: {
              Name: {
                title: [{ text: { content: input.title } }],
              },
            },
            children: input.contentMarkdown
              ? [
                  {
                    object: "block",
                    type: "paragraph",
                    paragraph: {
                      rich_text: [{ type: "text", text: { content: input.contentMarkdown } }],
                    },
                  },
                ]
              : [],
          };

          const res = await connectorFetch(`${NotionConnector.BASE_URL}/pages`, {
            method: "POST",
            headers,
            body: JSON.stringify(pageBody),
          });

          if (!res.ok) throw new ConnectorHttpError(res.status, "NOTION_PAGE_CREATE_FAILED", "Failed to create page.");

          const created = await confirmedReceipt(res, z.object({
            id: z.string().trim().min(1), url: z.string().optional(),
          }), "Notion");
          return {
            success: true,
            status: "SUCCESS",
            data: {
              id: created.id,
              url: created.url,
              title: input.title,
              status: "CREATED",
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by Notion connector.` },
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
          message: errorMessage(err, "Notion error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
