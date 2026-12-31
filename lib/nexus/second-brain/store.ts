import { dataRoot } from "@/lib/storage/data-root";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type {
  KnowledgeDocument,
  KnowledgeChunk,
  DocumentLifecycleStatus,
  SupportedFileFormat,
  KnowledgeSourceType,
} from "./types";
import { parseDocumentContent, computeContentHash } from "./parsers";
import { errorMessage } from "@/lib/error-message";

const DATA_ROOT = path.join(dataRoot(), "second-brain");
const formats = new Set<SupportedFileFormat>(["pdf", "docx", "xlsx", "csv", "pptx", "txt", "md", "html"]);
const statuses = new Set<DocumentLifecycleStatus>(["UPLOADED", "PROCESSING", "INDEXED", "FAILED", "REINDEX_REQUIRED"]);
type DocumentIndex = Record<string, KnowledgeDocument>;

function ensureDirectory(dir: string): void {
  let info = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!info) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    info = fs.lstatSync(dir);
  }
  if (!info.isDirectory()) throw new Error("Second Brain needs a private storage directory.");
}

function getWorkspaceDir(workspaceId: string): string {
  // Reject invalid keys instead of silently mapping two workspaces to the same folder.
  if (!/^[a-zA-Z0-9_-]+$/.test(workspaceId)) throw new Error("Invalid workspace ID.");
  const dir = path.join(DATA_ROOT, workspaceId);
  ensureDirectory(path.dirname(DATA_ROOT));
  ensureDirectory(DATA_ROOT);
  ensureDirectory(dir);
  ensureDirectory(path.join(dir, "chunks"));
  ensureDirectory(path.join(dir, "files"));
  return dir;
}

function storedFile(file: string): boolean {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return false;
  if (!info.isFile() || info.nlink !== 1) throw new Error("Second Brain cannot use a linked or non-regular file.");
  return true;
}

// Keep the previous complete version until the replacement is flushed. All mutations
// in this store are synchronous, including the read/modify/write of each index.
function writeAtomic(file: string, content: string | Buffer): void {
  const temp = file + "." + crypto.randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, content, { flag: "wx", mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } catch (cause) {
    fs.rmSync(temp, { force: true });
    throw new Error("Could not save Second Brain data. Check available storage and permissions.", { cause });
  }
}

function loadDocumentsIndex(workspaceId: string): DocumentIndex {
  const dir = getWorkspaceDir(workspaceId);
  const file = path.join(dir, "documents.json");
  if (!storedFile(file)) {
    if (["chunks", "files"].some(name => fs.readdirSync(path.join(dir, name)).length)) {
      throw new Error("The Second Brain index is missing. Restore a verified backup before adding documents.");
    }
    return {};
  }
  try {
    const docs: DocumentIndex = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!docs || typeof docs !== "object" || Array.isArray(docs)) throw new Error("Invalid index.");
    for (const [key, doc] of Object.entries(docs)) {
      if (!/^doc_[a-zA-Z0-9_-]+$/.test(key) || doc?.id !== key || doc.workspaceId !== workspaceId ||
          !formats.has(doc.fileFormat) || !statuses.has(doc.status) || typeof doc.title !== "string" ||
          typeof doc.contentHash !== "string" || !Number.isSafeInteger(doc.chunkCount) || doc.chunkCount < 0 ||
          !Array.isArray(doc.tags) || !doc.tags.every(tag => typeof tag === "string")) {
        throw new Error("Invalid document record.");
      }
    }
    return docs;
  } catch (cause) {
    // Never follow a damaged index with an empty replacement on the next upload.
    throw new Error("Cannot read the Second Brain index. Check permissions or restore a verified backup.", { cause });
  }
}

function saveDocumentsIndex(workspaceId: string, docs: DocumentIndex): void {
  writeAtomic(path.join(DATA_ROOT, workspaceId, "documents.json"), JSON.stringify(docs, null, 2));
}

function documentFiles(doc: KnowledgeDocument) {
  // The owner and path components were verified while loading the index.
  const dir = path.join(DATA_ROOT, doc.workspaceId);
  return {
    original: path.join(dir, "files", `${doc.id}.${doc.fileFormat}`),
    chunks: path.join(dir, "chunks", `${doc.id}.json`),
  };
}

function readChunks(doc: KnowledgeDocument): KnowledgeChunk[] {
  if (doc.status !== "INDEXED") return [];
  const file = documentFiles(doc).chunks;
  try {
    if (!storedFile(file)) throw new Error("Missing chunks.");
    const chunks: KnowledgeChunk[] = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(chunks) || chunks.length !== doc.chunkCount || chunks.some((chunk, i) =>
      chunk?.documentId !== doc.id || chunk.workspaceId !== doc.workspaceId || chunk.chunkIndex !== i ||
      typeof chunk.content !== "string" || typeof chunk.provenance?.documentTitle !== "string"
    )) throw new Error("Invalid chunks.");
    return chunks;
  } catch (cause) {
    throw new Error("Cannot read indexed text. Reindex the affected document.", { cause });
  }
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

function failedDocument(docs: DocumentIndex, doc: KnowledgeDocument, message: string) {
  doc.status = "FAILED";
  doc.chunkCount = 0;
  delete doc.indexedAt;
  delete doc.summary;
  doc.errorMessage = message;
  doc.updatedAt = new Date().toISOString();
  saveDocumentsIndex(doc.workspaceId, docs);
  return doc;
}

