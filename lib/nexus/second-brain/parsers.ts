import crypto from "crypto";
import zlib from "zlib";
import { KnowledgeChunk, SupportedFileFormat } from "./types";

export interface ParsedDocumentResult {
  text: string;
  summary: string;
  chunks: Array<{
    content: string;
    provenance: KnowledgeChunk["provenance"];
  }>;
  metadata: {
    pageCount?: number;
    sheetNames?: string[];
    slideCount?: number;
    wordCount?: number;
    headings?: string[];
  };
}

/**
 * Extracts raw ZIP entries without external dependencies using Node.js Buffer and zlib.
 */
const MAX_ENTRY_BYTES = 50 * 1024 * 1024; // one unpacked part of a .docx/.xlsx/.pptx
const MAX_UNZIPPED_BYTES = 200 * 1024 * 1024; // all parts together: stops "zip bombs"

function extractZipEntries(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let offset = 0;
  let total = 0;

  while (offset < buffer.length - 30) {
    // Local file header signature = 0x04034b50
    if (buffer.readUInt32LE(offset) !== 0x04034b50) {
      break;
    }

    const compressionMethod = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const uncompressedSize = buffer.readUInt32LE(offset + 22);
    const fileNameLength = buffer.readUInt16LE(offset + 26);
    const extraFieldLength = buffer.readUInt16LE(offset + 28);

    const fileNameStart = offset + 30;
    const fileName = buffer.toString("utf8", fileNameStart, fileNameStart + fileNameLength);

    const fileDataStart = fileNameStart + fileNameLength + extraFieldLength;
    const compressedData = buffer.subarray(fileDataStart, fileDataStart + compressedSize);

    try {
      if (compressionMethod === 0) {
        // Stored (no compression)
        entries.set(fileName, Buffer.from(compressedData));
      } else if (compressionMethod === 8) {
        // Deflated
        const decompressed = zlib.inflateRawSync(compressedData, { maxOutputLength: Math.min(MAX_ENTRY_BYTES, MAX_UNZIPPED_BYTES - total) });
        total += decompressed.length;
        entries.set(fileName, decompressed);
      }
    } catch {
      // Skip corrupt or unsupported entry
    }

    offset = fileDataStart + compressedSize;
    if (total >= MAX_UNZIPPED_BYTES) break;
  }

  return entries;
}

/**
 * Strips XML tags and decodes common XML/HTML entities
 */
