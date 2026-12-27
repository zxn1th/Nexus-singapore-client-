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

const modelsToTest = [
  "nvidia/llama-3.1-nemotron-70b-instruct",
  "mistralai/mistral-7b-instruct-v0.3",
  "z-ai/glm-5.3-flash",
  "deepseek-ai/deepseek-coder-6.7b-instruct",
];

for (const model of modelsToTest) {
  console.log(`\nTesting model: ${model}...`);
  const start = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply exactly: NEXUS READY" }],
        max_tokens: 15,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const latency = Date.now() - start;
    console.log(`Model: ${model} -> Status: ${res.status} (latency: ${latency}ms)`);
    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content || JSON.stringify(data);
    console.log(`Reply: ${reply.trim()}`);
    if (res.ok) {
      console.log(`>>> SUCCESS! REAL MODEL RESPONSE RECEIVED FROM NVIDIA NIM!`);
      break;
    }
  } catch (e) {
    clearTimeout(timer);
    console.log(`Model ${model} failed after ${Date.now() - start}ms: ${e.message}`);
  }
}
