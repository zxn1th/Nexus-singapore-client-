import crypto from "crypto";

/**
 * NEXUS's own OAuth app registrations, shipped inside the app so every user can sign in
 * without creating developer keys. These are PUBLIC client ids (not secrets): the desktop
 * sign-in uses PKCE instead of a client secret, which is how Microsoft and Google expect
 * installed apps to work. An operator can still override them with their own app in the
 * environment (MICROSOFT_CLIENT_ID [+ MICROSOFT_CLIENT_SECRET]).
 */
export const NEXUS_OAUTH_CLIENTS = {
  /** Microsoft Entra app "NEXUS AI OS" (personal + work accounts, Mobile and desktop platform). Registered 2026-11-09 in the owner's personal directory. */
  microsoft: "7ed3f99b-217d-4321-843b-f821871f7229",
};

/** The client id to use: the operator's own app first, then the one NEXUS ships with. */
export function microsoftClient(): { clientId: string; clientSecret: string; publicClient: boolean } {
  const clientId = (process.env.MICROSOFT_CLIENT_ID || NEXUS_OAUTH_CLIENTS.microsoft || "").trim();
  const clientSecret = (process.env.MICROSOFT_CLIENT_ID ? process.env.MICROSOFT_CLIENT_SECRET || "" : "").trim();
  return { clientId, clientSecret, publicClient: !clientSecret };
}

/**
 * Google sign-in for Gmail, Calendar and Drive. Google's "Desktop app" clients always send a client
 * secret, which Google documents as not confidential for installed apps; PKCE protects the code.
 * The operator's own app (GOOGLE_CONNECTOR_CLIENT_ID / GOOGLE_CLIENT_ID + secret) wins. Otherwise the
 * desktop app passes NEXUS's own client as NEXUS_GOOGLE_CLIENT_ID / NEXUS_GOOGLE_CLIENT_SECRET, read
 * from a file the release build writes (desktop/scripts/prepare-standalone.mjs), never from this code.
 */
export function googleClient(): { clientId: string; clientSecret: string; shipped: boolean } {
  const operatorId = (process.env.GOOGLE_CONNECTOR_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "").trim();
  if (operatorId) {
    const operatorSecret = (process.env.GOOGLE_CONNECTOR_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "").trim();
    return { clientId: operatorId, clientSecret: operatorSecret, shipped: false };
  }
  return {
    clientId: (process.env.NEXUS_GOOGLE_CLIENT_ID || "").trim(),
    clientSecret: (process.env.NEXUS_GOOGLE_CLIENT_SECRET || "").trim(),
    shipped: true,
  };
}

function pkceKey(): string {
  const key = process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY || process.env.SESSION_SECRET || "";
  if (!key) throw new Error("NEXUS is missing its local encryption key; restart NEXUS.");
  return key;
}

/**
 * PKCE verifier derived from the OAuth state with a key that never leaves this PC. The state
 * travels to the provider and back; the verifier never does, so nothing extra is stored and a
 * stolen authorization code is useless without this PC's key.
 */
export function pkceVerifier(state: string): string {
  return crypto.createHmac("sha256", pkceKey()).update(`pkce:${state}`).digest("base64url");
}

export function pkceChallenge(state: string): string {
  return crypto.createHash("sha256").update(pkceVerifier(state)).digest("base64url");
}
