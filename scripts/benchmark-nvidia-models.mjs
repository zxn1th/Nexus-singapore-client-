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
  "meta/llama-3.1-8b-instruct",
  "meta/llama-3.1-70b-instruct",
  "mistralai/mistral-7b-instruct-v0.3",
  "nvidia/llama-3.1-nemotron-70b-instruct",
  "deepseek-ai/deepseek-r1",
  "qwen/qwen2.5-7b-instruct",
  "google/gemma-2-9b-it",
  "z-ai/glm-5.3",
  "z-ai/glm-5.3-flash",
];

for (const model of modelsToTest) {
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with exactly: NEXUS_READY" }],
        max_tokens: 15,
        temperature: 0.1,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const latency = Date.now() - start;
    if (res.ok) {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || "";
      console.log(`[PASS] ${model} (${latency}ms): "${content.trim()}"`);
    } else {
      const errText = await res.text();
      console.log(`[FAIL ${res.status}] ${model} (${latency}ms): ${errText.slice(0, 120)}`);
    }
  } catch (err) {
    console.log(`[TIMEOUT/ERR] ${model} (${Date.now() - start}ms): ${err.message}`);
  }
}
