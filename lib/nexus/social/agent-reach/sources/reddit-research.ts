import { SourceRecord } from "../types";

/**
 * Searches public Reddit discussions and normalizes posts into SourceRecord items.
 */
export async function searchRedditDiscussions(
  query: string,
  subreddit?: string,
  maxResults = 5
): Promise<SourceRecord[]> {
  const records: SourceRecord[] = [];
  const retrievedAt = new Date().toISOString();

  try {
    const endpoint = subreddit
      ? `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/search.json?q=${encodeURIComponent(query)}&restrict_sr=on&sort=relevance&limit=${maxResults}`
      : `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=relevance&limit=${maxResults}`;

    const res = await fetch(endpoint, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) NEXUS-Research/2.0",
      },
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data: {
        data?: { children?: { data?: {
          permalink?: string; title?: string; selftext?: string; author?: string;
          created_utc?: number; score?: number; num_comments?: number;
        } }[] };
      } = await res.json();
      const children = data?.data?.children || [];

      for (const child of children) {
        const p = child?.data;
        if (!p || !p.permalink) continue;

        const permalink = `https://www.reddit.com${p.permalink}`;
        const cleanTitle = p.title || "Reddit Post";
        const selftext = (p.selftext || "").slice(0, 300);

        records.push({
          url: permalink,
          title: cleanTitle,
          platform: "reddit",
          author: p.author ? `u/${p.author}` : undefined,
          publishedAt: p.created_utc ? new Date(p.created_utc * 1000).toISOString() : undefined,
          retrievedAt,
          excerpt: selftext ? `${cleanTitle} — ${selftext}` : cleanTitle,
          engagement: {
            likes: Number(p.score) || 0,
            comments: Number(p.num_comments) || 0,
            provenance: "Public Reddit API (upvotes & comments)",
          },
          reliability: "VERIFIED_PRIMARY",
        });

        if (records.length >= maxResults) break;
      }
    }
  } catch {
    // If Reddit is blocked or rate limited, gracefully return empty
  }

  return records;
}
