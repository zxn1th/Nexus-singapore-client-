"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");
const { safeStorage } = require("electron");

/** Environment variables the Next.js server refuses to start without. */
const SECRET_KEYS = Object.freeze([
  "SESSION_SECRET",
  "NEXUS_CREDENTIAL_ENCRYPTION_KEY",
  "ENCRYPTION_SECRET",
  "JWT_SECRET",
]);

/**
 * Optional OAuth client credentials for connectors. The server reads them only from its
 * environment, so the desktop app keeps them in the same encrypted store and passes them along.
 */
const CONNECTOR_KEYS = Object.freeze([
  "GOOGLE_CONNECTOR_CLIENT_ID",
  "GOOGLE_CONNECTOR_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "XERO_CLIENT_ID",
  "XERO_CLIENT_SECRET",
]);

function generateSecrets() {
  const secrets = {};
  for (const key of SECRET_KEYS) secrets[key] = crypto.randomBytes(32).toString("hex");
  return secrets;
}

// Electron 45 deprecates the synchronous safeStorage API in favour of the *Async variants.
async function encryptionAvailable() {
  try {
    if (typeof safeStorage.isAsyncEncryptionAvailable === "function") return await safeStorage.isAsyncEncryptionAvailable();
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

async function encrypt(text) {
  if (typeof safeStorage.encryptStringAsync === "function") return safeStorage.encryptStringAsync(text);
  return safeStorage.encryptString(text);
}

/** Resolves to { text, shouldReEncrypt }. Electron 45 returns { result, shouldReEncrypt } from the async API. */
async function decrypt(buffer) {
  if (typeof safeStorage.decryptStringAsync === "function") {
    const outcome = await safeStorage.decryptStringAsync(buffer);
    if (outcome && typeof outcome === "object" && typeof outcome.result === "string") {
      return { text: outcome.result, shouldReEncrypt: Boolean(outcome.shouldReEncrypt) };
    }
    return { text: String(outcome), shouldReEncrypt: false };
  }
  return { text: safeStorage.decryptString(buffer), shouldReEncrypt: false };
}

async function writeSecrets(secretsPath, secrets, { requireEncryption = false } = {}) {
  const json = JSON.stringify({ createdAt: new Date().toISOString(), ...secrets });
  let record;
  if (await encryptionAvailable()) {
    record = { version: 1, mode: "safeStorage", payload: (await encrypt(json)).toString("base64") };
  } else {
    if (requireEncryption) {
      throw new Error("The OS keychain is unavailable. Unlock it and retry. The existing secret store is unchanged.");
    }
    // No OS keychain available (typical for headless Linux). The file is still only readable by
    // the current user; this is reported in the log and the build report.
    record = { version: 1, mode: "plain", payload: Buffer.from(json, "utf8").toString("base64") };
  }
  // Write to a sibling temp file and rename so a crash mid-write cannot destroy the existing store.
  const tmpPath = `${secretsPath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(record), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmpPath, secretsPath);
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
  return record.mode;
}

async function readSecrets(secretsPath) {
  const record = JSON.parse(fs.readFileSync(secretsPath, "utf8"));
  if (record.version !== 1 || typeof record.payload !== "string") {
    throw new Error("secrets.enc has an unknown format");
  }
  let json;
  let reEncrypt = false;
  if (record.mode === "safeStorage") {
    if (!(await encryptionAvailable())) {
      throw new Error("secrets.enc is encrypted with the OS keychain, which is not available right now");
    }
    const decrypted = await decrypt(Buffer.from(record.payload, "base64"));
    json = decrypted.text;
    reEncrypt = decrypted.shouldReEncrypt;
  } else if (record.mode === "plain") {
    json = Buffer.from(record.payload, "base64").toString("utf8");
  } else {
    throw new Error(`secrets.enc uses unsupported mode "${record.mode}"`);
  }
  const parsed = JSON.parse(json);
  for (const key of SECRET_KEYS) {
    if (typeof parsed[key] !== "string" || parsed[key].length < 32) {
      throw new Error(`secrets.enc is missing ${key}`);
    }
  }
  const secrets = Object.fromEntries(SECRET_KEYS.map((k) => [k, parsed[k]]));
  for (const key of CONNECTOR_KEYS) {
    if (typeof parsed[key] === "string" && parsed[key].length > 0) secrets[key] = parsed[key];
  }
  // Upgrade a fallback store once the keychain returns. Never downgrade a
  // protected store during key rotation or after a transient keychain error.
  if (reEncrypt || (record.mode === "plain" && await encryptionAvailable())) {
    return { secrets, mode: await writeSecrets(secretsPath, secrets, { requireEncryption: true }) };
  }
  return { secrets, mode: record.mode };
}

/**
 * Loads the server secrets from userData, creating them on first run.
 * Resolves to { secrets, mode, created } where mode is "safeStorage" or "plain".
 */
async function loadOrCreateSecrets(secretsPath) {
  if (fs.existsSync(secretsPath)) {
    const { secrets, mode } = await readSecrets(secretsPath);
    return { secrets, mode, created: false };
  }
  const secrets = generateSecrets();
  const mode = await writeSecrets(secretsPath, secrets);
  return { secrets, mode, created: true };
}

/**
 * Adds or replaces connector credentials in the store and returns the merged set.
 * Only keys from CONNECTOR_KEYS are accepted; the four core secrets are never touched.
 */
async function mergeConnectorSecrets(secretsPath, currentSecrets, extra) {
  const accepted = {};
  for (const key of CONNECTOR_KEYS) {
    if (typeof extra[key] === "string" && extra[key].length > 0) accepted[key] = extra[key];
  }
  const merged = { ...currentSecrets, ...accepted };
  const mode = await writeSecrets(secretsPath, merged, { requireEncryption: true });
  return { secrets: merged, mode, importedKeys: Object.keys(accepted) };
}

module.exports = { loadOrCreateSecrets, mergeConnectorSecrets, SECRET_KEYS, CONNECTOR_KEYS };
