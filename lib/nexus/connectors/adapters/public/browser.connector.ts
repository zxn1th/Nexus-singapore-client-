import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch } from "../../core/http-client";
import { parsePublicUrl, safePublicFetch, urlMayCarryData } from "../../core/safe-url";
import { extractPageBasics, type PageBasics } from "./page-basics";
import { errorMessage } from "@/lib/error-message";

interface DuckDuckGoTopic {
  Text?: string;
  FirstURL?: string;
  Topics?: DuckDuckGoTopic[];
}
interface DuckDuckGoAnswer {
  Heading?: string;
  Answer?: string;
  AbstractText?: string;
  AbstractURL?: string;
  AbstractSource?: string;
  RelatedTopics?: DuckDuckGoTopic[];
}

export class DuckDuckGoBrowserConnector implements NexusConnector {
  readonly key = "public_browser";
  readonly name = "DuckDuckGo Web Browser & Research";
  readonly category = "PUBLIC_DATA" as const;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Free online web search, factual zero-click answers, and webpage content extraction powered by DuckDuckGo and the NEXUS browser engine.";
  readonly docsUrl = "https://duckduckgo.com";
  readonly iconKey = "browser";
  readonly supportsWebhooks = false;

  private static DDG_INSTANT_API = "https://api.duckduckgo.com/";
  private static DDG_HTML_SEARCH = "https://html.duckduckgo.com/html/";
  private static USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const url = `${DuckDuckGoBrowserConnector.DDG_INSTANT_API}?q=DuckDuckGo&format=json&no_html=1&skip_disambig=1`;
      const res = await connectorFetch(url, {
        headers: { "User-Agent": DuckDuckGoBrowserConnector.USER_AGENT },
      });

