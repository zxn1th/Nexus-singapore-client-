import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

function getMasterKey() {
  const secret =
    process.env.NEXUS_CREDENTIAL_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    "nexus-credential-master-key-phase4-1-production-boundary";
  return crypto.createHash("sha256").update(secret).digest();
}

function decryptSecret(encryptedPayload) {
  if (!encryptedPayload) return "";
  const str = encryptedPayload.trim();
  let jsonStr = str;
  if (str.startsWith("enc:v1:")) {
    jsonStr = Buffer.from(str.slice("enc:v1:".length), "base64").toString("utf8");
  }
  const payload = JSON.parse(jsonStr);
  const key = getMasterKey();
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(payload.ciphertext, "base64", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

const tgConn = db.prepare("SELECT * FROM ConnectorConnection WHERE status = 'CONNECTED' AND displayName LIKE '%Telegram%' LIMIT 1").get();
if (!tgConn) {
  console.log("No telegram conn");
  process.exit(0);
}

const decrypted = decryptSecret(tgConn.encryptedCredentialData);
let token = decrypted;
try {
  const parsed = JSON.parse(decrypted);
  token = parsed.botToken || parsed.apiKey || parsed.token || decrypted;
} catch {}

console.log("Testing Telegram Bot token prefix:", token.slice(0, 8) + "...", "Length:", token.length);

const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
console.log("Telegram API status:", res.status);
if (res.ok) {
  const data = await res.json();
  console.log("SUCCESS! Bot:", data.result?.username, "Name:", data.result?.first_name);
} else {
  const err = await res.text();
  console.log("Telegram error:", err);
}
