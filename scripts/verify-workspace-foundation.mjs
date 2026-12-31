import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import {
  ensurePersonalWorkspace,
  createBusinessWorkspace,
  getUserWorkspaces,
  getWorkspaceById,
  updateWorkspace,
  archiveWorkspace,
  restoreWorkspace,
  getWorkspaceMembers,
  getOwnerWorkspaceOverview,
} from "../lib/workspaces/workspace.service.ts";
import { requireWorkspaceAccess, WorkspaceAccessError } from "../lib/workspaces/authorization.ts";
import { mapWorkspacesToSpatial } from "../lib/workspaces/graph.ts";

const db = new PrismaClient();
const ACTIVE_PLAN = { accessStatus: "ACTIVE", subscriptionStatus: "ACTIVE", subscriptionPlan: "ENTERPRISE", subscriptionStartedAt: new Date(), subscriptionExpiresAt: new Date("2099-12-31T00:00:00Z") };

async function runTests() {
  console.log("=================================================");
  console.log("NEXUS PHASE 02: WORKSPACE FOUNDATION VERIFICATION");
  console.log("=================================================");

  // Setup test users
  const userAEmail = `karthik.test.${Date.now()}@nexus.local`;
  const userBEmail = `other.user.${Date.now()}@nexus.local`;

  const userA = await db.user.create({
    data: {
      firebaseUid: `fb_karthik_${Date.now()}`,
      email: userAEmail,
      displayName: "Karthik",
      accountStatus: "ACTIVE",
      // Workspace actions need an active plan since subscriptions were added (as verify-ai-setup does).
      ...ACTIVE_PLAN,
      settings: {
        create: {
          locale: "en-SG",
          region: "SG",
          timezone: "Asia/Singapore",
          currency: "SGD",
        },
      },
    },
  });

  const userB = await db.user.create({
    data: {
      firebaseUid: `fb_other_${Date.now()}`,
      email: userBEmail,
      displayName: "User B",
      accountStatus: "ACTIVE",
      // Workspace actions need an active plan since subscriptions were added (as verify-ai-setup does).
      ...ACTIVE_PLAN,
      settings: {
        create: {
          locale: "en-SG",
          region: "SG",
          timezone: "Asia/Singapore",
          currency: "SGD",
        },
      },
    },
  });

  console.log(`[TEST SETUP] Created Test Users: User A (${userA.displayName}), User B (${userB.displayName})`);

  try {
    // 1. Personal Workspace Initialization & Uniqueness
    console.log("\n[TEST 1] Testing Personal Workspace Initialization & Uniqueness...");
    const concurrent = await Promise.all(Array.from({ length: 6 }, () => ensurePersonalWorkspace(userA.id)));
    const personalA = concurrent[0];
    assert.ok(concurrent.every(workspace => workspace.id === personalA.id));
    assert.equal(await db.workspace.count({ where: { ownerId: userA.id, type: "PERSONAL" } }), 1);
    assert.equal(personalA.type, "PERSONAL");
    assert.equal(personalA.status, "ACTIVE");
    assert.equal(personalA.role, "OWNER");
    assert.equal(personalA.region, "SG");
    assert.equal(personalA.timezone, "Asia/Singapore");
    assert.equal(personalA.currency, "SGD");
    assert.equal(personalA.locale, "en-SG");

    // Re-initialization must not create a duplicate
    const personalA2 = await ensurePersonalWorkspace(userA.id);
    assert.equal(personalA.id, personalA2.id, "Personal workspace must be idempotent and unique per user");
    console.log("  ✓ Personal workspace initialized with Singapore defaults (SG, SGD, Asia/Singapore, en-SG)");
    console.log("  ✓ Idempotency verified: exactly one Personal workspace per user");

    // 2. Personal Workspace Cannot Be Archived
    console.log("\n[TEST 2] Testing Personal Workspace Non-Archivable Rule...");
    await assert.rejects(
      async () => {
        await archiveWorkspace(userA.id, personalA.id);
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.code, "CANNOT_ARCHIVE_PERSONAL");
        return true;
      },
      "Personal workspace must reject archive attempts"
    );
    console.log("  ✓ Personal workspace cannot be archived (CANNOT_ARCHIVE_PERSONAL)");

    // 3. Create First Business Workspace
    console.log("\n[TEST 3] Creating First Business Workspace...");
    const business1 = await createBusinessWorkspace(userA.id, {
      name: "NEXUS Business Pte. Ltd.",
      description: "Primary enterprise intelligence domain",
      region: "SG",
      timezone: "Asia/Singapore",
      currency: "SGD",
    });
    assert.equal(business1.type, "BUSINESS");
    assert.equal(business1.name, "NEXUS Business Pte. Ltd.");
    assert.equal(business1.slug, "nexus-business");
    assert.equal(business1.role, "OWNER");
    assert.equal(business1.status, "ACTIVE");
    assert.equal(business1.currency, "SGD");
    console.log(`  ✓ Created '${business1.name}' (ID: ${business1.id}, Slug: ${business1.slug})`);

    // 4. Create Second Business Workspace
    console.log("\n[TEST 4] Creating Second Business Workspace...");
    const business2 = await createBusinessWorkspace(userA.id, {
      name: "Atlas Pte. Ltd.",
      description: "Logistics and global supply chain domain",
      region: "SG",
      timezone: "Asia/Singapore",
      currency: "SGD",
    });
    assert.equal(business2.type, "BUSINESS");
    assert.equal(business2.name, "Atlas Pte. Ltd.");
    assert.equal(business2.slug, "atlas");
    assert.equal(business2.role, "OWNER");
    console.log(`  ✓ Created '${business2.name}' (ID: ${business2.id}, Slug: ${business2.slug})`);

    // 5. Multi-Business Owner Overview & Workspaces List
    console.log("\n[TEST 5] Testing Multi-Business Overview & Tenancy List...");
    const userAWorkspaces = await getUserWorkspaces(userA.id);
    assert.equal(userAWorkspaces.length, 3, "User A should have exactly 3 workspaces (1 Personal + 2 Business)");
    assert.equal(userAWorkspaces[0].type, "PERSONAL", "Personal workspace must be first in list");
    const overview = await getOwnerWorkspaceOverview(userA.id);
    assert.equal(overview.totalWorkspaces, 3);
    assert.equal(overview.businessWorkspaces, 2);
    console.log("  ✓ Multi-business owner list returned correctly: Personal first, followed by businesses");

    // 6. Rename Workspace
    console.log("\n[TEST 6] Testing Rename Workspace...");
    const renamed = await updateWorkspace(userA.id, business2.id, {
      name: "Atlas Commerce Pte. Ltd.",
    });
    assert.equal(renamed.id, business2.id, "Workspace ID must remain stable across renames");
    assert.equal(renamed.name, "Atlas Commerce Pte. Ltd.");
    const fetchedRenamed = await getWorkspaceById(userA.id, business2.id);
    assert.equal(fetchedRenamed.name, "Atlas Commerce Pte. Ltd.");
    console.log(`  ✓ Renamed to '${renamed.name}', ID preserved (${renamed.id})`);

    // 7. Archive Business Workspace
    console.log("\n[TEST 7] Testing Archive Workspace...");
    const archived = await archiveWorkspace(userA.id, business2.id);
    assert.equal(archived.status, "ARCHIVED");
    assert.ok(archived.archivedAt !== null);

    // Business 1 and Personal must remain ACTIVE
    const checkB1 = await getWorkspaceById(userA.id, business1.id);
    assert.equal(checkB1.status, "ACTIVE");
    const checkPersonal = await getWorkspaceById(userA.id, personalA.id);
    assert.equal(checkPersonal.status, "ACTIVE");
    console.log("  ✓ Business 2 successfully archived; Personal and Business 1 unaffected");

    // 8. 3D Scene Spatial Mapping Test
    console.log("\n[TEST 8] Testing 3D Neural Scene Mapping & Positioning...");
    const allAWorkspaces = await getUserWorkspaces(userA.id);
    const spatial = mapWorkspacesToSpatial(allAWorkspaces);
    // Archived workspace must be excluded from active scene
    assert.equal(spatial.length, 2, "Archived workspaces must not clutter active 3D scene");
    assert.ok(!spatial.some(s => s.id === business2.id), "Archived business must not appear in scene");
    assert.ok(spatial.some(s => s.id === personalA.id));
    assert.ok(spatial.some(s => s.id === business1.id));
    // Verify stable positions
    const pPos = spatial.find(s => s.id === personalA.id).position;
    assert.deepEqual(pPos, [-5.0, 1.65, -2.8], "Personal workspace must have signature stable position");
    const bPos = spatial.find(s => s.id === business1.id).position;
    assert.deepEqual(bPos, [4.25, 1.05, 0.15], "First business must have deterministic position");
    console.log("  ✓ 3D Spatial graph mapping verified: deterministic positioning, archived workspaces excluded");

    // 9. Restore Workspace Test
    console.log("\n[TEST 9] Testing Restore Workspace...");
    const restored = await restoreWorkspace(userA.id, business2.id);
    assert.equal(restored.status, "ACTIVE");
    assert.equal(restored.archivedAt, null);
    const spatialAfterRestore = mapWorkspacesToSpatial(await getUserWorkspaces(userA.id));
    assert.equal(spatialAfterRestore.length, 3, "Restored business reappears in active 3D scene");
    console.log("  ✓ Restored workspace successfully returned to active status and 3D scene");

    // 10. Security & Strict Cross-User Data Isolation (CRITICAL)
    console.log("\n[TEST 10] Testing Cross-User Tenant Isolation & Access Control...");
    // Ensure User B has their own Personal workspace
    await ensurePersonalWorkspace(userB.id);

    // User B attempts to access User A's Business Workspace
    await assert.rejects(
      async () => {
        await requireWorkspaceAccess(userB.id, business1.id);
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.status, 403);
        return true;
      },
      "User B must be denied access to User A's workspace"
    );

    // User B attempts to get details of User A's business
    await assert.rejects(
      async () => {
        await getWorkspaceById(userB.id, business1.id);
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.status, 403);
        return true;
      }
    );

    // User B attempts to PATCH User A's business
    await assert.rejects(
      async () => {
        await updateWorkspace(userB.id, business1.id, { name: "Hacked Workspace" });
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.status, 403);
        return true;
      }
    );

    // User B attempts to access User A's Personal workspace
    await assert.rejects(
      async () => {
        await requireWorkspaceAccess(userB.id, personalA.id);
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.status, 403);
        return true;
      }
    );

    console.log("  ✓ Cross-user tenant isolation verified: User B completely denied read, write, and access to User A's workspaces");

    // 11. Role-Based Access Control
    console.log("\n[TEST 11] Testing Role-Based Operations...");
    // Add User B as MEMBER to Business 1
    await db.workspaceMember.create({
      data: {
        workspaceId: business1.id,
        userId: userB.id,
        role: "MEMBER",
        status: "ACTIVE",
      },
    });

    // Now User B has read access
    const memberAccess = await requireWorkspaceAccess(userB.id, business1.id);
    assert.equal(memberAccess.member.role, "MEMBER");

    // But User B (MEMBER) cannot perform OWNER-only action (Archive)
    await assert.rejects(
      async () => {
        await archiveWorkspace(userB.id, business1.id);
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.code, "INSUFFICIENT_PERMISSIONS");
        return true;
      }
    );

    // User B (MEMBER) cannot perform ADMIN/OWNER action (Rename)
    await assert.rejects(
      async () => {
        await updateWorkspace(userB.id, business1.id, { name: "Unauthorized Rename" });
      },
      (err) => {
        assert.ok(err instanceof WorkspaceAccessError);
        assert.equal(err.code, "INSUFFICIENT_PERMISSIONS");
        return true;
      }
    );

    console.log("  ✓ Role-based access control verified: MEMBER denied OWNER and ADMIN operations");

    // 12. Workspace Members Roster Test
    console.log("\n[TEST 12] Testing Workspace Members Roster...");
    const members = await getWorkspaceMembers(userA.id, business1.id);
    assert.equal(members.length, 2);
    assert.ok(members.some(m => m.userId === userA.id && m.role === "OWNER"));
    assert.ok(members.some(m => m.userId === userB.id && m.role === "MEMBER"));
    console.log("  ✓ Members roster returned accurately with roles and details");

    console.log("\n=================================================");
    console.log("ALL 12 TEST SUITES PASSED WITH 100% SUCCESS RATE");
    console.log("=================================================");
  } finally {
    // Clean up test records
    await db.workspaceMember.deleteMany({
      where: { userId: { in: [userA.id, userB.id] } },
    });
    await db.workspaceSettings.deleteMany({
      where: { workspace: { ownerId: { in: [userA.id, userB.id] } } },
    });
    await db.workspace.deleteMany({
      where: { ownerId: { in: [userA.id, userB.id] } },
    });
    await db.userSettings.deleteMany({
      where: { userId: { in: [userA.id, userB.id] } },
    });
    await db.user.deleteMany({
      where: { id: { in: [userA.id, userB.id] } },
    });
    await db.$disconnect();
  }
}

runTests().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
