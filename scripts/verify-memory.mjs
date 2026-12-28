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

  const user = await prisma.user.create({ data: { firebaseUid: "memory-test", email: "memory@nexus.test" } });
  const createWorkspace = (slug) => prisma.workspace.create({
    data: { name: slug, slug, ownerId: user.id, type: "BUSINESS" },
  });
  const wsA = await createWorkspace("memory-a");
  const wsB = await createWorkspace("memory-b");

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

  const base = { userId: user.id, workspaceId: wsA.id, type: "FACT" };
  const writeScoped = (scope, fields = {}) => memoryService.writeMemory({
    ...base, scope, content: "Separate " + scope + " record", ...fields,
  });
  const agent = await writeScoped("AGENT", { agentDeploymentId: "alpha" });
  const otherAgent = await writeScoped("AGENT", { agentDeploymentId: "beta" });
  const conversation = await writeScoped("CONVERSATION", { conversationId: "one" });
  const otherConversation = await writeScoped("CONVERSATION", { conversationId: "two" });
  const privateNote = await writeScoped("USER", { workspaceId: undefined });
  const getIds = async (filters) => (await memoryService.searchMemory({
    userId: user.id, workspaceId: wsA.id, ...filters,
  })).map(({ record }) => record.id);
  const matching = await getIds({ agentDeploymentId: "alpha", conversationId: "one" });
  assert([m1, agent, conversation, privateNote].every((r) => matching.includes(r.id)), "Matching context includes shared and personal notes");
  assert(!matching.includes(otherAgent.id) && !matching.includes(otherConversation.id), "Other conversations and deployments stay isolated");
  const general = await getIds({});
  assert(general.length === 2 && general.includes(m1.id) && general.includes(privateNote.id), "No scoped records in a context-free search");
  const member = await getIds({ userId: "member", conversationId: "one" });
  assert(member.length === 1 && member[0] === m1.id, "Another member sees only shared notes");
  assert(!await memoryService.deleteMemory(privateNote.id, "member", wsA.id), "A member cannot delete a personal note");
  assert(!await memoryService.archiveMemory(m1.id, user.id, wsB.id), "Archiving checks workspace even for the owner");
  assert(await memoryService.archiveMemory(privateNote.id, user.id, wsA.id), "Owner can archive personal notes");
  assert(!(await getIds({})).includes(privateNote.id), "Archived notes are excluded");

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
