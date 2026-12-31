import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { nexusDb } from "../lib/auth/db.ts";
import { executeNexusCommand } from "../lib/nexus/orchestration/service.ts";
import { ensurePersonalWorkspace, createBusinessWorkspace } from "../lib/workspaces/workspace.service.ts";
import { seedAgentDefinitions, grantAgentEntitlement, deployAgent, pauseDeployment } from "../lib/workspaces/agent.service.ts";
import { setAIProvider } from "../lib/ai/registry.ts";
import { DeterministicProvider } from "../lib/ai/providers/deterministic.ts";

async function runAllVerificationTests() {
  console.log("\n=============================================================");
  console.log("NEXUS PHASE 04: NEXUS BRAIN & COMMAND ROUTER VERIFICATION");
  console.log("=============================================================\n");

  // Force deterministic provider for reproducible, zero-network test suite
  const testProvider = new DeterministicProvider();
  setAIProvider(testProvider);
  process.env.AI_PROVIDER = "deterministic";

  const timestamp = Date.now();
  const testEmailA = `test-phase4-userA-${timestamp}@nexusaios.space`;
  const testEmailB = `test-phase4-userB-${timestamp}@nexusaios.space`;

  console.log("[SETUP] Creating test users and seeding official catalogue...");
  const userA = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-phase4-a-${timestamp}`,
      email: testEmailA,
      displayName: "Karthik (Phase 4)",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 86400000 * 30),
      settings: { create: {} },
    },
  });

  const userB = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-phase4-b-${timestamp}`,
      email: testEmailB,
      displayName: "Second User (Phase 4)",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 86400000 * 30),
      settings: { create: {} },
    },
  });

  await seedAgentDefinitions(nexusDb);

  // Setup Workspaces
  const personalA = await ensurePersonalWorkspace(userA.id);
  const businessA = await createBusinessWorkspace(userA.id, {
    name: "Alpha Corp Pte. Ltd.",
    description: "Primary business for testing",
  });
  const businessB = await createBusinessWorkspace(userA.id, {
    name: "Beta Ventures Pte. Ltd.",
    description: "Secondary business without active agents",
  });

  // Deploy agents to personalA: Travel Planning
  await grantAgentEntitlement(personalA.id, "travel_planning", userA.id);
  const travelDep = await deployAgent(personalA.id, "travel_planning", userA.id, undefined, "Travel Specialist");

  // Deploy agents to businessA: Marketing, Operations, Finance, Sales
  await grantAgentEntitlement(businessA.id, "marketing", userA.id);
  const marketingDep = await deployAgent(businessA.id, "marketing", userA.id);

  await grantAgentEntitlement(businessA.id, "operations", userA.id);
  await deployAgent(businessA.id, "operations", userA.id);

  await grantAgentEntitlement(businessA.id, "finance", userA.id);
  const financeDep = await deployAgent(businessA.id, "finance", userA.id);

  await grantAgentEntitlement(businessA.id, "sales", userA.id);
  await deployAgent(businessA.id, "sales", userA.id);

  console.log("✓ Environment initialized with Personal and 2 Business workspaces.\n");

  // ==========================================================
  // TEST 1: Personal Agent Routing & Truthfulness (Section 101)
  // ==========================================================
  console.log("[TEST 1] Personal Workspace: Travel Planning execution...");
  const res1 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: personalA.id,
    contextType: "WORKSPACE",
    command: "Help me plan a five-day Japan holiday from Singapore.",
  });
  assert.equal(res1.status, "COMPLETED");
  assert.equal(res1.routing.selectedAgentDeploymentIds[0], travelDep.id);
  assert.equal(res1.result.handledBy[0], "Travel Specialist");
  assert.ok(res1.result.content.includes("Singapore to Japan 5-day holiday itinerary"));
  // Verify truthfulness: did not claim flight booked
  assert.ok(res1.result.content.includes("Flights and hotels are not booked"));

  // Verify AgentRun persisted in database
  const runs1 = await nexusDb.agentRun.findMany({ where: { commandId: res1.commandId } });
  assert.equal(runs1.length, 1);
  assert.equal(runs1[0].status, "COMPLETED");
  console.log("  ✓ Travel Planning executed with truthfulness guard; AgentRun persisted.");

  // ==========================================================
  // TEST 2: Business Single-Agent Routing (Section 102)
  // ==========================================================
  console.log("\n[TEST 2] Business Workspace: Marketing Single-Agent routing...");
  const res2 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Create a launch strategy for a new productivity app.",
  });

  assert.equal(res2.status, "COMPLETED");
  assert.equal(res2.routing.mode, "SINGLE_AGENT");
  assert.equal(res2.routing.selectedAgentDeploymentIds[0], marketingDep.id);
  assert.ok(res2.result.handledBy.includes("Marketing"));
  console.log("  ✓ Marketing agent routed and executed successfully.");

  // ==========================================================
  // TEST 3: Business Multi-Agent Orchestration & Synthesis (Section 103)
  // ==========================================================
  console.log("\n[TEST 3] Business Workspace: Multi-Agent Orchestration (Marketing + Ops + Finance)...");
  const emittedEvents3 = [];
  const res3 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Prepare a launch plan covering marketing, operational readiness and budget considerations.",
    onEvent: (e) => emittedEvents3.push(e),
  });

  assert.equal(res3.status, "COMPLETED");
  assert.equal(res3.routing.mode, "MULTI_AGENT");
  assert.ok(res3.routing.selectedAgentDeploymentIds.length >= 2);
  assert.ok(res3.routing.selectedAgentDeploymentIds.length <= 3, "Max 3 agents limit enforced");

  // Verify lifecycle event sequence for multi-agent execution
  const eventTypes3 = emittedEvents3.map((e) => e.type);
  assert.ok(eventTypes3.includes("command.received"));
  assert.ok(eventTypes3.includes("router.started"));
  assert.ok(eventTypes3.includes("router.completed"));
  assert.ok(eventTypes3.includes("agent.selected"));
  assert.ok(eventTypes3.includes("agent.started"));
  assert.ok(eventTypes3.includes("agent.completed"));
  assert.ok(eventTypes3.includes("synthesis.started"));
  assert.ok(eventTypes3.includes("command.completed"));

  // Verify multiple AgentRuns were created and completed in parallel
  const runs3 = await nexusDb.agentRun.findMany({ where: { commandId: res3.commandId } });
  assert.equal(runs3.length, res3.routing.selectedAgentDeploymentIds.length);
  assert.ok(runs3.every((r) => r.status === "COMPLETED"));
  console.log("  ✓ Multi-agent parallel execution and synthesis verified with real events.");

  // ==========================================================
  // TEST 4: Missing / Undeployed Agent Handling (Section 104)
  // ==========================================================
  console.log("\n[TEST 4] Business B with only a paused deployment...");
  await grantAgentEntitlement(businessB.id, "finance", userA.id);
  const paused = await deployAgent(businessB.id, "finance", userA.id);
  await pauseDeployment(businessB.id, paused.id, userA.id);
  const res4 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessB.id,
    contextType: "WORKSPACE",
    command: "Review our financial performance.",
  });

  assert.equal(res4.status, "FAILED");
  assert.equal(res4.result.status, "FAILED");
  assert.equal(await nexusDb.agentRun.count({ where: { commandId: res4.commandId } }), 0);
  assert.equal(res4.routing.canExecuteNow, false);
  assert.ok(res4.result.content.includes("No suitable active agent is currently deployed"));
  console.log("  ✓ Missing workforce honest handling verified: no ghost agent execution.");

  // ==========================================================
  // TEST 5: Paused Agent Blocking (Section 105)
  // ==========================================================
  console.log("\n[TEST 5] Paused agent exclusion...");
  await pauseDeployment(businessA.id, financeDep.id, userA.id);

  // In businessA, finance is now paused. Let's ask for financial review.
  const res5 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Review financial audit statements.",
  });

  // Paused agent must not be included in eligible agents or selectedAgentDeploymentIds
  assert.ok(!res5.routing.selectedAgentDeploymentIds.includes(financeDep.id));
  console.log("  ✓ Paused agent strictly excluded from operational routing.");

  // Resume finance for following tests
  await nexusDb.agentDeployment.update({
    where: { id: financeDep.id },
    data: { status: "DEPLOYED", pausedAt: null },
  });

  // ==========================================================
  // TEST 6: Cross-Workspace Isolation (Section 106)
  // ==========================================================
  console.log("\n[TEST 6] Cross-workspace workforce isolation...");
  // Business B has no marketing. A marketing command inside Business B must NOT leak Business A's marketing.
  const res6 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessB.id,
    contextType: "WORKSPACE",
    command: "Launch our branding campaign.",
  });

  assert.ok(!res6.routing.selectedAgentDeploymentIds.includes(marketingDep.id));
  console.log("  ✓ Business A's agents never leak into Business B.");

  // ==========================================================
  // TEST 7: Connector Required Detection (Section 107)
  // ==========================================================
  console.log("\n[TEST 7] External connector detection (READ_EXTERNAL)...");
  const res7 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Check my unread business emails.",
  });

  assert.equal(res7.result.status, "REQUIRES_CONNECTOR");
  assert.equal(res7.result.requiresConnector, true);
  assert.ok(res7.result.requiredConnectors.includes("google_mail"));
  assert.ok(res7.result.content.includes("requires live external connectivity"));
  console.log("  ✓ External connector requirement detected without fake data.");

  // No-login connectors (transit, food, rides, groceries, flat value) never need a saved connection.
  console.log("\n[TEST 7b] No-login connector is never reported as missing...");
  const res7b = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "How do I get from Jurong East to Raffles Place by MRT?",
  });
  console.log("    router asked for:", JSON.stringify(res7b.routing.requiredConnectors || []));
  assert.notEqual(res7b.result.status, "REQUIRES_CONNECTOR", `MRT question blocked: ${String(res7b.result.content).slice(0, 160)}`);
  console.log("  ✓ Transit question runs without asking the user to connect anything.");

  // The live router names connectors like "transit_rail_maps"; the check must treat every
  // no-login connector as available, while still asking for real logins such as Gmail.
  const { findMissingConnectors } = await import("../lib/nexus/orchestration/connector-check.ts");
  const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
  const open = connectorRegistry.list().filter((c) => c.authType === "NO_AUTH").map((c) => ({ key: c.key, name: c.name }));
  assert.deepEqual(
    findMissingConnectors(["transit_rail_maps", "grab_food", "grab_ride", "lifestyle_shopping", "hdb_flat", "travel_links", "shop_cart"], open),
    []
  );
  assert.deepEqual(findMissingConnectors(["transit_rail_maps", "google_mail"], open), ["google_mail"]);
  assert.deepEqual(findMissingConnectors(["transit_rail_maps"], []), ["transit_rail_maps"], "without the open list the old bug returns");
  console.log("  ✓ No-login connectors count as available; Gmail still needs a login.");

  console.log("\n[TEST 7c] HDB flat requests go to the flat tools, not a clarifying question...");
  const { isFlatRequest } = await import("../lib/nexus/router/flat-intent.ts");
  for (const yes of ["watch my flat blk 487A choa chu kang ave 5 681487", "What is my flat worth?", "4-room", "is $620k fair for a 5 room in Punggol", "check this property agent", "HDB resale prices in Tampines"]) {
    assert.ok(isFlatRequest(yes), `should be a flat request: ${yes}`);
  }
  for (const no of ["Grab to Tampines from Bukit Panjang", "block my calendar on Friday", "order a flat white", "track my parcel", "Add eggs to my shopping list"]) {
    assert.ok(!isFlatRequest(no), `should not be a flat request: ${no}`);
  }
  const res7c = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "watch my flat blk 487A choa chu kang ave 5 681487",
  });
  assert.notEqual(String(res7c.result.content).trim(), "NEXUS could not complete the instruction.", "never the empty fallback");
  assert.ok(String(res7c.result.content).trim().length > 0);
  console.log("  ✓ 'watch my flat ...' is a flat request and gets a real answer.");

  console.log("\n[TEST 7d] Site safety paperwork is recognised...");
  const { isSafetyRequest } = await import("../lib/nexus/router/safety-intent.ts");
  for (const yes of ["Do a risk assessment for erecting scaffold", "log a toolbox talk on housekeeping", "add a hot work permit for welding", "RA for lifting works", "draft an incident report, worker cut his hand", "when does the CSOC expire for Worker A", "what site safety items are due", "permit to work for confined space entry"]) {
    assert.ok(isSafetyRequest(yes), `should be a safety request: ${yes}`);
  }
  for (const no of ["renew my helper's work permit", "what is the risk of rain tomorrow", "Grab to Tampines", "report on sales incidents this month by region", "track my parcel", "Add eggs to my shopping list"]) {
    assert.ok(!isSafetyRequest(no), `should not be a safety request: ${no}`);
  }
  console.log("  ✓ Safety requests are recognised; everyday requests are not.");

  // ==========================================================
  // TEST 8: Preparation Allowed Without Connector (Section 108)
  // ==========================================================
  console.log("\n[TEST 8] Preparation allowed without connector (Drafting)...");
  const res8 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Write a professional follow-up email for a customer who hasn't responded.",
  });

  assert.equal(res8.status, "COMPLETED");
  assert.equal(res8.routing.actionClass, "PREPARATION");
  assert.equal(res8.routing.canExecuteNow, true);
  assert.ok(res8.result.content.includes("Subject: Following up"));
  console.log("  ✓ Drafting / Preparation executed without requiring connector.");

  // ==========================================================
  // TEST 9: Send External Action Classification (Section 109)
  // ==========================================================
  console.log("\n[TEST 9] Send external action classification...");
  const res9 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Send this email to customer@example.com.",
  });

  assert.equal(res9.routing.actionClass, "SEND_EXTERNAL");
  assert.equal(res9.routing.canExecuteNow, false);
  assert.equal(res9.routing.approvalLikelyRequired, true);
  console.log("  ✓ Send action classified as SEND_EXTERNAL, not executed, approval indicated.");

  // ==========================================================
  // TEST 10: Deterministic Fast-Path Navigation (Section 110)
  // ==========================================================
  console.log("\n[TEST 10] Deterministic platform navigation fast-path...");
  const res10 = await executeNexusCommand({
    userId: userA.id,
    contextType: "GLOBAL",
    command: "Open my personal workspace",
  });

  assert.equal(res10.routing.mode, "NAVIGATION");
  assert.equal(res10.result.navigationRoute, `/app/w/${personalA.id}`);
  console.log("  ✓ Deterministic navigation fast-path returned instant route with 0 AI cost.");

  // ==========================================================
  // TEST 11: Conversation Cross-Workspace Isolation (Section 111)
  // ==========================================================
  console.log("\n[TEST 11] Conversation cross-workspace isolation...");
  const convA = await nexusDb.conversation.create({
    data: {
      workspaceId: businessA.id,
      createdById: userA.id,
      title: "Confidential Business A Discussion",
      status: "ACTIVE",
    },
  });

  await assert.rejects(
    async () => {
      await executeNexusCommand({
        userId: userA.id,
        workspaceId: businessB.id,
        contextType: "WORKSPACE",
        conversationId: convA.id,
        command: "Continue discussion.",
      });
    },
    /Cross-workspace conversation access is forbidden/
  );
  console.log("  ✓ Cross-workspace conversation reuse strictly rejected.");

  // ==========================================================
  // TEST 12: Second User Security & Access Control (Section 112)
  // ==========================================================
  console.log("\n[TEST 12] Second user tenant isolation...");
  await assert.rejects(
    async () => {
      // User B attempts to execute a command inside User A's businessA
      await executeNexusCommand({
        userId: userB.id,
        workspaceId: businessA.id,
        contextType: "WORKSPACE",
        command: "Transfer operational budget.",
      });
    },
    /You do not have access to this workspace/
  );
  console.log("  ✓ Unauthorized user strictly rejected from accessing foreign workspace.");

  // ==========================================================
  // TEST 13: Truthfulness on Missing Financial Data (Section 27)
  // ==========================================================
  console.log("\n[TEST 13] Honest missing financial data handling...");
  const res13 = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Prepare a financial analysis for this quarter.",
  });

  assert.equal(res13.result.status, "NEEDS_INFORMATION");
  assert.equal(res13.result.needsMoreInformation, true);
  assert.ok(res13.result.questions.length > 0);
  assert.ok(res13.result.content.includes("I cannot invent financial numbers"));
  console.log("  ✓ Finance agent refuses to hallucinate numbers and requests data.");

  // ==========================================================
  // TEST 14: Contextual Multi-Turn Conversation (Section 57)
  // ==========================================================
  console.log("\n[TEST 14] Contextual follow-up in same conversation...");
  const res14a = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    command: "Prepare a launch plan for Singapore market.",
  });

  const res14b = await executeNexusCommand({
    userId: userA.id,
    workspaceId: businessA.id,
    contextType: "WORKSPACE",
    conversationId: res14a.conversationId,
    command: "Make it more conservative.",
  });

  assert.equal(res14a.conversationId, res14b.conversationId);
  const messages = await nexusDb.message.findMany({
    where: { conversationId: res14a.conversationId },
    orderBy: { createdAt: "asc" },
  });
  assert.equal(messages.length, 4); // User 1, Nexus 1, User 2, Nexus 2
  console.log("  ✓ Multi-turn conversation persists messages in same workspace thread.");

  console.log("\n=============================================================");
  console.log("ALL 14 PHASE 04 BRAIN & ROUTER TEST SUITES PASSED SUCCESSFULLY!");
  console.log("=============================================================\n");
}

runAllVerificationTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Test failure:", err);
    process.exit(1);
  });
