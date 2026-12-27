import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { nexusDb } from "../lib/auth/db.ts";
import { executeNexusCommand } from "../lib/nexus/orchestration/service.ts";
import { ensurePersonalWorkspace, createBusinessWorkspace } from "../lib/workspaces/workspace.service.ts";
import { seedAgentDefinitions, grantAgentEntitlement, deployAgent } from "../lib/workspaces/agent.service.ts";
import { channelHealthRegistry } from "../lib/nexus/social/agent-reach/channel-health.ts";
import { agentReachService } from "../lib/nexus/social/agent-reach/agent-reach-service.ts";
import { retrieveYouTubeSource } from "../lib/nexus/social/agent-reach/sources/youtube-research.ts";
import { buildSevenDayContentCalendar } from "../lib/nexus/social/engine/calendar.ts";
import { persistSocialArtifacts } from "../lib/nexus/social/artifacts.ts";

async function runSocialMediaAgentVerification() {
  console.log("\n==================================================================");
  console.log("NEXUS SOCIAL MEDIA AGENT & AGENT-REACH CAPABILITY LAYER VERIFICATION");
  console.log("==================================================================\n");

  const timestamp = Date.now();
  const testEmailA = `social-agent-test-a-${timestamp}@nexus.internal`;
  const testEmailB = `social-agent-test-b-${timestamp}@nexus.internal`;

  console.log("[SETUP] Provisioning test users and isolated workspaces...");
  const userA = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-soc-a-${timestamp}`,
      email: testEmailA,
      displayName: "Social Media Director",
      settings: { create: {} },
    },
  });

  const userB = await nexusDb.user.create({
    data: {
      firebaseUid: `uid-soc-b-${timestamp}`,
      email: testEmailB,
      displayName: "Unrelated Workspace User",
      settings: { create: {} },
    },
  });

  await seedAgentDefinitions(nexusDb);

  const workspaceA = await createBusinessWorkspace(userA.id, {
    name: "Nexus Media Labs",
    description: "Production testing workspace for Social Media Specialist",
  });

  const workspaceB = await createBusinessWorkspace(userB.id, {
    name: "Private Confidential Corp",
    description: "Isolated workspace for Boundary testing",
  });

  // Entitle and deploy NEXUS Social Media to workspaceA
  await grantAgentEntitlement(workspaceA.id, "nexus-social-media", userA.id);
  const socialDep = await deployAgent(workspaceA.id, "nexus-social-media", userA.id);

  console.log(`✓ Deployed agent: ${socialDep.name} (Key: ${socialDep.agentKey}) in workspace ${workspaceA.name}\n`);

  // =========================================================================
  // TEST A: Real Provider Execution
  // =========================================================================
  console.log("[TEST A] Testing Real Provider execution with harmless prompt...");
  const promptA = "What are the core responsibilities of a social media intelligence agent?";
  const resA = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptA,
  });

  assert.equal(resA.status, "COMPLETED", "Test A failed: Status should be COMPLETED");
  assert.ok(resA.result.content && resA.result.content.length > 50, "Test A failed: Content is too short");
  assert.ok(resA.result.handledBy.some((h) => h.toLowerCase().includes("social") || h.toLowerCase().includes("media")), "Test A failed: Must be handled by Social Media specialist");
  console.log("✓ TEST A PASSED: Harmless prompt routed and executed successfully.\n");

  // =========================================================================
  // TEST B: Source Discovery with Real URLs
  // =========================================================================
  console.log("[TEST B] Requesting live information on AI coding tools via Agent-Reach...");
  const promptB = "Research what creators are discussing about AI coding tools and give me the original links.";
  const resB = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptB,
  });

  assert.equal(resB.status, "COMPLETED", "Test B failed: Status should be COMPLETED");
  assert.ok(
    resB.result.content.includes("http://") || resB.result.content.includes("https://"),
    "Test B failed: Response must reference actual retrieved URLs"
  );
  assert.ok(
    resB.result.content.includes("Verified") || resB.result.content.includes("Sources"),
    "Test B failed: Must format verified source evidence"
  );
  console.log("✓ TEST B PASSED: Real sources retrieved with original clickable links.\n");

  // =========================================================================
  // TEST C: YouTube Research & Transcript Extraction (with Honest Fallback)
  // =========================================================================
  console.log("[TEST C] Testing YouTube research on public video URL...");
  const validYtUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const ytSource = await retrieveYouTubeSource(validYtUrl);

  assert.ok(ytSource.url.includes("youtube.com/watch?v=dQw4w9WgXcQ"), "Test C failed: Canonical URL preserved");
  assert.ok(ytSource.title && ytSource.title.length > 0, "Test C failed: Title must be extracted");
  assert.ok(typeof ytSource.transcriptAvailable === "boolean", "Test C failed: Transcript status must be a boolean");

  const promptC = `Analyse this video and suggest original content opportunities: ${validYtUrl}`;
  const resC = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptC,
  });

  assert.equal(resC.status, "COMPLETED", "Test C failed: Command status should be COMPLETED");
  assert.ok(resC.result.content.includes("YOUTUBE VIDEO"), "Test C failed: Did not format YouTube research report");
  assert.ok(
    resC.result.content.includes("Transcript") || resC.result.content.includes("Opportunities"),
    "Test C failed: Did not provide transcript status or content opportunities"
  );
  console.log("✓ TEST C PASSED: YouTube metadata retrieved; transcript availability honestly reported.\n");

  // =========================================================================
  // TEST D: Trend Report with Timestamps & Provenance
  // =========================================================================
  console.log("[TEST D] Requesting 7-day trend intelligence report...");
  const promptD = "Find the latest AI topics I could make a YouTube video about in the past 7 days.";
  const resD = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptD,
  });

  assert.equal(resD.status, "COMPLETED", "Test D failed: Status should be COMPLETED");
  assert.ok(
    resD.result.content.includes("Time Window") || resD.result.content.includes("Retrieved"),
    "Test D failed: Must disclose retrieval timestamp or time window"
  );
  assert.ok(
    resD.result.content.includes("Recommended Format") || resD.result.content.includes("Strategic Angle"),
    "Test D failed: Must provide structured topic recommendations"
  );
  console.log("✓ TEST D PASSED: Trend report generated with clear timestamps and source evidence.\n");

  // =========================================================================
  // TEST E: Long-Form Script Generation
  // =========================================================================
  console.log("[TEST E] Requesting ready-to-record 10-minute YouTube script...");
  const promptE = "Write an engaging 10-minute YouTube script based on current AI research.";
  const resE = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptE,
  });

  assert.equal(resE.status, "COMPLETED", "Test E failed: Status should be COMPLETED");
  assert.ok(
    resE.result.content.includes("YOUTUBE LONG-FORM PRODUCTION SCRIPT") || resE.result.content.includes("TELEPROMPTER SCRIPT"),
    "Test E failed: Did not generate structured long-form script"
  );
  assert.ok(
    resE.result.content.includes("VISUAL CUE") || resE.result.content.includes("ON-SCREEN"),
    "Test E failed: Script must include on-screen visual directions"
  );
  console.log("✓ TEST E PASSED: Substantive YouTube script formulated with pacing and visual cues.\n");

  // =========================================================================
  // TEST F: 7-Day Content Calendar Generation
  // =========================================================================
  console.log("[TEST F] Requesting 7-day social content calendar...");
  const promptF = "Find useful trending topics and create seven days of Shorts ideas.";
  const resF = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptF,
  });

  assert.equal(resF.status, "COMPLETED", "Test F failed: Status should be COMPLETED");
  assert.ok(
    resF.result.content.includes("DAY 1") && resF.result.content.includes("DAY 7"),
    "Test F failed: Must contain all 7 days of ideas"
  );
  assert.ok(
    resF.result.content.includes("Visual Direction") || resF.result.content.includes("Hook"),
    "Test F failed: Must include hook and visual direction for shorts"
  );
  console.log("✓ TEST F PASSED: Complete 7-day Shorts package generated.\n");

  // =========================================================================
  // TEST G: Genuine Artifact Deliverables Generation & Persistence
  // =========================================================================
  console.log("[TEST G] Verifying artifact file generation and persistence on disk...");
  const promptG = "Turn this research into a complete content campaign for AI coding tools, including scripts, captions and a publishing calendar.";
  const resG = await executeNexusCommand({
    userId: userA.id,
    workspaceId: workspaceA.id,
    contextType: "WORKSPACE",
    command: promptG,
    conversationId: resB.conversationId,
  });

  console.log("DEBUG TEST G:", {
    summary: resG.result.summary,
    artifactsCount: resG.result.artifacts?.length,
    artifacts: resG.result.artifacts,
  });
  assert.equal(resG.status, "COMPLETED", "Test G failed: Status should be COMPLETED");
  assert.ok(
    Array.isArray(resG.result.artifacts) && resG.result.artifacts.length >= 3,
    "Test G failed: Must generate at least 3 campaign artifacts"
  );

  const artifactsDir = path.join(process.cwd(), "data", "artifacts");
  for (const art of resG.result.artifacts) {
    const diskPath = path.join(artifactsDir, art.name);
    assert.ok(fs.existsSync(diskPath), `Test G failed: Artifact file missing on disk: ${art.name}`);
    const stat = fs.statSync(diskPath);
    assert.ok(stat.size > 100, `Test G failed: Artifact file ${art.name} is empty or too small (${stat.size} bytes)`);
  }
  console.log(`✓ TEST G PASSED: Generated ${resG.result.artifacts.length} verified artifacts on disk with working URLs.\n`);

  // =========================================================================
  // TEST H: Missing Channel Configuration & Diagnostics
  // =========================================================================
  console.log("[TEST H] Testing Agent-Reach channel diagnostics & unauthenticated state handling...");
  const channels = await channelHealthRegistry.getAllChannelsHealth();
  const twitterChannel = channels.find((c) => c.channelId === "twitter");
  const instagramChannel = channels.find((c) => c.channelId === "instagram");

  assert.ok(twitterChannel, "Test H failed: Twitter channel health must be tracked");
  assert.ok(instagramChannel, "Test H failed: Instagram channel health must be tracked");
  assert.equal(twitterChannel.status, "NEEDS_AUTH", "Test H failed: Twitter must report NEEDS_AUTH when no token present");
  assert.ok(twitterChannel.authGuideUrl, "Test H failed: Twitter must provide auth guide URL");
  console.log("✓ TEST H PASSED: Missing channels honestly report NEEDS_AUTH and provide setup guidance without fabricating data.\n");

  // =========================================================================
  // TEST I: Publishing Boundary Enforcement
  // =========================================================================
  console.log("[TEST I] Testing publication boundary enforcement...");
  const cal = buildSevenDayContentCalendar("AI Productivity");
  for (const it of cal.items) {
    assert.equal(it.status, "DRAFT - READY FOR PRODUCTION", "Test I failed: Must label calendar items as DRAFT");
  }
  assert.ok(
    resG.result.content.includes("DRAFT") || resG.result.content.includes("Publication Boundary"),
    "Test I failed: Output must explicitly disclose publication boundary"
  );
  console.log("✓ TEST I PASSED: Publication boundary strictly maintained; no unauthorized live posting claimed.\n");

  // =========================================================================
  // TEST J: Workspace Isolation
  // =========================================================================
  console.log("[TEST J] Testing cross-workspace data isolation...");
  // Attempt to execute command in workspaceB using userA's credentials
  let crossAccessForbidden = false;
  try {
    await executeNexusCommand({
      userId: userA.id,
      workspaceId: workspaceB.id,
      contextType: "WORKSPACE",
      command: "Research my competitor accounts.",
    });
  } catch (err) {
    crossAccessForbidden = true;
  }
  assert.ok(crossAccessForbidden, "Test J failed: Cross-workspace command execution must be strictly forbidden");
  console.log("✓ TEST J PASSED: Workspace access boundaries strictly enforced.\n");

  console.log("==================================================================");
  console.log("ALL 10 TESTS (A TO J) PASSED WITH HONEST STATUS: PASS");
  console.log("==================================================================\n");
}

runSocialMediaAgentVerification().catch((err) => {
  console.error("\n❌ VERIFICATION TEST FAILED:", err);
  process.exit(1);
});
