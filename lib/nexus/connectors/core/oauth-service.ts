import crypto from "crypto";
import { encryptSecret, decryptSecretStrict } from "../../../ai/crypto";


export interface OAuthStatePayload {
  userId: string;
  workspaceId: string;
  connectorKey: string;
  returnUrl?: string;
  nonce: string;
  expiresAt: number; // Unix timestamp ms
}

/** Nonces of states that were already accepted, kept until the state itself would have expired. */
const usedNonces = new Map<string, number>();

function forgetExpiredNonces(now = Date.now()) {
  for (const [nonce, expiresAt] of usedNonces) if (expiresAt < now) usedNonces.delete(nonce);
}

/** Only a path inside this app may be used as the place to return to (never another website). */
export function safeReturnPath(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const hasControlOrBackslash = [...raw].some((ch) => ch === "\\" || ch.charCodeAt(0) < 32);
  if (!raw.startsWith("/") || raw.startsWith("//") || hasControlOrBackslash) return undefined;
  return raw;
}

export class OAuthService {
  private static STATE_TTL_MS = 15 * 60 * 1000; // 15 minutes

  /**
   * Generates a cryptographically secure, tamper-proof encrypted OAuth state string
   */
  generateState(params: {
    userId: string;
    workspaceId: string;
    connectorKey: string;
    returnUrl?: string;
  }): string {
    const payload: OAuthStatePayload = {
      userId: params.userId,
      workspaceId: params.workspaceId,
      connectorKey: params.connectorKey,
      returnUrl: safeReturnPath(params.returnUrl) || `/app/w/${params.workspaceId}/connections`,
      nonce: crypto.randomBytes(16).toString("hex"),
      expiresAt: Date.now() + OAuthService.STATE_TTL_MS,
    };

    // Encrypt state using AES-256-GCM
    const encrypted = encryptSecret(JSON.stringify(payload));
    // Return base64url safe string
    return Buffer.from(encrypted).toString("base64url");
  }

  /**
   * Decrypts and validates state on OAuth callback
   * Rejects tampered, expired, or mismatched state
   */
  validateState(
    stateString: string,
    expectedConnectorKey?: string,
    options: { consume?: boolean } = {}
  ): OAuthStatePayload {
    if (!stateString || stateString.trim().length === 0) {
      throw new Error("Missing OAuth state parameter.");
    }

    // Strict: the state must be a real payload encrypted by this installation. Plain text is refused.
    let decryptedJson: string | null = null;
    try {
      const encrypted = Buffer.from(stateString.trim(), "base64url").toString("utf8");
      decryptedJson = decryptSecretStrict(encrypted);
    } catch {
      throw new Error("Invalid or unreadable OAuth state format.");
    }

    if (!decryptedJson) {
      throw new Error("State decryption failed or authentication tag invalid (tampering detected).");
    }

    let payload: OAuthStatePayload;
    try {
      payload = JSON.parse(decryptedJson);
    } catch {
      throw new Error("Corrupted OAuth state payload.");
    }

    // Check expiry
    if (Date.now() > payload.expiresAt) {
      throw new Error("OAuth authorization session expired. Please retry connection.");
    }

    // Check connector match
    if (expectedConnectorKey && payload.connectorKey !== expectedConnectorKey) {
      throw new Error(
        `OAuth state connector mismatch: expected '${expectedConnectorKey}', got '${payload.connectorKey}'.`
      );
    }

    if (typeof payload.nonce !== "string" || !payload.nonce || typeof payload.userId !== "string" || typeof payload.workspaceId !== "string") {
      throw new Error("Corrupted OAuth state payload.");
    }

    // Each sign-in link works once. A replayed callback is refused.
    // A route that only forwards the callback passes consume: false and leaves that to the final one.
    forgetExpiredNonces();
    if (usedNonces.has(payload.nonce)) {
      throw new Error("This sign-in link was already used. Please press Connect again.");
    }
    if (options.consume !== false) usedNonces.set(payload.nonce, payload.expiresAt);

    return payload;
  }

  /**
   * Derives canonical redirect URI for the connector callback
   */
  getRedirectUri(connectorKey: string): string {
    // The desktop app passes its own local origin at runtime (desktop/lib/server.js). NEXT_PUBLIC_APP_URL
    // is baked in at build time, so a build without it would send Google to the public website instead.
    // Local standalone servers can set only APP_ORIGIN, including a dynamic port.
    // Never infer a sign-in callback from request headers.
    const appOrigin = process.env.APP_ORIGIN?.trim();
    const localOrigin = appOrigin && /^http:\/\/(?:localhost|127\.0\.0\.1):\d{1,5}\/?$/.test(appOrigin)
      ? appOrigin : undefined;
    const baseUrl =
      process.env.NEXUS_APP_ORIGIN ||
      localOrigin ||
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.NODE_ENV === "production" ? "https://nexusaios.space" : "http://localhost:3000");

    return `${baseUrl.replace(/\/+$/, "")}/api/connectors/oauth/callback/${connectorKey}`;
  }
}

export const oauthService = new OAuthService();