function cleanXmlText(xml: string): string {
  return xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 1. PDF Parser (Preserves pageNumber)
 */
export function parsePdf(buffer: Buffer, documentTitle: string): ParsedDocumentResult {
  const content = buffer.toString("latin1");
  const pages: string[] = [];
  
  // Method A: Check for page streams with /FlateDecode
  const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
  let match: RegExpExecArray | null;
  let accumulatedText = "";

  while ((match = streamRegex.exec(content)) !== null) {
    const rawStream = Buffer.from(match[1], "latin1");
    let streamText = "";
    try {
      const decompressed = zlib.inflateSync(rawStream, { maxOutputLength: MAX_ENTRY_BYTES });
      streamText = decompressed.toString("utf8");
    } catch {
      try {
        const decompressed = zlib.inflateRawSync(rawStream, { maxOutputLength: MAX_ENTRY_BYTES });
        streamText = decompressed.toString("utf8");
      } catch {
        streamText = match[1];
      }
    }

    // Extract text in PDF parentheses (Text) Tj or [ (Text) ... ] TJ
    const textMatches = streamText.match(/\(([^()]*)\)\s*T[jJ]/g) || streamText.match(/\[(.*?)\]\s*TJ/g);
    if (textMatches && textMatches.length > 0) {
      const extracted = textMatches
        .map((t) => t.replace(/.*?\((.*?)\).*/, "$1"))
        .join(" ")
        .replace(/\\([()\\])/g, "$1")
        .trim();
      if (extracted.length > 0) {
        accumulatedText += " " + extracted;
      }
    }
  }

  // If streams had text, divide into pages or use /Type /Page references
  const rawPageCount = (content.match(/\/Type\s*\/Page\b/g) || []).length || 1;
  const cleaned = accumulatedText.replace(/\s+/g, " ").trim() || cleanXmlText(content.slice(0, 5000));
  
  // Segment into page chunks
  const chunkSize = Math.max(300, Math.ceil(cleaned.length / rawPageCount));
  const chunks: ParsedDocumentResult["chunks"] = [];
  for (let i = 0; i < rawPageCount; i++) {
    const pageText = cleaned.slice(i * chunkSize, (i + 1) * chunkSize).trim();
    if (pageText.length > 0) {
      chunks.push({
        content: pageText,
        provenance: {
          documentTitle,
          fileFormat: "pdf",
          pageNumber: i + 1,
        },
      });
    }
  }

  if (chunks.length === 0 && cleaned.length > 0) {
    chunks.push({
      content: cleaned,
      provenance: { documentTitle, fileFormat: "pdf", pageNumber: 1 },
    });
  }

  return {
    text: cleaned,
    summary: cleaned.slice(0, 200) + (cleaned.length > 200 ? "..." : ""),
    chunks,
    metadata: {
      pageCount: Math.max(1, chunks.length),
      wordCount: cleaned.split(/\s+/).filter(Boolean).length,
    },
  };
}

/**
 * 2. DOCX Parser (Preserves headings and paragraphs)
 */
export function parseDocx(buffer: Buffer, documentTitle: string): ParsedDocumentResult {
  const entries = extractZipEntries(buffer);
  const docXml = entries.get("word/document.xml")?.toString("utf8") || "";
  
  if (!docXml) {
    const rawText = cleanXmlText(buffer.toString("utf8"));
    return {
      text: rawText,
      summary: rawText.slice(0, 200),
      chunks: [{ content: rawText, provenance: { documentTitle, fileFormat: "docx" } }],
      metadata: { wordCount: rawText.split(/\s+/).length },
    };
  }

  const pRegex = /<w:p\b[\s\S]*?<\/w:p>/g;
  const paragraphs: Array<{ text: string; heading?: string }> = [];
  let currentHeading = "Introduction";
  const headingsList: string[] = [];

  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(docXml)) !== null) {
    const pXml = pMatch[0];
    const isHeading = pXml.includes('w:val="Heading') || pXml.includes("Heading");
    const text = cleanXmlText(pXml);

    if (text.length > 0) {
      if (isHeading) {
        currentHeading = text;
        headingsList.push(text);
      }
      paragraphs.push({ text, heading: currentHeading });
    }
  }

  const fullText = paragraphs.map((p) => p.text).join("\n\n");
  const chunks: ParsedDocumentResult["chunks"] = [];

  // Group paragraphs into coherent semantic chunks
  let bufferText = "";
  let bufferHeading = currentHeading;
  for (const p of paragraphs) {
    if (bufferText.length + p.text.length > 800) {
      chunks.push({
        content: bufferText.trim(),
        provenance: {
          documentTitle,
          fileFormat: "docx",
          heading: bufferHeading,
        },
      });
      bufferText = p.text;
      bufferHeading = p.heading || bufferHeading;
    } else {
      bufferText += (bufferText ? "\n\n" : "") + p.text;
      bufferHeading = p.heading || bufferHeading;
    }
  }
  if (bufferText.trim().length > 0) {
    chunks.push({
      content: bufferText.trim(),
      provenance: {
        documentTitle,
        fileFormat: "docx",
        heading: bufferHeading,
      },
    });
  }

  return {
    text: fullText,
    summary: fullText.slice(0, 200) + "...",
    chunks,
    metadata: {
      wordCount: fullText.split(/\s+/).filter(Boolean).length,
      headings: headingsList,
    },
  };
}

