process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import crypto from "node:crypto";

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
console.log("Decrypted Key prefix:", rawKey.slice(0, 10), "... len:", rawKey.length);

// 1. Check GET https://integrate.api.nvidia.com/v1/models
console.log("\n--- Testing GET /v1/models ---");
try {
  const res = await fetch("https://integrate.api.nvidia.com/v1/models", {
    headers: { Authorization: `Bearer ${rawKey}` },
  });
  console.log("Models status:", res.status);
  const data = await res.json();
  const modelIds = (data.data || []).map(m => m.id);
  console.log("Total models:", modelIds.length);
  console.log("Is z-ai/glm-5.3 in models?", modelIds.includes("z-ai/glm-5.3"));
  const glmModels = modelIds.filter(id => id.includes("glm") || id.includes("z-ai") || id.includes("zai"));
  console.log("GLM / Z-AI models found:", glmModels);
} catch (e) {
  console.error("GET models error:", e.message, "Cause:", e.cause);
}

// 2. Test POST /v1/chat/completions with z-ai/glm-5.3
console.log("\n--- Testing POST /v1/chat/completions with z-ai/glm-5.3 ---");
try {
  const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${rawKey}`,
    },
    body: JSON.stringify({
      model: "z-ai/glm-5.3",
      messages: [{ role: "user", content: "Hi" }],
      max_tokens: 10,
    }),
  });
  console.log("Chat status:", res.status);
  const body = await res.text();
  console.log("Chat response:", body.slice(0, 400));
} catch (e) {
  console.error("Chat error:", e.message, "Cause:", e.cause);
}
