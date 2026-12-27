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

const candidates = [
  "meta/llama-3.2-11b-vision-instruct",
  "meta/llama-3.2-90b-vision-instruct",
  "mistralai/mistral-large-2-instruct",
  "nvidia/mistral-nemo-minitron-8b-8k-instruct",
  "nvidia/llama-3.1-nemotron-51b-instruct",
  "nvidia/nemotron-4-340b-instruct",
  "ibm/granite-3.0-8b-instruct",
  "ai21labs/jamba-1.5-large-instruct",
  "01-ai/yi-large",
  "deepseek-ai/deepseek-coder-6.7b-instruct",
  "google/gemma-3-12b-it",
  "google/gemma-3-4b-it",
  "nvidia/llama3-chatqa-1.5-70b",
];

for (const model of candidates) {
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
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
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latency = Date.now() - start;
    if (res.ok) {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || "";
      console.log(`[PASS] ${model} (${latency}ms): "${content.trim()}"`);
    } else {
      const err = await res.text();
      console.log(`[FAIL ${res.status}] ${model} (${latency}ms): ${err.slice(0, 100)}`);
    }
  } catch (e) {
    console.log(`[TIMEOUT/ERR] ${model} (${Date.now() - start}ms): ${e.message}`);
  }
}