/**
 * 3. PPTX Parser (Preserves slideNumber)
 */
export function parsePptx(buffer: Buffer, documentTitle: string): ParsedDocumentResult {
  const entries = extractZipEntries(buffer);
  const slideEntries = Array.from(entries.keys())
    .filter((k) => k.startsWith("ppt/slides/slide") && k.endsWith(".xml"))
    .sort((a, b) => {
      const numA = parseInt(a.replace(/[^0-9]/g, "") || "0", 10);
      const numB = parseInt(b.replace(/[^0-9]/g, "") || "0", 10);
      return numA - numB;
    });

  const chunks: ParsedDocumentResult["chunks"] = [];
  let fullText = "";

  slideEntries.forEach((entryKey, idx) => {
    const slideXml = entries.get(entryKey)?.toString("utf8") || "";
    const slideText = cleanXmlText(slideXml);
    if (slideText.length > 0) {
      fullText += `\n--- [Slide ${idx + 1}] ---\n` + slideText;
      chunks.push({
        content: slideText,
        provenance: {
          documentTitle,
          fileFormat: "pptx",
          slideNumber: idx + 1,
        },
      });
    }
  });

  return {
    text: fullText.trim(),
    summary: fullText.slice(0, 200) + "...",
    chunks,
    metadata: {
      slideCount: slideEntries.length,
      wordCount: fullText.split(/\s+/).filter(Boolean).length,
    },
  };
}

/**
 * 4. XLSX & CSV Parser (Preserves sheetName and cell coordinates)
 */
export function parseSpreadsheet(buffer: Buffer, format: "xlsx" | "csv", documentTitle: string): ParsedDocumentResult {
  if (format === "csv") {
    const rawCsv = buffer.toString("utf8");
    const lines = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const chunks: ParsedDocumentResult["chunks"] = [];
    
    // Group into rows of 15
    const batchSize = 15;
    for (let i = 0; i < lines.length; i += batchSize) {
      const batchLines = lines.slice(i, i + batchSize);
      chunks.push({
        content: batchLines.join("\n"),
        provenance: {
          documentTitle,
          fileFormat: "csv",
          sheetName: "CSV Data",
          cellRange: `Rows ${i + 1}-${Math.min(lines.length, i + batchSize)}`,
        },
      });
    }

    return {
      text: rawCsv,
      summary: `CSV dataset with ${lines.length} records. Header: ${lines[0] || "N/A"}`,
      chunks,
      metadata: {
        sheetNames: ["CSV Data"],
        wordCount: rawCsv.split(/\s+/).filter(Boolean).length,
      },
    };
  }

  // XLSX Unpack
  const entries = extractZipEntries(buffer);
  const sharedStringsXml = entries.get("xl/sharedStrings.xml")?.toString("utf8") || "";
  const sharedStrings: string[] = [];
  const siRegex = /<si\b[\s\S]*?<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(sharedStringsXml)) !== null) {
    sharedStrings.push(cleanXmlText(siMatch[0]));
  }

  const sheetEntries = Array.from(entries.keys())
    .filter((k) => k.startsWith("xl/worksheets/sheet") && k.endsWith(".xml"))
    .sort();

  const chunks: ParsedDocumentResult["chunks"] = [];
  const sheetNames: string[] = [];
  let fullText = "";

  sheetEntries.forEach((sKey, sIdx) => {
    const sheetXml = entries.get(sKey)?.toString("utf8") || "";
    const sheetName = `Sheet ${sIdx + 1}`;
    sheetNames.push(sheetName);

    const rowRegex = /<row\b[\s\S]*?<\/row>/g;
    let rowMatch: RegExpExecArray | null;
    const rows: string[] = [];

    while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
      const rowXml = rowMatch[0];
      const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cMatch: RegExpExecArray | null;
      const cellValues: string[] = [];

      while ((cMatch = cellRegex.exec(rowXml)) !== null) {
        const cAttrs = cMatch[1];
        const cInner = cMatch[2];
        const isString = cAttrs.includes('t="s"');
        const vMatch = cInner.match(/<v>(\d+)<\/v>/);

        if (isString && vMatch) {
          const sIndex = parseInt(vMatch[1], 10);
          cellValues.push(sharedStrings[sIndex] || "");
        } else {
          cellValues.push(cleanXmlText(cInner));
        }
      }

      if (cellValues.some((v) => v.length > 0)) {
        rows.push(cellValues.join(" | "));
      }
    }

    if (rows.length > 0) {
      fullText += `\n[Sheet: ${sheetName}]\n` + rows.join("\n");
      // Group rows into 20-row chunks
      for (let r = 0; r < rows.length; r += 20) {
        const slice = rows.slice(r, r + 20);
        chunks.push({
          content: `[Sheet: ${sheetName} | Rows ${r + 1}-${Math.min(rows.length, r + 20)}]\n` + slice.join("\n"),
          provenance: {
            documentTitle,
            fileFormat: "xlsx",
            sheetName,
            cellRange: `A${r + 1}:Z${Math.min(rows.length, r + 20)}`,
          },
        });
      }
    }
  });

  return {
    text: fullText.trim(),
    summary: `Excel workbook containing ${sheetNames.length} sheets: ${sheetNames.join(", ")}.`,
    chunks,
    metadata: {
      sheetNames,
      wordCount: fullText.split(/\s+/).filter(Boolean).length,
    },
  };
}

