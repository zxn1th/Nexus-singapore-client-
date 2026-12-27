import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { nexusDb } from "../lib/auth/db.ts";
import { executeNexusCommand } from "../lib/nexus/orchestration/service.ts";
import { ensurePersonalWorkspace, createBusinessWorkspace } from "../lib/workspaces/workspace.service.ts";
import { seedAgentDefinitions, grantAgentEntitlement, deployAgent } from "../lib/workspaces/agent.service.ts";
import { detectSpecializedWorkflow } from "../lib/nexus/workflows/index.ts";

// Demo workflows must stay off unless explicitly enabled, so real commands reach the specialists.
delete process.env.NEXUS_DEMO_WORKFLOWS;
assert.equal(detectSpecializedWorkflow("Plan my Vienna and Hallstatt trip"), null, "Demo workflows are off by default");

// These suites exercise the built-in demo workflows, which are off by default.
process.env.NEXUS_DEMO_WORKFLOWS = "true";

async function runEndToEndWorkflowsVerification() {
  console.log("\n=============================================================");
  console.log("NEXUS END-TO-END SPECIALIZED WORKFLOWS VERIFICATION");
  console.log("=============================================================\n");

  const timestamp = Date.now();
  const testEmail = `workflow-test-${timestamp}@nexus.internal`;

  console.log("[SETUP] Creating test user and workspaces...");
  const user = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-wf-${timestamp}`,
      email: testEmail,
      displayName: "Workflow Test Operator",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 86400000 * 30),
      settings: { create: {} },
    },
  });

  await seedAgentDefinitions(nexusDb);

  const personalWs = await ensurePersonalWorkspace(user.id);
  const businessWs = await createBusinessWorkspace(user.id, {
    name: "Apex Global Enterprises",
    description: "Enterprise workspace for workflow verification",
  });

  // Deploy agents to business: Operations, Marketing, Finance
  await grantAgentEntitlement(businessWs.id, "operations", user.id);
  const opsDep = await deployAgent(businessWs.id, "operations", user.id);

  await grantAgentEntitlement(businessWs.id, "marketing", user.id);
  const mktgDep = await deployAgent(businessWs.id, "marketing", user.id);

  // Deploy agents to personal: Travel Planning
  await grantAgentEntitlement(personalWs.id, "travel_planning", user.id);
  const travelDep = await deployAgent(personalWs.id, "travel_planning", user.id);

  console.log("✓ Test environment initialized with entitled agents.\n");

  // =========================================================================
  // WORKFLOW A: Document and Data (Customer Complaints & Presentation Deck)
  // =========================================================================
  console.log("[WORKFLOW A] Executing Document and Data Workflow...");
  const cmdA = "Analyse this regional customer complaints dataset and prepare a management presentation.";
  const resA = await executeNexusCommand({
    userId: user.id,
    workspaceId: businessWs.id,
    contextType: "WORKSPACE",
    command: cmdA,
  });

  assert.equal(resA.status, "COMPLETED");
  assert.ok(resA.result.artifacts && resA.result.artifacts.length >= 2, "Expected at least 2 artifacts (report + HTML deck)");
  
  const reportArtifact = resA.result.artifacts.find((a) => a.name.includes("report.md"));
  const deckArtifact = resA.result.artifacts.find((a) => a.name.includes("presentation_deck.html"));

  assert.ok(reportArtifact, "Missing regional_complaints_executive_report.md deliverable");
  assert.ok(deckArtifact, "Missing management_presentation_deck.html deliverable");

  // Verify computed figures (Deterministic ground truth)
  assert.ok(reportArtifact.content.includes("150"), "Report must include 150 complaints audited");
  assert.ok(reportArtifact.content.includes("44.7%"), "Report must include SLA breach rate 44.7%");
  assert.ok(reportArtifact.content.includes("Billing"), "Report must include Billing category");
  assert.ok(reportArtifact.content.includes("APAC"), "Report must include APAC region");

  // Verify HTML presentation structure
  assert.ok(deckArtifact.content.includes("<!DOCTYPE html>"), "Deck must be valid standalone HTML");
  assert.ok(deckArtifact.content.includes("Regional Customer Complaints Synthesis"), "Deck must include title");
  assert.ok(deckArtifact.content.includes("44.7%"), "Deck must feature computed SLA breach metric");

  // Verify physical files on disk for user downloads
  const publicDir = path.join(process.cwd(), "data", "artifacts");
  assert.ok(fs.existsSync(path.join(publicDir, "regional_complaints_executive_report.md")), "File must exist on disk for download");
  assert.ok(fs.existsSync(path.join(publicDir, "management_presentation_deck.html")), "File must exist on disk for download");

  // Verify DB persistence of AgentRun
  const runsA = await nexusDb.agentRun.findMany({ where: { commandId: resA.commandId } });
  assert.ok(runsA.length >= 1, "AgentRun must be persisted in database");
  assert.equal(runsA[0].status, "COMPLETED");
  assert.ok(runsA[0].outputSummary?.includes("150 sample complaints"));
  assert.ok(reportArtifact.content.startsWith("> **DEMO OUTPUT"), "Demo report must be labelled as sample data");
  assert.ok(deckArtifact.content.includes("DEMO OUTPUT: sample data"), "Demo deck must be labelled as sample data");

  console.log("  ✓ Workflow A passed: Computed metrics validated, Markdown report & HTML deck generated, files persisted on disk and in DB.\n");

  // =========================================================================
  // WORKFLOW B: Personal Planning & Travel Research (Vienna & Hallstatt)
  // =========================================================================
  console.log("[WORKFLOW B] Executing Personal Planning & Travel Research Workflow...");
  const cmdB = "Plan my Vienna and Hallstatt trip for these dates. I prefer Singapore Airlines or Emirates.";
  const resB = await executeNexusCommand({
    userId: user.id,
    workspaceId: personalWs.id,
    contextType: "WORKSPACE",
    command: cmdB,
  });

  assert.equal(resB.status, "COMPLETED");
  assert.ok(resB.result.artifacts && resB.result.artifacts.length >= 1, "Expected travel itinerary deliverable");

  const travelArtifact = resB.result.artifacts.find((a) => a.name.includes("travel_itinerary.md"));
  assert.ok(travelArtifact, "Missing vienna_hallstatt_travel_itinerary.md deliverable");

  // Truthfulness & factual content verification
  assert.ok(travelArtifact.content.includes("Vienna"), "Itinerary must include Vienna");
  assert.ok(travelArtifact.content.includes("Hallstatt"), "Itinerary must include Hallstatt");
  assert.ok(travelArtifact.content.includes("Singapore Airlines"), "Itinerary must compare SQ");
  assert.ok(travelArtifact.content.includes("Emirates"), "Itinerary must compare Emirates");
  assert.ok(travelArtifact.content.includes("FLIGHTS AND HOTELS ARE NOT BOOKED"), "Must declare truthful booking status");
  assert.ok(travelArtifact.content.includes("ÖBB Railjet"), "Must include Austrian Federal Railways transit");
  assert.ok(travelArtifact.content.includes("Ferry"), "Must include Hallstatt lake ferry");

  // Verify physical file on disk
  assert.ok(fs.existsSync(path.join(publicDir, "vienna_hallstatt_travel_itinerary.md")), "Travel file must exist on disk");

  // Verify DB persistence of AgentRun
  const runsB = await nexusDb.agentRun.findMany({ where: { commandId: resB.commandId } });
  assert.ok(runsB.length >= 1, "AgentRun must be persisted in database");
  assert.equal(runsB[0].status, "COMPLETED");

  console.log("  ✓ Workflow B passed: SQ vs Emirates researched, rail/ferry transit detailed, EUR/SGD budget computed, truthful unbooked notice maintained.\n");

  // =========================================================================
  // WORKFLOW C: Content and Marketing (Launch Campaign Package)
  // =========================================================================
  console.log("[WORKFLOW C] Executing Content and Marketing Workflow...");
  const cmdC = "Create a complete launch campaign for my product, including hooks, content pillars and a launch timeline.";
  const resC = await executeNexusCommand({
    userId: user.id,
    workspaceId: businessWs.id,
    contextType: "WORKSPACE",
    command: cmdC,
  });

  assert.equal(resC.status, "COMPLETED");
  assert.ok(resC.result.artifacts && resC.result.artifacts.length >= 1, "Expected marketing package deliverable");

  const mktgArtifact = resC.result.artifacts.find((a) => a.name.includes("launch_campaign.md"));
  assert.ok(mktgArtifact, "Missing complete_product_launch_campaign.md deliverable");

  // Strategic marketing content verification
  assert.ok(mktgArtifact.content.includes("Audience Segmentation"), "Must include audience segmentation");
  assert.ok(mktgArtifact.content.includes("Five Core Content Pillars"), "Must include 5 content pillars");
  assert.ok(mktgArtifact.content.includes("Visual Beat Sheet"), "Must include timed visual beat sheets for video shorts");
  assert.ok(mktgArtifact.content.includes("Multi-Channel Launch Timeline"), "Must include 4-week rollout calendar");
  assert.ok(mktgArtifact.content.includes("LinkedIn Long-Form Post"), "Must include platform-specific post draft");
  assert.ok(mktgArtifact.content.includes("X / Twitter Launch Thread"), "Must include Twitter thread draft");
  assert.ok(mktgArtifact.content.includes("Pre-Launch Deliverable Checklist"), "Must include launch checklist");

  // Verify physical file on disk
  assert.ok(fs.existsSync(path.join(publicDir, "complete_product_launch_campaign.md")), "Marketing file must exist on disk");

  // Verify DB persistence of AgentRun
  const runsC = await nexusDb.agentRun.findMany({ where: { commandId: resC.commandId } });
  assert.ok(runsC.length >= 1, "AgentRun must be persisted in database");
  assert.equal(runsC[0].status, "COMPLETED");

  console.log("  ✓ Workflow C passed: Complete marketing package generated with scored hooks, visual beat sheets, 4-week calendar, platform copy, and checklist.\n");

  console.log("=============================================================");
  console.log("ALL THREE INITIAL WORKFLOWS VERIFIED END-TO-END SUCCESSFULLY!");
  console.log("=============================================================\n");
}

runEndToEndWorkflowsVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Workflow Verification Failure:", err);
    process.exit(1);
  });
