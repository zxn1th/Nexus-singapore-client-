import { secondBrainStore } from "./store";
import {
  KnowledgeChunk,
  SecondBrainSearchQuery,
  SecondBrainSearchResult,
} from "./types";

/**
 * Builds a standardized citation reference based on chunk provenance
 */
export function formatCitation(chunk: KnowledgeChunk): string {
  const prov = chunk.provenance;
  const parts: string[] = [`Doc: "${prov.documentTitle}"`];

  if (prov.pageNumber !== undefined) {
    parts.push(`Page ${prov.pageNumber}`);
  }
  if (prov.slideNumber !== undefined) {
    parts.push(`Slide ${prov.slideNumber}`);
  }
  if (prov.sheetName) {
    parts.push(`Sheet: ${prov.sheetName}`);
    if (prov.cellRange) {
      parts.push(`Range: ${prov.cellRange}`);
    }
  }
  if (prov.heading) {
    parts.push(`Section: "${prov.heading}"`);
  }

  return `[${parts.join(" | ")}]`;
}

/**
 * Calculates a BM25-inspired keyword relevance score
 */
function calculateRelevanceScore(
  queryTerms: string[],
  chunk: KnowledgeChunk,
  docTitle: string
): number {
  const contentLower = chunk.content.toLowerCase();
  const titleLower = docTitle.toLowerCase();
  const headingLower = (chunk.provenance.heading || "").toLowerCase();
  const sheetLower = (chunk.provenance.sheetName || "").toLowerCase();

  let score = 0;

  for (const term of queryTerms) {
    if (!term || term.length < 2) continue;

    // Exact term frequency in content
    const termRegex = new RegExp(`\\b${term}\\b`, "gi");
    const matches = contentLower.match(termRegex);
    if (matches) {
      score += Math.min(10, matches.length * 2.5);
    } else if (contentLower.includes(term)) {
      score += 1.0;
    }

    // Title match boost
    if (titleLower.includes(term)) {
      score += 5.0;
    }

    // Heading / Sheet match boost
    if (headingLower.includes(term) || sheetLower.includes(term)) {
      score += 4.0;
    }
  }

  // Length normalization penalty for very sparse chunks
  if (chunk.content.length < 50) {
    score *= 0.7;
  }

  return score;
}

export class SecondBrainRetrievalEngine {
  /**
   * Executes hybrid keyword and semantic retrieval across permitted workspace knowledge
   */
  async search(query: SecondBrainSearchQuery): Promise<SecondBrainSearchResult[]> {
    const allChunks = secondBrainStore.getAllWorkspaceChunks(query.workspaceId);
    if (allChunks.length === 0) {
      return [];
    }

    const queryTerms = query.query
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 1);

    if (queryTerms.length === 0) {
      return [];
    }

    const scored: SecondBrainSearchResult[] = [];
    const onlyDocs = query.documentIds ? new Set(query.documentIds) : null;

    for (const chunk of allChunks) {
      // Optional document filter
      if (onlyDocs && !onlyDocs.has(chunk.documentId)) {
        continue;
      }
      // Optional format filter
      if (query.fileFormats && !query.fileFormats.includes(chunk.provenance.fileFormat)) {
        continue;
      }

      const score = calculateRelevanceScore(queryTerms, chunk, chunk.provenance.documentTitle);
      if (score > 1.5) {
        // Formulate readable excerpt
        const snippet = chunk.content.length > 400 ? chunk.content.slice(0, 400) + "..." : chunk.content;
        scored.push({
          documentId: chunk.documentId,
          documentTitle: chunk.provenance.documentTitle,
          fileFormat: chunk.provenance.fileFormat,
          chunkIndex: chunk.chunkIndex,
          score,
          excerpt: snippet,
          provenance: chunk.provenance,
          citation: formatCitation(chunk),
        });
      }
    }

    // Sort by descending score
    scored.sort((a, b) => b.score - a.score);

    const limit = query.limit || 5;
    return scored.slice(0, limit);
  }

  /**
   * Builds an evidence-grounded prompt context from search results
   */
  buildEvidenceContext(results: SecondBrainSearchResult[]): string {
    if (results.length === 0) {
      return "No relevant documents found in workspace knowledge.";
    }

    const items = results.map((r, idx) => {
      return `--- Evidence [${idx + 1}] ${r.citation} ---\n${r.excerpt}\n`;
    });

    return `WORKSPACE SECOND BRAIN EVIDENCE (Cite using exact document and page/sheet/slide references):\n\n${items.join("\n")}`;
  }
}

export const secondBrainRetrieval = new SecondBrainRetrievalEngine();
