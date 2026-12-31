import type { ZodType } from "zod";
import { setTimeout as delay } from "node:timers/promises";

export class ConnectorHttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfterMs?: number,
    public responseBody?: string
  ) {
    super(message);
    this.name = "ConnectorHttpError";
  }
}

/** A successful HTTP status alone is not a provider receipt for a write. */
export async function confirmedReceipt<T>(response: Response, schema: ZodType<T>, provider: string): Promise<T> {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new ConnectorHttpError(502, "OUTCOME_UNKNOWN", `${provider} did not provide a valid receipt. Check the connected service before retrying.`);
  }
  return parsed.data;
}

export interface HttpRequestOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  maxSizeBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB response guard

/** Fetch resolves at the headers. Keep both limits active through the decoded body. */
async function readBounded(response: Response, maxBytes: number, signal: AbortSignal): Promise<Response> {
  if (!response.body) return response;
  const tooLarge = () => new ConnectorHttpError(413, "RESPONSE_TOO_LARGE", "The provider response exceeded its size limit.");
  if (Number(response.headers.get("content-length")) > maxBytes) throw tooLarge();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw tooLarge();
      chunks.push(value);
    }
    const body = Buffer.concat(chunks, size);
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export async function connectorFetch(
  url: string,
  options: HttpRequestOptions = {}
): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, maxSizeBytes = DEFAULT_MAX_SIZE_BYTES, maxRetries = 2, ...init } = options;
  const readOnly = ["GET", "HEAD"].includes((init.method ?? "GET").toUpperCase());
  const retries = readOnly ? maxRetries : 0;

  for (let attempt = 0; attempt <= retries; attempt++) {
    init.signal?.throwIfAborted();
    if (attempt) await delay(attempt * 1000, undefined, { signal: init.signal ?? undefined });
    const controller = new AbortController();
    const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response | undefined;
    try {
      // Redirects can also replay a write, including its request body.
      response = await fetch(url, { ...init, redirect: readOnly ? init.redirect : "error", signal });
      signal.throwIfAborted();
      if (response.status === 429) {
        const seconds = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
        const retryAfterMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 5000;
        throw new ConnectorHttpError(
          429,
          "RATE_LIMITED",
          `Provider rate limit exceeded. Retry after ${Math.ceil(retryAfterMs / 1000)}s.`,
          retryAfterMs
        );
      }
      if (response.status === 401) {
        throw new ConnectorHttpError(401, "AUTH_EXPIRED", "External authentication token expired or invalid.");
      }
      if (response.status === 403) {
        throw new ConnectorHttpError(403, "PERMISSION_DENIED", "External API permission denied or missing required scope.");
      }
      if (response.status >= 500 && attempt < retries) continue;
      if (!readOnly && (response.status === 408 || response.status >= 500)) {
        throw new ConnectorHttpError(response.status, "OUTCOME_UNKNOWN", "The provider did not confirm the request. Check the connected service before retrying.");
      }
      return await readBounded(response, maxSizeBytes, signal);
    } catch (error) {
      init.signal?.throwIfAborted();
      if (error instanceof ConnectorHttpError) throw error;
      if (controller.signal.aborted) {
        throw new ConnectorHttpError(408, "TIMEOUT", `Request to external provider timed out after ${timeoutMs}ms.`);
      }
      if (attempt === retries) break;
    } finally {
      clearTimeout(timer);
      // Release a rejected response even if the server is still writing it.
      if (response?.body && !response.body.locked) void response.body.cancel().catch(() => {});
    }
  }

  // Raw transport errors may contain a signed URL or credential-bearing path.
  throw new ConnectorHttpError(502, "NETWORK_ERROR", "Failed to communicate with the provider.");
}

/**
 * Redacts secrets from headers or log strings to prevent token leaks
 */
export function redactSecrets(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  const secretKeys = ["authorization", "x-api-key", "token", "secret", "cookie", "x-slack-token"];

  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (secretKeys.some((s) => lower.includes(s))) {
      safe[k] = "[REDACTED]";
    } else {
      safe[k] = v;
    }
  }
  return safe;
}
