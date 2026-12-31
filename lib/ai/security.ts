import { URL } from "url";

export class SecurityValidationError extends Error {
  readonly statusCode = 400;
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
  options?: { allowLocalhost?: boolean }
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

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new SecurityValidationError("Use the provider base URL without credentials, query or fragment.");
  }
  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");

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
    hostname === "[::1]" ||
    hostname.endsWith(".localhost");

  if (isLocalhost && !options?.allowLocalhost) {
    throw new SecurityValidationError("Use a local provider type for loopback endpoints.");
  }
  // In hosted mode only the operator can opt in a custom provider origin.
  if (process.env.NEXUS_HOSTED === "1") {
    const trusted = ["https://api.openai.com", "https://api.anthropic.com", "https://generativelanguage.googleapis.com",
      "https://integrate.api.nvidia.com", "https://openrouter.ai",
      ...(process.env.NEXUS_AI_ALLOWED_ORIGINS || "").split(",").map(value => value.trim())];
    if (!trusted.includes(parsed.origin)) throw new SecurityValidationError("This AI endpoint is not enabled by the server operator.");
  }
  // If remote URL in production, require HTTPS
  if (process.env.NODE_ENV === "production" && !isLocalhost && parsed.protocol === "http:") {
    throw new SecurityValidationError("Remote provider endpoints in production must use HTTPS.", "HTTPS_REQUIRED");
  }

  // Normalize: remove trailing slash
  return parsed.href.replace(/\/+$/, "");
}
