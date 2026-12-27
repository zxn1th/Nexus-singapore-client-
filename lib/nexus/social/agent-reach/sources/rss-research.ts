import { SourceRecord } from "../types";
import { isSafePublicUrl } from "./web-research";
import { safePublicFetch } from "../../../connectors/core/safe-url";

/**
 * Fetches and parses an RSS or Atom feed into normalized SourceRecord items.
 */
export async function fetchRssFeed(feedUrl: string, maxItems = 6): Promise<SourceRecord[]> {
  if (!isSafePublicUrl(feedUrl)) {
    throw new Error("RSS feed URL is invalid or points to an internal network.");
  }

  const records: SourceRecord[] = [];
  const retrievedAt = new Date().toISOString();

  try {
    // Public websites only, with every redirect checked again.
    const res = await safePublicFetch(feedUrl, {
      headers: {
        "User-Agent": "NEXUS-RSS-Intelligence/2.0",
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      },
      timeoutMs: 6000,
      maxRetries: 0,
    });

    if (!res.ok) {
      return [];
    }

    const xml = await res.text();

    // Parse RSS <item> blocks
    const items = xml.split("<item>");
    if (items.length > 1) {
      for (let i = 1; i < items.length && records.length < maxItems; i++) {
        const itemBlock = items[i].split("</item>")[0];
        const titleMatch = itemBlock.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
        const linkMatch = itemBlock.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/);
        const descMatch = itemBlock.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/);
        const pubDateMatch = itemBlock.match(/<pubDate>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/pubDate>/);
        const authorMatch = itemBlock.match(/<dc:creator>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/dc:creator>/);

        const url = linkMatch ? linkMatch[1].trim() : "";
        const title = titleMatch ? titleMatch[1].trim() : "Feed Article";
        const desc = descMatch ? descMatch[1].replace(/<[^>]+>/g, "").trim().slice(0, 250) : "";
        let publishedAt: string | undefined = undefined;
        if (pubDateMatch) {
          try {
            publishedAt = new Date(pubDateMatch[1].trim()).toISOString();
          } catch {}
        }

        if (url && isSafePublicUrl(url)) {
          records.push({
            url,
            title,
            platform: "rss",
            author: authorMatch ? authorMatch[1].trim() : undefined,
            publishedAt,
            retrievedAt,
            excerpt: desc || title,
            reliability: "VERIFIED_PRIMARY",
          });
        }
      }
    } else {
      // Parse Atom <entry> blocks
      const entries = xml.split("<entry>");
      for (let i = 1; i < entries.length && records.length < maxItems; i++) {
        const entryBlock = entries[i].split("</entry>")[0];
        const titleMatch = entryBlock.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
        const linkMatch = entryBlock.match(/<link[^>]*href="([^"]+)"/);
        const summaryMatch = entryBlock.match(/<summary[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/summary>/);
        const updatedMatch = entryBlock.match(/<updated>(.*?)<\/updated>/);

        const url = linkMatch ? linkMatch[1].trim() : "";
        const title = titleMatch ? titleMatch[1].trim() : "Feed Article";
        const desc = summaryMatch ? summaryMatch[1].replace(/<[^>]+>/g, "").trim().slice(0, 250) : "";
        let publishedAt: string | undefined = undefined;
        if (updatedMatch) {
          try {
            publishedAt = new Date(updatedMatch[1].trim()).toISOString();
          } catch {}
        }

        if (url && isSafePublicUrl(url)) {
          records.push({
            url,
            title,
            platform: "rss",
            publishedAt,
            retrievedAt,
            excerpt: desc || title,
            reliability: "VERIFIED_PRIMARY",
          });
        }
      }
    }
  } catch {
    // Return whatever records were gathered
  }

  return records;
}
