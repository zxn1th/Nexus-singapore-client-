import { randomUUID } from "node:crypto";
import { buildIdentity } from "./scripts/build-identity.cjs";
import { clientFingerprint, exposedCredentials } from "./lib/production/client-config.cjs";
import type { NextConfig } from "next";

if (exposedCredentials(process.env)) throw new Error("Remove credentials from NEXT_PUBLIC_ variables before building.");
const localDevelopment = process.env.NODE_ENV !== "production";
const privateFiles = ["./data/**/*", "./case-files/**/*", "./public/artifacts/**/*", "./prisma/*.db*", "./prisma/*.sqlite*",
  "./prisma/*ai-settings*.json", "./*service-account*.json", "./nexus-oauth.json"];
const cspDirectives = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://*.firebaseapp.com" + (localDevelopment ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://lh3.googleusercontent.com",
  "connect-src 'self' https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://nexusaios.space" + (localDevelopment ? " http://localhost:* http://127.0.0.1:* ws: wss:" : ""),
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

/**
 * Largest request body that reaches a route after passing proxy.ts. Next.js copies every body
 * through the proxy and silently cuts it at this size (default 10 MB), so reel uploads bigger
 * than 10 MB arrived short and were refused. It must stay above INSTAGRAM_REEL_MAX_BYTES
 * (300 MB, lib/nexus/media/temp-upload.ts); scripts/verify-reels.mjs checks this.
 * The upload routes still check the size themselves.
 */
const PROXY_MAX_BODY_BYTES = 310 * 1024 * 1024;

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  env: { NEXUS_BUILT_CLIENT_CONFIG: clientFingerprint(process.env) },
  // Only apply these patterns to route traces, where Next resolves them
  // from the project root. Server-wide substring matches also remove
  // gcp-metadata and Next's own metadata router.
  outputFileTracingExcludes: { "/*": privateFiles },
  generateBuildId() {
    const { sourceId } = buildIdentity(process.cwd());
    return sourceId + "-" + randomUUID();
  },
  outputFileTracingIncludes: {
    "/api/ready": ["./prisma/migrations/*/migration.sql"],
    "/api/intake/upload": ["./lib/nexus/immigration/evidence/parse-worker.mjs", "./node_modules/unpdf/**/*"],
  },
  experimental: {
    proxyClientMaxBodySize: PROXY_MAX_BODY_BYTES,
  },
  distDir: process.env.NEXUS_DIST_DIR || ".next",
  serverExternalPackages: ["@prisma/client", "firebase-admin"],
  productionBrowserSourceMaps: false,
  // Nothing uses next/image. Switching the optimizer off removes /_next/image, an endpoint that any
  // web page could call on this PC and that has had serious security advisories.
  images: { unoptimized: true },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [
          {
            type: "host",
            value: "www.nexusaios.space",
          },
        ],
        destination: "https://nexusaios.space/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          {
            key: "Content-Security-Policy",
            value: cspDirectives,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
