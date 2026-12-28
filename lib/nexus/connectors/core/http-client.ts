import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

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

export interface HttpRequestOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  maxSizeBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB response guard

export async function connectorFetch(
  url: string,
  options: HttpRequestOptions = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.method === "POST" || options.method === "DELETE" ? 0 : (options.maxRetries ?? 2);
  const maxSizeBytes = options.maxSizeBytes ?? DEFAULT_MAX_SIZE_BYTES;

  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    attempt++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });

      clearTimeout(timer);

      // Check Rate Limit (429)
      if (response.status === 429) {
        const retryAfterHeader = response.headers.get("retry-after");
        let retryAfterMs = 5000;
        if (retryAfterHeader) {
          const parsedSeconds = parseInt(retryAfterHeader, 10);
          if (!isNaN(parsedSeconds)) {
            retryAfterMs = parsedSeconds * 1000;
          }
        }
        throw new ConnectorHttpError(
          429,
          "RATE_LIMITED",
          `Provider rate limit exceeded. Retry after ${Math.ceil(retryAfterMs / 1000)}s.`,
          retryAfterMs
        );
      }

      // Check Auth Expiry (401 / 403)
      if (response.status === 401) {
        throw new ConnectorHttpError(401, "AUTH_EXPIRED", "External authentication token expired or invalid.");
      }
      if (response.status === 403) {
        throw new ConnectorHttpError(403, "PERMISSION_DENIED", "External API permission denied or missing required scope.");
      }

      // Transient 5xx retry for GET/read requests
      if (response.status >= 500 && attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
        continue;
      }

      // Response Size Check
      const contentLength = response.headers.get("content-length");
      if (contentLength && parseInt(contentLength, 10) > maxSizeBytes) {
        throw new ConnectorHttpError(
          413,
          "RESPONSE_TOO_LARGE",
          `Provider response exceeded safety threshold (${contentLength} bytes).`
        );
      }

      return response;
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof ConnectorHttpError) {
        throw err;
      }
      lastError = err;
      if (errorString(err, "name") === "AbortError") {
        throw new ConnectorHttpError(408, "TIMEOUT", `Request to external provider timed out after ${timeoutMs}ms.`);
      }
      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
        continue;
      }
    }
  }

  throw new ConnectorHttpError(500, "NETWORK_ERROR", errorMessage(lastError, "Failed to communicate with provider."));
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
