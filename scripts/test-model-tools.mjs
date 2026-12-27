import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);
const p = db.prepare("SELECT * FROM LLMProviderConnection WHERE isDefault = 1").get();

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

const rawKey = decryptSecret(p.encryptedApiKey);

const tools = [
  {
    type: "function",
    function: {
      name: "get_current_datetime",
      description: "Get the current real datetime in ISO format and Singapore timezone",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

console.log("--- 1. Testing tool calling on meta/llama-3.2-11b-vision-instruct ---");
try {
  const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${rawKey}`,
    },
    body: JSON.stringify({
      model: "meta/llama-3.2-11b-vision-instruct",
      messages: [
        { role: "system", content: "You are NEXUS AI. If asked for current time or workspace, invoke get_current_datetime." },
        { role: "user", content: "What is the current datetime in my workspace?" },
      ],
      tools,
      tool_choice: "auto",
      max_tokens: 150,
      temperature: 0.1,
    }),
  });

  console.log("Tool test HTTP status:", res.status);
  const text = await res.text();
  console.log("Tool test response:", text);
} catch (e) {
  console.error("Tool test error:", e.message);
}

console.log("\n--- 2. Testing structured JSON on meta/llama-3.2-11b-vision-instruct ---");
try {
  const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${rawKey}`,
    },
    body: JSON.stringify({
      model: "meta/llama-3.2-11b-vision-instruct",
      messages: [
        { role: "system", content: "You are a JSON router. Reply ONLY with valid JSON matching: {\"intent\": string, \"mode\": \"SINGLE_AGENT\" | \"DIRECT_REPLY\"}" },
        { role: "user", content: "Reply with exactly: NEXUS_READY" },
      ],
      max_tokens: 100,
      temperature: 0.1,
    }),
  });

  console.log("JSON test HTTP status:", res.status);
  const text = await res.text();
  console.log("JSON test response:", text);
} catch (e) {
  console.error("JSON test error:", e.message);
}