function indexDocument(docs: DocumentIndex, doc: KnowledgeDocument, buffer: Buffer, saveOriginal: boolean) {
  const now = new Date().toISOString();
  doc.status = "PROCESSING";
  doc.updatedAt = now;
  doc.chunkCount = 0;
  delete doc.errorMessage;
  delete doc.summary;
  delete doc.indexedAt;
  docs[doc.id] = doc;
  // If interrupted, partially replaced text must not appear in searches.
  saveDocumentsIndex(doc.workspaceId, docs);
  const files = documentFiles(doc);
  if (saveOriginal) writeAtomic(files.original, buffer);
  let parsed;
  try {
    parsed = parseDocumentContent(buffer, doc.fileFormat, doc.title);
    parsed.chunks = parsed.chunks.filter(chunk => chunk.content.trim());
    if (!parsed.chunks.length) throw new Error("No readable text found.");
  } catch (parseErr) {
    return failedDocument(docs, doc, `Extraction failed: ${errorMessage(parseErr, "Unsupported content.")}`);
  }

  const chunks: KnowledgeChunk[] = parsed.chunks.map((c, idx) => ({
    id: `chk_${doc.id}_${idx}`,
    documentId: doc.id,
    workspaceId: doc.workspaceId,
    chunkIndex: idx,
    content: c.content,
    tokenCount: Math.ceil(c.content.length / 4),
    provenance: c.provenance,
    createdAt: now,
  }));
  writeAtomic(files.chunks, JSON.stringify(chunks));

  doc.status = "INDEXED";
  doc.chunkCount = chunks.length;
  doc.summary = parsed.summary;
  doc.metadata = { sourceUrl: doc.metadata?.sourceUrl, extractedAt: now, ...parsed.metadata };
  doc.indexedAt = doc.updatedAt = new Date().toISOString();
  saveDocumentsIndex(doc.workspaceId, docs);
  return doc;
}

export class SecondBrainStore {
  async ingestDocument(input: IngestDocumentInput): Promise<KnowledgeDocument> {
    if (!formats.has(input.fileFormat)) throw new Error("Unsupported document format.");
    const docs = loadDocumentsIndex(input.workspaceId);
    const contentHash = computeContentHash(input.buffer);
    const duplicate = Object.values(docs).find(d => d.contentHash === contentHash);
    if (duplicate?.status === "INDEXED") {
      const files = documentFiles(duplicate);
      if (storedFile(files.original) && storedFile(files.chunks)) return duplicate;
    }

    const now = new Date().toISOString();
    const doc: KnowledgeDocument = duplicate ?? {
      id: `doc_${crypto.randomBytes(12).toString("hex")}`,
      workspaceId: input.workspaceId,
      userId: input.userId,
      title: input.title,
      sourceType: input.sourceType,
      fileFormat: input.fileFormat,
      mimeType: input.mimeType || `application/${input.fileFormat}`,
      originalFileName: input.originalFileName || `${input.title}.${input.fileFormat}`,
      fileSizeBytes: input.buffer.length,
      contentHash,
      status: "PROCESSING",
      chunkCount: 0,
      collection: input.collection || "General Knowledge",
      tags: input.tags || [],
      metadata: { sourceUrl: input.sourceUrl },
      createdAt: now,
      updatedAt: now,
    };
    return indexDocument(docs, doc, input.buffer, true);
  }

  getDocument(workspaceId: string, documentId: string): KnowledgeDocument | null {
    const docs = loadDocumentsIndex(workspaceId);
    return Object.hasOwn(docs, documentId) ? docs[documentId] : null;
  }

  listDocuments(
    workspaceId: string,
    filter?: { collection?: string; status?: DocumentLifecycleStatus }
  ): KnowledgeDocument[] {
    return Object.values(loadDocumentsIndex(workspaceId)).filter((d) => {
      if (filter?.collection && d.collection !== filter.collection) return false;
      if (filter?.status && d.status !== filter.status) return false;
      return true;
    });
  }

  getChunks(workspaceId: string, documentId: string): KnowledgeChunk[] {
    const doc = this.getDocument(workspaceId, documentId);
    return doc ? readChunks(doc) : [];
  }

  getAllWorkspaceChunks(workspaceId: string): KnowledgeChunk[] {
    return this.listDocuments(workspaceId, { status: "INDEXED" }).flatMap(readChunks);
  }

  deleteDocument(workspaceId: string, documentId: string): boolean {
    const docs = loadDocumentsIndex(workspaceId);
    if (!Object.hasOwn(docs, documentId)) return false;
    const doc = docs[documentId];
    const files = documentFiles(doc);
    // Keep a retryable record until both files are gone, without serving stale chunks.
    doc.status = "REINDEX_REQUIRED";
    saveDocumentsIndex(workspaceId, docs);
    if (storedFile(files.chunks)) fs.unlinkSync(files.chunks);
    if (storedFile(files.original)) fs.unlinkSync(files.original);
    delete docs[documentId];
    saveDocumentsIndex(workspaceId, docs);
    return true;
  }

  async reindexDocument(workspaceId: string, documentId: string): Promise<KnowledgeDocument | null> {
    const docs = loadDocumentsIndex(workspaceId);
    if (!Object.hasOwn(docs, documentId)) return null;
    const doc = docs[documentId];
    const { original } = documentFiles(doc);
    if (!storedFile(original)) {
      return failedDocument(docs, doc, "Original source file missing from storage.");
    }

    // A reindex always rebuilds this exact record, even for unchanged bytes.
    const buffer = fs.readFileSync(original);
    doc.contentHash = computeContentHash(buffer);
    doc.fileSizeBytes = buffer.length;
    return indexDocument(docs, doc, buffer, false);
  }
}

export const secondBrainStore = new SecondBrainStore();
