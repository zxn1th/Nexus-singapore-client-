import { safePublicFetch, urlMayCarryData, UnsafeUrlError } from "@/lib/nexus/connectors/core/safe-url";
import { parseTextDocument } from "./parsers";

const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const PAGE_TIMEOUT = 15_000;

export class PageImportError extends Error {
  constructor(message: string, readonly statusCode = 422) {
    super(message);
  }
}

/** Only public text is indexed. Never forward cookies or delegate private URLs to a reader service. */
export async function importPage(url: string, fetchPage = safePublicFetch) {
  if (urlMayCarryData(url)) {
    throw new PageImportError("Use a public page address without query parameters, fragments or access tokens.", 400);
  }
  const deadline = AbortSignal.timeout(PAGE_TIMEOUT);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetchPage(url, {
      cache: "no-store", credentials: "omit", maxRetries: 0, timeoutMs: PAGE_TIMEOUT,
      signal: deadline, maxSizeBytes: MAX_PAGE_BYTES,
      headers: { Accept: "text/html, text/plain, text/markdown" },
    });
    reader = response.body?.getReader();
    if (!response.ok || !reader) throw new PageImportError("The website didn't return a readable page.");
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!mime || !["text/html", "text/plain", "text/markdown"].includes(mime)) {
      throw new PageImportError("Choose a public HTML or text page. Use Upload Document for other files.");
    }
    // Content-Length can be absent, or measure the compressed body.
    const stream = reader;
    const cancel = () => { void stream.cancel().catch(() => {}); };
    deadline.addEventListener("abort", cancel, { once: true });
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        deadline.throwIfAborted();
        const { value, done } = await reader.read();
        deadline.throwIfAborted();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PAGE_BYTES) throw new PageImportError("Choose a page smaller than 2 MB.", 413);
        chunks.push(value);
      }
    } finally {
      deadline.removeEventListener("abort", cancel);
    }
    const source = Buffer.concat(chunks).toString("utf8");
    const text = mime === "text/html"
      ? parseTextDocument(source, "html", "").chunks.map(c => c.content).join("\n\n").trim()
      : source.trim();
    if (!text) throw new PageImportError("No readable text found. Try pasting the page into a note.");
    return text;
  } catch (error) {
    if (error instanceof PageImportError) throw error;
    if (error instanceof UnsafeUrlError) throw new PageImportError(error.message, 400);
    if (error instanceof Error && "status" in error && error.status === 413) {
      throw new PageImportError("Choose a page smaller than 2 MB.", 413);
    }
    throw new PageImportError("Couldn’t read this page. Check that the address is public and try again.");
  } finally {
    if (reader) void reader.cancel().catch(() => {});
  }
}
