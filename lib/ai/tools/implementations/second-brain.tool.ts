import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import type { SupportedFileFormat } from "@/lib/nexus/second-brain/types";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";
import { secondBrainRetrieval, formatCitation } from "@/lib/nexus/second-brain/retrieval";
import { brainFolderDocumentIds } from "@/lib/nexus/brain-folder/sync";

/**
 * 1. second_brain.search
 */
export const secondBrainSearchTool: NexusTool = {
  key: "second_brain.search",
  name: "Search Workspace Second Brain",
  description: "Search authorized documents, spreadsheets, slides, PDFs, notes, and uploaded files in the workspace Second Brain with exact citations.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    query: z.string().describe("Search query to retrieve relevant knowledge and facts"),
    limit: z.number().optional().default(5).describe("Maximum number of excerpts to return"),
    fileFormat: z.enum(["pdf", "docx", "xlsx", "csv", "pptx", "txt", "md", "html"]).optional().describe("Filter by specific document format"),
  }),
  execute: async (context: NexusToolContext, input: { query: string; limit?: number; fileFormat?: SupportedFileFormat }) => {
    const results = await secondBrainRetrieval.search({
      workspaceId: context.workspaceId,
      userId: context.userId,
      query: input.query,
      limit: input.limit || 5,
      fileFormats: input.fileFormat ? [input.fileFormat] : undefined,
    });

    return {
      query: input.query,
      matchCount: results.length,
      evidenceSummary: secondBrainRetrieval.buildEvidenceContext(results),
      results: results.map((r) => ({
        documentId: r.documentId,
        chunkIndex: r.chunkIndex,
        title: r.documentTitle,
        format: r.fileFormat,
        citation: r.citation,
        score: Math.round(r.score * 10) / 10,
        excerpt: r.excerpt,
        provenance: r.provenance,
      })),
    };
  },
};

/** The most excerpts a price list lookup can return, whatever the AI asks for. */
export const PRICE_LIST_MAX_RESULTS = 5;

/**
 * 1b. second_brain.search_price_list
 * Narrow search for the Quote Writer: only files the owner put in this workspace's NEXUS Brain
 * folder, never other Second Brain uploads, and at most PRICE_LIST_MAX_RESULTS excerpts.
 */
export const secondBrainSearchPriceListTool: NexusTool = {
  key: "second_brain.search_price_list",
  name: "Search Saved Price List",
  description: "Search only the files in the workspace's NEXUS Brain folder (for example a price list) for matching price lines, with the file name.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    query: z.string().describe("The item or service to find a price for"),
    limit: z.number().optional().describe(`Maximum excerpts (at most ${PRICE_LIST_MAX_RESULTS})`),
  }),
  execute: async (context: NexusToolContext, input: { query: string; limit?: number }) => {
    const documentIds = await brainFolderDocumentIds(context.workspaceId);
    if (documentIds.length === 0) {
      return { query: input.query, matchCount: 0, evidenceSummary: "", results: [], note: "No files are synced from the NEXUS Brain folder yet." };
    }
    const limit = Math.min(Math.max(1, Math.floor(input.limit || PRICE_LIST_MAX_RESULTS)), PRICE_LIST_MAX_RESULTS);
    const results = await secondBrainRetrieval.search({
      workspaceId: context.workspaceId,
      userId: context.userId,
      query: input.query,
      limit,
      documentIds,
    });
    return {
      query: input.query,
      matchCount: results.length,
      evidenceSummary: secondBrainRetrieval.buildEvidenceContext(results),
      results: results.map((r) => ({
        title: r.documentTitle,
        citation: r.citation,
        excerpt: r.excerpt,
      })),
    };
  },
};

/**
 * 2. second_brain.open_document
 */
