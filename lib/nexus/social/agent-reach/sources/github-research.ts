import { SourceRecord } from "../types";

/**
 * Searches public GitHub repositories and discussions.
 */
export async function searchGitHubRepos(query: string, maxResults = 5): Promise<SourceRecord[]> {
  const records: SourceRecord[] = [];
  const retrievedAt = new Date().toISOString();

  try {
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${maxResults}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "NEXUS-Social-Agent-Reach/2.0",
        Accept: "application/vnd.github.v3+json",
      },
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data: {
        items?: {
          html_url?: string; full_name?: string; description?: string; owner?: { login?: string };
          created_at?: string; stargazers_count?: number; forks_count?: number;
        }[];
      } = await res.json();
      const items = data.items || [];

      for (const item of items) {
        if (!item.html_url) continue;

        records.push({
          url: item.html_url,
          title: `${item.full_name}: ${item.description || "GitHub Repository"}`,
          platform: "github",
          author: item.owner?.login,
          publishedAt: item.created_at,
          retrievedAt,
          excerpt: item.description || `Repository with ${item.stargazers_count} stars`,
          engagement: {
            likes: Number(item.stargazers_count) || 0,
            comments: Number(item.forks_count) || 0,
            provenance: "Public GitHub API (stars & forks)",
          },
          reliability: "VERIFIED_PRIMARY",
        });
      }
    }
  } catch {
    // If rate-limited, fail gracefully
  }

  return records;
}
