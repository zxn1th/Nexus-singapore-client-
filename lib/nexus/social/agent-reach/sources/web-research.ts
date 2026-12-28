import { parsePublicUrl, safePublicFetch, urlMayCarryData } from "../../../connectors/core/safe-url";
import { SourceRecord } from "../types";

/**
 * Validates URLs against SSRF (Server-Side Request Forgery) attacks.
 * Blocks private IP ranges, local hostnames, and invalid protocols.
 */
export function isSafePublicUrl(urlString: string): boolean {
  try {
    parsePublicUrl(urlString);
    return true;
  } catch {
    return false;
  }
}

/**
 * Searches the public web via DuckDuckGo Instant Answer and HTML scraping.
 * Returns normalized SourceRecord items.
 */
export async function searchPublicWeb(query: string, maxResults = 5): Promise<SourceRecord[]> {
  const records: SourceRecord[] = [];
  const retrievedAt = new Date().toISOString();

  // 1. DuckDuckGo Instant Answer API
  try {
    const instantUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(instantUrl, {
      headers: { "User-Agent": "NEXUS-Social-Agent-Reach/2.0" },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const data: {
        AbstractURL?: string; Heading?: string; AbstractText?: string;
        RelatedTopics?: { FirstURL?: string; Text?: string }[];
      } = await res.json();
      if (data.AbstractURL && isSafePublicUrl(data.AbstractURL) && data.AbstractText) {
        records.push({
          url: data.AbstractURL,
          title: data.Heading || query,
          platform: "web",
          retrievedAt,
          excerpt: data.AbstractText,
          reliability: "VERIFIED_PRIMARY",
        });
      }

      if (Array.isArray(data.RelatedTopics)) {
        for (const topic of data.RelatedTopics) {
          if (records.length >= maxResults) break;
          if (topic.FirstURL && isSafePublicUrl(topic.FirstURL) && topic.Text) {
            records.push({
              url: topic.FirstURL,
              title: topic.Text.split(" - ")[0] || topic.Text.slice(0, 60),
              platform: "web",
              retrievedAt,
              excerpt: topic.Text,
              reliability: "VERIFIED_PRIMARY",
            });
          }
        }
      }
    }
  } catch {
    // Continue to HTML fallback
  }

  // 2. DuckDuckGo HTML search fallback if records < maxResults
  if (records.length < maxResults) {
    try {
      const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      const res = await fetch(htmlUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        signal: AbortSignal.timeout(6000),
      });

      if (res.ok) {
        const html = await res.text();
        const resultBlocks = html.split('<div class="result results_links results_links_deep');

        for (let i = 1; i < resultBlocks.length && records.length < maxResults; i++) {
          const block = resultBlocks[i];
          const urlMatch = block.match(/href="([^"]+)"/);
          const titleMatch = block.match(/<a class="result__url"[^>]*>([^<]+)<\/a>/) ||
            block.match(/class="result__snippet[^>]*>([\s\S]*?)<\/a>/);
          const snippetMatch = block.match(/class="result__snippet[^>]*>([\s\S]*?)<\/a>/);

          if (urlMatch) {
            let directUrl = urlMatch[1];
            // Decode DDG redirect URL: //duckduckgo.com/l/?uddg=https%3A%2F%2F...
            if (directUrl.includes("uddg=")) {
              const uddgPart = directUrl.split("uddg=")[1]?.split("&")[0];
              if (uddgPart) directUrl = decodeURIComponent(uddgPart);
            }

            if (isSafePublicUrl(directUrl) && !records.some((r) => r.url === directUrl)) {
              const cleanSnippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, "").trim() : "";
              const cleanTitle = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").trim() : directUrl;

              records.push({
                url: directUrl,
                title: cleanTitle || query,
                platform: "web",
                retrievedAt,
                excerpt: cleanSnippet || "Public web result",
                reliability: "VERIFIED_PRIMARY",
              });
            }
          }
        }
      }
    } catch {
      // Ignored
    }
  }

  return records;
}

/**
 * Fetches page content safely and strips HTML tags.
 */
export async function readPublicWebPage(url: string, maxCharacters = 3000): Promise<string> {
  if (!isSafePublicUrl(url)) {
    throw new Error("URL is forbidden or points to a private/internal network.");
  }

  // This reader runs without an approval step, so the address must not be able to carry private
  // information out. Anything after ? or # is dropped, and an address that still looks like it is
  // carrying data (a very long path or token) is refused.
  const parsed = parsePublicUrl(url);
  parsed.search = "";
  parsed.hash = "";
  url = parsed.toString();
  if (urlMayCarryData(url)) {
    throw new Error("That web address is too long or unusual to open automatically.");
  }

  // Use Jina Reader as primary clean markdown converter
  try {
    const jinaUrl = `https://r.jina.ai/${url}`;
    const res = await fetch(jinaUrl, {
      headers: { "User-Agent": "NEXUS-Social-Agent-Reach/2.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const text = await res.text();
      if (text.length > 50) {
        return text.slice(0, maxCharacters);
      }
    }
  } catch {
    // Fall back to direct fetch
  }

  // Direct fetch fallback: public websites only, with every redirect checked again.
  const res = await safePublicFetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
    timeoutMs: 6000,
    maxRetries: 0,
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch web page (HTTP ${res.status})`);
  }

  const rawHtml = await res.text();
  const cleaned = rawHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned.slice(0, maxCharacters);
}
