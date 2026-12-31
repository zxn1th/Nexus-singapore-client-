/**
 * NEXUS AUTHORITATIVE SITE CONFIGURATION
 * Phase 3.2 — Production Domain & Deployment Readiness
 *
 * Canonical Production Domain: https://nexusaios.space
 * Canonical Host: nexusaios.space
 * Development Origin: http://localhost:3000
 */

export const PRODUCTION_DOMAIN = "nexusaios.space";
export const PRODUCTION_ORIGIN = "https://nexusaios.space";
export const DEVELOPMENT_ORIGIN = "http://localhost:3000";

export const siteConfig = {
  name: "NEXUS",
  tagline: "Your intelligent workforce",
  description:
    "NEXUS is an intelligent workforce platform for managing business and personal operations.",
  canonicalHost: PRODUCTION_DOMAIN,
  productionUrl: PRODUCTION_ORIGIN,
  developmentUrl: DEVELOPMENT_ORIGIN,
  locale: "en-SG",
  region: "SG",
  timezone: "Asia/Singapore",
  currency: "SGD",
  currencySymbol: "S$",
} as const;

/**
 * Returns true if the environment is strictly production.
 */
export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * Validates that an APP_URL string is safe for the active environment.
 * In production:
 *   - Rejects empty or invalid URLs
 *   - Strictly rejects localhost, 127.0.0.1, or plain http
 *   - Requires a bare HTTPS origin, with the canonical origin as default
 */
export function validateAppUrl(rawUrl?: string): { valid: boolean; error?: string; url?: string } {
  const urlToTest = rawUrl || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_ORIGIN;

  if (isProduction()) {
    if (!urlToTest) {
      // Production defaults safely to canonical production origin
      return { valid: true, url: PRODUCTION_ORIGIN };
    }

    try {
      const parsed = new URL(urlToTest);
      const isLoopback =
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]" ||
        parsed.hostname.endsWith(".local");

      if (isLoopback || parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
        return {
          valid: false,
          error: `[NEXUS CONFIG ERROR] Production APP_URL cannot use insecure or loopback origin. Canonical production domain is ${PRODUCTION_ORIGIN}.`,
        };
      }

      return { valid: true, url: parsed.origin };
    } catch {
      return {
        valid: false,
        error: `[NEXUS CONFIG ERROR] Invalid APP_URL format.`,
      };
    }
  }

  // Development environment
  if (!urlToTest) {
    return { valid: true, url: DEVELOPMENT_ORIGIN };
  }

  try {
    const parsed = new URL(urlToTest);
    return { valid: true, url: parsed.origin };
  } catch {
    return { valid: true, url: DEVELOPMENT_ORIGIN };
  }
}

/**
 * Get the server-side authoritative origin.
 * Automatically validates production configuration.
 */
export function getServerOrigin(): string {
  const validation = validateAppUrl();
  if (!validation.valid) {
    if (isProduction()) {
      console.error(validation.error);
      throw new Error(validation.error);
    }
    return DEVELOPMENT_ORIGIN;
  }
  return validation.url || (isProduction() ? PRODUCTION_ORIGIN : DEVELOPMENT_ORIGIN);
}

/**
 * Environment-aware app origin helper.
 * Works both on client (window) and server.
 */
export function getAppOrigin(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    const origin = window.location.origin;
    if (!isProduction()) {
      // Normalize 127.0.0.1 to localhost in development if applicable
      return origin.replace("127.0.0.1", "localhost");
    }
    return origin;
  }

  return getServerOrigin();
}

/**
 * Generates an absolute URL using the active environment origin.
 * Ensures consistent canonical formatting without double slashes.
 */
export function absoluteUrl(path = ""): string {
  const origin = typeof window !== "undefined" ? getAppOrigin() : getServerOrigin();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${origin}${cleanPath}`;
}

/**
 * Returns the canonical production absolute URL for metadata, SEO, and public links.
 * Always resolves to https://nexusaios.space regardless of deployment preview hostnames.
 */
export function canonicalUrl(path = ""): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${PRODUCTION_ORIGIN}${cleanPath}`;
}
