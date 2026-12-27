import { secondBrainRetrieval } from "../second-brain/retrieval";
import { MAX_NAME, parseBudget, parsePropertyType, type PropertyType } from "./rules";
import { requireRea } from "./service";

/**
 * "Import from NEXUS Brain": looks through the files the user already put in NEXUS Brain for text
 * that reads like a property listing, and offers each one as a suggestion. Nothing is saved here.
 * The user checks and corrects each suggestion and saves it as a listing themselves.
 * A price is only suggested when it is written in the file. NEXUS never works one out.
 */

export interface BrainListingSuggestion {
  /** Stable key for the screen. */
  key: string;
  documentTitle: string;
  citation: string;
  excerpt: string;
  suggested: { title: string; propertyType: PropertyType | null; priceSgd: number | null; area: string };
}

export interface BrainDeps {
  search: (query: { workspaceId: string; userId: string; query: string; limit: number }) => Promise<Array<{ documentId: string; documentTitle: string; chunkIndex: number; excerpt: string; citation: string }>>;
}
export const defaultBrainDeps = (): BrainDeps => ({ search: (query) => secondBrainRetrieval.search(query) });

const QUERY = "property listing for sale asking price condo HDB flat landed bedroom sqft";
const PRICE = /(?:S\$|SGD|\$)\s?\d[\d,.]*\s?(?:m|mil|million|k)?\b/i;

const oneLine = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export async function suggestListingsFromBrain(userId: string, workspaceId: string, deps: BrainDeps = defaultBrainDeps()): Promise<BrainListingSuggestion[]> {
  await requireRea(userId, workspaceId);
  const results = await deps.search({ workspaceId, userId, query: QUERY, limit: 8 });
  return results.map((r) => {
    const excerpt = oneLine(r.excerpt, 400);
    const priceText = excerpt.match(PRICE)?.[0] || "";
    return {
      key: `${r.documentId}:${r.chunkIndex}`,
      documentTitle: oneLine(r.documentTitle, 120),
      citation: oneLine(r.citation, 160),
      excerpt,
      suggested: { title: oneLine(r.documentTitle, MAX_NAME), propertyType: parsePropertyType(excerpt), priceSgd: priceText ? parseBudget(priceText) : null, area: "" },
    };
  });
}
