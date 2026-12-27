import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  KnowledgeDocument,
  KnowledgeChunk,
  DocumentLifecycleStatus,
  SupportedFileFormat,
  KnowledgeSourceType,
} from "./types";
import { parseDocumentContent, computeContentHash } from "./parsers";

const DATA_ROOT = path.join(process.cwd(), "data", "second-brain");

function ensureDirectory(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function getWorkspaceDir(workspaceId: string): string {
  // Sanitize workspaceId to prevent path traversal
  const sanitized = workspaceId.replace(/[^a-zA-Z0-9_-]/g, "");
  const dir = path.join(DATA_ROOT, sanitized);
  ensureDirectory(dir);
  ensureDirectory(path.join(dir, "chunks"));
  ensureDirectory(path.join(dir, "files"));
  return dir;
}

function getIndexFilePath(workspaceId: string): string {
  return path.join(getWorkspaceDir(workspaceId), "documents.json");
}

function loadDocumentsIndex(workspaceId: string): Record<string, KnowledgeDocument> {
  const file = getIndexFilePath(workspaceId);
  if (!fs.existsSync(file)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(file, "utf8");
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveDocumentsIndex(workspaceId: string, docs: Record<string, KnowledgeDocument>): void {
  const file = getIndexFilePath(workspaceId);
  fs.writeFileSync(file, JSON.stringify(docs, null, 2), "utf8");
}

export interface IngestDocumentInput {
  workspaceId: string;
  userId: string;
  title: string;
  sourceType: KnowledgeSourceType;
  fileFormat: SupportedFileFormat;
  mimeType?: string;
  originalFileName?: string;
  buffer: Buffer;
  collection?: string;
  tags?: string[];
  sourceUrl?: string;
}

export class SecondBrainStore {
  /**
   * Ingests a new document through the truthful lifecycle:
   * UPLOADED -> PROCESSING -> INDEXED (or FAILED)
   */
  async ingestDocument(input: IngestDocumentInput): Promise<KnowledgeDocument> {
    const wsDir = getWorkspaceDir(input.workspaceId);
    const contentHash = computeContentHash(input.buffer);
    const docId = `doc_${crypto.randomBytes(12).toString("hex")}`;

    const existingDocs = loadDocumentsIndex(input.workspaceId);
    // Check for duplicate content hash
    const duplicate = Object.values(existingDocs).find((d) => d.contentHash === contentHash);
    if (duplicate) {
      return duplicate;
    }

    // Save original file
    const fileExt = input.fileFormat;
    const filePath = path.join(wsDir, "files", `${docId}.${fileExt}`);
    fs.writeFileSync(filePath, input.buffer);

    // Initial UPLOADED state
    const now = new Date().toISOString();
    const docRecord: KnowledgeDocument = {
      id: docId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      title: input.title,
      sourceType: input.sourceType,
      fileFormat: input.fileFormat,
      mimeType: input.mimeType || `application/${input.fileFormat}`,
      originalFileName: input.originalFileName || `${input.title}.${fileExt}`,
      fileSizeBytes: input.buffer.length,
      contentHash,
      status: "PROCESSING",
      chunkCount: 0,
      collection: input.collection || "General Knowledge",
      tags: input.tags || [],
      metadata: {
        sourceUrl: input.sourceUrl,
        extractedAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };

    existingDocs[docId] = docRecord;
    saveDocumentsIndex(input.workspaceId, existingDocs);

    try {
      // Execute document parsing
      const parsed = parseDocumentContent(input.buffer, input.fileFormat, input.title);

      // Create chunks
      const chunks: KnowledgeChunk[] = parsed.chunks.map((c, idx) => ({
        id: `chk_${docId}_${idx}`,
        documentId: docId,
        workspaceId: input.workspaceId,
        chunkIndex: idx,
        content: c.content,
        tokenCount: Math.ceil(c.content.length / 4),
        provenance: c.provenance,
        createdAt: now,
      }));

      // Save chunks to disk
      const chunkFile = path.join(wsDir, "chunks", `${docId}.json`);
      fs.writeFileSync(chunkFile, JSON.stringify(chunks, null, 2), "utf8");

      // Update to INDEXED state
      docRecord.status = "INDEXED";
      docRecord.chunkCount = chunks.length;
      docRecord.summary = parsed.summary;
      docRecord.metadata = {
        ...docRecord.metadata,
        ...parsed.metadata,
      };
      docRecord.indexedAt = new Date().toISOString();
      docRecord.updatedAt = new Date().toISOString();

      existingDocs[docId] = docRecord;
      saveDocumentsIndex(input.workspaceId, existingDocs);

      return docRecord;
    } catch (parseErr: any) {
      docRecord.status = "FAILED";
      docRecord.errorMessage = `Extraction failed: ${parseErr.message}`;
      docRecord.updatedAt = new Date().toISOString();

      existingDocs[docId] = docRecord;
      saveDocumentsIndex(input.workspaceId, existingDocs);

      return docRecord;
    }
  }

  /**
   * Retrieves a document record by ID
   */
  getDocument(workspaceId: string, documentId: string): KnowledgeDocument | null {
    const docs = loadDocumentsIndex(workspaceId);
    return docs[documentId] || null;
  }

  /**
   * Lists all indexed documents in the workspace
   */
  listDocuments(
    workspaceId: string,
    filter?: { collection?: string; status?: DocumentLifecycleStatus }
  ): KnowledgeDocument[] {
    const docs = Object.values(loadDocumentsIndex(workspaceId));
    return docs.filter((d) => {
      if (filter?.collection && d.collection !== filter.collection) return false;
      if (filter?.status && d.status !== filter.status) return false;
      return true;
    });
  }

  /**
   * Loads chunks for a given document
   */
  getChunks(workspaceId: string, documentId: string): KnowledgeChunk[] {
    const wsDir = getWorkspaceDir(workspaceId);
    const chunkFile = path.join(wsDir, "chunks", `${documentId}.json`);
    if (!fs.existsSync(chunkFile)) {
      return [];
    }
    try {
      const raw = fs.readFileSync(chunkFile, "utf8");
      return JSON.parse(raw);
    } catch {
      return [];
    }
  }

  /**
   * Loads all chunks across all indexed documents in the workspace
   */
  getAllWorkspaceChunks(workspaceId: string): KnowledgeChunk[] {
    const docs = this.listDocuments(workspaceId, { status: "INDEXED" });
    const allChunks: KnowledgeChunk[] = [];
    for (const d of docs) {
      allChunks.push(...this.getChunks(workspaceId, d.id));
    }
    return allChunks;
  }

  /**
   * Deletes a document and its stored files/chunks
   */
  deleteDocument(workspaceId: string, documentId: string): boolean {
    const wsDir = getWorkspaceDir(workspaceId);
    const docs = loadDocumentsIndex(workspaceId);
    const doc = docs[documentId];
    if (!doc) return false;

    // Remove chunk file
    const chunkFile = path.join(wsDir, "chunks", `${documentId}.json`);
    if (fs.existsSync(chunkFile)) {
      try { fs.unlinkSync(chunkFile); } catch {}
    }

    // Remove original file
    const origFile = path.join(wsDir, "files", `${documentId}.${doc.fileFormat}`);
    if (fs.existsSync(origFile)) {
      try { fs.unlinkSync(origFile); } catch {}
    }

    delete docs[documentId];
    saveDocumentsIndex(workspaceId, docs);
    return true;
  }

  /**
   * Reindexes a document
   */
  async reindexDocument(workspaceId: string, documentId: string): Promise<KnowledgeDocument | null> {
    const wsDir = getWorkspaceDir(workspaceId);
    const doc = this.getDocument(workspaceId, documentId);
    if (!doc) return null;

    const origFile = path.join(wsDir, "files", `${documentId}.${doc.fileFormat}`);
    if (!fs.existsSync(origFile)) {
      doc.status = "FAILED";
      doc.errorMessage = "Original source file missing from storage.";
      const docs = loadDocumentsIndex(workspaceId);
      docs[documentId] = doc;
      saveDocumentsIndex(workspaceId, docs);
      return doc;
    }

    const buffer = fs.readFileSync(origFile);
    return this.ingestDocument({
      workspaceId,
      userId: doc.userId,
      title: doc.title,
      sourceType: doc.sourceType,
      fileFormat: doc.fileFormat,
      originalFileName: doc.originalFileName,
      buffer,
      collection: doc.collection,
      tags: doc.tags,
      sourceUrl: doc.metadata?.sourceUrl,
    });
  }
}

export const secondBrainStore = new SecondBrainStore();