/**
 * 5. TXT, Markdown & HTML Parsers
 */
export function parseTextDocument(
  content: string,
  format: "txt" | "md" | "html",
  documentTitle: string
): ParsedDocumentResult {
  let cleaned = content;
  if (format === "html") {
    // Remove script and style tags
    cleaned = content
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  const paragraphs = cleaned.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 0);
  const chunks: ParsedDocumentResult["chunks"] = [];
  let currentHeading = "Section";
  let buffer = "";

  for (const para of paragraphs) {
    if (para.startsWith("#")) {
      currentHeading = para.replace(/^#+\s*/, "").slice(0, 80);
    }

    if (buffer.length + para.length > 600) {
      chunks.push({
        content: buffer.trim(),
        provenance: {
          documentTitle,
          fileFormat: format,
          heading: currentHeading,
        },
      });
      buffer = para;
    } else {
      buffer += (buffer ? "\n\n" : "") + para;
    }
  }

  if (buffer.trim().length > 0) {
    chunks.push({
      content: buffer.trim(),
      provenance: {
        documentTitle,
        fileFormat: format,
        heading: currentHeading,
      },
    });
  }

  return {
    text: cleaned,
    summary: cleaned.slice(0, 200) + (cleaned.length > 200 ? "..." : ""),
    chunks,
    metadata: {
      wordCount: cleaned.split(/\s+/).filter(Boolean).length,
    },
  };
}

/**
 * Master Ingestion Parser Dispatcher
 */
export function parseDocumentContent(
  buffer: Buffer,
  fileFormat: SupportedFileFormat,
  documentTitle: string
): ParsedDocumentResult {
  switch (fileFormat) {
    case "pdf":
      return parsePdf(buffer, documentTitle);
    case "docx":
      return parseDocx(buffer, documentTitle);
    case "pptx":
      return parsePptx(buffer, documentTitle);
    case "xlsx":
    case "csv":
      return parseSpreadsheet(buffer, fileFormat, documentTitle);
    case "txt":
    case "md":
    case "html":
      return parseTextDocument(buffer.toString("utf8"), fileFormat, documentTitle);
    default:
      return parseTextDocument(buffer.toString("utf8"), "txt", documentTitle);
  }
}

/**
 * Computes SHA-256 content hash
 */
export function computeContentHash(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}