export const secondBrainOpenDocumentTool: NexusTool = {
  key: "second_brain.open_document",
  name: "Open Second Brain Document",
  description: "Inspect detailed structure, metadata, slide/page count, sheet names, and initial summary of an indexed document.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    documentId: z.string().describe("ID of the document to inspect"),
  }),
  execute: async (context: NexusToolContext, input: { documentId: string }) => {
    const doc = secondBrainStore.getDocument(context.workspaceId, input.documentId);
    if (!doc) {
      return { error: `Document ${input.documentId} not found in this workspace.` };
    }

    return {
      documentId: doc.id,
      title: doc.title,
      format: doc.fileFormat,
      sourceType: doc.sourceType,
      status: doc.status,
      summary: doc.summary,
      chunkCount: doc.chunkCount,
      collection: doc.collection,
      tags: doc.tags,
      metadata: doc.metadata,
      createdAt: doc.createdAt,
      indexedAt: doc.indexedAt,
    };
  },
};

/**
 * 3. second_brain.retrieve_chunks
 */
export const secondBrainRetrieveChunksTool: NexusTool = {
  key: "second_brain.retrieve_chunks",
  name: "Retrieve Second Brain Document Chunks",
  description: "Retrieve raw extracted chunks from a specific document with full provenance (page, sheet, slide, heading references).",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    documentId: z.string().describe("ID of the document"),
    chunkIndices: z.array(z.number()).optional().describe("Specific chunk indices to retrieve"),
    maxChunks: z.number().optional().default(10).describe("Maximum chunks to return"),
  }),
  execute: async (context: NexusToolContext, input: { documentId: string; chunkIndices?: number[]; maxChunks?: number }) => {
    const allChunks = secondBrainStore.getChunks(context.workspaceId, input.documentId);
    if (allChunks.length === 0) {
      return { error: `No chunks found for document ${input.documentId}.` };
    }

    let selected = allChunks;
    if (input.chunkIndices && input.chunkIndices.length > 0) {
      selected = allChunks.filter((c) => input.chunkIndices!.includes(c.chunkIndex));
    }

    const limit = input.maxChunks || 10;
    return {
      documentId: input.documentId,
      totalChunksAvailable: allChunks.length,
      retrievedCount: Math.min(selected.length, limit),
      chunks: selected.slice(0, limit).map((c) => ({
        index: c.chunkIndex,
        citation: formatCitation(c),
        content: c.content,
        provenance: c.provenance,
      })),
    };
  },
};

/**
 * 4. second_brain.list_sources
 */
export const secondBrainListSourcesTool: NexusTool = {
  key: "second_brain.list_sources",
  name: "List Second Brain Knowledge Sources",
  description: "List all indexed documents, spreadsheets, presentations, and files in the workspace.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    collection: z.string().optional().describe("Filter by collection name"),
  }),
  execute: async (context: NexusToolContext, input: { collection?: string }) => {
    const docs = secondBrainStore.listDocuments(context.workspaceId, {
      collection: input.collection,
      status: "INDEXED",
    });

    return {
      workspaceId: context.workspaceId,
      count: docs.length,
      sources: docs.map((d) => ({
        id: d.id,
        title: d.title,
        format: d.fileFormat,
        sourceType: d.sourceType,
        chunkCount: d.chunkCount,
        collection: d.collection,
        tags: d.tags,
        metadata: d.metadata,
        indexedAt: d.indexedAt,
      })),
    };
  },
};

/**
 * 5. second_brain.summarize_document
 */
export const secondBrainSummarizeDocumentTool: NexusTool = {
  key: "second_brain.summarize_document",
  name: "Summarize Second Brain Document",
  description: "Generate a cited summary and key claims from an indexed workspace document.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "READ_MEMORY"],
  inputSchema: z.object({
    documentId: z.string().describe("ID of the document to summarize"),
  }),
  execute: async (context: NexusToolContext, input: { documentId: string }) => {
    const doc = secondBrainStore.getDocument(context.workspaceId, input.documentId);
    if (!doc) {
      return { error: `Document ${input.documentId} not found.` };
    }

    const chunks = secondBrainStore.getChunks(context.workspaceId, input.documentId);
    const keyPoints = chunks.slice(0, 5).map((c) => ({
      citation: formatCitation(c),
      excerpt: c.content.slice(0, 250),
    }));

    return {
      documentId: doc.id,
      title: doc.title,
      format: doc.fileFormat,
      summary: doc.summary || "Summary generated from indexed chunks.",
      totalChunks: chunks.length,
      keyPoints,
    };
  },
};
