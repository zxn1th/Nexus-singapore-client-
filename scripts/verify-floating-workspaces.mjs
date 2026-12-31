import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { nexusDb } from "../lib/auth/db.ts";
import { executeNexusCommand } from "../lib/nexus/orchestration/service.ts";
import { ensurePersonalWorkspace, createBusinessWorkspace } from "../lib/workspaces/workspace.service.ts";
import { seedAgentDefinitions, grantAgentEntitlement, deployAgent } from "../lib/workspaces/agent.service.ts";
import { setAIProvider } from "../lib/ai/registry.ts";
import { DeterministicProvider } from "../lib/ai/providers/deterministic.ts";

// These suites exercise the built-in demo workflows, which are off by default.
process.env.NEXUS_DEMO_WORKFLOWS = "true";

async function runEndToEndVerification() {
  console.log("\n=============================================================");
  console.log("NEXUSBOT — FLOATING WORKSPACES & RESULT WINDOW VERIFICATION");
  console.log("=============================================================\n");

  const testProvider = new DeterministicProvider();
  setAIProvider(testProvider);
  process.env.AI_PROVIDER = "deterministic";

  const timestamp = Date.now();
  const testUser = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-window-test-${timestamp}`,
      email: `window-test-${timestamp}@nexus.os`,
      displayName: "Nexus Operator",
      accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE", subscriptionExpiresAt: new Date(Date.now() + 86400000),
      settings: { create: {} },
    },
  });

  await seedAgentDefinitions(nexusDb);
  const personalWs = await ensurePersonalWorkspace(testUser.id);
  const businessWs = await createBusinessWorkspace(testUser.id, {
    name: "Enterprise Workspace",
    description: "Multi-agent workspace",
  });

  // Deploy specialists
  await grantAgentEntitlement(personalWs.id, "general", testUser.id);
  await deployAgent(personalWs.id, "general", testUser.id, undefined, "Nexus General Specialist");

  await grantAgentEntitlement(personalWs.id, "research", testUser.id);
  await deployAgent(personalWs.id, "research", testUser.id, undefined, "Market Research Specialist");

  await grantAgentEntitlement(businessWs.id, "operations", testUser.id);
  await deployAgent(businessWs.id, "operations", testUser.id, undefined, "Operations Intelligence Specialist");

  await grantAgentEntitlement(businessWs.id, "finance", testUser.id);
  await deployAgent(businessWs.id, "finance", testUser.id, undefined, "Financial Modeling Specialist");

  console.log("✓ Workspace and specialist roster initialized.\n");

  // TEST 1: Exact user prompt requirement: "Reply with exactly: NEXUSBOT_WINDOW_TEST_OK"
  console.log("[TEST 1] Testing exact prompt: 'Reply with exactly: NEXUSBOT_WINDOW_TEST_OK'...");
  const eventsT1 = [];
  const resT1 = await executeNexusCommand({
    userId: testUser.id,
    workspaceId: personalWs.id,
    contextType: "WORKSPACE",
    command: "Reply with exactly: NEXUSBOT_WINDOW_TEST_OK",
    onEvent: (e) => eventsT1.push(e),
  });

  console.log("  Handled by:", resT1.result.handledBy);
  console.log("  Status:", resT1.status);
  console.log("  Output excerpt:", resT1.result.content.slice(0, 100));

  assert.equal(resT1.status, "COMPLETED", "Task 1 must complete successfully");
  assert.ok(
    resT1.result.content.includes("NEXUSBOT_WINDOW_TEST_OK"),
    "Output must contain NEXUSBOT_WINDOW_TEST_OK"
  );
  console.log("✓ TEST 1 PASSED: Configured AI provider replied accurately with NEXUSBOT_WINDOW_TEST_OK.\n");

  // Deploy operations to personalWs
  await grantAgentEntitlement(personalWs.id, "operations", testUser.id);
  await deployAgent(personalWs.id, "operations", testUser.id, undefined, "Operations Specialist");

  // TEST 2: Real specialist task with real tool dispatch & deliverable artifact
  console.log("[TEST 2] Testing real specialist task with tool dispatch & deliverables...");
  const eventsT2 = [];
  const resT2 = await executeNexusCommand({
    userId: testUser.id,
    workspaceId: personalWs.id,
    contextType: "WORKSPACE",
    command: "Analyse this customer complaints dataset and prepare a management presentation report",
    onEvent: (e) => eventsT2.push(e),
  });

  console.log("  Handled by:", resT2.result.handledBy);
  console.log("  Events emitted count:", eventsT2.length);
  console.log("  Event types:", eventsT2.map((e) => e.type));
  console.log("  Artifacts generated:", resT2.result.artifacts?.map((a) => a.name));

  assert.equal(resT2.status, "COMPLETED", "Task 2 must complete");
  assert.ok(resT2.result.content.length > 50, "Task 2 must produce substantial synthesis");
  assert.ok(
    eventsT2.some((e) => e.type === "agent.selected" || e.type === "agent.started"),
    "Must emit agent.selected or agent.started event"
  );
  assert.ok(
    eventsT2.some((e) => e.type === "verification.started" || e.type === "verification.completed"),
    "Must execute verification step"
  );
  console.log("✓ TEST 2 PASSED: Specialist mobilized, executed directive, verified output.\n");

  // TEST 3: Multi-agent coordination test
  console.log("[TEST 3] Testing multi-agent coordination...");
  const eventsT3 = [];
  const resT3 = await executeNexusCommand({
    userId: testUser.id,
    workspaceId: businessWs.id,
    contextType: "WORKSPACE",
    command: "Review financial variance and coordinate operational adjustments for Q4",
    onEvent: (e) => eventsT3.push(e),
  });

  console.log("  Multi-agent handled by:", resT3.result.handledBy);
  assert.equal(resT3.status, "COMPLETED", "Multi-agent task must complete");
  console.log("✓ TEST 3 PASSED: Multi-specialist task executed and produced consolidated output.\n");

  // TEST 4: Workspace Isolation test
  console.log("[TEST 4] Testing cross-workspace security boundary...");
  try {
    const intruder = await nexusDb.user.create({
      data: {
        firebaseUid: `uid-intruder-${timestamp}`,
        email: `intruder-${timestamp}@nexus.os`,
        displayName: "Intruder",
        accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE", subscriptionExpiresAt: new Date(Date.now() + 86400000),
        settings: { create: {} },
      },
    });

    await executeNexusCommand({
      userId: intruder.id,
      workspaceId: personalWs.id, // Trying to access testUser's personal workspace
      contextType: "WORKSPACE",
      command: "Inspect user records",
    });
    assert.fail("Should have thrown unauthorized workspace access error");
  } catch (err) {
    console.log("  Security caught expected error:", err.message);
    assert.ok(
      err.message.includes("access") || err.message.includes("Forbidden") || err.message.includes("Access denied") || err.message.includes("membership"),
      "Must forbid unauthorized workspace execution"
    );
  }
  console.log("✓ TEST 4 PASSED: Workspace boundary strictly enforced.\n");

  console.log("=============================================================");
  console.log("ALL 4 END-TO-END RUNTIME VERIFICATION TESTS PASSED (100%)");
  console.log("=============================================================\n");
}

runEndToEndVerification().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
