import crypto from "node:crypto";

/**
 * Generates a secure salted scrypt hash of a plaintext password.
 * Format: "salt:derivedKey"
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

/**
 * Verifies a plaintext password against a stored "salt:derivedKey" hash.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, key] = storedHash.split(":");
    if (!salt || !key) return false;
    const derived = crypto.scryptSync(password, salt, 64).toString("hex");
    return crypto.timingSafeEqual(Buffer.from(derived, "utf-8"), Buffer.from(key, "utf-8"));
  } catch {
    return false;
  }
}

/** Keep the request thread available while verifying a local password. */
export function verifyLoginPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key || !/^[a-f0-9]{128}$/.test(key)) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derived) => {
      if (error) reject(error);
      else resolve(crypto.timingSafeEqual(derived, Buffer.from(key, "hex")));
    });
  });
}
