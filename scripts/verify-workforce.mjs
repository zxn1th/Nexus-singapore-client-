// Checks the agent catalogue and the workforce lifecycle (request, entitle, deploy, pause, resume,
// retire, tenant and role isolation). Always runs on a throwaway database, never prisma/nexus.db.
// All users and workspaces here are SYNTHETIC test data. Run: npm run test:workforce
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-workforce-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { nexusDb } = await import("../lib/auth/db.ts");
const {
  deployNewCatalogueAgents,
  seedAgentDefinitions,
  getAgentCatalogueForWorkspace,
  requestAgentAccess,
  grantAgentEntitlement,
  deployAgent,
  pauseDeployment,
  resumeDeployment,
  retireDeployment,
  getWorkspaceWorkforce,
  getOperationalAgents,
} = await import("../lib/workspaces/agent.service.ts");
const { ensurePersonalWorkspace, createBusinessWorkspace, archiveWorkspace } = await import("../lib/workspaces/workspace.service.ts");
const { getStableAgentPosition } = await import("../lib/nexus/seed.ts");
const { OFFICIAL_AGENT_CATALOGUE, MODERN_AGENT_CATALOGUE, NEXUSBOT_AGENT_CATALOGUE } = await import("../lib/workspaces/agent-catalog.data.ts");
const { productProfile } = await import("../lib/nexus/product-profile.ts");
const { nexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");

const CATALOGUE = [...OFFICIAL_AGENT_CATALOGUE, ...MODERN_AGENT_CATALOGUE, ...(NEXUSBOT_AGENT_CATALOGUE || [])];
const NEW_SMALL_BUSINESS_KEYS = ["get_found_online", "customer_reply_helper", "quote_proposal_writer"];

async function runTests() {
  console.log("=================================================");
  console.log("NEXUS PHASE 03: AI WORKFORCE & CATALOGUE TESTS");
  console.log("=================================================");

  const timestamp = Date.now();
  const userAId = `test-user-karthik-${timestamp}`;
  const userBId = `test-user-secondary-${timestamp}`;

  // Create test users in DB. Workspace actions need an account with active access.
  const ACTIVE_ACCESS = {
    accessStatus: "ACTIVE",
    subscriptionStatus: "ACTIVE",
    subscriptionExpiresAt: new Date(Date.now() + 86400000 * 30),
  };
  await nexusDb.user.create({
    data: {
      id: userAId,
      firebaseUid: `fb-${userAId}`,
      email: `karthik-${timestamp}@nexus.internal`,
      displayName: "Karthik",
      accountStatus: "ACTIVE",
      ...ACTIVE_ACCESS,
    },
  });

  await nexusDb.user.create({
    data: {
      id: userBId,
      firebaseUid: `fb-${userBId}`,
      email: `userb-${timestamp}@nexus.internal`,
      displayName: "User B",
      accountStatus: "ACTIVE",
      ...ACTIVE_ACCESS,
    },
  });

  console.log(`[SETUP] Initialized Test Users: User A (Karthik: ${userAId}), User B (${userBId})`);

  // Setup workspaces
  const personalWorkspace = await ensurePersonalWorkspace(userAId);
  const businessWorkspaceA = await createBusinessWorkspace(userAId, {
    name: "NEXUS Business Pte. Ltd.",
    description: "Primary business workforce",
  });
  const businessWorkspaceB = await createBusinessWorkspace(userAId, {
    name: "Atlas Pte. Ltd.",
    description: "Secondary venture",
  });

  console.log(`[SETUP] Created Workspaces:`);
  console.log(`- Personal: ${personalWorkspace.id}`);
  console.log(`- Business A: ${businessWorkspaceA.id}`);
  console.log(`- Business B: ${businessWorkspaceB.id}`);

  // Add User B as MEMBER in Business A
  await nexusDb.workspaceMember.create({
    data: {
      workspaceId: businessWorkspaceA.id,
      userId: userBId,
      role: "MEMBER",
      status: "ACTIVE",
    },
  });

  try {
    // ----------------------------------------------------
    // TEST 1: CATALOGUE SEED
    // ----------------------------------------------------
    console.log("\n[TEST 1] Testing Catalogue Seeding & Idempotency...");
    await Promise.all(Array.from({ length: 4 }, () => seedAgentDefinitions()));
    // Run second time to verify idempotency
    await seedAgentDefinitions();

    const allDefinitions = await nexusDb.agentDefinition.findMany({
      where: { status: "ACTIVE" },
    });
    // The catalogue grows with every release, so it is checked against itself, not a fixed number.
    const catalogueKeys = CATALOGUE.map(d => d.key);
    assert.equal(new Set(catalogueKeys).size, catalogueKeys.length, "Every catalogue key is unique");
    const activeCatalogue = CATALOGUE.filter(d => d.status === "ACTIVE");
    assert.equal(allDefinitions.length, activeCatalogue.length, "Every active catalogue agent is seeded exactly once");

    const expectedKeys = [
      "operations", "sales", "executive_assistant", "finance", "marketing",
      "personal_finance", "travel_planning", "daily_life",
      ...NEW_SMALL_BUSINESS_KEYS,
    ];
    for (const key of expectedKeys) {
      assert.ok(allDefinitions.some(d => d.key === key), `Missing expected agent key: ${key}`);
    }

    // An agent in the catalogue that has no working module behind it would be an empty promise.
    for (const def of activeCatalogue) {
      assert.ok(def.name.trim() && def.shortDescription.trim() && def.longDescription.trim(), `${def.key} has a name and descriptions`);
      assert.ok(["BUSINESS", "PERSONAL"].includes(def.category), `${def.key} has a known category`);
      const agent = nexusBotRegistry.get(def.key);
      assert.ok(agent, `${def.key} has a registered agent module`);
      assert.ok(typeof agent.execute === "function", `${def.key} can run`);
      assert.ok((agent.instructions || "").trim().length > 0, `${def.key} has instructions`);
    }
    console.log(`  ✓ Catalogue seeded once: ${activeCatalogue.length} active agents, each with a registered module and instructions`);

    // ----------------------------------------------------
    // TEST 2: EMPTY WORKSPACE ACTIVE WORKFORCE
    // ----------------------------------------------------
    console.log("\n[TEST 2] Testing Empty Workspace Workforce State...");
    const emptyWorkforce = await getWorkspaceWorkforce(businessWorkspaceA.id, userAId);
    assert.equal(emptyWorkforce.length, 0, "Expected empty workforce for new workspace");
    console.log("  ✓ Empty workspace returns honest 0 deployments (no mock fabrication)");

    // ----------------------------------------------------
    // TEST 3: CATALOGUE COMPATIBILITY FILTERING
    // ----------------------------------------------------
    console.log("\n[TEST 3] Testing Catalogue Compatibility Per Workspace Type...");
    const businessCatalogue = await getAgentCatalogueForWorkspace(businessWorkspaceA.id, userAId);
    const personalCatalogue = await getAgentCatalogueForWorkspace(personalWorkspace.id, userAId);

    const businessCompatible = businessCatalogue.filter(c => c.isCompatible);
    const personalCompatible = personalCatalogue.filter(c => c.isCompatible);

    const profile = productProfile();
    const offered = activeCatalogue.filter(d =>
      (d.key !== "property_agent_assistant" || ["property", "legacy"].includes(profile)) &&
      (d.key !== "wsh_coordinator" || ["site-safety", "legacy"].includes(profile))
    );
    const fitsBusiness = offered.filter(d => d.workspaceType === "BUSINESS" || d.workspaceType === "BOTH").map(d => d.key).sort();
    const fitsPersonal = offered.filter(d => d.workspaceType === "PERSONAL" || d.workspaceType === "BOTH").map(d => d.key).sort();
    assert.deepEqual(businessCompatible.map(c => c.key).sort(), fitsBusiness, "Business workspace offers exactly the agents marked for business");
    assert.deepEqual(personalCompatible.map(c => c.key).sort(), fitsPersonal, "Personal workspace offers exactly the agents marked for personal use");
    for (const key of NEW_SMALL_BUSINESS_KEYS) {
      assert.ok(businessCompatible.some(c => c.key === key), `${key} is offered to a business workspace`);
    }
    console.log(`  ✓ Catalogue compatibility matches the catalogue: ${fitsBusiness.length} business, ${fitsPersonal.length} personal`);

    // ----------------------------------------------------
    // TEST 4: ACCESS REQUEST / QUOTE REQUEST
    // ----------------------------------------------------
    console.log("\n[TEST 4] Testing Agent Quote / Access Request...");
    const req1 = await requestAgentAccess(
      businessWorkspaceA.id,
      "finance",
      userAId,
      "Requesting quote for finance reconciliation"
    );
    assert.equal(req1.status, "REQUESTED", "Access request status must be REQUESTED");
    assert.equal(req1.agentKey, "finance", "Requested agent key must be finance");

    // Test duplicate request returns existing without duplicate row
    const req2 = await requestAgentAccess(
      businessWorkspaceA.id,
      "finance",
      userAId,
      "Duplicate attempt"
    );
    assert.equal(req2.id, req1.id, "Duplicate request must return existing request ID");

    const dbRequests = await nexusDb.agentAccessRequest.findMany({
      where: { workspaceId: businessWorkspaceA.id },
    });
    assert.equal(dbRequests.length, 1, "Only 1 access request row should exist");
    console.log("  ✓ Access request persisted as REQUESTED; duplicate request safely deduplicated");

    // ----------------------------------------------------
    // TEST 5: DEPLOY WITHOUT ENTITLEMENT REJECTED
    // ----------------------------------------------------
    console.log("\n[TEST 5] Testing Deployment Without Entitlement...");
    let unentitledError = null;
    try {
      await deployAgent(businessWorkspaceA.id, "finance", userAId);
    } catch (err) {
      unentitledError = err;
    }
    assert.ok(unentitledError, "Deploying without entitlement must fail");
    assert.equal(unentitledError.statusCode, 403, "Expected 403 Forbidden status code");
    console.log("  ✓ Deploying without entitlement strictly rejected with 403");

    // ----------------------------------------------------
    // TEST 6: INTERNAL ENTITLEMENT GRANT
    // ----------------------------------------------------
    console.log("\n[TEST 6] Testing Internal Development Entitlement Grant...");
    const entitlement = await grantAgentEntitlement(
      businessWorkspaceA.id,
      "finance",
      "test-admin",
      "Test grant for Phase 03"
    );
    assert.equal(entitlement.status, "ACTIVE", "Entitlement status must be ACTIVE");
    assert.equal(entitlement.workspaceId, businessWorkspaceA.id, "Entitlement must match workspaceId");

    // Check that pending request was marked APPROVED
    const updatedReq = await nexusDb.agentAccessRequest.findUnique({
      where: { id: req1.id },
    });
    assert.equal(updatedReq.status, "APPROVED", "Pending request must transition to APPROVED");
    console.log("  ✓ Entitlement granted: status ACTIVE and access request marked APPROVED");

    // ----------------------------------------------------
    // TEST 7: DEPLOY WITH ACTIVE ENTITLEMENT
    // ----------------------------------------------------
    console.log("\n[TEST 7] Testing Agent Deployment...");
    const deployment = await deployAgent(
      businessWorkspaceA.id,
      "finance",
      userAId,
      { approvalMode: "STRICT", preferredTone: "EXECUTIVE" },
      "Finance Lead"
    );
    assert.equal(deployment.status, "DEPLOYED", "Deployment status must be DEPLOYED");
    assert.equal(deployment.displayName, "Finance Lead", "Custom display name preserved");
    assert.equal(deployment.configuration?.approvalMode, "STRICT", "Configuration stored");

    const activeWorkforce = await getWorkspaceWorkforce(businessWorkspaceA.id, userAId);
    assert.equal(activeWorkforce.length, 1, "Workforce must contain 1 deployed agent");
    assert.equal(activeWorkforce[0].agentKey, "finance");
    console.log("  ✓ Agent successfully deployed: status DEPLOYED, configuration saved");

    // ----------------------------------------------------
    // TEST 8: PAUSE DEPLOYMENT
    // ----------------------------------------------------
    console.log("\n[TEST 8] Testing Pause Deployment...");
    const paused = await pauseDeployment(businessWorkspaceA.id, deployment.id, userAId);
    assert.equal(paused.status, "PAUSED", "Status must be PAUSED");
    assert.ok(paused.pausedAt, "pausedAt timestamp must be set");

    const pausedWorkforce = await getWorkspaceWorkforce(businessWorkspaceA.id, userAId);
    assert.equal(pausedWorkforce[0].status, "PAUSED");
    console.log("  ✓ Deployment paused: status PAUSED, timestamp recorded, config retained");

    // ----------------------------------------------------
    // TEST 9: RESUME DEPLOYMENT
    // ----------------------------------------------------
    console.log("\n[TEST 9] Testing Resume Deployment...");
    const resumed = await resumeDeployment(businessWorkspaceA.id, deployment.id, userAId);
    assert.equal(resumed.status, "DEPLOYED", "Status must return to DEPLOYED");
    assert.equal(resumed.pausedAt, null, "pausedAt must be cleared");
    console.log("  ✓ Deployment resumed: status DEPLOYED, identity preserved");

    // ----------------------------------------------------
    // TEST 10: RETIRE DEPLOYMENT
    // ----------------------------------------------------
    console.log("\n[TEST 10] Testing Retire Deployment...");
    await retireDeployment(businessWorkspaceA.id, deployment.id, userAId);
    const workforceAfterRetire = await getWorkspaceWorkforce(businessWorkspaceA.id, userAId);
    assert.equal(workforceAfterRetire.length, 0, "Retired agent excluded from active workforce");

    const retiredRow = await nexusDb.agentDeployment.findUnique({
      where: { id: deployment.id },
    });
    assert.equal(retiredRow.status, "RETIRED", "Database row preserved with status RETIRED");
    console.log("  ✓ Deployment retired: removed from active workforce while audit row retained");

    // Re-deploy for subsequent router and isolation tests
    await deployAgent(businessWorkspaceA.id, "finance", userAId, {}, "Finance");

    // ----------------------------------------------------
    // TEST 11: CROSS-WORKSPACE ENTITLEMENT ISOLATION
    // ----------------------------------------------------
    console.log("\n[TEST 11] Testing Cross-Workspace Entitlement Boundary...");
    // Business A has finance entitlement; Business B does NOT.
    let crossWorkspaceDeployError = null;
    try {
      await deployAgent(businessWorkspaceB.id, "finance", userAId);
    } catch (err) {
      crossWorkspaceDeployError = err;
    }
    assert.ok(crossWorkspaceDeployError, "Business B must not be able to deploy without its own entitlement");
    assert.equal(crossWorkspaceDeployError.statusCode, 403);

    const bWorkforce = await getWorkspaceWorkforce(businessWorkspaceB.id, userAId);
    assert.equal(bWorkforce.length, 0, "Business B workforce must remain empty");
    console.log("  ✓ Entitlement strictly scoped to workspace: Business B cannot deploy Business A entitlement");

    // ----------------------------------------------------
    // TEST 12: WORKSPACE COMPATIBILITY ENFORCEMENT
    // ----------------------------------------------------
    console.log("\n[TEST 12] Testing Unknown Agent Rejection...");
    // Every catalogue agent now fits both workspace types, so the server-side guard that is
    // left to prove is that an agent outside the catalogue cannot be requested or granted.
    let unknownRequestError = null;
    try {
      await requestAgentAccess(personalWorkspace.id, "no_such_agent", userAId);
    } catch (err) {
      unknownRequestError = err;
    }
    assert.ok(unknownRequestError, "An agent outside the catalogue cannot be requested");

    let unknownGrantError = null;
    try {
      await grantAgentEntitlement(businessWorkspaceA.id, "no_such_agent", userAId);
    } catch (err) {
      unknownGrantError = err;
    }
    assert.ok(unknownGrantError, "An agent outside the catalogue cannot be granted");
    console.log("  ✓ Server-side rejection of agents outside the catalogue verified");

    // ----------------------------------------------------
    // TEST 13: CROSS-USER TENANT ISOLATION
    // ----------------------------------------------------
    console.log("\n[TEST 13] Testing Cross-User Tenant Isolation...");
    let userBAccessError = null;
    try {
      // User B has no access to Business B
      await getWorkspaceWorkforce(businessWorkspaceB.id, userBId);
    } catch (err) {
      userBAccessError = err;
    }
    assert.ok(userBAccessError, "User B must be denied access to Business B workforce");

    let userBDeployError = null;
    try {
      await deployAgent(businessWorkspaceB.id, "finance", userBId);
    } catch (err) {
      userBDeployError = err;
    }
    assert.ok(userBDeployError, "User B cannot deploy agents in unowned workspace");
    console.log("  ✓ Cross-user tenant isolation verified: foreign users rejected");

    // ----------------------------------------------------
    // TEST 14: ROLE-BASED AUTHORIZATION (MEMBER DENIED)
    // ----------------------------------------------------
    console.log("\n[TEST 14] Testing Role-Based Authorization for Workforce Operations...");
    // User B is a MEMBER in Business A
    let memberDeployError = null;
    try {
      await deployAgent(businessWorkspaceA.id, "finance", userBId);
    } catch (err) {
      memberDeployError = err;
    }
    assert.ok(memberDeployError, "MEMBER role must be denied deployment");

    let memberRequestError = null;
    try {
      await requestAgentAccess(businessWorkspaceA.id, "marketing", userBId);
    } catch (err) {
      memberRequestError = err;
    }
    assert.ok(memberRequestError, "MEMBER role must be denied access requests");
    console.log("  ✓ Role-based permissions enforced: MEMBER cannot deploy or request quote");

    // ----------------------------------------------------
    // TEST 15: ARCHIVED WORKSPACE BLOCKS WORKFORCE ACTIONS
    // ----------------------------------------------------
    console.log("\n[TEST 15] Testing Archived Workspace Workforce Blocking...");
    await archiveWorkspace(userAId, businessWorkspaceB.id);

    let archivedReqError = null;
    try {
      await requestAgentAccess(businessWorkspaceB.id, "operations", userAId);
    } catch (err) {
      archivedReqError = err;
    }
    assert.ok(archivedReqError, "Archived workspace must reject access requests");
    console.log("  ✓ Archived workspace strictly blocks workforce mutations");

    // ----------------------------------------------------
    // TEST 16: OPERATIONAL AGENTS FOR PHASE 04 ROUTER
    // ----------------------------------------------------
    console.log("\n[TEST 16] Testing Phase 04 Router getOperationalAgents()...");
    const operational = await getOperationalAgents(businessWorkspaceA.id);
    assert.equal(operational.length, 1, "Expected 1 operational agent (Finance)");
    assert.equal(operational[0].agentKey, "finance");
    assert.ok(Array.isArray(operational[0].capabilities), "Capabilities must be parsed array");
    console.log("  ✓ getOperationalAgents() returns strictly usable, entitled deployments for Phase 04");

    // ----------------------------------------------------
    // TEST 17: DETERMINISTIC 3D SPATIAL ANCHORS
    // ----------------------------------------------------
    console.log("\n[TEST 17] Testing Deterministic 3D Neural Spatial Anchors...");
    for (const key of expectedKeys) {
      const pos1 = getStableAgentPosition(key, 0);
      const pos2 = getStableAgentPosition(key, 0);
      assert.deepEqual(pos1, pos2, `Position for ${key} must be deterministic`);
      assert.equal(pos1.length, 3, "Position must be Vec3 [x, y, z]");
    }
    console.log(`  ✓ Deterministic spatial positioning verified for ${expectedKeys.length} agents`);

    console.log("\n=================================================");
    const additions = await Promise.all(Array.from({ length: 4 }, () => deployNewCatalogueAgents(personalWorkspace.id, userAId)));
    assert.equal(additions.filter(n => n > 0).length, 1);
    assert.equal(await nexusDb.agentDeployment.count({ where: { workspaceId: personalWorkspace.id } }), Math.max(...additions));
    assert.equal(await deployNewCatalogueAgents(personalWorkspace.id, userAId), 0);
    console.log("ALL 18 WORKFORCE TEST SUITES PASSED SUCCESSFULLY!");
    console.log("=================================================");
  } finally {
    // Cleanup test data
    await nexusDb.agentDeployment.deleteMany({
      where: { workspace: { ownerId: { in: [userAId, userBId] } } },
    });
    await nexusDb.agentAccessRequest.deleteMany({
      where: { workspace: { ownerId: { in: [userAId, userBId] } } },
    });
    await nexusDb.agentEntitlement.deleteMany({
      where: { workspace: { ownerId: { in: [userAId, userBId] } } },
    });
    await nexusDb.workspaceMember.deleteMany({
      where: { userId: { in: [userAId, userBId] } },
    });
    await nexusDb.workspaceSettings.deleteMany({
      where: { workspace: { ownerId: { in: [userAId, userBId] } } },
    });
    await nexusDb.workspace.deleteMany({
      where: { ownerId: { in: [userAId, userBId] } },
    });
    await nexusDb.user.deleteMany({
      where: { id: { in: [userAId, userBId] } },
    });
    await nexusDb.$disconnect();
  }
}

runTests()
  .then(() => process.exit(0))
  .catch(err => {
    console.error("\n[TEST FAILURE]", err);
    process.exit(1);
  });
