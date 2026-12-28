import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import { encryptApiKey, decryptApiKey, maskApiKey, containsSecretCredential } from "../lib/ai/crypto.ts";
import { validateAndNormalizeBaseUrl } from "../lib/ai/security.ts";
import { universalProviderRegistry } from "../lib/ai/universal-registry.ts";
import { connectionService } from "../lib/ai/connection.service.ts";
import { prisma } from "../lib/prisma.ts";

async function main() {
  console.log("==================================================");
  console.log("NEXUS 4.1: UNIVERSAL LLM ENGINE VERIFICATION SUITE");
  console.log("==================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`[PASS] ${message}`);
      passed++;
    } else {
      console.error(`[FAIL] ${message}`);
      failed++;
    }
  }

  // 1. Encryption & Decryption Tests
  console.log("--- 1. CREDENTIAL ENCRYPTION & SECURITY ---");
  const testSecret = "sk-proj-supersecret1234567890abcdef";
  const encrypted = encryptApiKey(testSecret);
  assert(encrypted !== testSecret, "Ciphertext is not plaintext");
  assert(encrypted.startsWith("enc:v1:"), "Uses versioned envelope enc:v1:");
  
  const decrypted = decryptApiKey(encrypted);
  assert(decrypted === testSecret, "Decryption reproduces exact original secret");

  const masked = maskApiKey(testSecret);
  assert(masked.startsWith("sk-pro") && masked.endsWith("cdef") && masked.includes("••••"), "Masked key protects secret");
  assert(!masked.includes("supersecret"), "Secret substring not leaked in masked representation");

  assert(containsSecretCredential("sk-proj-test12345678901234567890"), "Detects OpenAI secret key");
  assert(containsSecretCredential("Authorization: Bearer mypassword123"), "Detects Bearer token");
  assert(!containsSecretCredential("We have our weekly sync on Monday at 9am"), "Normal business memory is not flagged");

  // 2. SSRF Protection Tests
  console.log("\n--- 2. SSRF & BASE URL SECURITY ---");
  try {
    validateAndNormalizeBaseUrl("http://169.254.169.254/latest/meta-data");
    assert(false, "Should have blocked AWS metadata IP");
  } catch (err) {
    assert(true, "Blocked cloud metadata SSRF: " + err.message);
  }

  try {
    const normal = validateAndNormalizeBaseUrl("https://api.openai.com/v1/");
    assert(normal === "https://api.openai.com/v1", "Normalized trailing slashes on cloud endpoint");
  } catch {
    assert(false, "Failed to normalize valid URL");
  }

  try {
    const local = validateAndNormalizeBaseUrl("http://127.0.0.1:11434", { allowLocalhost: true });
    assert(local === "http://127.0.0.1:11434", "Permits localhost when explicitly configured for local Ollama");
  } catch {
    assert(false, "Blocked legitimate local Ollama endpoint");
  }

  // 3. Universal Registry Adapters
  console.log("\n--- 3. UNIVERSAL PROVIDER ADAPTERS ---");
  const types = ["OPENAI", "ANTHROPIC", "OPENROUTER", "NVIDIA", "OLLAMA", "OPENAI_COMPATIBLE", "GEMINI"];
  for (const t of types) {
    assert(universalProviderRegistry.hasAdapter(t), `Universal adapter registered for ${t}`);
    const adapter = universalProviderRegistry.getAdapter(t);
    assert(typeof adapter.testConnection === "function", `${t} adapter implements testConnection()`);
    assert(typeof adapter.generate === "function", `${t} adapter implements generate()`);
    assert(typeof adapter.listModels === "function", `${t} adapter implements listModels()`);
  }

  // 4. Multi-Tenant Connection DB Tests
  console.log("\n--- 4. WORKSPACE CONNECTION ISOLATION ---");
  // Clean up any test records
  const owner = await prisma.user.create({ data: { firebaseUid: "llm-test", email: "llm@nexus.test" } });
  const workspace = (slug) => prisma.workspace.create({
    data: { name: slug, slug, ownerId: owner.id, type: "BUSINESS" },
  });
  const ws1 = await workspace("llm-test");
  const ws2 = await workspace("llm-other");
  {
    // Save connection with encrypted key
    const saved = await connectionService.saveConnection(ws1.id, undefined, {
      name: "Test Secure OpenRouter",
      providerType: "OPENROUTER",
      apiKey: "sk-or-v1-mysecretkey9999",
      defaultModel: "meta-llama/llama-3.1-70b-instruct",
      isDefault: true,
    });

    assert(saved.hasKey === true, "Connection shows hasKey: true");
    assert(!saved.maskedKey.includes("mysecretkey"), "Masked key hides secret");

    // List connections
    const list = await connectionService.listConnections(ws1.id);
    const found = list.find((c) => c.id === saved.id);
    assert(Boolean(found), "Found saved connection in workspace list");
    assert(found.isDefault === true, "Connection marked default");

    const other = await connectionService.listConnections(ws2.id);
    assert(other.every((connection) => connection.id !== saved.id), "Workspace does not list another workspace's keys");
    await connectionService.deleteConnection(saved.id, ws2.id).then(
      () => assert(false, "Should reject deleting another workspace's connection"),
      (error) => assert(/not found or unauthorized/i.test(error.message), "Rejected deletion from another workspace"),
    );
    await connectionService.deleteConnection(saved.id, ws1.id);
    assert(true, "Successfully deleted test connection");
  }

  console.log("\n==================================================");
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log("==================================================");

  if (failed > 0) process.exit(1);
  process.exit(0);
}


main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