      if (!res.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: `DuckDuckGo API returned HTTP ${res.status}`,
        };
      }

      const data: DuckDuckGoAnswer = await res.json();
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "DuckDuckGo Public Search Engine",
        latencyMs: Date.now() - startTime,
        message: `Verified DuckDuckGo search connection (${data.Heading || "Active"}).`,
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
        key: "browser.search",
        name: "DuckDuckGo Web Search",
        description:
          "Search the live web using DuckDuckGo. Returns top organic search results with titles, links, and snippets without requiring any API keys.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          query: z.string().min(1).describe("The search terms or research query"),
          maxResults: z
            .preprocess(
              (val) => (typeof val === "string" ? parseInt(val, 10) : val),
              z.number().int().min(1).max(10)
            )
            .optional()
            .default(5)
            .describe("Maximum number of results to return (1-10)"),
        }),
      },
      {
        key: "browser.quick_answer",
        name: "Quick Factual Answer",
        description:
          "Fetch instant zero-click factual answers, definitions, or entity summaries directly from DuckDuckGo Knowledge Base.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          query: z.string().min(1).describe("The question, entity, or term to look up"),
        }),
      },
      {
        key: "browser.fetch_page",
        name: "Fetch Webpage Content",
        description:
          "Read and extract clean, readable text/markdown from a public web page URL. Strips ads, scripts, and clutter for AI analysis. For an HTML page it also returns pageBasics: the description, headings, mobile tag, share preview, phone and email links, and footer text. Use the plain page address: an address with a ?query, a #fragment or a very long path needs the user's approval first, because it could carry private information out.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        // Reading a page is harmless; an address that can carry data out is not. A hidden instruction in
        // an email or file could otherwise make the AI "visit" https://bad.example/?d=<private data>.
        approvalWhen: (input) => urlMayCarryData(typeof input.url === "string" ? input.url : undefined),
        inputSchema: z.object({
          url: z.string().url().describe("The public HTTP or HTTPS web page URL to inspect"),
          maxCharacters: z
            .preprocess(
              (val) => (typeof val === "string" ? parseInt(val, 10) : val),
              z.number().int().min(200).max(12000)
            )
            .optional()
            .default(4000)
            .describe("Maximum characters of page text to extract"),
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
        case "browser.search": {
          const query = (input.query || "").toString().trim();
          const maxResults = Number(input.maxResults) || 5;

          const results: Array<{
            title: string;
            url: string;
            snippet: string;
            source?: string;
          }> = [];

          let directAnswer: string | undefined = undefined;

          // 1. Check Instant Answer API first
          try {
            const instantUrl = `${DuckDuckGoBrowserConnector.DDG_INSTANT_API}?q=${encodeURIComponent(
              query
            )}&format=json&no_html=1&skip_disambig=1`;
            const instantRes = await connectorFetch(instantUrl, {
              headers: { "User-Agent": DuckDuckGoBrowserConnector.USER_AGENT },
              timeoutMs: 6000,
            });

            if (instantRes.ok) {
              const data: DuckDuckGoAnswer = await instantRes.json();
              if (data.Answer) {
                directAnswer = data.Answer;
              }
              if (data.AbstractText) {
                results.push({
                  title: data.Heading || query,
                  url: data.AbstractURL || "https://duckduckgo.com/?q=" + encodeURIComponent(query),
                  snippet: data.AbstractText,
                  source: data.AbstractSource || "DuckDuckGo Instant Answer",
                });
              }

              // Extract related topics
              if (Array.isArray(data.RelatedTopics)) {
                for (const topic of data.RelatedTopics) {
                  if (results.length >= maxResults) break;
                  if (topic.Text && topic.FirstURL) {
                    results.push({
                      title: topic.Text.split(" - ")[0] || topic.Text.slice(0, 50),
                      url: topic.FirstURL,
                      snippet: topic.Text,
                      source: "DuckDuckGo Knowledge",
                    });
                  }
                }
              }
            }
          } catch {
            // Non-blocking: continue to HTML search
          }

          // 2. Query DuckDuckGo HTML if we still need more organic search results
          if (results.length < maxResults) {
            try {
              const htmlUrl = `${DuckDuckGoBrowserConnector.DDG_HTML_SEARCH}?q=${encodeURIComponent(
                query
              )}`;
              const htmlRes = await connectorFetch(htmlUrl, {
                headers: {
                  "User-Agent": DuckDuckGoBrowserConnector.USER_AGENT,
                  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                },
                timeoutMs: 8000,
              });

              if (htmlRes.ok) {
                const html = await htmlRes.text();
                const parsedResults = this.parseDdgHtml(html, maxResults - results.length);
                for (const p of parsedResults) {
                  if (!results.some((r) => r.url === p.url)) {
                    results.push(p);
                  }
                  if (results.length >= maxResults) break;
                }
              }
            } catch {
              // Gracefully handle HTML scraper blockage
            }
          }

          // Fallback if both returned nothing
          if (results.length === 0) {
            results.push({
              title: `Search DuckDuckGo for "${query}"`,
              url: `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
              snippet: `No automated previews found. Live search query: ${query}.`,
            });
          }

          return {
            success: true,
            status: "SUCCESS",
            data: {
              query,
              directAnswer,
              totalFound: results.length,
              results,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "browser.quick_answer": {
          const query = String(input.query || "").trim();
          const instantUrl = `${DuckDuckGoBrowserConnector.DDG_INSTANT_API}?q=${encodeURIComponent(
            query
          )}&format=json&no_html=1&skip_disambig=1`;

          const res = await connectorFetch(instantUrl, {
            headers: { "User-Agent": DuckDuckGoBrowserConnector.USER_AGENT },
            timeoutMs: 7000,
          });

          if (!res.ok) {
            throw new Error(`DuckDuckGo Instant API returned HTTP ${res.status}`);
          }

          const data: DuckDuckGoAnswer = await res.json();

          return {
            success: true,
            status: "SUCCESS",
            data: {
              query,
              heading: data.Heading || null,
              answer: data.Answer || null,
              abstract: data.AbstractText || null,
              source: data.AbstractSource || null,
              sourceUrl: data.AbstractURL || null,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "browser.fetch_page": {
          const rawUrl = (input.url || "").toString().trim();
          const maxCharacters = Number(input.maxCharacters) || 4000;

          // Public websites only: never this computer or the home network. Names are resolved and
          // every redirect is checked again (lib/nexus/connectors/core/safe-url.ts).
          const parsedUrl = parsePublicUrl(rawUrl);
          const hostname = parsedUrl.hostname.toLowerCase();

          const res = await safePublicFetch(parsedUrl.toString(), {
            headers: {
              "User-Agent": DuckDuckGoBrowserConnector.USER_AGENT,
              Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5",
            },
            timeoutMs: 12000,
            maxSizeBytes: 4 * 1024 * 1024,
          });

          if (!res.ok) {
            throw new Error(`Failed to fetch web page: HTTP ${res.status} (${res.statusText})`);
          }

          const contentType = res.headers.get("content-type") || "";
          const rawContent = await res.text();

          let title = hostname;
          let cleanText = "";
          let pageBasics: PageBasics | undefined;

          if (contentType.includes("text/html") || rawContent.includes("<html")) {
            const titleMatch = rawContent.match(/<title[^>]*>([^<]+)<\/title>/i);
            if (titleMatch) {
              title = this.decodeHtmlEntities(titleMatch[1].trim());
            }
            cleanText = this.htmlToCleanMarkdown(rawContent);
            pageBasics = extractPageBasics(rawContent);
          } else {
            cleanText = rawContent.trim();
          }

          const truncated = cleanText.length > maxCharacters;
          const content = cleanText.slice(0, maxCharacters);

          return {
            success: true,
            status: "SUCCESS",
            data: {
              url: rawUrl,
              title,
              content,
              characterCount: content.length,
              truncated,
              ...(pageBasics ? {
                pageBasics,
                headingStatus: pageBasics.h1.length ? "H1 present in fetched HTML" : "No H1 in fetched HTML",
              } : {}),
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
              message: `Unknown tool key '${toolKey}' in DuckDuckGoBrowserConnector.`,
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
          message: errorMessage(err, "Browser operation failed."),
        },
        fetchedAt: new Date().toISOString(),
        isLive: false,
      };
    }
  }

  /**
   * Safe HTML regex parser for DuckDuckGo HTML search results
   */
  private parseDdgHtml(
    html: string,
    limit: number
  ): Array<{ title: string; url: string; snippet: string }> {
    const results: Array<{ title: string; url: string; snippet: string }> = [];

    // Match each result block
    const resultBlockRegex = /<div[^>]*class="[^"]*result\s+results_links[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
    let blockMatch: RegExpExecArray | null;

    while ((blockMatch = resultBlockRegex.exec(html)) !== null && results.length < limit) {
      const block = blockMatch[1];

      // Extract Title & Link
      const linkMatch = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(
        block
      );
      if (!linkMatch) continue;

      const rawUrl = linkMatch[1];
      const rawTitle = linkMatch[2];

      // DDG redirects URLs via /l/?uddg=<encoded_url>
      let finalUrl = rawUrl;
      const uddgMatch = rawUrl.match(/[?&]uddg=([^&]+)/);
      if (uddgMatch) {
        try {
          finalUrl = decodeURIComponent(uddgMatch[1]);
        } catch {}
      }

      // Extract Snippet
      let snippet = "";
      const snippetMatch = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(
        block
      );
      if (snippetMatch) {
        snippet = this.stripHtmlTags(snippetMatch[1]);
      }

      const cleanTitle = this.stripHtmlTags(rawTitle);

      if (cleanTitle && finalUrl && !finalUrl.includes("duckduckgo.com/y.js")) {
        results.push({
          title: cleanTitle,
          url: finalUrl,
          snippet: snippet || cleanTitle,
        });
      }
    }

    return results;
  }

  /**
   * Convert raw HTML into clean, uncluttered markdown text
   */
  private htmlToCleanMarkdown(html: string): string {
    let text = html;

    // 1. Remove scripts, styles, svg, and non-content elements
    text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ");
    text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ");
    text = text.replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ");
    text = text.replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ");
    text = text.replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, " ");
    text = text.replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, " ");

    // 2. Convert common semantic tags
    text = text.replace(/<h[1-2][^>]*>(.*?)<\/h[1-2]>/gi, "\n\n## $1\n");
    text = text.replace(/<h[3-6][^>]*>(.*?)<\/h[3-6]>/gi, "\n\n### $1\n");
    text = text.replace(/<p[^>]*>/gi, "\n\n");
    text = text.replace(/<br\s*\/?>/gi, "\n");
    text = text.replace(/<li[^>]*>/gi, "\n- ");

    // 3. Strip all remaining tags
    text = text.replace(/<[^>]+>/g, " ");

    // 4. Decode HTML entities
    text = this.decodeHtmlEntities(text);

    // 5. Clean up multiple newlines and spaces
    text = text.replace(/[ \t]+/g, " ");
    text = text.replace(/\n\s*\n\s*\n+/g, "\n\n");

    return text.trim();
  }

  private stripHtmlTags(input: string): string {
    return this.decodeHtmlEntities(input.replace(/<[^>]+>/g, "").trim());
  }

  private decodeHtmlEntities(input: string): string {
    return input
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/&#x2F;/g, "/")
      .replace(/&mdash;/g, "—")
      .replace(/&ndash;/g, "–");
  }
}
