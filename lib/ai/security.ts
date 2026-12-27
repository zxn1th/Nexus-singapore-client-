import { URL } from "url";

export class SecurityValidationError extends Error {
  constructor(message: string, public code: string = "SECURITY_VIOLATION") {
    super(message);
    this.name = "SecurityValidationError";
  }
}

/**
 * Validates and normalizes custom/local LLM Base URLs to prevent SSRF attacks.
 */
export function validateAndNormalizeBaseUrl(
  rawUrl: string | null | undefined,
  _options?: { allowLocalhost?: boolean }
): string {
  if (!rawUrl || rawUrl.trim().length === 0) return "";

  const trimmed = rawUrl.trim();

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SecurityValidationError("Invalid Base URL format. Must be a valid HTTP or HTTPS URL.", "INVALID_URL");
  }

  // Only http and https protocols permitted
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SecurityValidationError("Base URL must use http:// or https:// protocol.", "UNSUPPORTED_PROTOCOL");
  }

  const hostname = parsed.hostname.toLowerCase();

  // Block Cloud Metadata endpoints (AWS, GCP, Azure metadata services)
  if (
    hostname === "169.254.169.254" ||
    hostname === "metadata.google.internal" ||
    hostname.startsWith("169.254.")
  ) {
    throw new SecurityValidationError("Targeting cloud metadata service addresses is strictly prohibited.", "SSRF_METADATA_BLOCKED");
  }

  // Check localhost / local runtime
  const isLocalhost =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost");

  // If remote URL in production, require HTTPS
  if (process.env.NODE_ENV === "production" && !isLocalhost && parsed.protocol === "http:") {
    throw new SecurityValidationError("Remote provider endpoints in production must use HTTPS.", "HTTPS_REQUIRED");
  }

  // Normalize: remove trailing slash
  return trimmed.replace(/\/+$/, "");
}
