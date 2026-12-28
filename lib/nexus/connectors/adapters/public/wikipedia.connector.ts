import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";

export class WikipediaConnector implements NexusConnector {
  readonly key = "public_wikipedia";
  readonly name = "Wikipedia Open Knowledge";
  readonly category = "PUBLIC_DATA" as const;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Free global knowledge retrieval, topic summaries, entity intelligence, and academic research references powered by Wikipedia.";
  readonly docsUrl = "https://www.mediawiki.org/wiki/API:Main_page";
  readonly iconKey = "book-open";
  readonly supportsWebhooks = false;

  private static API_URL = "https://en.wikipedia.org/w/api.php";
  private static SUMMARY_URL = "https://en.wikipedia.org/api/rest_v1/page/summary";
  private static USER_AGENT = "NexusAIOS/1.0 (https://nexusaios.space; contact@nexusaios.space)";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const url = `${WikipediaConnector.SUMMARY_URL}/Singapore`;
      const res = await connectorFetch(url, {
        headers: { "User-Agent": WikipediaConnector.USER_AGENT },
      });

      if (!res.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Wikipedia API returned HTTP ${res.status}`,
        };
      }

      const data: { title?: string } = await res.json();
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "Wikipedia Open Knowledge Foundation",
        latencyMs: Date.now() - startTime,
        message: `Verified Wikipedia knowledge connection (${data.title || "Active"}).`,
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
        key: "wikipedia.search",
        name: "Search Wikipedia",
        description:
          "Search Wikipedia articles for any topic, person, place, technology, historical event, or concept. Returns relevant article titles and extracts.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          query: z.string().min(1).describe("The search term or topic to query on Wikipedia"),
          limit: z
            .preprocess(
              (val) => (typeof val === "string" ? parseInt(val, 10) : val),
              z.number().int().min(1).max(10)
            )
            .optional()
            .default(5)
            .describe("Number of search results to return (1-10)"),
        }),
      },
      {
        key: "wikipedia.summary",
        name: "Get Wikipedia Article Summary",
        description:
          "Retrieve the full overview, plain-text summary, definition, and reference link for a specific Wikipedia article title.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          title: z.string().min(1).describe("The exact title of the Wikipedia page or entity"),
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
      switch (toolKey) {
        case "wikipedia.search": {
          const query = String(input.query || "").trim();
          const limit = input.limit || 5;

          const url = `${WikipediaConnector.API_URL}?action=query&list=search&srsearch=${encodeURIComponent(
            query
          )}&utf8=&format=json&srlimit=${limit}`;

          const res = await connectorFetch(url, {
            headers: { "User-Agent": WikipediaConnector.USER_AGENT },
            timeoutMs: 8000,
          });

          if (!res.ok) {
            throw new Error(`Wikipedia search API returned HTTP ${res.status}`);
          }

          const data: { query?: { search?: { title: string; snippet?: string; pageid?: number; wordcount?: number }[] } } = await res.json();
          const searchItems = data.query?.search || [];

          const results = searchItems.map((item) => ({
            title: item.title,
            snippet: (item.snippet || "").replace(/<[^>]+>/g, "").trim(),
            pageId: item.pageid,
            wordCount: item.wordcount,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`,
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              query,
              totalFound: results.length,
              results,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "wikipedia.summary": {
          const rawTitle = String(input.title || "").trim().replace(/ /g, "_");
          const url = `${WikipediaConnector.SUMMARY_URL}/${encodeURIComponent(rawTitle)}`;

          const res = await connectorFetch(url, {
            headers: { "User-Agent": WikipediaConnector.USER_AGENT },
            timeoutMs: 8000,
          });

          if (!res.ok) {
            if (res.status === 404) {
              return {
                success: true,
                status: "SUCCESS",
                data: {
                  title: input.title,
                  found: false,
                  message: `No Wikipedia article found with title '${input.title}'.`,
                },
                fetchedAt: new Date().toISOString(),
                isLive: true,
              };
            }
            throw new Error(`Wikipedia summary API returned HTTP ${res.status}`);
          }

          const data: { title?: string; description?: string; extract?: string; content_urls?: { desktop?: { page?: string } }; thumbnail?: { source?: string } } = await res.json();

          return {
            success: true,
            status: "SUCCESS",
            data: {
              title: data.title,
              description: data.description || null,
              extract: data.extract || null,
              pageUrl: data.content_urls?.desktop?.page || null,
              thumbnailUrl: data.thumbnail?.source || null,
              found: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: {
              code: "TOOL_NOT_FOUND",
              message: `Unknown tool key '${toolKey}' in WikipediaConnector.`,
            },
            fetchedAt: new Date().toISOString(),
            isLive: false,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: "EXECUTION_FAILED",
          message: errorMessage(err, "Wikipedia operation failed."),
        },
        fetchedAt: new Date().toISOString(),
        isLive: false,
      };
    }
  }
}
