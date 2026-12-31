import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // Standard 96-bit IV for AES-GCM
const TAG_LENGTH = 16; // Standard 128-bit authentication tag

function getMasterKey(): Buffer {
  const secret =
    process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    process.env.ENCRYPTION_SECRET;

  if (!secret) {
    throw new Error(
      "Master credential encryption key is not configured. Set NEXUS_CREDENTIAL_ENCRYPTION_KEY or SESSION_SECRET in environment."
    );
  }

  // Derive stable 256-bit key using SHA-256
  return crypto.createHash("sha256").update(secret).digest();
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  tag: string;
  v?: number; // Key version
}

/**
 * Encrypts sensitive string using AES-256-GCM.
 * Never logs or exposes plaintext secret.
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext || plaintext.trim().length === 0) return "";

  const key = getMasterKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  let ciphertext = cipher.update(plaintext.trim(), "utf8", "base64");
  ciphertext += cipher.final("base64");

  const tag = cipher.getAuthTag();

  const payload: EncryptedPayload = {
    ciphertext,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    v: 1,
  };

  return "enc:v1:" + Buffer.from(JSON.stringify(payload)).toString("base64");
}

/**
 * Decrypts AES-256-GCM encrypted payload.
 * Throws on tampering or invalid authentication tag.
 */
export function decryptSecret(encryptedPayload: string | null | undefined): string {
  if (!encryptedPayload || encryptedPayload.trim().length === 0) return "";

  const str = encryptedPayload.trim();

  let jsonStr = str;
  if (str.startsWith("enc:v1:")) {
    try {
      jsonStr = Buffer.from(str.slice("enc:v1:".length), "base64").toString("utf8");
    } catch {
      return "";
    }
  }

  try {
    const payload = JSON.parse(jsonStr) as EncryptedPayload;
    if (!payload.ciphertext || !payload.iv || !payload.tag) {
      return encryptedPayload;
    }

    const key = getMasterKey();
    const iv = Buffer.from(payload.iv, "base64");
    const tag = Buffer.from(payload.tag, "base64");
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);

    decipher.setAuthTag(tag);

    let decrypted = decipher.update(payload.ciphertext, "base64", "utf8");
    decrypted += decipher.final("utf8");

    return decrypted;
  } catch (error) {
    console.error("[NEXUS CRYPTO] Decryption failed or payload tampered:", error instanceof Error ? error.message : "Unknown");
    return "";
  }
}

/**
 * Strict decrypt for values that must have been produced by encryptSecret on this installation
 * (for example the OAuth state that travels through the browser). Unlike decryptSecret, text that
 * is not a real "enc:v1:" payload is refused instead of being passed through, so nobody can hand
 * NEXUS a hand-written value. Returns null on anything invalid or tampered.
 */
export function decryptSecretStrict(encryptedPayload: string | null | undefined): string | null {
  const str = (encryptedPayload || "").trim();
  if (!str.startsWith("enc:v1:")) return null;
  try {
    const payload = JSON.parse(Buffer.from(str.slice("enc:v1:".length), "base64").toString("utf8")) as Partial<EncryptedPayload>;
    if (typeof payload.ciphertext !== "string" || typeof payload.iv !== "string" || typeof payload.tag !== "string") return null;
    const iv = Buffer.from(payload.iv, "base64");
    const tag = Buffer.from(payload.tag, "base64");
    if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH || !payload.ciphertext) return null;
    const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKey(), iv);
    decipher.setAuthTag(tag);
    return decipher.update(payload.ciphertext, "base64", "utf8") + decipher.final("utf8");
  } catch {
    return null;
  }
}

export const encryptApiKey = encryptSecret;
export const decryptApiKey = decryptSecret;

/**
 * Masks API key for safe client display:
 * Shows at most first 4-6 chars and last 4 chars (e.g. "sk-proj••••••••••••1a2b" or "••••••••••••1a2b").
 */
export function maskApiKey(key: string | null | undefined): string {
  if (!key || key.trim().length === 0) return "";
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••••••";
  
  if (trimmed.startsWith("sk-") || trimmed.startsWith("AIzaSy")) {
    const prefix = trimmed.slice(0, Math.min(8, trimmed.length - 4));
    const suffix = trimmed.slice(-4);
    return `${prefix}••••••••••••${suffix}`;
  }

  const prefix = trimmed.slice(0, 4);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••••••••••${suffix}`;
}

/**
 * Detects whether text looks like a sensitive credential to prevent accidental storage into memory.
 */
export function containsSecretCredential(text: string): boolean {
  if (!text) return false;

  // Patterns for OpenAI, Anthropic, Google, AWS, GitHub, Bearer tokens, private keys
  const patterns = [
    /sk-[a-zA-Z0-9_\-]{20,}/i,
    /sk-ant-[a-zA-Z0-9_\-]{20,}/i,
    /(?:AIza|AQ\.)[a-zA-Z0-9_-]{30,}/i,
    /gsk_[a-zA-Z0-9_\-]{20,}/i,
    /nvapi-[a-zA-Z0-9_\-]{20,}/i,
    /bearer\s+[a-zA-Z0-9\-._~+/]+=*/i,
    /-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----/i,
    /ghp_[a-zA-Z0-9]{30,}/i,
  ];

  return patterns.some(pattern => pattern.test(text));
}
