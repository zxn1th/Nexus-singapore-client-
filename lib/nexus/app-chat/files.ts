import crypto from "node:crypto";
import { secondBrainStore } from "../second-brain/store";
import { computeContentHash } from "../second-brain/parsers";
import type { SupportedFileFormat } from "../second-brain/types";

/**
 * My files from the phone: the list of recent documents, and a document added from the phone.
 *
 * A document arrives in pieces (file_chunk, up to 96 KB each), then file_done with its name,
 * size and SHA-256. The pieces are kept in memory only (at most 2 uploads, 20 MB each, for 30
 * minutes), checked, and added to the Second Brain the same way as an upload on the PC. Only PDF,
 * Word (.docx) and text files are accepted, checked by their content, not only their name.
 * Photos are refused: the Second Brain cannot read them yet.
 */

type Reply = Record<string, unknown>;

export interface FilesLink {
  workspaceId: string;
  userId: string;
}

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_UPLOADS = 2;
export const UPLOAD_MAX_AGE_MS = 30 * 60 * 1000;
const MAX_CHUNKS = 220;
const MAX_CHUNK_BYTES = 96 * 1024;
const MAX_FILES_LISTED = 30;
const MAX_MISSING_LISTED = 50;
const COLLECTION = "From my phone";
const UPLOAD_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const WRONG_KIND = "This kind of file can't be added from the phone. Use a PDF, Word or text file.";
const SEND_AGAIN = "The file did not arrive whole. Send it again.";

interface Upload {
  total: number;
  chunks: Map<number, Buffer>;
  bytes: number;
  startedAt: number;
}

const uploads = new Map<string, Upload>();
/** Uploads dropped for going over 20 MB: their later pieces are ignored too (kept 30 minutes). */
const tooBig = new Map<string, number>();
const MAX_TOO_BIG_KEPT = 50;
const keyOf = (link: FilesLink, uploadId: string) => `${link.workspaceId}:${uploadId}`;

/** Drops uploads older than 30 minutes. */
function prune(now: number) {
  for (const [key, u] of uploads) if (now - u.startedAt > UPLOAD_MAX_AGE_MS) uploads.delete(key);
  for (const [key, at] of tooBig) if (now - at > UPLOAD_MAX_AGE_MS) tooBig.delete(key);
}

/** For tests: how many uploads are held in memory. */
export function uploadsInProgress(): number {
  return uploads.size;
}

export function clearUploadsForTests(): void {
  uploads.clear();
  tooBig.clear();
}

// ---------------------------------------------------------------- list

const STATUS: Record<string, string> = { INDEXED: "ready", FAILED: "failed" };

export async function handleFiles(link: FilesLink): Promise<Reply[]> {
  const docs = secondBrainStore
    .listDocuments(link.workspaceId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_FILES_LISTED)
    .map((d) => ({ id: d.id, name: String(d.originalFileName || d.title).slice(0, 120), addedAt: d.createdAt, status: STATUS[d.status] || "reading" }));
  return [{ type: "files", items: docs }];
}

// ---------------------------------------------------------------- upload

/** Keeps one piece. Sends no reply: the phone hears back once, after file_done. */
export function handleFileChunk(link: FilesLink, payload: Record<string, unknown>, now: number): Reply[] {
  const { uploadId, index, total, data } = payload;
  if (typeof uploadId !== "string" || !UPLOAD_ID_RE.test(uploadId)) return [];
  if (!Number.isSafeInteger(total) || (total as number) < 1 || (total as number) > MAX_CHUNKS) return [];
  if (!Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= (total as number)) return [];
  if (typeof data !== "string" || !data) return [];
  const piece = Buffer.from(data, "base64");
  if (piece.length === 0 || piece.length > MAX_CHUNK_BYTES) return [];

  prune(now);
  const key = keyOf(link, uploadId);
  if (tooBig.has(key)) return [];
  let upload = uploads.get(key);
  if (upload && upload.total !== total) {
    uploads.delete(key); // the phone started this upload again with a different size
    upload = undefined;
  }
  if (!upload) {
    // At most two uploads at once: the oldest one gives way.
    while (uploads.size >= MAX_UPLOADS) {
      const oldest = [...uploads.entries()].sort((a, b) => a[1].startedAt - b[1].startedAt)[0];
      uploads.delete(oldest[0]);
    }
    upload = { total: total as number, chunks: new Map(), bytes: 0, startedAt: now };
    uploads.set(key, upload);
  }
  const before = upload.chunks.get(index as number)?.length || 0;
  if (upload.bytes - before + piece.length > MAX_UPLOAD_BYTES) {
    uploads.delete(key); // more than 20 MB: the whole upload is dropped
    if (tooBig.size >= MAX_TOO_BIG_KEPT) tooBig.delete(tooBig.keys().next().value as string);
    tooBig.set(key, now);
    return [];
  }
  upload.chunks.set(index as number, piece);
  upload.bytes += piece.length - before;
  return [];
}

