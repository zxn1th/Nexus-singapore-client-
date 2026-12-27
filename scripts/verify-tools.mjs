import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import { toolRegistry } from "../lib/ai/tools/registry.ts";
import { toolExecutor } from "../lib/ai/tools/executor.ts";
import { evaluateSafeMath } from "../lib/ai/tools/safe-math.ts";
import { prisma } from "../lib/prisma.ts";

async function main() {
  console.log("==================================================");
  console.log("NEXUS 4.1: REAL TOOL SYSTEM VERIFICATION SUITE");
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

  // 1. Tool Registry Checks
  console.log("--- 1. TOOL REGISTRY & SCHEMAS ---");
  const requiredTools = [
    "get_current_datetime",
    "calculator",
    "get_workspace_info",
    "list_deployed_agents",
    "search_local_memory",
    "write_local_memory",
    "get_user_profile_safe",
  ];

  for (const key of requiredTools) {
    assert(toolRegistry.has(key), `Tool '${key}' is registered in ToolRegistry`);
  }

  const defs = toolRegistry.getDefinitions();
  assert(defs.length >= requiredTools.length, `Generated ${defs.length} normalized tool definitions for LLMs`);

  // 2. Safe Calculator Evaluation
  console.log("\n--- 2. SAFE DETERMINISTIC CALCULATOR ---");
  assert(evaluateSafeMath("2 + 2") === 4, "2 + 2 = 4");
  assert(evaluateSafeMath("(100 * 5) + 50 / 2") === 525, "(100 * 5) + 50 / 2 = 525");
  assert(evaluateSafeMath("sqrt(144) + 8") === 20, "sqrt(144) + 8 = 20");
  assert(evaluateSafeMath("2 ^ 3") === 8, "2 ^ 3 = 8");

  try {
    evaluateSafeMath("10 / 0");
    assert(false, "Should have caught division by zero");
  } catch (err) {
    assert(true, "Handled division by zero safely: " + err.message);
  }

  try {
    evaluateSafeMath("process.exit(1)");
    assert(false, "Should have rejected arbitrary code");
  } catch (err) {
    assert(true, "Rejected code injection token: " + err.message);
  }

  // 3. Real Tool Execution
  console.log("\n--- 3. REAL SERVER TOOL EXECUTION ---");
  // The executor refuses tools for users without an active trial or subscription
  // (SUBSCRIPTION_REQUIRED), so bring a fixture user with a live trial instead of
  // picking whatever user the database happens to hold (a fresh DB has none).
  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + 72 * 60 * 60 * 1000);
  const user = await prisma.user.upsert({
    where: { id: "usr_tools_test" },
    create: {
      id: "usr_tools_test",
      firebaseUid: "fb_tools_test",
      email: "tools@nexus.test",
      accessStatus: "ACTIVE",
      trialStartedAt: now,
      trialEndsAt,
    },
    update: { accessStatus: "ACTIVE", trialStartedAt: now, trialEndsAt },
  });
  const ws = await prisma.workspace.upsert({
    where: { id: "ws_tools_test" },
    create: { id: "ws_tools_test", name: "Tools Test Workspace", slug: "tools-test", type: "BUSINESS", ownerId: user.id },
    update: {},
  });

  const context = {
    userId: user.id,
    workspaceId: ws.id,
  };

  // Datetime tool
  const dtRes = await toolExecutor.executeTool(
    { id: "call_dt", name: "get_current_datetime", arguments: { timezone: "Asia/Singapore" } },
    context
  );
  assert(dtRes.success === true, "get_current_datetime executed successfully" + (dtRes.error ? ` (${dtRes.error.code})` : ""));
  assert(dtRes.data?.timezone === "Asia/Singapore", "Returned Asia/Singapore timezone");
  assert(Boolean(dtRes.data?.iso), "Returned valid ISO timestamp: " + dtRes.data?.iso);

  // Workspace Info tool
  const wsRes = await toolExecutor.executeTool(
    { id: "call_ws", name: "get_workspace_info", arguments: {} },
    context
  );
  assert(wsRes.success === true, "get_workspace_info executed successfully");
  assert(wsRes.data?.id === ws.id, "Returned authentic workspace ID from DB");
  assert(wsRes.data?.name === ws.name, "Returned authentic workspace name: " + ws.name);

  // List Deployed Agents tool
  const agentsRes = await toolExecutor.executeTool(
    { id: "call_ag", name: "list_deployed_agents", arguments: { status: "ALL" } },
    context
  );
  assert(agentsRes.success === true, "list_deployed_agents executed successfully");
  assert(Array.isArray(agentsRes.data?.agents), "Returned agents array from real DB");

  // Unknown tool error handling
  const unknownRes = await toolExecutor.executeTool(
    { id: "call_bad", name: "hack_server", arguments: {} },
    context
  );
  assert(unknownRes.success === false, "Rejected unknown tool call");
  assert(unknownRes.error?.code === "TOOL_NOT_AVAILABLE", "Returned TOOL_NOT_AVAILABLE code");

  // Invalid argument handling
  const invalidRes = await toolExecutor.executeTool(
    { id: "call_bad_calc", name: "calculator", arguments: { expression: 12345 } },
    context
  );
  assert(invalidRes.success === false, "Rejected non-string calculator argument");
  assert(invalidRes.error?.code === "INVALID_ARGUMENTS", "Returned INVALID_ARGUMENTS code");

  // Audit record check
  console.log("\n--- 4. TOOL EXECUTION AUDIT LOGGING ---");
  const audit = await prisma.toolExecution.findFirst({
    where: { workspaceId: ws.id, toolKey: "get_current_datetime" },
    orderBy: { startedAt: "desc" },
  });
  assert(Boolean(audit), "Created ToolExecution audit row in SQLite database");
  assert(audit?.status === "COMPLETED", "Audit status is COMPLETED");

  console.log("\n==================================================");
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log("==================================================");

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
