import { safeHttpUrl } from "@/lib/nexus/tool-routes";

export interface BrowserResult {
  title: string;
  url: string;
  snippet: string;
}

export function readBrowserResults(value: unknown): BrowserResult[] {
  if (!value || typeof value !== "object" || !("results" in value) || !Array.isArray(value.results)) return [];

  const results: BrowserResult[] = [];
  const seen = new Set<string>();
  for (const item of value.results as unknown[]) {
    if (!item || typeof item !== "object" || !("url" in item) || typeof item.url !== "string" || !safeHttpUrl(item.url) || seen.has(item.url)) continue;
    seen.add(item.url);
    results.push({
      url: item.url,
      title: "title" in item && typeof item.title === "string" && item.title ? item.title : item.url,
      snippet: "snippet" in item && typeof item.snippet === "string" ? item.snippet : "",
    });
  }
  return results;
}
