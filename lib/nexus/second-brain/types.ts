export type DocumentLifecycleStatus =
  | "UPLOADED"
  | "PROCESSING"
  | "INDEXED"
  | "FAILED"
  | "REINDEX_REQUIRED";

export type KnowledgeSourceType =
  | "FILE_UPLOAD"
  | "TEXT_NOTE"
  | "URL_IMPORT";

export type SupportedFileFormat =
  | "pdf"
  | "docx"
  | "xlsx"
  | "csv"
  | "pptx"
  | "txt"
  | "md"
  | "html";

export interface KnowledgeDocument {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  sourceType: KnowledgeSourceType;
  fileFormat: SupportedFileFormat;
  mimeType: string;
  originalFileName?: string;
  fileSizeBytes: number;
  contentHash: string; // SHA-256 for duplicate detection
  status: DocumentLifecycleStatus;
  errorMessage?: string;
  summary?: string;
  chunkCount: number;
  collection?: string;
  tags: string[];
  metadata: {
    pageCount?: number;
    sheetNames?: string[];
    slideCount?: number;
    wordCount?: number;
    author?: string;
    sourceUrl?: string;
    extractedAt?: string;
  };
  createdAt: string;
  updatedAt: string;
  indexedAt?: string;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  workspaceId: string;
  chunkIndex: number;
  content: string;
  tokenCount?: number;
  provenance: {
    documentTitle: string;
    fileFormat: SupportedFileFormat;
    pageNumber?: number; // PDF
    heading?: string; // DOCX / Markdown
    sheetName?: string; // XLSX / CSV
    cellRange?: string; // XLSX / CSV
    slideNumber?: number; // PPTX
    sectionRef?: string;
  };
  embedding?: number[];
  createdAt: string;
}

export interface SecondBrainSearchQuery {
  workspaceId: string;
  userId: string;
  query: string;
  limit?: number;
  collection?: string;
  fileFormats?: SupportedFileFormat[];
  tags?: string[];
  /** When set, only these documents are searched (an empty list finds nothing). */
  documentIds?: string[];
}

export interface SecondBrainSearchResult {
  documentId: string;
  documentTitle: string;
  fileFormat: SupportedFileFormat;
  chunkIndex: number;
  score: number;
  excerpt: string;
  provenance: KnowledgeChunk["provenance"];
  citation: string;
}
