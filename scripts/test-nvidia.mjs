import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import crypto from "node:crypto";

const dbPath = path.resolve(process.cwd(), "prisma/nexus.db");
const db = new DatabaseSync(dbPath);

const p = db.prepare("SELECT * FROM LLMProviderConnection WHERE providerType = 'NVIDIA'").get();
if (!p) {
  console.log("No NVIDIA provider found.");
  process.exit(0);
}

console.log("Found provider:", p.name, "Status:", p.status, "BaseUrl:", p.baseUrl);

// Decrypt apiKey
// Check how encryption is implemented in lib/ai/security.ts
import { decryptCredential } from "../lib/ai/security.ts";

const rawKey = decryptCredential(p.encryptedApiKey);
console.log("Decrypted API Key prefix:", rawKey.slice(0, 8) + "...", "Length:", rawKey.length);

const testPayload = {
  model: "z-ai/glm-5.3",
  messages: [{ role: "user", content: "Say hello and state your name." }],
  max_tokens: 50,
};

console.log("Sending request to:", `${p.baseUrl}/chat/completions`);
const start = Date.now();
try {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000); // 10s test

  const res = await fetch(`${p.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${rawKey}`,
    },
    body: JSON.stringify(testPayload),
    signal: controller.signal,
  });

  clearTimeout(timer);
  console.log("Status:", res.status, "Time:", Date.now() - start, "ms");
  const text = await res.text();
  console.log("Response body:", text.slice(0, 500));
} catch (err) {
  console.error("Fetch error:", err.message, "Time:", Date.now() - start, "ms");
}
