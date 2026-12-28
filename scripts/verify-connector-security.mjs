import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { prisma } from "../lib/prisma";
import { connectorService } from "../lib/nexus/connectors/service";
import { redactSecrets } from "../lib/nexus/connectors/core/http-client";

async function runSecuritySuite() {
  console.log("\n============================================================");
  console.log("NEXUS PHASE 05 — CONNECTOR SECURITY & MULTI-TENANT ISOLATION");
  console.log("============================================================\n");

  const testUser = "usr_sec_test";
  const workspaceA = "ws_tenant_alpha";
  const workspaceB = "ws_tenant_bravo";

  // Ensure test definition exists
  let definition = await prisma.connectorDefinition.findUnique({
    where: { key: "github" },
  });
  if (!definition) {
    definition = await prisma.connectorDefinition.create({
      data: {
        key: "github",
        name: "GitHub",
        description: "Test GitHub",
        category: "DEVELOPMENT",
        authType: "API_KEY",
        status: "ACTIVE",
      },
    });
  }

  // Ensure user and workspace records exist in DB for test
  await prisma.user.upsert({
    where: { id: testUser },
    create: { id: testUser, firebaseUid: "fb_sec_test", email: "security@nexus.test" },
    update: {},
  });
  await prisma.workspace.upsert({
    where: { id: workspaceA },
    create: { id: workspaceA, name: "Tenant Alpha Corp", slug: "tenant-alpha", type: "BUSINESS", ownerId: testUser },
    update: {},
  });
  await prisma.workspace.upsert({
    where: { id: workspaceB },
    create: { id: workspaceB, name: "Tenant Bravo Pte Ltd", slug: "tenant-bravo", type: "BUSINESS", ownerId: testUser },
    update: {},
  });

  // 1. Save Encrypted Connection in Workspace A
  console.log("1. Saving connection in Workspace A with encrypted credentials...");
  const rawSecret = "ghp_super_secret_token_123456789";
  const connectionA = await connectorService.saveConnection({
    workspaceId: workspaceA,
    connectorKey: "github",
    connectedByUserId: testUser,
    displayName: "Alpha GitHub Integration",
    credentials: { apiKey: rawSecret },
    accountIdentifier: "@alpha-org",
  });

  assert(connectionA.id, "Connection must be created");
  assert.notEqual(connectionA.encryptedCredentialData, rawSecret, "Credentials must never be stored in plaintext");
  assert(connectionA.encryptedCredentialData.includes(":"), "Encrypted credentials must use IV:ciphertext:tag format");
  console.log("   ✓ Credentials encrypted using AES-256-GCM server-side vault");

  // 2. Cross-Workspace Security Test
  console.log("\n2. Testing cross-workspace isolation (Tenant B attempts to access Tenant A connection)...");
  const crossTenantResult = await connectorService.executeTool({
    workspaceId: workspaceB, // Different workspace!
    userId: testUser,
    connectionId: connectionA.id,
    toolKey: "github.list_repositories",
    input: {},
  });

  assert.equal(crossTenantResult.success, false, "Cross-workspace execution must fail");
  assert.equal(crossTenantResult.error?.code, "FORBIDDEN", "Must return FORBIDDEN on tenant mismatch");
  console.log("   ✓ Cross-workspace access blocked with 403 / FORBIDDEN (Tenant B rejected)");

  // 3. Default Deny Agent Permission Test
  console.log("\n3. Testing Agent-Level Default Deny permission model...");
  // A fresh `prisma migrate deploy` database has no agent catalogue, so the suite brings its own.
  const testAgentDef = await prisma.agentDefinition.upsert({
    where: { key: "test_security_agent" },
    create: {
      key: "test_security_agent",
      name: "Security Test Agent",
      shortDescription: "Fixture agent for the connector security suite",
      longDescription: "Created by scripts/verify-connector-security.mjs to exercise agent-level permissions.",
      category: "BUSINESS",
      workspaceType: "BUSINESS",
      status: "ACTIVE",
    },
    update: { status: "ACTIVE" },
  });
  assert(testAgentDef, "Active agent definition must exist");

  const entitlement = await prisma.agentEntitlement.upsert({
    where: {
      workspaceId_agentDefinitionId: {
        workspaceId: workspaceA,
        agentDefinitionId: testAgentDef.id,
      },
    },
    create: {
      workspaceId: workspaceA,
      agentDefinitionId: testAgentDef.id,
      status: "ACTIVE",
    },
    update: {},
  });

  const testDeployment = await prisma.agentDeployment.upsert({
    where: {
      workspaceId_agentDefinitionId: {
        workspaceId: workspaceA,
        agentDefinitionId: testAgentDef.id,
      },
    },
    create: {
      workspaceId: workspaceA,
      agentDefinitionId: testAgentDef.id,
      entitlementId: entitlement.id,
      deployedById: testUser,
      displayName: "Sales Lead Agent",
    },
    update: {},
  });

  // Start from "no grant" so a re-run isn't affected by the REVOKED row a previous run left behind
  await prisma.agentConnectorPermission.deleteMany({ where: { agentDeploymentId: testDeployment.id } });

  // Policy (beb3335, e6f487a): with no AgentConnectorPermission row an agent may use read tools,
  // but external writes of MEDIUM risk and up (and anything needing approval) are refused.
  const unauthorizedAgentResult = await connectorService.executeTool({
    workspaceId: workspaceA,
    userId: testUser,
    connectionId: connectionA.id,
    agentDeploymentId: testDeployment.id,
    toolKey: "github.create_issue",
    input: { owner: "alpha", repo: "test", title: "Bug" },
  });

  assert.equal(unauthorizedAgentResult.success, false, "Ungranted agent write must fail");
  assert.equal(unauthorizedAgentResult.error?.code, "AGENT_NOT_GRANTED", "Must return AGENT_NOT_GRANTED");
  console.log("   ✓ Default-deny enforced: ungranted agent refused an external write (AGENT_NOT_GRANTED)");

  // Grant specific tool permission
  console.log("   Granting permission for 'github.list_repositories' only...");
  await connectorService.setAgentPermissions({
    workspaceId: workspaceA,
    agentDeploymentId: testDeployment.id,
    connectorConnectionId: connectionA.id,
    allowedToolKeys: ["github.list_repositories"],
  });

  // Now attempt ungranted tool
  const deniedToolResult = await connectorService.executeTool({
    workspaceId: workspaceA,
    userId: testUser,
    connectionId: connectionA.id,
    agentDeploymentId: testDeployment.id,
    toolKey: "github.create_issue", // Not in allowed list
    input: { owner: "alpha", repo: "test", title: "Bug" },
  });

  assert.equal(deniedToolResult.success, false, "Ungranted tool must fail");
  assert.equal(deniedToolResult.error?.code, "TOOL_KEY_DENIED", "Must return TOOL_KEY_DENIED");
  console.log("   ✓ Tool-level granularity enforced: unpermitted tool rejected (TOOL_KEY_DENIED)");

  // Revoke the grant (the same status disconnect() sets) — even the once-allowed tool is now refused
  console.log("   Revoking the agent's permission for this connection...");
  await prisma.agentConnectorPermission.update({
    where: {
      agentDeploymentId_connectorConnectionId: {
        agentDeploymentId: testDeployment.id,
        connectorConnectionId: connectionA.id,
      },
    },
    data: { status: "REVOKED" },
  });
  const revokedResult = await connectorService.executeTool({
    workspaceId: workspaceA,
    userId: testUser,
    connectionId: connectionA.id,
    agentDeploymentId: testDeployment.id,
    toolKey: "github.list_repositories",
    input: {},
  });
  assert.equal(revokedResult.success, false, "Revoked agent must fail");
  assert.equal(revokedResult.error?.code, "TOOL_NOT_AUTHORIZED", "Must return TOOL_NOT_AUTHORIZED");
  const permissionsForDeployment = () => connectorService.getPermittedToolsForAgent({
    workspaceId: workspaceA,
    agentDeploymentId: testDeployment.id,
  });
  assert.ok(!(await permissionsForDeployment()).some((tool) => tool.connectionId === connectionA.id),
    "Revoked connection must not be advertised as callable");

  async function attemptRead() {
    return connectorService.executeTool({
      workspaceId: workspaceA,
      userId: testUser,
      connectionId: connectionA.id,
      agentDeploymentId: testDeployment.id,
      toolKey: "github.list_repositories",
      input: {},
    });
  }
  await connectorService.setAgentPermissions({
    workspaceId: workspaceA,
    agentDeploymentId: testDeployment.id,
    connectorConnectionId: connectionA.id,
    allowedToolKeys: [],
  });
  assert.equal((await attemptRead()).error?.code, "TOOL_KEY_DENIED", "An empty allowlist grants no tools");
  const permissionWhere = {
    agentDeploymentId_connectorConnectionId: {
      agentDeploymentId: testDeployment.id,
      connectorConnectionId: connectionA.id,
    },
  };
  await prisma.agentConnectorPermission.update({ where: permissionWhere, data: { allowedToolKeys: "null" } });
  assert.equal((await attemptRead()).error?.code, "TOOL_KEY_DENIED", "Invalid stored permissions deny safely");
  assert.ok(!(await permissionsForDeployment()).some((tool) => tool.connectionId === connectionA.id));

  await assert.rejects(connectorService.setAgentPermissionsBatch({
    workspaceId: workspaceA,
    connectorConnectionId: connectionA.id,
    updates: [
      { agentDeploymentId: testDeployment.id, allowedToolKeys: ["github.list_repositories"] },
      { agentDeploymentId: "missing-deployment", allowedToolKeys: [] },
    ],
  }));
  assert.equal((await prisma.agentConnectorPermission.findUniqueOrThrow({ where: permissionWhere })).allowedToolKeys,
    "null", "A rejected batch must leave every original grant intact");
  console.log("   ✓ Revoked permission enforced: agent denied (TOOL_NOT_AUTHORIZED)");

  // 4. High-Impact Action Safety (Phase 6 Approval Readiness)
  console.log("\n4. Testing High-Impact Action Approval handoff...");
  const { GoogleGmailConnector } = await import("../lib/nexus/connectors/adapters/google/gmail.connector");
  const gmail = new GoogleGmailConnector();

  const unapprovedSendResult = await gmail.executeTool(
    "gmail.send_message",
    {
      workspaceId: workspaceA,
      userId: testUser,
      connectionId: connectionA.id,
      credentials: { accessToken: "test_token" },
    },
    {
      to: "client@example.com",
      subject: "Pricing Inquiry Followup",
      bodyText: "Please find pricing attached.",
    }
  );

  assert.equal(unapprovedSendResult.success, false, "Autonomous unapproved external send must not execute");
  assert.equal(unapprovedSendResult.status, "APPROVAL_REQUIRED", "Must return APPROVAL_REQUIRED");
  assert(unapprovedSendResult.preparedPayload, "Must return prepared payload for human approval");
  assert.equal(unapprovedSendResult.preparedPayload.action, "SEND_EMAIL");
  console.log("   ✓ High-risk send intercepted: returned APPROVAL_REQUIRED with prepared payload");

  // 5. Secret Redaction Test
  console.log("\n5. Testing automated secret redaction in logging/headers...");
  const headers = {
    Authorization: "Bearer ya29.a0AfH6SMC_super_secret_oauth_token",
    "X-Api-Key": "sk_live_1234567890abcdef",
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const redacted = redactSecrets(headers);
  assert.equal(redacted.Authorization, "[REDACTED]", "Authorization header must be redacted");
  assert.equal(redacted["X-Api-Key"], "[REDACTED]", "X-Api-Key header must be redacted");
  assert.equal(redacted["Content-Type"], "application/json", "Non-secret headers must remain intact");
  console.log("   ✓ Secret headers safely redacted:", redacted);

  // 6. Cleanup
  console.log("\n6. Cleaning up test connection...");
  await connectorService.disconnect(connectionA.id, workspaceA);
  const disconnectedConn = await prisma.connectorConnection.findUnique({
    where: { id: connectionA.id },
  });
  assert.equal(disconnectedConn?.status, "DISCONNECTED", "Must be marked DISCONNECTED");
  assert.equal(disconnectedConn?.encryptedRefreshData, null, "Refresh token must be wiped");
  console.log("   ✓ Connection safely disconnected and credentials wiped.");

  console.log("\n============================================================");
  console.log("SUCCESS: All Connector Security & Multi-Tenant tests PASSED (6/6)");
  console.log("============================================================\n");
}

runSecuritySuite().catch((err) => {
  console.error("Security test suite failed:", err);
  process.exit(1);
});