const ALLOWED_EXTENSIONS = new Set(["pdf", "docx", "txt"]);
const extensionOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

/** What the content really is. Null for anything that is not a PDF, Word or text file. */
function formatOf(name: string, body: Buffer): SupportedFileFormat | null {
  const ext = extensionOf(name);
  if (ext === "pdf") return body.subarray(0, 5).toString("latin1") === "%PDF-" ? "pdf" : null;
  if (ext === "docx") return body.length > 4 && body[0] === 0x50 && body[1] === 0x4b && body[2] === 0x03 && body[3] === 0x04 ? "docx" : null;
  if (ext === "txt") {
    if (body.includes(0)) return null;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(body);
      return "txt";
    } catch {
      return null;
    }
  }
  return null;
}

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

export async function handleFileDone(link: FilesLink, payload: Record<string, unknown>, now: number): Promise<Reply[]> {
  const fail = (text: string, extra: Reply = {}): Reply[] => [{ type: "file", ok: false, text, ...extra }];
  const { uploadId, name, size, total, sha256 } = payload;
  const fileName = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  if (typeof uploadId !== "string" || !UPLOAD_ID_RE.test(uploadId)) return fail("NEXUS did not understand that.");
  if (!fileName || fileName.length > 120 || /[\\/:*?"<>|\u0000-\u001f]/.test(fileName) || fileName.startsWith(".")) return fail("That file name can't be used. Rename the file and try again.");
  if (!Number.isSafeInteger(size) || (size as number) < 1) return fail("NEXUS did not understand that.");
  if ((size as number) > MAX_UPLOAD_BYTES) return fail("This file is bigger than 20 MB. Add it on your PC instead.");
  if (!Number.isSafeInteger(total) || (total as number) < 1 || (total as number) > MAX_CHUNKS) return fail("NEXUS did not understand that.");
  if (typeof sha256 !== "string" || !SHA256_RE.test(sha256)) return fail("NEXUS did not understand that.");
  // A photo or any other kind is refused by its name before anything else; the content is checked later.
  if (!ALLOWED_EXTENSIONS.has(extensionOf(fileName))) return fail(WRONG_KIND);

  prune(now);
  const key = keyOf(link, uploadId);
  if (tooBig.delete(key)) return fail("This file is bigger than 20 MB. Add it on your PC instead.");
  const upload = uploads.get(key);
  const missingOf = (u?: Upload) => {
    const out: number[] = [];
    for (let i = 0; i < (total as number) && out.length < MAX_MISSING_LISTED; i += 1) if (!u?.chunks.has(i)) out.push(i);
    return out;
  };
  if (!upload || upload.total !== total || upload.chunks.size < (total as number)) {
    const missing = missingOf(upload && upload.total === total ? upload : undefined);
    return fail(SEND_AGAIN, { missing });
  }

  const body = Buffer.concat([...Array((total as number)).keys()].map((i) => upload.chunks.get(i)!));
  uploads.delete(key); // the pieces are freed whatever happens next
  if (body.length !== size) return fail(SEND_AGAIN);
  if (crypto.createHash("sha256").update(body).digest("hex") !== sha256) return fail(SEND_AGAIN);
  const format = formatOf(fileName, body);
  if (!format) return fail(WRONG_KIND);

  const hash = computeContentHash(body);
  const existing = secondBrainStore.listDocuments(link.workspaceId).find((d) => d.contentHash === hash);
  if (existing) return [{ type: "file", ok: true, docId: existing.id, text: `Already in My files: ${String(existing.originalFileName || existing.title).slice(0, 120)}.` }];

  const doc = await secondBrainStore.ingestDocument({
    workspaceId: link.workspaceId,
    userId: link.userId,
    title: fileName.replace(/\.[^/.]+$/, "") || fileName,
    sourceType: "FILE_UPLOAD",
    fileFormat: format,
    mimeType: MIME[format],
    originalFileName: fileName,
    buffer: body,
    collection: COLLECTION,
    tags: ["phone"],
  });
  if (doc.status === "FAILED") return [{ type: "file", ok: false, docId: doc.id, text: `NEXUS saved ${fileName} but couldn't read the text in it.` }];
  return [{ type: "file", ok: true, docId: doc.id, text: `Added to My files: ${fileName}.` }];
}
