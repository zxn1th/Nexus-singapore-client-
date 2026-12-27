import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import { memoryService } from "../lib/ai/memory/memory.service.ts";
import { prisma } from "../lib/prisma.ts";

async function main() {
  console.log("==================================================");
  console.log("NEXUS 4.1: LOCAL MEMORY & ISOLATION VERIFICATION");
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

  const user = await prisma.user.findFirst();
  const workspaces = await prisma.workspace.findMany({ take: 2 });

  if (!user || workspaces.length < 2) {
    console.log("[SKIP] Need a user and at least 2 workspaces to test multi-tenant memory isolation.");
    return;
  }

  const wsA = workspaces[0];
  const wsB = workspaces[1];

  console.log(`Testing with User: ${user.email}`);
  console.log(`Workspace A: ${wsA.name} (${wsA.id})`);
  console.log(`Workspace B: ${wsB.name} (${wsB.id})`);

  // 1. Secret Rejection
  console.log("\n--- 1. SECRET CREDENTIAL FILTERING ---");
  try {
    await memoryService.writeMemory({
      userId: user.id,
      workspaceId: wsA.id,
      scope: "WORKSPACE",
      type: "FACT",
      content: "Our server key is sk-proj-1234567890abcdefghijklmnopqrstuvwxyz",
    });
    assert(false, "Should have rejected memory with API key");
  } catch (err) {
    assert(true, "Successfully blocked secret credential in memory: " + err.message);
  }

  // 2. Writing Valid Workspace Memory
  console.log("\n--- 2. PERSISTENT WORKSPACE MEMORY WRITE & DEDUPLICATION ---");
  const testFact = `The Q3 revenue target for ${wsA.name} is 500,000 SGD with weekly reviews on Friday.`;
  const m1 = await memoryService.writeMemory({
    userId: user.id,
    workspaceId: wsA.id,
    scope: "WORKSPACE",
    type: "BUSINESS_CONTEXT",
    content: testFact,
    importance: "HIGH",
  });
  assert(Boolean(m1.id), "Saved memory record to local SQLite DB: " + m1.id);

  // Write same memory again -> should deduplicate
  const m2 = await memoryService.writeMemory({
    userId: user.id,
    workspaceId: wsA.id,
    scope: "WORKSPACE",
    type: "BUSINESS_CONTEXT",
    content: testFact,
    importance: "CRITICAL",
  });
  assert(m1.id === m2.id, "Deduplication: updated existing memory ID instead of creating duplicate");
  assert(m2.importance === "CRITICAL", "Updated importance on deduplicated record");

  // 3. Keyword Search
  console.log("\n--- 3. DETERMINISTIC RELEVANCE SEARCH ---");
  const searchResults = await memoryService.searchMemory({
    userId: user.id,
    workspaceId: wsA.id,
    query: "revenue target Q3 Friday",
    limit: 5,
  });
  assert(searchResults.length > 0, "Retrieved memory matching query");
  assert(searchResults[0].record.id === m1.id, "Top result is the expected memory record");
  assert(searchResults[0].relevanceScore > 0.5, "Computed high relevance score: " + searchResults[0].relevanceScore);

  // 4. Strict Workspace Isolation
  console.log("\n--- 4. STRICT WORKSPACE TENANT ISOLATION ---");
  // Query from Workspace B with the same query!
  const wsBSearch = await memoryService.searchMemory({
    userId: user.id,
    workspaceId: wsB.id,
    query: "revenue target Q3 Friday",
    limit: 10,
  });
  const leakedFromA = wsBSearch.some((r) => r.record.id === m1.id || r.record.content === testFact);
  assert(!leakedFromA, "ISOLATION VERIFIED: Workspace B query NEVER returns Workspace A memory");

  // 5. Memory Context Builder
  console.log("\n--- 5. PROMPT MEMORY CONTEXT BUILDER ---");
  const promptContext = await memoryService.buildMemoryContext({
    userId: user.id,
    workspaceId: wsA.id,
    query: "revenue",
    maxTokens: 500,
  });
  assert(promptContext.includes("Retrieved Workspace & User Memories"), "Formatted memory header");
  assert(promptContext.includes(testFact), "Included relevant memory in prompt context");

  // 6. Cleanup / Deletion
  console.log("\n--- 6. DELETION & ARCHIVAL ---");
  const deleted = await memoryService.deleteMemory(m1.id, user.id, wsA.id);
  assert(deleted === true, "Memory successfully deleted from SQLite DB");

  const verifyDeleted = await memoryService.searchMemory({
    userId: user.id,
    workspaceId: wsA.id,
    query: "revenue target Q3",
  });
  assert(!verifyDeleted.some((r) => r.record.id === m1.id), "Memory is no longer searchable after deletion");

  console.log("\n==================================================");
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log("==================================================");

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
